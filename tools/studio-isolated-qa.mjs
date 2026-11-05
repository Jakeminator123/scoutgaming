#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const owner = randomUUID();
// A timed-out child is killed and awaited: its exit is known before cleanup decides anything.
// SIGKILL follows SIGTERM after a grace period, so a child that ignores SIGTERM cannot hang the run.
function run(command, args, { cwd, env = process.env, timeout = 60000 } = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let output = '', timedOut = false, kill;
    child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGTERM'); kill = setTimeout(() => child.kill('SIGKILL'), 10000); }, timeout);
    const settle = () => { clearTimeout(timer); clearTimeout(kill); };
    child.once('error', error => { settle(); reject(error); });
    child.once('exit', code => { settle(); code === 0 && !timedOut ? resolveRun(output)
      : reject(Object.assign(new Error(timedOut ? 'isolated_qa_process_timeout' : `isolated_qa_process_failed:${command}:${code}:${output.slice(-1800)}`), { exitCode: code, timedOut })); });
  });
}
const gitOutput = async (args, cwd) => (await promisify(execFile)('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true })).stdout;
// Run receipt: the commit and tracked-file state the acceptance ran on, computed from Git instead
// of a hand-kept file list. A commit, checkout or tracked edit during the run refuses the result
// (isolated_qa_sources_changed_rerun_required); CI's fresh checkout reports a clean tree.
export async function isolatedQaSourceReceipt({ cwd = repository, git = gitOutput } = {}) {
  const head = (await git(['rev-parse', 'HEAD'], cwd)).trim();
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head)) throw new Error('isolated_qa_source_revision_unknown');
  const changes = await git(['diff', 'HEAD', '--binary', '--no-color', '--no-ext-diff', '--no-textconv'], cwd);
  return { head, trackedChanges: changes ? createHash('sha256').update(changes).digest('hex') : null };
}
async function port() {
  const server = createServer(); await new Promise((yes, no) => { server.once('error', no); server.listen(0, '127.0.0.1', yes); });
  const value = server.address().port; await new Promise(yes => server.close(yes)); return value;
}
// Uses only the caller's already-created loopback fixture cluster. The two
// databases are deliberately created without IF NOT EXISTS or reuse/cleanup SQL.
// A stale database fails CREATE DATABASE instead of becoming a test target.
export async function runPartnerDatabaseQa({ adminPool, pgPort, createPool, restartCluster, runChecks } = {}) {
  if (!Number.isInteger(pgPort) || pgPort < 1 || pgPort > 65535 || typeof adminPool?.query !== 'function'
    || typeof createPool !== 'function' || typeof restartCluster !== 'function' || typeof runChecks !== 'function') {
    throw new Error('partner_qa_invalid_configuration');
  }
  const target = (await adminPool.query("SELECT host(inet_server_addr()) AS address, current_user AS role, current_database() AS database, current_setting('listen_addresses') AS listeners, inet_server_port() AS port")).rows[0];
  if (!target || target.address !== '127.0.0.1' || target.listeners !== '127.0.0.1'
    || target.role !== 'studio_qa' || target.database !== 'postgres' || target.port !== pgPort) throw new Error('partner_qa_target_refused');
  await adminPool.query('CREATE DATABASE n2_qa_operators');
  await adminPool.query('CREATE DATABASE n2_qa_auth');
  let operatorPool, authPool;
  const open = database => createPool({ host: '127.0.0.1', port: pgPort, user: 'studio_qa', database,
    max: 4, connectionTimeoutMillis: 5000, query_timeout: 15000 });
  const close = async () => {
    const current = [operatorPool, authPool].filter(Boolean); operatorPool = null; authPool = null;
    const results = await Promise.allSettled(current.map(pool => pool.end()));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
  };
  const reopen = () => { operatorPool = open('n2_qa_operators'); authPool = open('n2_qa_auth'); return { operatorPool, authPool }; };
  try {
    reopen();
    const result = await runChecks({ operatorPool, authPool, restart: async () => {
      await close(); await restartCluster(); return reopen();
    } });
    if (!Array.isArray(result?.checks) || !result.checks.length || result.checks.some(name => typeof name !== 'string' || !name)) {
      throw new Error('partner_qa_checks_missing');
    }
    return result.checks;
  } finally { await close(); }
}

// Start/stop of the run's own cluster, with the contract of run-shared-table-qa.mjs and
// run-engine-qa.mjs. `started` is set before pg_ctl runs: a failed or timed-out start may still
// leave a live postmaster, so stop asks pg_ctl status, and the caller removes the data directory
// only after a stop that proved the server down.
export function ownedClusterLifecycle({ pgCtl, data, log, env, guard, exec = run }) {
  const state = { active: false, started: false };
  const start = async () => {
    await guard(data); state.started = true;
    await exec(pgCtl, ['-D', data, '-l', log, '-w', '-t', '60', 'start'], { env, timeout: 90000 }); state.active = true;
  };
  const stop = async () => {
    if (!state.active && !state.started) return;
    await guard(data);
    const running = await exec(pgCtl, ['-D', data, 'status'], { env }).then(() => true, error => {
      if (error?.exitCode === 3 && !error.timedOut) return false; // pg_ctl: server not running.
      throw error; // An unknown status must never permit deleting possibly live data.
    });
    if (running) await exec(pgCtl, ['-D', data, '-m', 'fast', '-w', 'stop'], { env });
    state.active = false; state.started = false;
  };
  return { start, stop, state };
}

