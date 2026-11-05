import test from 'node:test';
import assert from 'node:assert/strict';
import { runPartnerDatabaseQa } from '../../tools/studio-isolated-qa.mjs';

function fixture(targetPatch = {}) {
  const target = { address: '127.0.0.1', role: 'studio_qa', database: 'postgres', listeners: '127.0.0.1', port: 55499, ...targetPatch };
  const sql = [], pools = [];
  const adminPool = { async query(statement) { sql.push(statement); return { rows: [target] }; } };
  const createPool = options => {
    const pool = { options, ended: false, async end() { assert.equal(pool.ended, false, 'a fixture pool closes once'); pool.ended = true; } };
    pools.push(pool); return pool;
  };
  return { adminPool, pgPort: 55499, createPool, sql, pools };
}

test('partner SQL acceptance rejects an unexpected target before creating databases', async () => {
  for (const patch of [{ address: '192.0.2.9' }, { listeners: '*' }, { role: 'production' }, { database: 'game' }, { port: 5432 }]) {
    const f = fixture(patch);
    await assert.rejects(runPartnerDatabaseQa({ ...f, restartCluster() {}, runChecks() {} }), /partner_qa_target_refused/);
    assert.equal(f.sql.length, 1); assert.equal(f.pools.length, 0);
  }
});

test('partner SQL acceptance uses separate new pools and closes both around the actual cluster restart', async () => {
  const f = fixture(); let restarts = 0;
  const checks = await runPartnerDatabaseQa({ ...f, restartCluster: async () => {
    assert.equal(f.pools.length, 2); assert.ok(f.pools.every(pool => pool.ended)); restarts++;
  }, runChecks: async ({ operatorPool, authPool, restart }) => {
    assert.notEqual(operatorPool, authPool);
    assert.equal(operatorPool.options.database, 'n2_qa_operators'); assert.equal(authPool.options.database, 'n2_qa_auth');
    assert.ok(f.pools.every(pool => pool.options.max === 4 && pool.options.host === '127.0.0.1' && pool.options.user === 'studio_qa' && pool.options.port === 55499));
    const reopened = await restart();
    assert.notEqual(reopened.operatorPool, operatorPool); assert.notEqual(reopened.authPool, authPool);
    assert.equal(reopened.operatorPool.ended, false); assert.equal(reopened.authPool.ended, false);
    return { checks: ['competing last administrator writes', 'journal survives database restart'] };
  } });
  assert.equal(restarts, 1); assert.equal(f.pools.length, 4); assert.ok(f.pools.every(pool => pool.ended));
  assert.deepEqual(f.sql.slice(1), ['CREATE DATABASE n2_qa_operators', 'CREATE DATABASE n2_qa_auth']);
  assert.deepEqual(checks, ['competing last administrator writes', 'journal survives database restart']);
});

test('a stale fixture database is refused rather than reused or cleared', async () => {
  const f = fixture(); const query = f.adminPool.query;
  f.adminPool.query = async sql => { if (sql === 'CREATE DATABASE n2_qa_operators') throw Error('database already exists'); return query(sql); };
  await assert.rejects(runPartnerDatabaseQa({ ...f, restartCluster() {}, runChecks() {} }), /database already exists/);
  assert.equal(f.pools.length, 0);
});

test('failed acceptance and absent execution evidence cannot pass and always close their pools', async () => {
  for (const runChecks of [async () => { throw Error('real SQL failed'); }, async () => ({ checks: [] })]) {
    const f = fixture(); await assert.rejects(runPartnerDatabaseQa({ ...f, restartCluster() {}, runChecks }));
    assert.equal(f.pools.length, 2); assert.ok(f.pools.every(pool => pool.ended));
  }
});

test('failure while opening the second pool releases the first pool', async () => {
  const f = fixture(); let calls = 0;
  await assert.rejects(runPartnerDatabaseQa({ ...f, createPool: options => {
    if (++calls === 2) throw Error('auth pool unavailable'); return f.createPool(options);
  }, restartCluster() {}, runChecks() {} }), /auth pool unavailable/);
  assert.equal(f.pools.length, 1); assert.equal(f.pools[0].ended, true);
});

