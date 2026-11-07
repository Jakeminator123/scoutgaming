// Studio-jobbens kö mot verklig PostgreSQL-semantik (migrering 025, services/studio-worker/lib/queue.mjs).
// test/storage/studio-job-queue.mjs kör de sekventiella kontrollerna på PGlite; tools/studio-isolated-qa.mjs
// kör samma funktion med concurrent: true på CI:s isolerade PostgreSQL, där två anslutningar visar att
// FOR UPDATE SKIP LOCKED låter två workers hämta olika jobb utan att vänta på varandra (PGlite har en
// session och kan inte visa det). `pool` måste kunna skriva i croupier_studio (fixturens ägarroll).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { ORPHAN_ERROR, ORPHAN_SECONDS, createStudioJobQueue } from '../../services/studio-worker/lib/queue.mjs';

const suffix = () => randomBytes(6).toString('hex');

async function seed(pool, scope, { kind = 'echo', maxAttempts = 3, leaseSeconds = 30, createdAt = null, payload = { message: 'qa' }, id = randomUUID() } = {}) {
  await pool.query(`INSERT INTO croupier_studio.studio_jobs (environment_id,workspace_id,id,kind,payload,status,attempts,max_attempts,lease_seconds,created_by,created_at,available_at)
    VALUES ($1,$2,$3::uuid,$4,$8::jsonb,'queued',0,$5,$6,'qa',COALESCE($7::timestamptz,now()),COALESCE($7::timestamptz,now()))`,
  [scope.environment, scope.workspaceId, id, kind, maxAttempts, leaseSeconds, createdAt, JSON.stringify(payload)]);
  return id;
}
const row = async (pool, scope, id) => (await pool.query(`SELECT status,attempts,worker_id,last_error,finished_at IS NOT NULL AS finished,
  available_at > now() AS delayed FROM croupier_studio.studio_jobs WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid`,
[scope.environment, scope.workspaceId, id])).rows[0];
const age = (pool, scope, id, seconds) => pool.query(`UPDATE croupier_studio.studio_jobs SET heartbeat_at=now() - make_interval(secs => $4)
  WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid`, [scope.environment, scope.workspaceId, id, seconds]);

