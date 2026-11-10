// Workerns slinga, journal och HTTP-yta med fejkad kö och fejkat lager: jobbet körs i en egen
// arbetskatalog, journalen och PAKET.md hamnar under croupier/jobs/<id>/, avbrott, tidsgräns, tappat
// jobb, nedstängning och backoff följer kontraktet. Köns SQL provas i test/storage/studio-job-queue.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { STUDIO_JOB_KINDS, StudioJobError } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createStudioJobBlob } from '../../../packages/studio-registry/server/studio-job-blob.mjs';
import { HEARTBEAT_FAILURES, createStudioWorker } from '../lib/runner.mjs';
import { ORPHAN_SECONDS } from '../lib/queue.mjs';
import { createWorkerHandler } from '../lib/http.mjs';
import { readWorkerConfig, workerId, workerKey } from '../lib/config.mjs';
import { createWorkerLog, crashFrames } from '../lib/log.mjs';
import { packageText } from '../lib/journal.mjs';
import { WORKER_KINDS } from '../kinds/index.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

const ID = n => `6f1c2b3a-4d5e-4f60-8a71-${String(n).padStart(12, '0')}`;
const job = (n, extra = {}) => ({ id: ID(n), kind: 'echo', payload: { message: 'hej', steps: 2, delayMs: 0 }, attempt: 1, maxAttempts: 3, leaseSeconds: 300, createdBy: 'admin', ...extra });

// The Vercel Blob SDK as the module uses it: put returns the private URL, get a stream.
function fakeSdk({ failPut = () => false } = {}) {
  const files = new Map();
  class BlobNotFoundError extends Error {}
  return { files, sdk: {
    BlobNotFoundError,
    async put(key, body, options) {
      assert.equal(options.access, 'private'); assert.equal(options.addRandomSuffix, false); assert.equal(options.token, 'vercel_blob_rw_fixture_secret');
      if (failPut(key)) throw new Error('provider detail must not leak');
      files.set(key, { body: Buffer.from(body), contentType: options.contentType });
      return { url: `https://fixture123.private.blob.vercel-storage.com/${key}`, pathname: key };
    },
    async get(key) {
      const file = files.get(key);
      if (!file) throw new BlobNotFoundError('missing');
      return { statusCode: 200, stream: new Blob([file.body]).stream(), blob: { url: `https://fixture123.private.blob.vercel-storage.com/${key}`, size: file.body.length } };
    },
  } };
}
function fakeQueue(jobs, { cancelAfter = Infinity, loseAfter = Infinity, ready = () => true } = {}) {
  const calls = { heartbeats: 0, finished: [], journals: [], maintain: 0, claims: 0 };
  const pending = [...jobs];
  return { calls, queue: {
    async ready() { return ready(); },
    async maintain() { calls.maintain += 1; return { cancelled: [], stale: [] }; },
    async claim(kinds) { calls.claims += 1; assert.ok(kinds.includes('echo')); return pending.shift() ?? null; },
    async heartbeat(current, progress) {
      calls.heartbeats += 1; calls.lastProgress = progress;
      return { lost: calls.heartbeats >= loseAfter, cancelRequested: calls.heartbeats >= cancelAfter };
    },
    async setJournalUrl(current, url) { calls.journals.push([current.id, url]); return true; },
    async finish(current, outcome, progress) {
      calls.finished.push({ id: current.id, ...outcome }); calls.finalProgress = progress;
      return outcome.status === 'failed' && outcome.retry && current.attempt < current.maxAttempts ? 'queued' : outcome.status;
    },
  } };
}
async function runUntilFinished(worker, calls, count = 1) {
  worker.start();
  for (let i = 0; i < 400 && calls.finished.length < count; i++) await wait(5);
  await worker.stop();
}
const fast = { pollMs: 1, idleMaxMs: 2, errorMaxMs: 4, heartbeatMs: 5, graceMs: 50 };

