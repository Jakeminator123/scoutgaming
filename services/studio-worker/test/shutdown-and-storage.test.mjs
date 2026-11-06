// Fynd från merge-vaktens granskning av #1002, med prov som hade fångat dem:
// (1) filmbankens läsare får lagrets token från workern, aldrig ur stegets miljö;
// (2) ett journalfel i snabbläget fångas, stoppar steget och markerar jobbet, och workern lever vidare;
// (3) stop() under en pågående hämtning lämnar tillbaka jobbet till kön i stället för att köra det;
// (4) poolen skickar inga startparametrar som Neons pooler nekar, och kön sätter sina gränser per transaktion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createSnabblageKind, defaultRoots } from '../kinds/snabblage.mjs';
import { createWorkerKinds } from '../kinds/index.mjs';
import { createBankReader } from '../lib/bank.mjs';
import { createStudioWorker } from '../lib/runner.mjs';
import { createStudioJobQueue, LOCK_TIMEOUT, STATEMENT_TIMEOUT } from '../lib/queue.mjs';
import { workerPoolOptions } from '../lib/config.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

const code = expected => error => error?.code === expected;
const ID = n => `6f1c2b3a-4d5e-4f60-8a71-${String(n).padStart(12, '0')}`;
const snabbJob = (n, payload) => ({ id: ID(n), kind: 'snabblage', attempt: 1, maxAttempts: 1, leaseSeconds: 900, createdBy: 'admin',
  payload: validateStudioJobRequest({ kind: 'snabblage', payload }).payload });
const allChecks = Object.fromEntries(['ffmpeg', 'ffprobe', 'python', 'dealerFactory', 'studioApp', 'repo', 'skript', 'material', 'git', 'chromium', 'runway'].map(name => [name, () => true]));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function fakeJournal() {
  const notes = [];
  return { notes, journal: {
    async step(_id, _label, work) { return work(); }, async plan() {}, async paid() {}, async note(text) { notes.push(text); }, async artifact() {},
  } };
}
function bankSdk() {
  const files = { 'plan.json': Buffer.from('{"blocks":5}'), 'paow_andas.mp4': Buffer.from('andas') };
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const store = new Map(Object.entries(files).map(([path, bytes]) => [`croupier/bank/paow/${path}`, bytes]));
  store.set('croupier/bank/paow/BANK.json', Buffer.from(JSON.stringify({ schema: 'studio-bank/1', bank: 'paow',
    files: Object.entries(files).map(([path, bytes]) => ({ path, size: bytes.length, sha256: sha(bytes) })) })));
  class BlobNotFoundError extends Error {}
  return { BlobNotFoundError, async get(key, options) {
    assert.equal(options.token, 'vercel_blob_rw_bank', 'the store token reaches the reader');
    if (!store.has(key)) throw new BlobNotFoundError(key);
    return { statusCode: 200, stream: new Blob([store.get(key)]).stream(), blob: { url: `https://fixture123.private.blob.vercel-storage.com/${key}` } };
  } };
}
async function script(dir, source) { const path = join(dir, 'step.mjs'); await writeFile(path, source); return path; }
const resultSource = "process.stdout.write(JSON.stringify({ type: 'result', files: {}, steg: { status: 'klar' } }) + '\\n');\n";

