// Uppföljning av #1002 (merge-vaktens icke-blockerande fynd):
// (1) nedstängningens budget räcker: ett avbrutet jobb är köat igen före den tvingade avslutningen;
// (2) stop() medan slingan väntar på databasen avslutas direkt i stället för en väntan på upp till 60 s;
// (3) en anslutning vars ROLLBACK misslyckas lämnas tillbaka till poolen med felet, så pg kastar den.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { SHUTDOWN, workerPoolOptions } from '../lib/config.mjs';
import { createStudioWorker } from '../lib/runner.mjs';
import { createStudioJobQueue } from '../lib/queue.mjs';
import { createSnabblageKind } from '../kinds/snabblage.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

const ID = n => `6f1c2b3a-4d5e-4f60-8a71-${String(n).padStart(12, '0')}`;
const echoJob = n => ({ id: ID(n), kind: 'echo', payload: { message: 'x', steps: 1, delayMs: 0 }, attempt: 1, maxAttempts: 3, leaseSeconds: 300, createdBy: 'admin' });
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('(1) the shutdown budget fits: grace, step kill, journal and requeue end before the forced exit, which ends before Render\'s SIGKILL', () => {
  const requeue = workerPoolOptions({ connectionString: fixtureDatabaseUrl() }).query_timeout;
  const last = SHUTDOWN.graceMs + SHUTDOWN.stepKillMs + SHUTDOWN.finishBudgetMs + requeue;
  assert.ok(last < SHUTDOWN.forcedExitMs, `the requeue can end at ${last} ms, the forced exit is at ${SHUTDOWN.forcedExitMs} ms`);
  assert.ok(SHUTDOWN.forcedExitMs < SHUTDOWN.renderDelaySeconds * 1000, 'the worker exits before Render kills it');
  assert.match(read('../render.yaml'), new RegExp(`\\n    maxShutdownDelaySeconds: ${SHUTDOWN.renderDelaySeconds}\\n`), 'render.yaml asks Render for the same window');
  const main = read('../main.mjs');
  assert.match(main, /setTimeout\(\(\) => process\.exit\(exitCode \|\| 1\), SHUTDOWN\.forcedExitMs\)/);
  assert.match(main, /graceMs: SHUTDOWN\.graceMs, finishBudgetMs: SHUTDOWN\.finishBudgetMs/);
  assert.match(read('../kinds/snabblage.mjs'), /killAfterMs = SHUTDOWN\.stepKillMs/);
});

test('(1) an aborted job is queued again before stop() returns, even when the journal store hangs', async () => {
  // Scaled budget: grace 40 ms, a kind that needs 30 ms to stop after the abort (the step kill), and a
  // final journal write that never finishes; the requeue still happens within grace + kill + budget.
  const finished = [], putsWaiting = [];
  const queue = {
    jobs: [echoJob(1)], async ready() { return true; }, async maintain() { return { cancelled: [], stale: [] }; },
    async claim() { return this.jobs.shift() ?? null; }, async release() { return true; },
    async heartbeat() { return { lost: false, cancelRequested: false }; }, async setJournalUrl() { return true; },
    async finish(current, outcome) { finished.push({ at: Date.now(), ...outcome }); return outcome.retry && current.attempt < current.maxAttempts ? 'queued' : outcome.status; },
  };
  const blob = { put: (key, body) => String(body).includes('"finishedAt": "2')
    ? new Promise(resolve => putsWaiting.push(resolve)) // the final journal write hangs
    : Promise.resolve({ url: `https://fixture123.private.blob.vercel-storage.com/${key}`, pathname: key, contentType: 'application/json' }) };
  let started;
  const begun = new Promise(resolve => { started = resolve; });
  const slowStop = async ({ signal }) => {
    started();
    await new Promise(resolve => signal.addEventListener('abort', () => setTimeout(resolve, 30), { once: true }));
    throw new Error('stopped');
  };
  const worker = createStudioWorker({ queue, blob, kinds: { echo: slowStop }, pollMs: 1, idleMaxMs: 2, errorMaxMs: 4, heartbeatMs: 1000, graceMs: 40, finishBudgetMs: 30 });
  worker.start(); await begun;
  const before = Date.now();
  await worker.stop();
  const elapsed = Date.now() - before;
  assert.equal(finished.length, 1);
  assert.deepEqual([finished[0].status, finished[0].code, finished[0].retry], ['failed', 'studio_worker_shutdown', true]);
  assert.equal(worker.status().counts.requeued, 1, 'the job is queued again, not left running for the lease');
  assert.ok(elapsed < 40 + 30 + 30 + 500, `stop() returned after ${elapsed} ms`);
  assert.equal(putsWaiting.length, 1, 'the hanging journal write did not hold the requeue');
  for (const resolve of putsWaiting) resolve({ url: 'https://fixture123.private.blob.vercel-storage.com/x', pathname: 'x' });
});