test('an echo job runs in its own work directory and leaves journal, PAKET.md and the artifact under croupier/jobs/<id>/', async () => {
  const { files, sdk } = fakeSdk(), { calls, queue } = fakeQueue([job(1, { payload: { message: 'hej världen', steps: 2, delayMs: 20 } })]);
  const root = await mkdtemp(join(tmpdir(), 'studio-worker-test-')), events = [];
  const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
  const worker = createStudioWorker({ queue, blob, kinds: WORKER_KINDS, root, log: (event, fields) => events.push([event, fields]), ...fast });
  await runUntilFinished(worker, calls);
  assert.deepEqual(calls.finished, [{ id: ID(1), status: 'succeeded', summary: 'Ekot sparades (12 byte, 2 steg).' }]);
  assert.deepEqual(calls.journals, [[ID(1), `https://fixture123.private.blob.vercel-storage.com/croupier/jobs/${ID(1)}/journal.json`]], 'the journal is linked once');
  assert.deepEqual([...files.keys()].sort(), [`croupier/jobs/${ID(1)}/PAKET.md`, `croupier/jobs/${ID(1)}/artifacts/echo.txt`, `croupier/jobs/${ID(1)}/journal.json`]);
  const journal = JSON.parse(files.get(`croupier/jobs/${ID(1)}/journal.json`).body.toString('utf8'));
  assert.equal(journal.schema, 'studio-job-journal/1'); assert.equal(journal.status, 'succeeded'); assert.equal(journal.attempt, 1);
  assert.deepEqual(journal.steps.map(step => [step.id, step.status]), [['steg-1', 'done'], ['steg-2', 'done'], ['artefakt', 'done']]);
  assert.deepEqual(journal.artifacts.map(file => [file.name, file.size, file.contentType]), [['echo.txt', 13, 'text/plain; charset=utf-8']]);
  assert.equal(files.get(`croupier/jobs/${ID(1)}/artifacts/echo.txt`).body.toString('utf8'), 'hej världen\n');
  const pack = files.get(`croupier/jobs/${ID(1)}/PAKET.md`);
  assert.equal(pack.contentType, 'text/markdown; charset=utf-8');
  assert.match(pack.body.toString('utf8'), /^# Jobb 6f1c2b3a-[\s\S]*Utfall: Klart[\s\S]*Spara ekot \(`artefakt`\): Klart[\s\S]*artifacts\/echo\.txt/);
  assert.ok(calls.heartbeats >= 1, 'the running job sends heartbeats');
  assert.ok(calls.lastProgress.steps.every(step => typeof step.label === 'string'));
  assert.deepEqual(await readdir(root), [], 'the work directory is removed after the attempt');
  assert.deepEqual(worker.status().counts, { succeeded: 1, failed: 0, cancelled: 0, requeued: 0, lost: 0 });
  assert.equal(worker.status().state, 'stopped');
  assert.ok(events.some(([event, fields]) => event === 'job_finished' && fields.status === 'succeeded'));
  assert.ok(!JSON.stringify(events).includes('hej världen'), 'the payload is never logged');
});

test('the finish carries the final steps: a last step that ends between heartbeats is done, not running', async () => {
  const { sdk } = fakeSdk(), { calls, queue } = fakeQueue([job(30, { payload: { message: 'sist', steps: 2, delayMs: 0 } })]);
  const root = await mkdtemp(join(tmpdir(), 'studio-worker-test-'));
  const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
  // No heartbeat during the job (as talbank's short "Till dealern i Admin" after the last beat).
  const worker = createStudioWorker({ queue, blob, kinds: WORKER_KINDS, root, ...fast, heartbeatMs: 60_000 });
  await runUntilFinished(worker, calls);
  assert.equal(calls.heartbeats, 0);
  assert.equal(calls.finished[0].status, 'succeeded');
  assert.deepEqual(calls.finalProgress.steps.map(step => [step.id, step.status]), [['steg-1', 'done'], ['steg-2', 'done'], ['artefakt', 'done']]);
});

test('a cancel request seen at the heartbeat stops the job as cancelled; a lost job is left to its new owner', async () => {
  const slow = { echo: async ({ journal, signal }) => { await journal.step('vanta', 'Vänta', () => wait(5_000, undefined, { signal })); return {}; } };
  for (const [option, expected] of [[{ cancelAfter: 1 }, [{ id: ID(2), status: 'cancelled', code: 'studio_job_cancelled' }]], [{ loseAfter: 1 }, []]]) {
    const { sdk } = fakeSdk(), { calls, queue } = fakeQueue([job(2)], option);
    const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
    const worker = createStudioWorker({ queue, blob, kinds: slow, ...fast });
    worker.start();
    for (let i = 0; i < 400 && !(calls.finished.length || worker.status().counts.lost); i++) await wait(5);
    await worker.stop();
    assert.deepEqual(calls.finished, expected, JSON.stringify(option));
    if (option.loseAfter) assert.equal(worker.status().counts.lost, 1);
  }
});

// Render 2026-11-07: ett fel som ingen fångade i workerns process lämnade jobbet running tills leasen gick ut (stale efter
// 15 minuter). main.mjs anropar nu crash(): jobbet avbryts direkt och avslutas med felets kod. Som vid nedstängningen köas
// ett jobb med försök kvar om (granskningen av #1173), och ett betalt jobb (1 försök) blir failed.
test('crash() ends the running job at once with the error code, queues it again while attempts remain, and stops its step', async () => {
  for (const [n, maxAttempts, final] of [[9, 3, 'queued'], [11, 1, 'failed']]) {
    let aborted = null;
    const slow = { echo: async ({ journal, signal }) => { await journal.step('vanta', 'Vänta', async () => {
      try { await wait(5_000, undefined, { signal }); } catch (error) { aborted = signal.reason; throw error; }
    }); return {}; } };
    const { sdk } = fakeSdk(), { calls, queue } = fakeQueue([job(n, { maxAttempts })]);
    const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
    const logs = [];
    const worker = createStudioWorker({ queue, blob, kinds: slow, ...fast, log: (event, fields) => logs.push([event, fields]) });
    assert.equal(worker.crash('studio_worker_uncaught_exception'), null, 'nothing runs yet');
    worker.start();
    for (let i = 0; i < 400 && !worker.status().current; i++) await wait(5);
    assert.equal(worker.crash('studio_worker_uncaught_exception'), ID(n), 'the id of the job, for job_crashed');
    for (let i = 0; i < 400 && !calls.finished.length; i++) await wait(5);
    await worker.stop();
    assert.equal(aborted, 'studio_worker_crashed', 'the step saw the abort');
    assert.deepEqual(calls.finished, [{ id: ID(n), status: 'failed', code: 'studio_worker_crashed', detail: 'ohanterat fel i workern: studio_worker_uncaught_exception; steget stoppades', retry: true }]);
    assert.ok(logs.some(([event, fields]) => event === 'job_finished' && fields.status === final && fields.code === 'studio_worker_crashed'), final);
  }
});

// Granskningen av #1173: en levande worker vars livstecken inte når kön avbryter själv sitt jobb efter HEARTBEAT_FAILURES i
// rad, långt innan en ny process med samma nyckel tar det som föräldralöst (ORPHAN_SECONDS), så det aldrig körs dubbelt.
test('three failed heartbeats in a row stop the job, queued again while attempts remain; one success resets the count', async () => {
  assert.ok(HEARTBEAT_FAILURES * 30 < ORPHAN_SECONDS, 'the worker gives up before the job counts as orphaned');
  const slow = { echo: async ({ journal, signal }) => { await journal.step('vanta', 'Vänta', () => wait(5_000, undefined, { signal })); return {}; } };
  let beats = 0;
  const { sdk } = fakeSdk(), { calls, queue } = fakeQueue([job(12, { maxAttempts: 3 })]);
  // Fel, fel, lyckat, fel, fel, fel: först det sjätte livstecknet avbryter.
  const flaky = { ...queue, async heartbeat() { beats += 1; if (beats === 3) return { lost: false, cancelRequested: false }; throw Object.assign(new Error('db'), { code: 'ECONNRESET' }); } };
  const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
  const logs = [];
  const worker = createStudioWorker({ queue: flaky, blob, kinds: slow, ...fast, log: (event, fields) => logs.push([event, fields]) });
  worker.start();
  for (let i = 0; i < 400 && !calls.finished.length; i++) await wait(5);
  await worker.stop();
  assert.equal(beats, 6);
  assert.deepEqual(calls.finished, [{ id: ID(12), status: 'failed', code: 'studio_job_heartbeat_failed', retry: true }]);
  assert.deepEqual(logs.filter(([event]) => event === 'heartbeat_failed').map(([, fields]) => fields.attempt), [1, 2, 1, 2, 3]);
});

test('a running job of a dead process with the same key is reported as orphaned by the loop', async () => {
  const { sdk } = fakeSdk(), { queue } = fakeQueue([]);
  const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
  const logs = [];
  let once = false;
  const orphaning = { ...queue, async maintain() { const first = !once; once = true; return { cancelled: [], stale: [], orphaned: first ? [{ id: ID(10), status: 'failed' }] : [] }; } };
  const worker = createStudioWorker({ queue: orphaning, blob, kinds: { echo: async () => ({}) }, ...fast, log: (event, fields) => logs.push([event, fields]) });
  worker.start();
  for (let i = 0; i < 400 && !logs.some(([event]) => event === 'job_orphaned'); i++) await wait(5);
  await worker.stop();
  assert.deepEqual(logs.find(([event]) => event === 'job_orphaned'), ['job_orphaned', { jobId: ID(10), status: 'failed' }]);
});

test('errors: a plain failure is final, a storage failure and a timeout are retried while attempts remain', async () => {
  const cases = [
    [async () => { throw new Error('secret provider text'); }, { status: 'failed', code: 'studio_job_failed', retry: false }],
    [async () => { throw new StudioJobError('studio_job_storage_failed', 503); }, { status: 'failed', code: 'studio_job_storage_failed', retry: true }],
    [async () => { throw Object.assign(new Error('x'), { code: 'runway_insufficient_credits', detail: 'Krediterna räcker inte.' }); },
      { status: 'failed', code: 'runway_insufficient_credits', detail: 'Krediterna räcker inte.', retry: false }],
    [async ({ signal }) => { await wait(5_000, undefined, { signal }); }, { status: 'failed', code: 'studio_job_timeout', retry: true }],
  ];
  const definitions = { echo: { ...STUDIO_JOB_KINDS.echo, timeoutSeconds: 0.05 } };
  for (const [run, expected] of cases) {
    const { sdk } = fakeSdk(), { calls, queue } = fakeQueue([job(3)]);
    const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
    const worker = createStudioWorker({ queue, blob, kinds: { echo: run }, definitions, ...fast });
    await runUntilFinished(worker, calls);
    assert.deepEqual(calls.finished, [{ id: ID(3), summary: undefined, detail: undefined, ...expected }].map(row => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined))).map(row => ({ ...row })),
      JSON.stringify(expected));
  }
});