test('(1) the film bank reader gets the store token from the worker, never from the step environment', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'review-bank-')), roots = defaultRoots({ state: dir }), path = await script(dir, resultSource);
  const stepEnv = { RUNWAY_API_KEY: 'key_fixture' }, signal = new AbortController().signal;
  const run = kind => kind({ job: snabbJob(1, { namn: 'jakob-3', steg: 'dealer' }), journal: fakeJournal().journal, signal, workDir: dir, env: stepEnv });
  // What the merge guard found: a reader built from the step environment cannot read the store.
  await assert.rejects(run(createSnabblageKind({ roots, checks: allChecks, script: path, bank: createBankReader({ env: stepEnv, client: async () => bankSdk() }) })),
    code('studio_bank_storage_unavailable'));
  // Without a reader the step fails closed before the library runs.
  await assert.rejects(run(createWorkerKinds({ snabblage: { roots, checks: allChecks, script: path } }).snabblage), code('studio_bank_storage_unavailable'));
  // The worker's kinds (main.mjs) build the reader from blobEnv: the bank is read and the step runs.
  const kinds = createWorkerKinds({ blobEnv: { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_bank' }, client: async () => bankSdk(), snabblage: { roots, checks: allChecks, script: path } });
  const { notes, journal } = fakeJournal();
  const result = await kinds.snabblage({ job: snabbJob(1, { namn: 'jakob-3', steg: 'dealer' }), journal, signal, workDir: dir, env: stepEnv });
  assert.equal(result.summary, 'Dealer för jakob-3: klar.');
  assert.equal(await readFile(join(roots.bank, 'paow_andas.mp4'), 'utf8'), 'andas');
  assert.deepEqual(notes.filter(note => note.startsWith('Filmbanken')), ['Filmbanken paow: 2 filer, 2 hämtade ur Blob.']);
});

test('(2) a failed journal write is caught, stops the step and fails the job, and the worker keeps running', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'review-journal-'));
  const path = await script(dir, "process.stdout.write(JSON.stringify({ type: 'plan', rad: { steg: 'portratt', jobb: 'portratt-a', modell: 'gen4_image', planerat: 8 } }) + '\\n');\nsetInterval(() => {}, 1000);\n");
  const unhandled = [], onUnhandled = error => unhandled.push(error);
  process.on('unhandledRejection', onUnhandled);
  try {
    const kind = () => createSnabblageKind({ roots: defaultRoots({ state: dir }), checks: allChecks, script: path, killAfterMs: 200 });
    const failing = { ...fakeJournal().journal, async plan() { throw Object.assign(new Error('blob down'), { code: 'studio_job_storage_failed' }); } };
    const started = Date.now();
    await assert.rejects(kind()({ job: snabbJob(2, { namn: 'jakob-3', steg: 'portratt', send: true }), journal: failing, signal: new AbortController().signal, workDir: dir, env: { RUNWAY_API_KEY: 'k' } }),
      code('studio_job_storage_failed'));
    assert.ok(Date.now() - started < 5_000, 'the library process was stopped');
    // Through the worker loop, with a store that refuses the journal once a PLAN line is in it.
    const finished = [], jobs = [snabbJob(3, { namn: 'jakob-3', steg: 'portratt', send: true })];
    const queue = { async ready() { return true; }, async maintain() { return { cancelled: [], stale: [] }; }, async claim() { return jobs.shift() ?? null; },
      async release() { return true; }, async heartbeat() { return { lost: false, cancelRequested: false }; }, async setJournalUrl() { return true; },
      async finish(current, outcome) { finished.push(outcome); return outcome.retry && current.attempt < current.maxAttempts ? 'queued' : outcome.status; } };
    const blob = { async put(key, body, options = {}) {
      if (String(body).includes('"PLAN"')) throw Object.assign(new Error('blob down'), { code: 'studio_job_storage_failed' });
      return { url: `https://fixture123.private.blob.vercel-storage.com/${key}`, pathname: key, contentType: options.contentType ?? 'application/json' };
    } };
    const worker = createStudioWorker({ queue, blob, kinds: { snabblage: kind() }, env: { RUNWAY_API_KEY: 'k' },
      pollMs: 1, idleMaxMs: 2, errorMaxMs: 4, heartbeatMs: 50, graceMs: 50 });
    worker.start();
    for (let i = 0; i < 500 && !finished.length; i++) await wait(10);
    assert.equal(finished.length, 1);
    assert.deepEqual([finished[0].status, finished[0].code, finished[0].retry], ['failed', 'studio_job_storage_failed', true]);
    assert.equal(worker.status().counts.failed, 1, 'a paid kind has one attempt: failed, not queued again');
    await wait(20);
    assert.ok(!['stopped', 'stopping'].includes(worker.status().state), 'the worker keeps polling');
    await worker.stop();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(unhandled, [], 'no unhandled rejection');
  } finally { process.off('unhandledRejection', onUnhandled); }
});