test('a timed-out or failed pg_ctl start still stops a live postmaster and never reports the cluster down on unknown status', async () => {
  const { ownedClusterLifecycle } = await import('../../tools/studio-isolated-qa.mjs');
  const failure = (exitCode, timedOut = false) => Object.assign(Error('pg_ctl failed'), { exitCode, timedOut });
  const lifecycle = responses => {
    const calls = [];
    const exec = async (_, args, options) => { const action = args.at(-1); calls.push(action);
      if (action === 'start') assert.deepEqual([args.slice(-3), options.timeout], [['-t', '60', 'start'], 90000], 'pg_ctl waits 60 s inside a 90 s budget');
      const result = responses[action]; if (result instanceof Error) throw result; return ''; };
    return { calls, cluster: ownedClusterLifecycle({ pgCtl: '/pg/bin/pg_ctl', data: '/qa/data', log: '/qa/postgres.log', env: {}, guard: async () => {}, exec }) };
  };
  // Start timed out after the postmaster came up: status says running, so it is stopped before cleanup.
  const late = lifecycle({ start: failure(null, true) });
  await assert.rejects(late.cluster.start(), /pg_ctl failed/);
  assert.deepEqual(late.cluster.state, { active: false, started: true });
  await late.cluster.stop();
  assert.deepEqual(late.calls, ['start', 'status', 'stop']); assert.deepEqual(late.cluster.state, { active: false, started: false });
  // Start failed and pg_ctl status reports "not running" (exit 3): nothing to stop, cleanup may proceed.
  const down = lifecycle({ start: failure(1), status: failure(3) });
  await assert.rejects(down.cluster.start());
  await down.cluster.stop();
  assert.deepEqual(down.calls, ['start', 'status']); assert.equal(down.cluster.state.started, false);
  // An unknown or timed-out status keeps the cluster marked started, so the data directory is kept.
  for (const status of [failure(4), failure(3, true)]) {
    const unknown = lifecycle({ start: failure(1), status });
    await assert.rejects(unknown.cluster.start());
    await assert.rejects(unknown.cluster.stop(), /pg_ctl failed/);
    assert.equal(unknown.cluster.state.started, true);
  }
  // A cluster that never started needs no pg_ctl call at all.
  const idle = lifecycle({});
  await idle.cluster.stop(); assert.deepEqual(idle.calls, []);
});

test('the SQL acceptance receipt is the Git commit plus tracked changes, so any tracked edit or commit during a run is caught', async t => {
  const { isolatedQaSourceReceipt } = await import('../../tools/studio-isolated-qa.mjs');
  const { execFileSync } = await import('node:child_process');
  const { mkdtemp, rm, writeFile, unlink } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const cwd = await mkdtemp(join(tmpdir(), 'croupier-isolated-receipt-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
  for (const key of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY)$/.test(key)) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git('init', '-q'); git('config', 'user.name', 'QA fixture'); git('config', 'user.email', 'qa@example.invalid'); git('config', 'core.autocrlf', 'false');
  await writeFile(join(cwd, 'suite.mjs'), 'export const v = 1;\n'); await writeFile(join(cwd, 'legacy.json'), '{}\n');
  git('add', '.'); git('commit', '-qm', 'fixture');
  const clean = await isolatedQaSourceReceipt({ cwd });
  assert.deepEqual(clean, { head: git('rev-parse', 'HEAD'), trackedChanges: null });
  // Deleting or renaming a source needs no list edit; it is simply a tracked change.
  await unlink(join(cwd, 'legacy.json'));
  const deleted = await isolatedQaSourceReceipt({ cwd });
  assert.equal(deleted.head, clean.head); assert.match(deleted.trackedChanges, /^[a-f0-9]{64}$/);
  assert.deepEqual(await isolatedQaSourceReceipt({ cwd }), deleted, 'stable while nothing changes');
  await writeFile(join(cwd, 'suite.mjs'), 'export const v = 2;\n');
  assert.notDeepEqual(await isolatedQaSourceReceipt({ cwd }), deleted, 'a tracked edit during the run changes the receipt');
  git('commit', '-qam', 'next');
  assert.notEqual((await isolatedQaSourceReceipt({ cwd })).head, clean.head, 'a commit or checkout changes the receipt');
  await assert.rejects(isolatedQaSourceReceipt({ cwd, git: async () => 'not-a-revision' }), /isolated_qa_source_revision_unknown/);
});

test('disposable runtime copy can load the native frozen-material and storage dependency chain', async t => {
  const { copyOpenClawRuntime } = await import('../fixtures/copy-openclaw-runtime.mjs');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { basename, dirname, join, resolve } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const root = await mkdtemp(join(tmpdir(),'croupier-runtime-import-'));
  t.after(async () => {
    assert.equal(dirname(resolve(root)),resolve(tmpdir()));
    assert.ok(basename(root).startsWith('croupier-runtime-import-'));
    await rm(root,{recursive:true,force:true});
  });
  // The copy is the import closure of exactly these modules, so a new import needs no list edit.
  const modules = {publication:'packages/presentation/server/presentation-package.mjs',material:'packages/presentation/server/native-room-game-material.mjs',
    budget:'packages/presentation/contracts/native-room-game-budget.mjs',standard:'packages/presentation/contracts/standard-appearance.mjs',
    storage:'packages/studio-registry/server/storage-contract.mjs',operators:'packages/operators/server/operator-store.mjs'};
  await copyOpenClawRuntime(root,Object.values(modules));
  const {publication,material,budget,standard,storage,operators}=Object.fromEntries(await Promise.all(Object.entries(modules)
    .map(async ([name,file])=>[name,await import(pathToFileURL(join(root,file)).href)])));
  assert.equal(publication.readPackagePresentation({branding:{}}),null);
  assert.throws(()=>material.resolveNativeRoomGameMaterial({}),{code:'studio_room_game_material_unavailable'});
  assert.equal(typeof budget.assertNativeRoomSequenceBudget,'function');
  assert.throws(()=>standard.validateStandardAppearance({}),{code:'studio_invalid_standard_appearance'});
  assert.equal(typeof storage.validateStudioMedia,'function');
  assert.equal(typeof operators.createOperatorStore,'function');
});