export async function runStudioJobQueueSqlChecks({ pool, concurrent = false } = {}) {
  assert.equal(typeof pool?.query, 'function');
  const tables = (await pool.query(`SELECT to_regclass('croupier_studio.studio_jobs') IS NOT NULL AND to_regclass('croupier_studio.studio_job_cancellations') IS NOT NULL AS ready`)).rows[0];
  assert.equal(tables.ready, true, 'migration 025 is installed');
  const checks = [];
  const check = async (name, work) => { await work(); checks.push(name); };

  await check('studio jobs: the oldest available job of a known kind is claimed once, with attempts and the worker recorded', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const a = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-a' });
    const first = await seed(pool, scope, { createdAt: '2026-11-05T10:00:00Z' }), second = await seed(pool, scope, { createdAt: '2026-11-05T10:01:00Z' });
    const unknown = await seed(pool, scope, { kind: 'snabblage', createdAt: '2026-11-05T09:00:00Z' });
    const claimed = await a.claim(['echo']);
    assert.equal(claimed.id, first); assert.equal(claimed.attempt, 1); assert.deepEqual(claimed.payload, { message: 'qa' });
    assert.deepEqual(await row(pool, scope, first), { status: 'running', attempts: 1, worker_id: 'qa-worker-a', last_error: null, finished: false, delayed: false });
    assert.equal((await a.claim(['echo'])).id, second);
    assert.equal(await a.claim(['echo']), null, 'nothing else of a known kind is queued');
    assert.equal((await row(pool, scope, unknown)).status, 'queued', 'a kind this worker does not run stays queued');
  });

  await check('studio jobs: heartbeat, finish and a fence against a worker whose job was taken over', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const a = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-a' }), b = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-b' });
    const id = await seed(pool, scope, { maxAttempts: 2 });
    const job = await a.claim(['echo']);
    assert.deepEqual(await a.heartbeat(job, { steps: [{ id: 'steg-1', label: 'Steg 1', status: 'running' }] }), { lost: false, cancelRequested: false });
    // No heartbeat for longer than the lease: the job is queued again with a delay, and B takes attempt 2.
    await age(pool, scope, id, 31);
    assert.deepEqual((await b.maintain()).stale, [{ id, status: 'queued' }]);
    assert.deepEqual(await row(pool, scope, id), { status: 'queued', attempts: 1, worker_id: 'qa-worker-a', last_error: 'studio_job_stale: inget livstecken från workern', finished: false, delayed: true });
    await pool.query('UPDATE croupier_studio.studio_jobs SET available_at=now() WHERE environment_id=$1 AND workspace_id=$2 AND id=$3::uuid', [scope.environment, scope.workspaceId, id]);
    const retry = await b.claim(['echo']);
    assert.equal(retry.attempt, 2);
    // A's late writes find nothing to change.
    assert.deepEqual(await a.heartbeat(job), { lost: true, cancelRequested: false });
    assert.equal(await a.finish(job, { status: 'succeeded' }), null);
    assert.equal(await b.finish(retry, { status: 'succeeded' }), 'succeeded');
    assert.deepEqual(await row(pool, scope, id), { status: 'succeeded', attempts: 2, worker_id: 'qa-worker-b', last_error: null, finished: true, delayed: false });
  });

  await check('studio jobs: failures retry while attempts remain, and a stale last attempt fails', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const a = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-a' });
    const retryable = await seed(pool, scope, { maxAttempts: 2 });
    const job = await a.claim(['echo']);
    assert.equal(await a.finish(job, { status: 'failed', code: 'studio_job_storage_failed', retry: true }), 'queued');
    assert.deepEqual(await row(pool, scope, retryable), { status: 'queued', attempts: 1, worker_id: 'qa-worker-a', last_error: 'studio_job_storage_failed', finished: false, delayed: true });
    assert.equal(await a.claim(['echo']), null, 'the retry waits for available_at');
    const single = await seed(pool, scope, { maxAttempts: 1 });
    const paid = await a.claim(['echo']);
    assert.equal(paid.id, single);
    await age(pool, scope, single, 31);
    assert.deepEqual((await a.maintain()).stale, [{ id: single, status: 'failed' }]);
    assert.equal((await row(pool, scope, single)).finished, true);
    const once = await seed(pool, scope, { maxAttempts: 1 });
    const last = await a.claim(['echo']);
    assert.equal(last.id, once);
    assert.equal(await a.finish(last, { status: 'failed', code: 'studio_job_timeout', retry: true }), 'failed', 'no attempts left: failed, not queued');
  });

  // Render 2026-11-07: containern dog (minnet slut) mitt i ett jobb, och det stod running i leasens 15 minuter. Ett jobb som
  // en tidigare process med samma nyckel körde (worker_id före första ':', lib/config.mjs workerKey: Render-tjänsten, som är
  // densamma när containern får nytt värdnamn) avslutas nu efter ORPHAN_SECONDS utan livstecken; en annan tjänsts jobb och
  // ett jobb med färska livstecken rörs inte.
  await check('studio jobs: a running job of a dead process with the same key ends at once with the restart as its error', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const old = createStudioJobQueue({ pool, scope, workerId: 'srv-fixturtjanst:41:aaaaaa' }), other = createStudioJobQueue({ pool, scope, workerId: 'srv-annan:7:bbbbbb' });
    // Explicit created_at: two seeds within the same clock tick would otherwise be claimed in id order (CI 2026-11-07).
    const paid = await seed(pool, scope, { maxAttempts: 1, leaseSeconds: 900, createdAt: '2026-11-07T10:00:00Z' }), retryable = await seed(pool, scope, { maxAttempts: 2, leaseSeconds: 900, createdAt: '2026-11-07T10:01:00Z' });
    const elsewhere = await seed(pool, scope, { maxAttempts: 1, leaseSeconds: 900, createdAt: '2026-11-07T10:02:00Z' });
    assert.equal((await old.claim(['echo'])).id, paid); assert.equal((await old.claim(['echo'])).id, retryable); assert.equal((await other.claim(['echo'])).id, elsewhere);
    for (const id of [paid, retryable, elsewhere]) await age(pool, scope, id, ORPHAN_SECONDS + 1);
    const restarted = createStudioJobQueue({ pool, scope, workerId: 'srv-fixturtjanst:42:cccccc' });
    const cleaned = await restarted.maintain();
    assert.deepEqual(cleaned.stale, [], 'the lease has not run out');
    assert.deepEqual(cleaned.orphaned.sort((a, b) => a.id.localeCompare(b.id)), [{ id: paid, status: 'failed' }, { id: retryable, status: 'queued' }].sort((a, b) => a.id.localeCompare(b.id)));
    assert.deepEqual(await row(pool, scope, paid), { status: 'failed', attempts: 1, worker_id: 'srv-fixturtjanst:41:aaaaaa', last_error: ORPHAN_ERROR, finished: true, delayed: false });
    assert.deepEqual(await row(pool, scope, retryable), { status: 'queued', attempts: 1, worker_id: 'srv-fixturtjanst:41:aaaaaa', last_error: ORPHAN_ERROR, finished: false, delayed: true });
    assert.equal((await row(pool, scope, elsewhere)).status, 'running', 'another service\'s job waits for its lease');
    // A live process with the same key (a deploy overlap; fresh heartbeat) keeps its job.
    const live = await seed(pool, scope, { maxAttempts: 1, leaseSeconds: 900 });
    const sibling = createStudioJobQueue({ pool, scope, workerId: 'srv-fixturtjanst:43:dddddd' });
    const own = await sibling.claim(['echo']); assert.equal(own.id, live);
    await age(pool, scope, live, ORPHAN_SECONDS - 30);
    assert.deepEqual((await restarted.maintain()).orphaned, []);
    assert.deepEqual(await sibling.heartbeat(own), { lost: false, cancelRequested: false });
  });

  await check('studio jobs: a cancel request stops a queued job before it starts and is reported to the running worker', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const a = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-a' });
    const queued = await seed(pool, scope);
    const cancel = id => pool.query(`INSERT INTO croupier_studio.studio_job_cancellations (environment_id,workspace_id,job_id,requested_by) VALUES ($1,$2,$3::uuid,'qa')`,
      [scope.environment, scope.workspaceId, id]);
    await cancel(queued);
    assert.equal(await a.claim(['echo']), null, 'a cancelled job is never claimed');
    assert.deepEqual((await a.maintain()).cancelled, [queued]);
    assert.equal((await row(pool, scope, queued)).status, 'cancelled');
    const running = await seed(pool, scope);
    const job = await a.claim(['echo']);
    await cancel(running);
    assert.deepEqual(await a.heartbeat(job), { lost: false, cancelRequested: true });
    assert.equal(await a.finish(job, { status: 'cancelled', code: 'studio_job_cancelled' }), 'cancelled');
    // A stale running job with a cancel request ends cancelled, not queued again.
    const stale = await seed(pool, scope);
    const abandoned = await a.claim(['echo']);
    assert.equal(abandoned.id, stale);
    await cancel(stale); await age(pool, scope, stale, 31);
    assert.deepEqual((await a.maintain()).stale, [{ id: stale, status: 'cancelled' }]);
  });

  await check('studio jobs: a job claimed while the worker stops is handed back with its attempt uncounted', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const a = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-a' }), b = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-b' });
    const id = await seed(pool, scope, { maxAttempts: 1 });
    const job = await a.claim(['echo']);
    assert.equal(await b.release(job), false, 'only the claiming worker can hand it back');
    assert.equal(await a.release(job), true);
    assert.deepEqual(await row(pool, scope, id), { status: 'queued', attempts: 0, worker_id: 'qa-worker-a', last_error: null, finished: false, delayed: false });
    assert.equal(await a.release(job), false, 'a second release finds nothing running');
    const again = await b.claim(['echo']);
    assert.deepEqual([again.id, again.attempt], [id, 1], 'the next worker gets the single attempt');
  });

  await check('studio jobs: a queue on a caller-owned connected client runs inside the caller\'s transaction', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const id = await seed(pool, scope);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const a = createStudioJobQueue({ client, scope, workerId: 'qa-worker-a' });
      assert.equal((await a.claim(['echo'])).id, id);
      await client.query('ROLLBACK');
    } finally { client.release(); }
    assert.equal((await row(pool, scope, id)).status, 'queued', 'the caller\'s rollback undid the claim');
  });

  await check('studio jobs: a chain job waits for the job in efter, runs after it succeeded and is cancelled link by link when it did not', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const a = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-a' });
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    // All three are queued at once (as Studio does), oldest last, so only the chain decides the order.
    const plan = await seed(pool, scope, { kind: 'snabb', maxAttempts: 1, id: ids[0], createdAt: '2026-11-06T10:02:00Z', payload: { kedja: ids[0], nr: 1, efter: null, steg: 'plan' } });
    const second = await seed(pool, scope, { kind: 'snabb', maxAttempts: 1, id: ids[1], createdAt: '2026-11-06T10:00:00Z', payload: { kedja: ids[0], nr: 2, efter: ids[0], steg: 'portratt' } });
    const third = await seed(pool, scope, { kind: 'snabb', maxAttempts: 1, id: ids[2], createdAt: '2026-11-06T10:01:00Z', payload: { kedja: ids[0], nr: 3, efter: ids[1], steg: 'dealer' } });
    const first = await a.claim(['snabb']);
    assert.equal(first.id, plan, 'the later steps wait although they are older');
    assert.equal(await a.claim(['snabb']), null, 'nothing else runs while the plan runs');
    assert.equal(await a.finish(first, { status: 'succeeded' }), 'succeeded');
    const next = await a.claim(['snabb']);
    assert.equal(next.id, second);
    assert.equal(await a.finish(next, { status: 'failed', code: 'snabb_steg_ej_klart' }), 'failed');
    assert.equal(await a.claim(['snabb']), null, 'the step after a failed one never starts');
    assert.deepEqual((await a.maintain()).cancelled, [third]);
    assert.deepEqual(await row(pool, scope, third), { status: 'cancelled', attempts: 0, worker_id: null, last_error: 'studio_job_chain_stopped: föregående steg lyckades inte', finished: true, delayed: false });
    // A chain of queued steps behind a cancelled one is cancelled in one maintenance pass.
    const head = await seed(pool, scope, { kind: 'snabb', maxAttempts: 1, payload: { kedja: ids[0], nr: 4, efter: second, steg: 'dealer' } });
    const tail = await seed(pool, scope, { kind: 'snabb', maxAttempts: 1, payload: { kedja: ids[0], nr: 5, efter: head, steg: 'klippkarta' } });
    assert.deepEqual((await a.maintain()).cancelled.sort(), [head, tail].sort());
    // A step whose efter names no job (or is malformed) is cancelled instead of waiting for ever, and never breaks the claim.
    const dangling = await seed(pool, scope, { kind: 'snabb', maxAttempts: 1, payload: { kedja: ids[0], nr: 6, efter: randomUUID(), steg: 'dealer' } });
    const malformed = await seed(pool, scope, { kind: 'snabb', maxAttempts: 1, payload: { kedja: ids[0], nr: 7, efter: 'not-a-job', steg: 'dealer' } });
    assert.equal(await a.claim(['snabb']), null);
    assert.deepEqual((await a.maintain()).cancelled.sort(), [dangling, malformed].sort());
    // An echo job (no efter) is not affected.
    const free = await seed(pool, scope);
    assert.equal((await a.claim(['echo', 'snabb'])).id, free);
  });

  if (concurrent) await check('studio jobs: FOR UPDATE SKIP LOCKED gives two concurrent workers two different jobs without waiting', async () => {
    const scope = { environment: `qa_jobs_${suffix()}`, workspaceId: 'integration' };
    const first = await seed(pool, scope, { createdAt: '2026-11-05T10:00:00Z' }), second = await seed(pool, scope, { createdAt: '2026-11-05T10:01:00Z' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // A's claim holds the row lock of the oldest job until COMMIT.
      const a = createStudioJobQueue({ client, scope, workerId: 'qa-worker-a' });
      assert.equal((await a.claim(['echo'])).id, first);
      const b = createStudioJobQueue({ pool, scope, workerId: 'qa-worker-b' });
      const started = Date.now(), claimed = await b.claim(['echo']);
      assert.equal(claimed.id, second, 'B skips the locked row instead of waiting for it');
      assert.ok(Date.now() - started < 5000, 'B did not wait for A');
      assert.equal(await b.claim(['echo']), null, 'the locked row is skipped, not handed out twice');
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
    finally { client.release(); }
    assert.equal((await row(pool, scope, first)).worker_id, 'qa-worker-a');
    assert.equal((await row(pool, scope, second)).worker_id, 'qa-worker-b');
  });
  return { checks };
}
