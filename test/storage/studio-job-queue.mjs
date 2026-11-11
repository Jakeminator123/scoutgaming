// Studio-jobbens kö och roller på PGlite (PostgreSQL 18) i databasen scoutgaming_main, byggd i
// rollguidens ordning (docs/operations/DATABASE-ROLES.md): 01-roles.sql som neondb_owner, överlämning,
// schemat som migratorn, rollfilerna, sedan workerns två filer (ops/neon-studio/roles/02-worker-role.sql
// och 03-worker-grants.sql). Proven visar workerns exakta rättigheter, att approllen bara köar och läser,
// att Studios lager och workerns kö fungerar som sina roller, och köns semantik
// (test/fixtures/studio-job-queue-sql-checks.mjs). Samtidighet mellan två anslutningar (SKIP LOCKED)
// visas av samma fixtur i tools/studio-isolated-qa.mjs på CI:s PostgreSQL; PGlite har en session.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPgliteRoleDatabase } from '../fixtures/pglite-roles.mjs';
import { GAME_MIGRATIONS } from '../fixtures/pglite-pool.mjs';
import { runStudioJobQueueSqlChecks } from '../fixtures/studio-job-queue-sql-checks.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../ops/neon-studio/migrations.mjs';
import { createStudioRepository } from '../../packages/studio-registry/server/document-repository.mjs';
import { validateStudioJobRequest } from '../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { snabbChainView, snabbContinuation, snabbPlanPayload } from '../../packages/studio-registry/server/snabb-chain.mjs';
import { createStudioJobStore } from '../../apps/admin/lib/studio-jobs-store.mjs';
import { createStudioJobQueue } from '../../services/studio-worker/lib/queue.mjs';
import { WORKER_ROLES, assertWorkerRole } from '../../services/studio-worker/lib/config.mjs';

const root = new URL('../../', import.meta.url);
const source = path => readFile(new URL(path, root), 'utf8').then(text => text.replace(/\r\n/g, '\n'));
const FILES = Object.freeze({ roles: 'ops/neon-game/roles/01-roles.sql', game: 'ops/neon-game/roles/03-grants.sql', studio: 'ops/neon-studio/roles/01-grants.sql',
  workerRole: 'ops/neon-studio/roles/02-worker-role.sql', workerGrants: 'ops/neon-studio/roles/03-worker-grants.sql' });