test('(2) stop() while the loop waits for the database ends within a second, with no idle wait after it', async () => {
  for (const slowCall of ['ready', 'maintain', 'claim']) {
    let release, called;
    const inFlight = new Promise(resolve => { called = resolve; });
    const slow = value => () => { called(); return new Promise(resolve => { release = () => resolve(value); }); };
    const queue = { async ready() { return true; }, async maintain() { return { cancelled: [], stale: [] }; }, async claim() { return null; },
      async release() { return true; }, async heartbeat() { return { lost: false, cancelRequested: false }; }, async setJournalUrl() { return true; },
      async finish() { return 'failed'; } };
    queue[slowCall] = slow({ ready: slowCall === 'ready' ? false : true, maintain: { cancelled: [], stale: [] }, claim: null }[slowCall]);
    // Real timers: without the fix the loop would sleep idleMaxMs (60 s) after the call returns.
    const worker = createStudioWorker({ queue, blob: {}, kinds: { echo: async () => ({}) }, pollMs: 60_000, idleMaxMs: 60_000, errorMaxMs: 300_000, graceMs: 50 });
    worker.start(); await inFlight;
    const before = Date.now(), stopping = worker.stop();
    await wait(20); release();
    await stopping;
    assert.ok(Date.now() - before < 1_000, `${slowCall}: stop() took ${Date.now() - before} ms`);
    assert.equal(worker.status().state, 'stopped');
  }
});

test('(3) a connection whose ROLLBACK fails goes back to the pool with the error; a clean failure and a success do not', async () => {
  const releases = [];
  const makePool = ({ rollbackFails = false, beginFails = false } = {}) => ({
    query() { throw new Error('no autocommit statement on the pool'); },
    async connect() {
      return {
        async query(sql) {
          if (sql === 'BEGIN' && beginFails) throw Object.assign(new Error('Connection terminated'), { code: 'ECONNRESET' });
          if (sql === 'ROLLBACK' && rollbackFails) throw Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
          if (sql.includes('studio-worker:claim')) throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
          return { rows: [{ ready: true }], rowCount: 1 };
        },
        release(error) { releases.push(error === undefined ? 'kept' : error.code); },
      };
    },
  });
  const scope = { environment: 'production', workspaceId: 'croupier' };
  const queue = options => createStudioJobQueue({ pool: makePool(options), scope, workerId: 'w:1:a' });
  assert.equal(await queue().ready(), true);
  await assert.rejects(queue().claim(['echo']), error => error.code === '57014');
  await assert.rejects(queue({ rollbackFails: true }).claim(['echo']), error => error.code === '57014', 'the statement\'s own error is what the caller sees');
  await assert.rejects(queue({ beginFails: true }).ready(), error => error.code === 'ECONNRESET');
  assert.deepEqual(releases, ['kept', 'kept', 'ECONNRESET', 'ECONNRESET'], 'a failed rollback or BEGIN discards the connection');
});

test('the snabblage step process is killed within the shutdown budget by default', () => {
  assert.ok(createSnabblageKind() instanceof Function);
  assert.ok(SHUTDOWN.stepKillMs <= 5_000);
});