test('the journal storage failing on open fails the attempt as retryable without running the kind', async () => {
  let ran = false;
  const { sdk } = fakeSdk({ failPut: () => true }), { calls, queue } = fakeQueue([job(4)]);
  const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
  const worker = createStudioWorker({ queue, blob, kinds: { echo: async () => { ran = true; } }, ...fast });
  await runUntilFinished(worker, calls);
  assert.equal(ran, false);
  assert.deepEqual(calls.finished, [{ id: ID(4), status: 'failed', code: 'studio_job_storage_failed', retry: true }]);
  assert.equal(worker.status().counts.requeued, 1);
});

test('stop() lets a short job finish and aborts a long one after the grace time, queueing it again', async () => {
  const { sdk } = fakeSdk(), { calls, queue } = fakeQueue([job(5)]);
  const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
  let started;
  const begun = new Promise(resolve => { started = resolve; });
  const worker = createStudioWorker({ queue, blob, kinds: { echo: async ({ signal }) => { started(); await wait(10_000, undefined, { signal }); } }, ...fast, graceMs: 30 });
  worker.start(); await begun;
  const before = Date.now(); await worker.stop();
  assert.ok(Date.now() - before < 2_000);
  assert.deepEqual(calls.finished, [{ id: ID(5), status: 'failed', code: 'studio_worker_shutdown', retry: true }]);
  assert.equal(worker.status().state, 'stopped');
});