test('(3) stop() during a claim hands the claimed job back to the queue instead of running it without grace', async () => {
  let resolveClaim, claimed;
  const claimStarted = new Promise(resolve => { claimed = resolve; });
  const released = [], finished = [];
  let ran = false;
  const queue = {
    async ready() { return true; }, async maintain() { return { cancelled: [], stale: [] }; },
    claim() { claimed(); return new Promise(resolve => { resolveClaim = resolve; }); },
    async release(current) { released.push(current.id); return true; },
    async heartbeat() { return { lost: false, cancelRequested: false }; }, async setJournalUrl() { return true; },
    async finish(_current, outcome) { finished.push(outcome); return outcome.status; },
  };
  const worker = createStudioWorker({ queue, blob: {}, kinds: { echo: async () => { ran = true; return {}; } }, pollMs: 1, idleMaxMs: 2, errorMaxMs: 4, heartbeatMs: 5, graceMs: 30 });
  worker.start(); await claimStarted;
  const stopping = worker.stop();
  await wait(50); // after the grace time
  resolveClaim({ id: ID(4), kind: 'echo', payload: { message: 'x', steps: 1, delayMs: 0 }, attempt: 1, maxAttempts: 3, leaseSeconds: 300, createdBy: 'admin' });
  await stopping;
  assert.deepEqual(released, [ID(4)]);
  assert.equal(ran, false, 'the job never started');
  assert.deepEqual(finished, []);
  assert.equal(worker.status().state, 'stopped');
});

test('(4) the pool sends no startup parameter Neon\'s pooler refuses; each queue statement sets its limits in its own transaction', async () => {
  const options = workerPoolOptions({ connectionString: fixtureDatabaseUrl('postgresql://ep-x-pooler.c-2.eu-central-1.aws.neon.tech/db?sslmode=verify-full') });
  assert.deepEqual(Object.keys(options).sort(), ['connectionString', 'connectionTimeoutMillis', 'idleTimeoutMillis', 'max', 'query_timeout']);
  const statements = [], releases = [];
  const pool = {
    query() { throw new Error('no autocommit statement on the pool'); },
    async connect() {
      return { async query(sql) {
        statements.push(sql.trim().split('\n')[0]);
        if (sql.includes('studio-worker:ready')) return { rows: [{ ready: true }] };
        if (sql.includes('studio-worker:claim')) throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
        return { rows: [], rowCount: 0 };
      }, release() { releases.push(1); } };
    },
  };
  const scope = { environment: 'production', workspaceId: 'croupier' };
  const queue = createStudioJobQueue({ pool, scope, workerId: 'w:1:a' });
  assert.equal(await queue.ready(), true);
  assert.deepEqual(statements.splice(0).map(sql => sql.slice(0, 60)), ['BEGIN', `SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`,
    `SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`, "/* studio-worker:ready */ SELECT to_regclass('croupier_studio.studio".slice(0, 60), 'COMMIT']);
  await assert.rejects(queue.claim(['echo']), error => error.code === '57014');
  assert.equal(statements.at(-1), 'ROLLBACK', 'a failed statement rolls its transaction back');
  assert.equal(releases.length, 2, 'every client goes back to the pool');
  // A single client handed in by the caller (its own transaction) is used as it is.
  const direct = [];
  const own = createStudioJobQueue({ client: { async query(sql) { direct.push(sql); return { rows: [{ ready: true }] }; } }, scope, workerId: 'w:1:a' });
  assert.equal(await own.ready(), true);
  assert.equal(direct.length, 1);
});

test('(5) a connected client in the caller\'s transaction is never connected again (CI: "Client has already been connected")', async () => {
  // pg's PoolClient has connect() too; calling it on a connected client throws. The isolated QA hands the
  // queue such a client to hold a row lock, which the first version of the wrapper connected a second time.
  const sql = [];
  const connected = { connect() { throw new Error('Client has already been connected. You cannot reuse a client.'); },
    async query(text) { sql.push(text.trim().split('\n')[0]); return text.includes('studio-worker:claim') ? { rows: [] } : { rows: [{ ready: true }] }; }, release() {} };
  const scope = { environment: 'production', workspaceId: 'croupier' };
  const queue = createStudioJobQueue({ client: connected, scope, workerId: 'w:1:a' });
  assert.equal(await queue.ready(), true);
  assert.equal(await queue.claim(['echo']), null);
  assert.equal(sql.some(text => /^(BEGIN|COMMIT|SET LOCAL)/.test(text)), false, 'the caller owns the transaction');
  // Exactly one of pool and client, and a pool must be able to hand out clients.
  for (const options of [{}, { pool: connected, client: connected }, { pool: { async query() {} } }]) {
    assert.throws(() => createStudioJobQueue({ ...options, scope, workerId: 'w:1:a' }), /studio_worker_queue_configuration/);
  }
});