const NAMES = Object.freeze({ database: 'scoutgaming_main', migrator: 'scoutgaming_main_migrator', app: 'scoutgaming_main_app', worker: 'scoutgaming_main_worker' });
const DENIED = '42501';
const sha256 = text => createHash('sha256').update(text).digest('hex');
const errorCode = async promise => { try { await promise; return null; } catch (error) { return error.code ?? error.message; } };
const PRIVILEGES = Object.freeze(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']);

let shared;
async function database() {
  shared ??= (async () => {
    const cluster = await createPgliteRoleDatabase({ database: NAMES.database, owner: 'neondb_owner',
      bootstrap: ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE CREATEDB', 'GRANT pg_read_all_data TO neondb_owner'] });
    const neondb = cluster.as('neondb_owner'), migrator = cluster.as(NAMES.migrator), superuser = cluster.as(null);
    await neondb.query(await source(FILES.roles));
    await neondb.query(`GRANT ${NAMES.migrator} TO neondb_owner WITH INHERIT FALSE, SET TRUE`);
    await neondb.query(`ALTER DATABASE ${NAMES.database} OWNER TO ${NAMES.migrator}`);
    await neondb.query(`REVOKE ${NAMES.migrator} FROM neondb_owner`);
    const product = await source('ops/neon-game/product-schema.sql');
    await migrator.query(product);
    await migrator.query('INSERT INTO croupier_game.storage_migrations(version,checksum,source_hashes,applied_at) VALUES ($1,$2,$3,$4)',
      ['product-v1', sha256(product), '{}', new Date(0).toISOString()]);
    for (const file of GAME_MIGRATIONS) await migrator.query(await source(`ops/neon-game/${file}`));
    // 025 waits: the worker files run first and name the missing tables, as before Jakob's "ja 025".
    const plan = await planStudioMigrations({ pool: migrator });
    await applyStudioMigrations({ pool: migrator, expectedTarget: plan.target, confirm: true, deferOptional: ['025'] });
    await migrator.query(await source(FILES.game));
    await migrator.query(await source(FILES.studio));
    cluster.notices.length = 0;
    await neondb.query(await source(FILES.workerRole));
    await migrator.query(await source(FILES.workerGrants));
    const early = [...cluster.notices];
    const later = await planStudioMigrations({ pool: migrator });
    const applied = await applyStudioMigrations({ pool: migrator, expectedTarget: later.target, confirm: true });
    // Default privileges give the app role full DML on the new tables until Studio's file runs again.
    const defaults = await privileges(superuser, NAMES.app);
    cluster.notices.length = 0;
    await migrator.query(await source(FILES.studio));
    await migrator.query(await source(FILES.workerGrants));
    return { cluster, neondb, migrator, superuser, app: cluster.as(NAMES.app), worker: cluster.as(NAMES.worker), early, applied, defaults, notices: [...cluster.notices] };
  })();
  return shared;
}
after(async () => { if (shared) await (await shared).cluster.end(); });

async function privileges(superuser, role) {
  const { rows } = await superuser.query(`SELECT n.nspname || '.' || c.relname AS name, ${PRIVILEGES.map(p => `has_table_privilege($1, c.oid, '${p}') AS "${p}"`).join(', ')}
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'croupier_auth', 'croupier_game', 'croupier_studio') AND c.relkind IN ('r', 'p', 'v', 'S') ORDER BY 1`, [role]);
  return Object.fromEntries(rows.map(row => [row.name, PRIVILEGES.filter(p => row[p])]).filter(([, granted]) => granted.length));
}

test('the worker files create the role, wait for 025 and then grant exactly SELECT, UPDATE on studio_jobs and SELECT on the cancellations', async () => {
  const env = await database();
  assert.ok(env.early.includes(`worker_created: ${NAMES.worker}`) && env.early.includes(`worker_ready: ${NAMES.worker}`), env.early.join('\n'));
  assert.ok(env.early.some(notice => /^worker_absent_tables .*studio_job_cancellations, studio_jobs$/.test(notice)), env.early.join('\n'));
  assert.deepEqual(env.applied.appliedNow, ['025']);
  assert.deepEqual(env.defaults['croupier_studio.studio_jobs'], ['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
  assert.ok(env.notices.includes(`worker_granted som ${NAMES.migrator}: ${NAMES.worker}`), env.notices.join('\n'));
  assert.deepEqual(await privileges(env.superuser, NAMES.worker), {
    'croupier_studio.studio_job_cancellations': ['SELECT'], 'croupier_studio.studio_jobs': ['SELECT', 'UPDATE'] });
  const app = await privileges(env.superuser, NAMES.app);
  assert.deepEqual([app['croupier_studio.studio_jobs'], app['croupier_studio.studio_job_cancellations']], [['SELECT', 'INSERT'], ['SELECT', 'INSERT']]);
  const schema = async (nspname, privilege) => (await env.superuser.query('SELECT has_schema_privilege($1, $2, $3) AS ok', [NAMES.worker, nspname, privilege])).rows[0].ok;
  assert.deepEqual([await schema('croupier_studio', 'USAGE'), await schema('croupier_studio', 'CREATE'), await schema('croupier_game', 'USAGE'),
    await schema('croupier_auth', 'USAGE'), await schema('public', 'CREATE')], [true, false, false, false, false]);
  const access = (await env.superuser.query(`SELECT has_database_privilege($1, current_database(), 'CONNECT') AS connect,
    has_database_privilege($1, current_database(), 'CREATE') AS create`, [NAMES.worker])).rows[0];
  assert.deepEqual(access, { connect: true, create: false });
  const role = (await env.superuser.query(`SELECT rolcanlogin, rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls AS elevated,
    EXISTS (SELECT FROM pg_auth_members a WHERE a.member = r.oid) AS member FROM pg_roles r WHERE rolname = $1`, [NAMES.worker])).rows[0];
  assert.deepEqual(role, { rolcanlogin: true, elevated: false, member: false });
  // A second run of both files changes nothing.
  const before = await privileges(env.superuser, NAMES.worker);
  await env.neondb.query(await source(FILES.workerRole)); await env.migrator.query(await source(FILES.workerGrants));
  assert.deepEqual(await privileges(env.superuser, NAMES.worker), before);
});

test('PostgreSQL denies the worker everything outside its matrix and the app role every status change', async () => {
  const env = await database();
  for (const sql of ["INSERT INTO croupier_studio.studio_jobs SELECT * FROM croupier_studio.studio_jobs WHERE false",
    'DELETE FROM croupier_studio.studio_jobs WHERE false', 'TRUNCATE croupier_studio.studio_jobs',
    "INSERT INTO croupier_studio.studio_job_cancellations SELECT * FROM croupier_studio.studio_job_cancellations WHERE false",
    'SELECT 1 FROM croupier_studio.documents LIMIT 0', 'SELECT 1 FROM croupier_studio.media_records LIMIT 0',
    'SELECT 1 FROM croupier_auth.users LIMIT 0', 'SELECT 1 FROM croupier_game.players LIMIT 0', 'SELECT 1 FROM croupier_studio.storage_migrations LIMIT 0',
    'CREATE TABLE croupier_studio.worker_probe (id int)', 'CREATE TABLE public.worker_probe (id int)']) {
    assert.equal(await errorCode(env.worker.query(sql)), DENIED, `worker: ${sql}`);
  }
  for (const sql of ["UPDATE croupier_studio.studio_jobs SET status=status WHERE false", 'DELETE FROM croupier_studio.studio_jobs WHERE false',
    'SELECT 1 FROM croupier_studio.studio_jobs WHERE false FOR UPDATE', 'DELETE FROM croupier_studio.studio_job_cancellations WHERE false']) {
    assert.equal(await errorCode(env.app.query(sql)), DENIED, `app: ${sql}`);
  }
  // The worker starts only as its own role.
  assert.deepEqual(await assertWorkerRole(env.worker), { database: NAMES.database, role: NAMES.worker });
  for (const pool of [env.app, env.migrator]) assert.equal(await errorCode(assertWorkerRole(pool)), 'studio_worker_role_refused');
  assert.equal(WORKER_ROLES.scoutgaming_main, NAMES.worker);
});

test('Studio enqueues and cancels as the app role; the worker claims, heartbeats and finishes as its role', async () => {
  const env = await database(), scope = { environment: 'qa_jobs_roles', workspaceId: 'integration' };
  const store = createStudioJobStore({ repository: createStudioRepository({ pool: env.app, scope }), scope });
  assert.equal(await store.ready(), true);
  const queued = await store.enqueue(validateStudioJobRequest({ kind: 'echo', payload: { message: 'hej', steps: 2 } }), { actor: 'admin-qa' });
  assert.equal(queued.status, 'queued'); assert.equal(queued.attempts, 0); assert.equal(queued.maxAttempts, 3); assert.equal(queued.createdBy, 'admin-qa');
  assert.deepEqual(queued.payload, { delayMs: 0, message: 'hej', steps: 2 });
  assert.equal(Object.hasOwn(queued, 'journalUrl'), false, 'the private journal URL never leaves the server');
  const queue = createStudioJobQueue({ pool: env.worker, scope, workerId: 'qa-role-worker' });
  assert.equal(await queue.ready(), true);
  assert.deepEqual(await queue.maintain(), { cancelled: [], stale: [], orphaned: [] });
  const job = await queue.claim(['echo']);
  assert.equal(job.id, queued.id); assert.equal(job.attempt, 1);
  assert.equal(await queue.setJournalUrl(job, `https://abc123.private.blob.vercel-storage.com/croupier/jobs/${job.id}/journal.json`), true);
  assert.equal(await errorCode(queue.setJournalUrl(job, 'https://example.invalid/journal.json')), '23514', 'the CHECK refuses another address');
  assert.deepEqual(await queue.heartbeat(job, { steps: [{ id: 'steg-1', label: 'Steg 1 av 2', status: 'done' }] }), { lost: false, cancelRequested: false });
  const running = await store.get(job.id);
  assert.equal(running.status, 'running'); assert.equal(running.hasJournal, true); assert.deepEqual(running.progress.steps.map(step => step.status), ['done']);
  const cancelled = await store.requestCancel(job.id, { actor: 'admin-qa' });
  assert.ok(cancelled.cancelRequestedAt); assert.equal(cancelled.status, 'running');
  assert.equal((await store.requestCancel(job.id, { actor: 'admin-qa' })).cancelRequestedAt, cancelled.cancelRequestedAt, 'a second request is the same request');
  assert.deepEqual(await queue.heartbeat(job), { lost: false, cancelRequested: true });
  // The final steps are written with the finish itself, not left at the last heartbeat's running step.
  assert.equal(await queue.finish(job, { status: 'cancelled', code: 'studio_job_cancelled' },
    { steps: [{ id: 'steg-1', label: 'Steg 1 av 2', status: 'done' }, { id: 'steg-2', label: 'Steg 2 av 2', status: 'failed' }] }), 'cancelled');
  assert.deepEqual((await store.get(job.id)).progress.steps.map(step => step.status), ['done', 'failed']);
  await assert.rejects(store.requestCancel(job.id, { actor: 'admin-qa' }), error => error.code === 'studio_job_finished' && error.statusCode === 409);
  assert.equal(await store.get('00000000-0000-4000-8000-000000000000'), null);
  assert.deepEqual((await store.list()).map(row => [row.id, row.status]), [[job.id, 'cancelled']]);
});

test('Studio queues a snabb chain in one transaction as the app role, lists it, and the worker runs it in order', async () => {
  const env = await database(), scope = { environment: 'qa_jobs_chain', workspaceId: 'integration' };
  const store = createStudioJobStore({ repository: createStudioRepository({ pool: env.app, scope }), scope });
  const kedja = '6f1c2b3a-4d5e-4f60-8a71-000000000501';
  const plan = { id: kedja, request: validateStudioJobRequest({ kind: 'snabb', payload: snabbPlanPayload({ kedja, namn: 'anna', etikett: 'Anna', prov: true, beskrivning: 'kvinna' }) }) };
  assert.deepEqual((await store.enqueueMany([plan], { actor: 'admin-qa' })).map(row => [row.id, row.status, row.maxAttempts]), [[kedja, 'queued', 1]]);
  await assert.rejects(store.enqueueMany([plan], { actor: 'admin-qa' }), error => error.code === 'studio_conflict' && error.statusCode === 409);
  // The dealer id is reserved in the insert transaction: another chain with the same name is refused and nothing is written.
  const other = { id: '6f1c2b3a-4d5e-4f60-8a71-000000000502', request: validateStudioJobRequest({ kind: 'snabb', payload: snabbPlanPayload({ kedja: '6f1c2b3a-4d5e-4f60-8a71-000000000502', namn: 'anna', etikett: 'Anna', prov: true, beskrivning: 'kvinna' }) }) };
  await assert.rejects(store.enqueueMany([other], { actor: 'admin-qa', uniqueName: { namn: 'anna', kinds: ['snabb', 'snabblage'] } }), error => error.code === 'studio_job_name_taken' && error.statusCode === 409);
  assert.equal(await store.get(other.id), null);
  const queue = createStudioJobQueue({ pool: env.worker, scope, workerId: 'qa-chain-worker' });
  const first = await queue.claim(['snabb']);
  assert.equal(first.id, kedja);
  assert.equal(await queue.finish(first, { status: 'succeeded' }), 'succeeded');
  const rest = snabbContinuation(await store.listChain('snabb', kedja), kedja, { tak: 0 });
  await store.enqueueMany(rest.map(({ id, payload }) => ({ id, request: validateStudioJobRequest({ kind: 'snabb', payload }) })), { actor: 'admin-qa' });
  // A conflict on any row writes none: the same continuation again changes nothing.
  await assert.rejects(store.enqueueMany(rest.map(({ id, payload }) => ({ id, request: validateStudioJobRequest({ kind: 'snabb', payload }) })), { actor: 'admin-qa' }), error => error.code === 'studio_conflict');
  const listed = await store.listChain('snabb', kedja);
  assert.deepEqual(listed.map(row => row.payload.steg).sort(), ['dealer', 'import', 'klippkarta', 'plan', 'portratt']);
  assert.deepEqual(await store.listChainIds('snabb'), [kedja]);
  // Provkedjan reserverar inget; en riktig kedja reserverar sitt dealer-id från Skapa dealern tills importen lyckats.
  assert.deepEqual(await store.snabbReservations(['anna']), new Map());

  assert.deepEqual(await store.recentNames('snabb'), ['anna']);
  for (const steg of ['portratt', 'dealer', 'klippkarta', 'import']) {
    const job = await queue.claim(['snabb']);
    assert.equal(job.payload.steg, steg);
    assert.equal(await queue.claim(['snabb']), null, `nothing passes ${steg} while it runs`);
    await queue.finish(job, { status: 'succeeded' });
  }
  assert.equal(snabbChainView(await store.listChain('snabb', kedja), kedja).lage, 'klar');
  // Den riktiga kedjan: bara planen reserverar inget; Skapa dealern köar resten, och id:t är reserverat tills importen lyckats.
  const real = '6f1c2b3a-4d5e-4f60-8a71-000000000503';
  const realPlan = { id: real, request: validateStudioJobRequest({ kind: 'snabb', payload: snabbPlanPayload({ kedja: real, namn: 'bea', etikett: 'Bea', prov: false, beskrivning: 'kvinna' }) }) };
  await store.enqueueMany([realPlan], { actor: 'admin-qa' });
  assert.deepEqual(await store.snabbReservations(['bea']), new Map(), 'only the plan: nothing paid is queued, nothing is reserved');
  const planJob = await queue.claim(['snabb']);
  assert.equal(planJob.id, real);
  await queue.finish(planJob, { status: 'succeeded' });
  const realSteps = snabbContinuation(await store.listChain('snabb', real), real, { tak: 1883 });
  await store.enqueueMany(realSteps.map(({ id, payload }) => ({ id, request: validateStudioJobRequest({ kind: 'snabb', payload }) })), { actor: 'admin-qa' });
  assert.deepEqual(await store.snabbReservations(['bea', 'anna']), new Map([['bea', real]]));
  for (const steg of ['portratt', 'dealer', 'klippkarta', 'import']) { const job = await queue.claim(['snabb']); assert.equal(job.payload.steg, steg); await queue.finish(job, { status: 'succeeded' }); }
  assert.deepEqual(await store.snabbReservations(['bea']), new Map(), 'released once the import succeeded');

  // Vägen ut ur reservationen: en avbruten kedja släpper id:t direkt, en misslyckad kedja håller det i 24 timmar (så att
  // Försök igen behåller id:t) och släpper det sedan, och en pågående kedja håller det.
  const chain = async (kedja, namn) => {
    await store.enqueueMany([{ id: kedja, request: validateStudioJobRequest({ kind: 'snabb', payload: snabbPlanPayload({ kedja, namn, etikett: namn, prov: false, beskrivning: 'kvinna' }) }) }], { actor: 'admin-qa' });
    const plan = await queue.claim(['snabb']); assert.equal(plan.id, kedja); await queue.finish(plan, { status: 'succeeded' });
    const rest = snabbContinuation(await store.listChain('snabb', kedja), kedja, { tak: 1883 });
    await store.enqueueMany(rest.map(({ id, payload }) => ({ id, request: validateStudioJobRequest({ kind: 'snabb', payload }) })), { actor: 'admin-qa' });
    return rest;
  };
  const cancelled = '6f1c2b3a-4d5e-4f60-8a71-000000000504', failed = '6f1c2b3a-4d5e-4f60-8a71-000000000505';
  await chain(cancelled, 'cecilia');
  assert.deepEqual(await store.snabbReservations(['cecilia']), new Map([['cecilia', cancelled]]), 'a running chain holds its id');
  for (const job of (await store.listChain('snabb', cancelled)).filter(row => row.status === 'queued')) await store.requestCancel(job.id, { actor: 'admin-qa' });
  await queue.maintain();
  assert.deepEqual(await store.snabbReservations(['cecilia']), new Map(), 'a cancelled chain releases its id at once');
  await chain(failed, 'disa');
  const portrait = await queue.claim(['snabb']); assert.equal(portrait.payload.steg, 'portratt');
  await queue.finish(portrait, { status: 'failed', code: 'snabb_steg_ej_klart' });
  await queue.maintain();
  assert.ok((await store.listChain('snabb', failed)).every(row => ['succeeded', 'failed', 'cancelled'].includes(row.status)), 'the failed chain has stopped');
  assert.deepEqual(await store.snabbReservations(['disa']), new Map([['disa', failed]]), 'a failed chain keeps its id within the time limit (Försök igen)');
  await env.migrator.query(`UPDATE croupier_studio.studio_jobs SET finished_at = now() - interval '25 hours', created_at = now() - interval '26 hours'
    WHERE environment_id=$1 AND workspace_id=$2 AND payload->>'kedja' = $3`, [scope.environment, scope.workspaceId, failed]);
  assert.deepEqual(await store.snabbReservations(['disa']), new Map(), 'and releases it after the time limit');
  // The worker reads the chain's jobs as its own role (the cost cap reads their journals).
  assert.deepEqual((await queue.chainJobs('snabb', kedja)).map(row => [row.steg, row.status]).sort(), [['dealer', 'succeeded'], ['import', 'succeeded'], ['klippkarta', 'succeeded'], ['plan', 'succeeded'], ['portratt', 'succeeded']]);
});

test('Studio queues one talbank job per dealer at a time and lists the dealer jobs, newest first', async () => {
  const env = await database(), scope = { environment: 'qa_jobs_talbank', workspaceId: 'integration' };
  const store = createStudioJobStore({ repository: createStudioRepository({ pool: env.app, scope }), scope });
  const request = dealerId => validateStudioJobRequest({ kind: 'talbank', payload: { dealerId, clips: ['00000000-0000-4000-8000-000000000001'],
    rest: { videoId: '00000000-0000-4000-8000-000000000001', frame: 0 }, endpointId: null } });
  const first = await store.enqueueExclusive(request('anna'), { actor: 'admin-qa', dealerId: 'anna' });
  assert.deepEqual([first.kind, first.status, first.maxAttempts], ['talbank', 'queued', 1]);
  await assert.rejects(store.enqueueExclusive(request('anna'), { actor: 'admin-qa', dealerId: 'anna' }), error => error.code === 'studio_job_busy' && error.statusCode === 409);
  await assert.rejects(store.enqueueExclusive(request('anna'), { actor: 'admin-qa', dealerId: 'vera' }), error => error.code === 'studio_invalid_request');
  const other = await store.enqueueExclusive(request('vera'), { actor: 'admin-qa', dealerId: 'vera' });
  assert.deepEqual((await store.listForDealer('talbank', 'anna')).map(row => row.id), [first.id]);
  assert.deepEqual((await store.listForDealer('talbank', 'vera')).map(row => row.id), [other.id]);
  const queue = createStudioJobQueue({ pool: env.worker, scope, workerId: 'qa-talbank-worker' });
  const job = await queue.claim(['talbank']);
  assert.equal(await queue.finish(job, { status: 'failed', code: 'talbank_prep_misslyckades' }), 'failed');
  const again = await store.enqueueExclusive(request(job.payload.dealerId), { actor: 'admin-qa', dealerId: job.payload.dealerId });
  assert.deepEqual((await store.listForDealer('talbank', job.payload.dealerId)).map(row => row.id), [again.id, job.id]);
});

test('Studio queues a dealer\'s talbank and lines together, one speech build per dealer; the lines wait for the talbank and are cancelled when it fails', async () => {
  const env = await database(), scope = { environment: 'qa_jobs_tal', workspaceId: 'integration' };
  const store = createStudioJobStore({ repository: createStudioRepository({ pool: env.app, scope }), scope });
  const queue = createStudioJobQueue({ pool: env.worker, scope, workerId: 'qa-tal-worker' });
  const busyKinds = ['talbank', 'repliker'];
  const talbank = dealerId => validateStudioJobRequest({ kind: 'talbank', payload: { dealerId, clips: ['00000000-0000-4000-8000-000000000001'],
    rest: { videoId: '00000000-0000-4000-8000-000000000001', frame: 0 }, endpointId: null } });
  const lines = (dealerId, efter = null) => validateStudioJobRequest({ kind: 'repliker', payload: { dealerId, sprak: 'sv', endpointId: null, efter } });
  const pair = (dealerId, n) => { const bank = `00000000-0000-4000-8000-0000000000${n}1`, take = `00000000-0000-4000-8000-0000000000${n}2`;
    return [{ id: bank, request: talbank(dealerId) }, { id: take, request: lines(dealerId, bank) }]; };
  const both = await store.enqueueDealerJobs(pair('anna', 1), { actor: 'admin-qa', dealerId: 'anna', busyKinds });
  assert.deepEqual(both.map(job => [job.kind, job.status, job.maxAttempts, job.createdBy]), [['talbank', 'queued', 1, 'admin-qa'], ['repliker', 'queued', 1, 'admin-qa']]);
  assert.equal(both[1].payload.efter, both[0].id);
  // One speech build per dealer: neither kind can be queued again, by either route, and nothing of a refused pair is written.
  const busy = error => error.code === 'studio_job_busy' && error.statusCode === 409;
  await assert.rejects(store.enqueueDealerJobs(pair('anna', 2), { actor: 'admin-qa', dealerId: 'anna', busyKinds }), busy);
  await assert.rejects(store.enqueueDealerJobs([{ id: '00000000-0000-4000-8000-000000000032', request: lines('anna') }], { actor: 'admin-qa', dealerId: 'anna', busyKinds }), busy);
  await assert.rejects(store.enqueueExclusive(talbank('anna'), { actor: 'admin-qa', dealerId: 'anna', busyKinds }), busy);
  assert.equal(await store.get('00000000-0000-4000-8000-000000000021'), null);
  // Another dealer is free; a job for another dealer in the same call, or a kind outside busyKinds, is refused.
  await assert.rejects(store.enqueueDealerJobs([{ id: '00000000-0000-4000-8000-000000000041', request: lines('vera') }], { actor: 'admin-qa', dealerId: 'anna', busyKinds }), error => error.code === 'studio_invalid_request');
  await assert.rejects(store.enqueueDealerJobs([{ id: '00000000-0000-4000-8000-000000000042', request: lines('vera') }], { actor: 'admin-qa', dealerId: 'vera', busyKinds: ['talbank'] }), error => error.code === 'studio_invalid_request');
  const vera = await store.enqueueDealerJobs([{ id: '00000000-0000-4000-8000-000000000043', request: lines('vera') }], { actor: 'admin-qa', dealerId: 'vera', busyKinds });
  // The queue's own order: the talbank first, the waiting lines never before it has succeeded; lines without efter run at once.
  const first = await queue.claim(['talbank', 'repliker']);
  assert.equal(first.id, both[0].id);
  const free = await queue.claim(['talbank', 'repliker']);
  assert.equal(free.id, vera[0].id, 'the lines that wait for a running talbank are not claimed');
  assert.equal(await queue.claim(['talbank', 'repliker']), null);
  assert.equal(await queue.finish(free, { status: 'succeeded' }), 'succeeded');
  assert.equal(await queue.finish(first, { status: 'failed', code: 'talbank_prep_misslyckades' }), 'failed');
  assert.deepEqual((await queue.maintain()).cancelled, [both[1].id], 'a failed talbank cancels the lines at no cost');
  assert.match((await store.get(both[1].id)).lastError, /^studio_job_chain_stopped/);
  // A new pair: once the talbank has succeeded the lines are claimed.
  const again = await store.enqueueDealerJobs(pair('anna', 5), { actor: 'admin-qa', dealerId: 'anna', busyKinds });
  const bank = await queue.claim(['talbank', 'repliker']);
  assert.equal(bank.id, again[0].id);
  assert.equal(await queue.finish(bank, { status: 'succeeded' }), 'succeeded');
  const take = await queue.claim(['talbank', 'repliker']);
  assert.deepEqual([take.id, take.kind, take.payload.efter], [again[1].id, 'repliker', again[0].id]);
  assert.equal(await queue.finish(take, { status: 'succeeded' }), 'succeeded');
});

test('Studio queues one GPU place job in the whole environment, and none while the dealer\'s speech is being built', async () => {
  const env = await database(), scope = { environment: 'qa_jobs_talplats', workspaceId: 'integration' };
  const store = createStudioJobStore({ repository: createStudioRepository({ pool: env.app, scope }), scope });
  const queue = createStudioJobQueue({ pool: env.worker, scope, workerId: 'qa-talplats-worker' });
  const busyKinds = ['repliker', 'talbank', 'talplats'], exclusiveKinds = ['talplats'];
  const place = dealerId => validateStudioJobRequest({ kind: 'talplats', payload: { dealerId, endpointId: null, referens: 'referensmaud01', motor: 'https://engine.example.invalid' } });
  const talbank = dealerId => validateStudioJobRequest({ kind: 'talbank', payload: { dealerId, clips: ['00000000-0000-4000-8000-000000000001'],
    rest: { videoId: '00000000-0000-4000-8000-000000000001', frame: 0 }, endpointId: null } });
  const entry = (n, request) => [{ id: `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`, request }];
  const [anna] = await store.enqueueDealerJobs(entry(1, place('anna')), { actor: 'admin-qa', dealerId: 'anna', busyKinds, exclusiveKinds });
  assert.deepEqual([anna.kind, anna.status, anna.maxAttempts], ['talplats', 'queued', 1]);
  assert.deepEqual(await store.activeDealers(['talplats']), ['anna']);
  // Another dealer's place waits for this one; the same dealer is busy (also for its talbank, which the place job blocks).
  await assert.rejects(store.enqueueDealerJobs(entry(2, place('vera')), { actor: 'admin-qa', dealerId: 'vera', busyKinds, exclusiveKinds }),
    error => error.code === 'studio_job_busy_environment' && error.statusCode === 409);
  await assert.rejects(store.enqueueDealerJobs(entry(3, place('anna')), { actor: 'admin-qa', dealerId: 'anna', busyKinds, exclusiveKinds }), error => error.code === 'studio_job_busy');
  await assert.rejects(store.enqueueExclusive(talbank('anna'), { actor: 'admin-qa', dealerId: 'anna', busyKinds }), error => error.code === 'studio_job_busy');
  // Another dealer's talbank is not held up by a place job; an exclusive kind outside busyKinds is refused as a request.
  assert.equal((await store.enqueueExclusive(talbank('vera'), { actor: 'admin-qa', dealerId: 'vera', busyKinds })).kind, 'talbank');
  await assert.rejects(store.enqueueDealerJobs(entry(4, place('olle')), { actor: 'admin-qa', dealerId: 'olle', busyKinds: ['talbank'], exclusiveKinds }), error => error.code === 'studio_invalid_request');
  for (const id of ['00000000-0000-4000-8000-000000000702', '00000000-0000-4000-8000-000000000703']) assert.equal(await store.get(id), null);
  // Once the place job has finished, the next dealer's place can be queued.
  const job = await queue.claim(['talplats']);
  assert.equal(job.id, anna.id);
  assert.deepEqual(await store.activeDealers(['talplats']), ['anna'], 'a running job still counts');
  assert.equal(await queue.finish(job, { status: 'succeeded' }), 'succeeded');
  assert.deepEqual(await store.activeDealers(['talplats']), []);
  const [olle] = await store.enqueueDealerJobs(entry(5, place('olle')), { actor: 'admin-qa', dealerId: 'olle', busyKinds, exclusiveKinds });
  assert.deepEqual((await store.listForDealer('talplats', 'olle')).map(row => row.id), [olle.id]);
});

// 11 Nov 2026, Sätt upp tal (apps/admin/lib/tal-route.mjs): the place, the talbank and the lines in one transaction. The talbank
// is never claimed before the place has succeeded, the lines never before the talbank; a failed place cancels both.
test('Sätt upp tal: the place, then the talbank, then the lines, in one transaction; a failed place cancels the rest', async () => {
  const env = await database(), scope = { environment: 'qa_jobs_uppsatt', workspaceId: 'integration' };
  const store = createStudioJobStore({ repository: createStudioRepository({ pool: env.app, scope }), scope });
  const queue = createStudioJobQueue({ pool: env.worker, scope, workerId: 'qa-uppsatt-worker' });
  const busyKinds = ['repliker', 'talbank', 'talplats'], exclusiveKinds = ['talplats'], kinds = ['talplats', 'talbank', 'repliker'];
  const chain = (dealerId, n) => {
    const ids = [1, 2, 3].map(step => `00000000-0000-4000-8000-0000000008${n}${step}`);
    return [
      { id: ids[0], request: validateStudioJobRequest({ kind: 'talplats', payload: { dealerId, endpointId: null, referens: 'referensmaud01', motor: 'https://engine.example.invalid' } }) },
      { id: ids[1], request: validateStudioJobRequest({ kind: 'talbank', payload: { dealerId, clips: ['00000000-0000-4000-8000-000000000001'],
        rest: { videoId: '00000000-0000-4000-8000-000000000001', frame: 0 }, endpointId: null, efter: ids[0] } }) },
      { id: ids[2], request: validateStudioJobRequest({ kind: 'repliker', payload: { dealerId, sprak: 'sv', endpointId: null, efter: ids[1] } }) },
    ];
  };
  const anna = await store.enqueueDealerJobs(chain('anna', 1), { actor: 'admin-qa', dealerId: 'anna', busyKinds, exclusiveKinds });
  assert.deepEqual(anna.map(job => [job.kind, job.payload.efter ?? null]), [['talplats', null], ['talbank', anna[0].id], ['repliker', anna[1].id]]);
  const place = await queue.claim(kinds);
  assert.equal(place.id, anna[0].id);
  assert.equal(await queue.claim(kinds), null, 'the talbank waits for the place');
  await queue.finish(place, { status: 'succeeded' });
  const bank = await queue.claim(kinds);
  assert.equal(bank.id, anna[1].id);
  assert.equal(await queue.claim(kinds), null, 'the lines wait for the talbank');
  await queue.finish(bank, { status: 'succeeded' });
  const lines = await queue.claim(kinds);
  assert.equal(lines.id, anna[2].id);
  await queue.finish(lines, { status: 'succeeded' });
  // A place that fails: the talbank and the lines are cancelled without ever running.
  const vera = await store.enqueueDealerJobs(chain('vera', 2), { actor: 'admin-qa', dealerId: 'vera', busyKinds, exclusiveKinds });
  const failing = await queue.claim(kinds);
  assert.equal(failing.id, vera[0].id);
  await queue.finish(failing, { status: 'failed', code: 'talplats_namn_finns', detail: 'ledaren får avgöra' });
  const cleaned = await queue.maintain();
  assert.deepEqual([...cleaned.cancelled].sort(), [vera[1].id, vera[2].id].sort());
  assert.equal(await queue.claim(kinds), null);
  assert.deepEqual([(await store.get(vera[1].id)).status, (await store.get(vera[2].id)).status], ['cancelled', 'cancelled']);
});

test('queue semantics on PostgreSQL: claim order, retries, stale running jobs, cancellation, chains and the attempt fence', async () => {
  const env = await database();
  const { checks } = await runStudioJobQueueSqlChecks({ pool: env.migrator });
  assert.equal(checks.length, 8);
});

test('the worker role file refuses the old database and a console-created role', async () => {
  const old = await createPgliteRoleDatabase({ database: 'croupier_game', owner: 'neondb_owner',
    bootstrap: ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE'] });
  try { await assert.rejects(old.as('neondb_owner').query(await source(FILES.workerRole)), /worker_unknown_database: croupier_game/); }
  finally { await old.end(); }
  const consoleRole = await createPgliteRoleDatabase({ database: NAMES.database, owner: 'neondb_owner',
    bootstrap: ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE', `CREATE ROLE ${NAMES.worker} LOGIN`, `GRANT neon_superuser TO ${NAMES.worker}`] });
  try {
    await assert.rejects(consoleRole.as('neondb_owner').query(await source(FILES.workerRole)), new RegExp(`worker_unsafe_role: ${NAMES.worker} är medlem`));
    await assert.rejects(consoleRole.as(NAMES.worker).query(await source(FILES.workerRole)), /worker_requires_createrole/);
  } finally { await consoleRole.end(); }
});