test('the loop waits for 025, backs off idle polls and errors, and wake() cuts a wait short', async () => {
  const sleeps = [];
  let installed = false, failures = 2;
  const { sdk } = fakeSdk(), { calls, queue } = fakeQueue([], { ready: () => installed });
  const flaky = { ...queue, async maintain() { if (failures-- > 0) throw Object.assign(new Error('db'), { code: 'ECONNRESET' }); return queue.maintain(); } };
  const blob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_fixture_secret' }, client: async () => sdk });
  let worker;
  const sleep = async (ms, _value, { signal } = {}) => {
    sleeps.push(ms);
    if (sleeps.length === 1) { assert.equal(worker.status().state, 'waiting_migration'); installed = true; }
    if (sleeps.length >= 8) worker.stop();
    await new Promise(resolve => { const timer = setTimeout(resolve, 1); signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }); });
  };
  worker = createStudioWorker({ queue: flaky, blob, kinds: WORKER_KINDS, sleep, pollMs: 10, idleMaxMs: 40, errorMaxMs: 25, heartbeatMs: 5, graceMs: 10 });
  await worker.start();
  // 025 missing → idle maximum; two errors → 10 then 20; then idle 10, 20, 40, 40 …
  assert.deepEqual(sleeps.slice(0, 7), [40, 10, 20, 10, 20, 40, 40]);
  assert.ok(calls.claims >= 3);
  // wake() aborts the current wait.
  const woken = createStudioWorker({ queue, blob, kinds: WORKER_KINDS, pollMs: 10_000, idleMaxMs: 10_000 });
  installed = true; woken.start();
  for (let i = 0; i < 50 && woken.status().state !== 'idle'; i++) await wait(2);
  const claims = calls.claims; woken.wake();
  for (let i = 0; i < 200 && calls.claims === claims; i++) await wait(2);
  assert.ok(calls.claims > claims, 'wake() polls again at once');
  await woken.stop();
});