export async function runIsolatedStudioQa({ postgresBin, downloadPostgres = false } = {}) {
  if (process.platform !== 'linux' || process.getuid?.() === 0) throw new Error('isolated_qa_requires_nonroot_linux');
  const root = await mkdtemp(join(tmpdir(), 'croupier-studio-qa-'));
  await writeFile(join(root, '.croupier-qa-owned'), owner, { mode: 0o600 });
  const guarded = async path => {
    if (await realpath(root) !== root || await readFile(join(root, '.croupier-qa-owned'), 'utf8') !== owner
      || !(path === root || path.startsWith(root + sep)) || (await lstat(root)).isSymbolicLink()) throw new Error('isolated_qa_path_guard');
  };
  const pgRoot = join(root, 'pg'), data = join(root, 'data');
  let cluster, pool;
  const env = { ...process.env }; for (const key of Object.keys(env)) if (/^(CROUPIER_|BLOB_|RESEND_|RUNPOD_|CARTESIA_|OPENCLAW_)/.test(key)) delete env[key];
  try {
    await guarded(root);
    if (downloadPostgres) {
      if (postgresBin) throw new Error('choose_download_or_existing_binaries');
      const packages = join(root, 'packages'); await mkdir(packages);
      console.log('Preparing isolated PostgreSQL packages; no system install or service.');
      const lists = join(packages, 'lists'), cache = join(packages, 'cache');
      await mkdir(join(lists, 'partial'), { recursive: true }); await mkdir(cache);
      // Host-installed versions may have no download source in these lists
      // (for example GitHub's PGDG libpq). Select from verified repositories
      // using task-owned empty dpkg state; never read or modify host status.
      const status = join(cache, 'dpkg-status'); await writeFile(status, '', { mode: 0o600 });
      const aptScope = ['-o', `Dir::State::lists=${lists}`, '-o', `Dir::State::status=${status}`, '-o', `Dir::Cache=${cache}`, '-o', 'Debug::NoLocking=1'];
      // Existing system APT metadata can be stale. Refresh only task-owned
      // lists/cache, retaining APT signature/hash verification without sudo.
      await run('apt-get', [...aptScope, 'update'], { cwd: packages, env, timeout: 120000 });
      await run('apt-get', [...aptScope, 'download', 'postgresql-16', 'postgresql-client-16', 'libpq5'], { cwd: packages, env, timeout: 120000 });
      await mkdir(pgRoot);
      for (const file of await readdir(packages)) {
        if (['lists', 'cache'].includes(file)) continue;
        if (!/^[a-z0-9][a-z0-9+_.~-]*\.deb$/.test(file)) throw new Error('unexpected_isolated_package');
        await run('dpkg-deb', ['-x', join(packages, file), pgRoot], { env });
      }
      postgresBin = join(pgRoot, 'usr/lib/postgresql/16/bin');
      env.LD_LIBRARY_PATH = join(pgRoot, 'usr/lib/x86_64-linux-gnu');
    }
    if (!postgresBin || !postgresBin.startsWith('/')) throw new Error('explicit_postgres_bin_required');
    const binary = name => join(postgresBin, name);
    const share = downloadPostgres ? join(pgRoot, 'usr/share/postgresql/16') : undefined;
    await run(binary('initdb'), ['-D', data, '--username=studio_qa', '--auth=trust', '--no-locale', '--encoding=UTF8', ...(share ? ['-L', share] : [])], { env });
    const pgPort = await port();
    await writeFile(join(data, 'postgresql.auto.conf'), `listen_addresses='127.0.0.1'\nport=${pgPort}\nunix_socket_directories='${root}'\njit=off\n`, { mode: 0o600 });
    cluster = ownedClusterLifecycle({ pgCtl: binary('pg_ctl'), data, log: join(root, 'postgres.log'), env, guard: guarded });
    const { start, stop } = cluster;
    const { Pool } = createRequire(new URL('../services/game/package.json', import.meta.url))('pg');
    const open = (max=8) => new Pool({ connectionString: `postgresql://studio_qa@127.0.0.1:${pgPort}/postgres`, max, connectionTimeoutMillis: 5000, query_timeout: 15000 });
    await start(); pool = open();
    const restart = async () => { await pool.end(); await stop(); await start(); pool = open(); return pool; };
    const sql = (await readFile(join(repository, 'ops/neon-game/product-schema.sql'), 'utf8')).replace(/\r\n/g, '\n');
    await pool.query(sql);
    await pool.query('INSERT INTO croupier_game.storage_migrations(version,checksum,source_hashes,applied_at) VALUES ($1,$2,$3,$4)',
      ['product-v1', createHash('sha256').update(sql).digest('hex'), '{}', new Date().toISOString()]);
    await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=studio.croupier-qa.invalid',
      '-addext', 'subjectAltName=DNS:studio.croupier-qa.invalid,DNS:render.croupier-qa.invalid', '-keyout', join(root, 'fixture.key'), '-out', join(root, 'fixture.crt')], { env });

    const before = await isolatedQaSourceReceipt();
    // The acceptance count is TAP metadata; Node's default reporter varies
    // across versions and execution contexts. Require the parsed format.
    const retainedUnitOutput = await run(process.execPath, ['--test', '--test-reporter=tap', join(repository,'test/media/studio-retained-bank.mjs')], {env});
    const retainedContractChecks = Number(/# tests (\d+)/.exec(retainedUnitOutput)?.[1]);
    if (!Number.isSafeInteger(retainedContractChecks) || retainedContractChecks < 4) throw new Error('retained_contract_checks_missing');
    const { runStudioPostgresChecks } = await import('../test/storage/studio-postgres-integration.mjs');
    const existing = await runStudioPostgresChecks({ pool, restart }); pool = existing.pool;
    const { runStudioCutoverChecks } = await import('../test/rooms/studio-cutover-integration.mjs');
    const current = await runStudioCutoverChecks({ pool, restart, tls: { key: await readFile(join(root, 'fixture.key')), cert: await readFile(join(root, 'fixture.crt')) } });
    pool = current.pool;
    const { runPartnerTeamPostgresChecks } = await import('../test/operators/partner-team-postgres.mjs');
    const { runPartnerBrandingPostgresChecks } = await import('../test/operators/partner-branding-postgres.mjs');
    const partnerChecks = await runPartnerDatabaseQa({ adminPool: pool, pgPort, createPool: options => new Pool(options),
      restartCluster: restart, runChecks: async configuration => {
        const team = await runPartnerTeamPostgresChecks(configuration);
        const branding = await runPartnerBrandingPostgresChecks({ ...configuration, operatorPool: team.operatorPool, authPool: team.authPool });
        return { ...branding, checks: [...team.checks, ...branding.checks] };
      } });
    const { runRoulettePostgresChecks } = await import('../test/roulette/roulette-postgres.mjs');
    const roulette = await runRoulettePostgresChecks({pool,restart}); pool = roulette.pool;
    const {runMovingDriftPostgresChecks} = await import('../test/speech/moving/postgres-moving-drift.mjs');
    const drift = await runMovingDriftPostgresChecks({pool,restart,createPool:()=>open(1)}); pool = drift.pool;
    const {runMovingDriftExecutorSqlChecks}=await import('../test/fixtures/moving-drift-executor-sql-checks.mjs');
    const execution=await runMovingDriftExecutorSqlChecks({pool});
    // Studio-jobbens kö (025): två anslutningar visar FOR UPDATE SKIP LOCKED, som PGlite inte kan.
    const {runStudioJobQueueSqlChecks}=await import('../test/fixtures/studio-job-queue-sql-checks.mjs');
    const jobQueue=await runStudioJobQueueSqlChecks({pool,concurrent:true});
    const integrationChecks = [...current.checks, ...partnerChecks, ...roulette.checks, ...drift.checks,...execution.checks,...jobQueue.checks];
    if (JSON.stringify(await isolatedQaSourceReceipt()) !== JSON.stringify(before)) throw new Error('isolated_qa_sources_changed_rerun_required');
    console.log(JSON.stringify({ acceptance: 'isolated-studio-sql-restart-https', postgres: 'localhost/studio_qa/postgres', retainedContractChecks, legacyChecks: existing.checks, integrationChecks, source: before }, null, 2));
    await pool.end(); pool = null; await stop();
    return { legacyChecks: existing.checks, integrationChecks };
  } finally {
    try { await pool?.end(); } catch {}
    if (cluster) await cluster.stop();
    if (cluster?.state.active || cluster?.state.started) throw new Error('isolated_qa_cleanup_refused_running_cluster');
    await guarded(root); await rm(root, { recursive: true, force: false });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const options = args.length === 1 && args[0] === '--download-postgres' ? { downloadPostgres: true }
    : args.length === 2 && args[0] === '--postgres-bin' ? { postgresBin: args[1] } : null;
  if (!options) { console.error('Usage: node tools/studio-isolated-qa.mjs --download-postgres | --postgres-bin /absolute/bin'); process.exitCode = 1; }
  else runIsolatedStudioQa(options).catch(error => { console.error(error.message); process.exitCode = 1; });
}