test('the worker refuses a kind the contract does not know', () => {
  assert.throws(() => createStudioWorker({ queue: {}, blob: {}, kinds: { okand: async () => ({}) } }), /studio_worker_kind_unregistered: okand/);
});

test('HTTP: /healthz is open and minimal; /status and /wake need the worker token', async () => {
  const state = { value: 'idle' }, woke = [];
  const worker = { status: () => ({ state: state.value, current: { id: ID(6), kind: 'echo' }, counts: { succeeded: 2 } }), wake: () => woke.push(1) };
  const token = 'x'.repeat(40), handle = createWorkerHandler({ worker, token, version: 'a'.repeat(40) });
  const call = (method, url, headers = {}) => new Promise(resolve => {
    const response = { writeHead(status, head) { this.status = status; this.headers = head; }, end(body) { resolve({ status: this.status, headers: this.headers, body: body ? JSON.parse(body) : null }); } };
    handle({ method, url, headers, resume() {} }, response);
  });
  assert.deepEqual((await call('GET', '/healthz')).body, { ok: true, state: 'idle', version: 'a'.repeat(40) });
  state.value = 'stopping'; assert.equal((await call('GET', '/healthz')).status, 503); state.value = 'idle';
  for (const [method, url] of [['GET', '/status'], ['POST', '/wake']]) {
    assert.equal((await call(method, url)).status, 401);
    assert.equal((await call(method, url, { authorization: `Bearer ${'y'.repeat(40)}` })).status, 401);
  }
  const status = await call('GET', '/status', { authorization: `Bearer ${token}` });
  assert.equal(status.status, 200); assert.deepEqual(status.body.current, { id: ID(6), kind: 'echo' }); assert.equal(status.headers['cache-control'], 'no-store');
  assert.equal((await call('POST', '/wake', { authorization: `Bearer ${token}` })).status, 202); assert.deepEqual(woke, [1]);
  assert.equal((await call('GET', '/wake', { authorization: `Bearer ${token}` })).status, 405);
  assert.equal((await call('GET', '/')).status, 404);
  assert.throws(() => createWorkerHandler({ worker, token: 'short' }), /studio_worker_token_invalid/);
});

test('configuration: only the named variables, the worker role URL on Neon with TLS, and never the desktop Runway key', () => {
  // Inert fixture URL with a random password (test/fixtures/database-url.mjs); nothing connects.
  const env = { STUDIO_WORKER_DATABASE_URL: fixtureDatabaseUrl('postgresql://ep-x-pooler.c-2.eu-central-1.aws.neon.tech/scoutgaming_main?sslmode=verify-full', 'scoutgaming_main_worker'),
    CROUPIER_STUDIO_ENVIRONMENT_ID: 'production', CROUPIER_STUDIO_WORKSPACE_ID: 'croupier', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_a_b',
    STUDIO_WORKER_TOKEN: 't'.repeat(43), RUNWAY_API_KEY: 'key_fixture', PORT: '10000', RENDER_GIT_COMMIT: 'b'.repeat(40) };
  const config = readWorkerConfig(env);
  assert.deepEqual([config.scope, config.port, config.version, config.kindEnv, config.blobEnv],
    [{ environment: 'production', workspaceId: 'croupier' }, 10000, 'b'.repeat(40), { RUNWAY_API_KEY: 'key_fixture' }, { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_a_b' }]);
  const refused = (change, code) => assert.throws(() => readWorkerConfig({ ...env, ...change }), error => error.code === code, code);
  refused({ RUNWAY_API_KEY_DESKTOP: 'desktop' }, 'studio_worker_desktop_key_refused');
  refused({ STUDIO_WORKER_DATABASE_URL: undefined }, 'studio_worker_database_url_missing');
  refused({ STUDIO_WORKER_DATABASE_URL: fixtureDatabaseUrl('postgresql://localhost/scoutgaming_main?sslmode=verify-full') }, 'studio_worker_database_url_invalid');
  refused({ STUDIO_WORKER_DATABASE_URL: env.STUDIO_WORKER_DATABASE_URL.replace('verify-full', 'disable') }, 'studio_worker_database_url_invalid');
  refused({ CROUPIER_STUDIO_ENVIRONMENT_ID: 'Prod' }, 'studio_worker_scope_invalid');
  refused({ BLOB_READ_WRITE_TOKEN: ' ' }, 'studio_worker_blob_token_missing');
  refused({ STUDIO_WORKER_TOKEN: 'short' }, 'studio_worker_token_invalid');
  refused({ PORT: 'x' }, 'studio_worker_port_invalid');
  assert.deepEqual(readWorkerConfig({ ...env, RUNWAY_API_KEY: undefined }).kindEnv, {});
  assert.match(workerId({ host: 'srv-abc/def', pid: 7, random: 'a1b2c3' }), /^srv-abc-def:7:a1b2c3$/);
  // The key survives a restart with a new host name: Render's service, then its instance, then the host.
  assert.equal(workerKey({ RENDER_SERVICE_ID: 'srv-fixturtjanst', RENDER_INSTANCE_ID: 'srv-fixturtjanst-pw6wh' }, 'host-1'), 'srv-fixturtjanst');
  assert.equal(workerKey({ RENDER_INSTANCE_ID: 'srv-x-pw6wh' }, 'host-1'), 'srv-x-pw6wh');
  assert.equal(workerKey({ RENDER_SERVICE_ID: 'srv x;' }, 'host-1'), 'host-1');
  assert.equal(workerKey({}, 'host-1'), 'host-1');
});

test('log lines keep fixed fields with safe values only', () => {
  const lines = [], log = createWorkerLog({ write: line => lines.push(line), now: () => new Date('2026-11-05T12:00:00Z') });
  log('job_finished', { jobId: ID(7), kind: 'echo', attempt: 2, status: 'failed', code: 'studio_job_failed', payload: { secret: 1 }, url: 'https://x', detail: 'secret text' });
  log('bad event!', { code: 'has space' });
  assert.deepEqual(lines.map(line => JSON.parse(line)), [
    { at: '2026-11-05T12:00:00.000Z', event: 'job_finished', jobId: ID(7), kind: 'echo', attempt: 2, status: 'failed', code: 'studio_job_failed' },
    { at: '2026-11-05T12:00:00.000Z', event: 'unknown_event' }]);
  // worker_started bär kärnorna, kvoten, minnet och stegets kärnor (main.mjs resources).
  lines.length = 0;
  log('worker_started', { state: 'starting', cpus: 16, cpuQuota: '100000:100000', memoryMb: 2048, stepCpus: '0' });
  assert.deepEqual(JSON.parse(lines[0]), { at: '2026-11-05T12:00:00.000Z', event: 'worker_started', state: 'starting', cpus: 16, cpuQuota: '100000:100000', memoryMb: 2048, stepCpus: '0' });
});

test('a crash logs the error type and its stack frames, never the message or an address in a frame', () => {
  const error = new TypeError('hemlig leverantörstext https://api.dev.runwayml.com/v1/tasks?key=x');
  error.stack = `TypeError: hemlig leverantörstext https://api.dev.runwayml.com/v1/tasks?key=x\n    at handle (file:///app/services/studio-worker/kinds/snabblage.mjs:260:31)\n    at fetch (https://cdn.example/x.js:1:2)\n    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)`;
  const frames = crashFrames(error);
  assert.deepEqual(frames, ['TypeError', 'at handle (file:///app/services/studio-worker/kinds/snabblage.mjs:260:31)', 'at fetch (…)', 'at process.processTicksAndRejections (node:internal/process/task_queues:105:5)']);
  assert.equal(JSON.stringify(frames).includes('hemlig'), false);
  assert.deepEqual(crashFrames('a string'), ['string']);
  assert.deepEqual(crashFrames(undefined), ['undefined']);
});

test('PAKET.md lists PLAN and BETALT entries and says the files are not product material', () => {
  const text = packageText({ jobId: ID(8), kind: 'echo', status: 'failed', attempt: 1, maxAttempts: 1, startedAt: 's', finishedAt: 'f', summary: null,
    error: 'runway_failed', steps: [{ id: 'bild', label: 'Bild', status: 'failed' }],
    entries: [{ at: 't1', type: 'PLAN', step: 'bild', model: 'gen4_image', credits: 8, note: '' }, { at: 't2', type: 'BETALT', step: 'bild', model: 'gen4_image', credits: 8, taskId: 'task-1', note: '' }],
    artifacts: [] });
  assert.match(text, /## PLAN och BETALT\n\n- t1 \| PLAN \| bild \| gen4_image \| 8 credits\n- t2 \| BETALT \| bild \| gen4_image \| 8 credits \| task-1/);
  assert.match(text, /inte produktens material/);
  assert.ok(existsSync(new URL('../kinds/echo.mjs', import.meta.url)));
});
