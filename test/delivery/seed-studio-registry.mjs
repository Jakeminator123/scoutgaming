// tools/seed-studio-registry.mjs (plan Ren produktion 2.5): a database built from the schema has no
// registry documents, so the engine stops with studio_game_policy_missing before listening. Real
// PostgreSQL (PGlite) with product-v1, the game migrations and every Studio migration, as the role
// guide's step plan builds scoutgaming_main. The engine's own startup factory (studio-runtime.mjs)
// proves that the seeded documents are accepted; only its configuration check reads an inert
// *.neon.tech URL, because the pool is PGlite. One superuser session: which role may run the tool
// is not proven here (the app role's SELECT/INSERT on documents and audit_events is the role
// matrix's, test/storage/database-roles.mjs), nor login, Neon's pooler or lock contention.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPglitePool } from '../fixtures/pglite-pool.mjs';
import { fixtureDatabaseUrl } from '../fixtures/database-url.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../ops/neon-studio/migrations.mjs';
import { PARTNER_JOURNAL_ALTER } from '../../packages/operators/server/operator-audit-actions.mjs';
import { createPostgresStore } from '../../services/game/storage/postgres-store.mjs';
import { createRenderStudioPolicy } from '../../services/game/storage/studio-runtime.mjs';
import { createStudioRepository } from '../../packages/studio-registry/server/document-repository.mjs';
import { createEmptyProject } from '../../packages/presentation/contracts/studio-model.mjs';
import { parseSeedArguments, runSeedCli, seedStudioRegistry } from '../../tools/seed-studio-registry.mjs';

const script = fileURLToPath(new URL('../../tools/seed-studio-registry.mjs', import.meta.url));
const scope = Object.freeze({ environment: 'production', workspaceId: 'croupier' });
const url = fixtureDatabaseUrl('postgresql://ep-seed-fixture-pooler.c-2.eu-central-1.aws.neon.tech/scoutgaming_main?sslmode=verify-full', 'scoutgaming_main_app');
const environment = (extra = {}) => ({ CROUPIER_GAME_DATABASE_URL: url,
  CROUPIER_STUDIO_ENVIRONMENT_ID: scope.environment, CROUPIER_STUDIO_WORKSPACE_ID: scope.workspaceId, ...extra });
const idle = async () => null;

async function database(t, { studio = true } = {}) {
  const pool = await createPglitePool(); t.after(() => pool.end());
  if (studio) await applyStudioMigrations({ pool, expectedTarget: (await planStudioMigrations({ pool })).target, confirm: true });
  return pool;
}

/** The actual CLI over the PGlite pool; the CLI's own pool.end() must not close the shared database. */
async function cli(pool, argv, { env = environment(), readText } = {}) {
  const out = [], err = [], urls = [];
  const code = await runSeedCli({ argv, env, readText, stdout: line => out.push(line), stderr: line => err.push(line),
    makePool: connectionString => { urls.push(connectionString); return { query: pool.query, connect: pool.connect, end: async () => {} }; } });
  const text = [...out, ...err].join('\n');
  // Never the connection string, its password or a scope value in the output.
  for (const secret of [url, new URL(url).password, new URL(url).hostname]) assert.ok(!text.includes(secret));
  assert.ok(!/production|croupier\b/.test(text));
  return { code, err: err.join('\n'), result: code === 0 && out.length && !argv.includes('--help') ? JSON.parse(out.join('\n')) : null, urls, out: out.join('\n') };
}

const snapshot = async pool => ({
  documents: (await pool.query(`SELECT environment_id, workspace_id, kind, revision, value::text AS value FROM croupier_studio.documents
    ORDER BY environment_id, workspace_id, kind`)).rows,
  audits: (await pool.query(`SELECT environment_id, workspace_id, action, subject, revision, actor FROM croupier_studio.audit_events
    ORDER BY subject`)).rows,
});
const engine = pool => createRenderStudioPolicy({ storage: createPostgresStore({ pool }), env: environment(), dealerIdle: idle });

test('seed-studio-registry: a fresh database gets project and administration that the engine starts on; a second run changes nothing', async t => {
  const pool = await database(t);
  const empty = await snapshot(pool);
  assert.deepEqual(empty, { documents: [], audits: [] });
  // The failure seen in production on 2026-11-05: the engine refuses before listening and seeds nothing.
  await assert.rejects(engine(pool), { code: 'studio_game_policy_missing' });
  assert.deepEqual(await snapshot(pool), empty);

  const planned = await cli(pool, ['--dry-run']);
  assert.equal(planned.code, 0);
  assert.deepEqual(planned.urls, [url]);
  assert.deepEqual(planned.result, { code: 'seed_studio_registry_planned', dryRun: true,
    documents: [{ kind: 'project', state: 'missing', revision: null }, { kind: 'administration', state: 'missing', revision: null }],
    counts: { present: 0, missing: 2, created: 0, otherScopes: 0 }, policyRevision: null });
  assert.deepEqual(await snapshot(pool), empty);

  // Writing requires a named actor; nothing is read or written without one.
  const anonymous = await cli(pool, []);
  assert.equal(anonymous.code, 2);
  assert.match(anonymous.err, /^seed_studio_registry_actor_required: /);
  assert.deepEqual(anonymous.urls, []);
  assert.equal((await cli(pool, ['--actor', ' '])).err, 'studio_invalid_actor');
  assert.deepEqual(await snapshot(pool), empty);

  const seeded = await cli(pool, ['--actor', 'jakob-ren-produktion']);
  assert.equal(seeded.code, 0);
  assert.equal(seeded.result.code, 'seed_studio_registry_seeded');
  assert.deepEqual(seeded.result.counts, { present: 0, missing: 0, created: 2, otherScopes: 0 });
  const [project, administration] = seeded.result.documents;
  assert.deepEqual([project.kind, project.state, administration.kind, administration.state], ['project', 'created', 'administration', 'created']);
  const after = await snapshot(pool);
  assert.deepEqual(after.documents.map(row => [row.environment_id, row.workspace_id, row.kind, row.revision]),
    [['production', 'croupier', 'administration', administration.revision], ['production', 'croupier', 'project', project.revision]]);
  // administration is stored as {}: no lanes, rooms or legacy settings.
  assert.deepEqual(JSON.parse(after.documents[0].value), {});
  const stored = JSON.parse(after.documents[1].value);
  assert.equal(stored.revision, project.revision);
  assert.deepEqual({ ...stored, revision: undefined }, { ...JSON.parse(JSON.stringify(createEmptyProject())), revision: undefined });
  assert.deepEqual([stored.dealers, stored.lanes, stored.lines], [[], [], []]);
  assert.deepEqual(after.audits, [
    { environment_id: 'production', workspace_id: 'croupier', action: 'initialize_document', subject: 'administration', revision: administration.revision, actor: 'jakob-ren-produktion' },
    { environment_id: 'production', workspace_id: 'croupier', action: 'initialize_document', subject: 'project', revision: project.revision, actor: 'jakob-ren-produktion' }]);

  // The engine's real startup factory (product-v1, Studio readiness, scoped repository, saved policy).
  const runtime = await engine(pool);
  const saved = await runtime.policy.readSaved();
  assert.deepEqual([saved.projectRevision, saved.administrationRevision, saved.revision], [project.revision, administration.revision, seeded.result.policyRevision]);
  const configuration = await runtime.policy.readGameConfiguration();
  assert.deepEqual([configuration.rooms, configuration.gameLanes], [[], []]);

  // Idempotent: neither a second write nor a dry run changes a document or the audit log.
  for (const argv of [['--actor', 'jakob-ren-produktion'], ['--dry-run']]) {
    const again = await cli(pool, argv);
    assert.equal(again.code, 0);
    assert.deepEqual(again.result, { code: 'seed_studio_registry_unchanged', dryRun: argv[0] === '--dry-run',
      documents: [{ kind: 'project', state: 'present', revision: project.revision }, { kind: 'administration', state: 'present', revision: administration.revision }],
      counts: { present: 2, missing: 0, created: 0, otherScopes: 0 }, policyRevision: seeded.result.policyRevision });
    assert.deepEqual(await snapshot(pool), after);
  }
});

test('seed-studio-registry: only the missing document is created; an existing one is never replaced', async t => {
  const pool = await database(t);
  const repository = createStudioRepository({ pool, scope });
  await repository.initializeDocument('project', { value: createEmptyProject(), revision: 'project-imported', actor: 'import' });
  const before = (await snapshot(pool)).documents;
  const planned = await cli(pool, ['--dry-run']);
  assert.deepEqual(planned.result.documents, [{ kind: 'project', state: 'present', revision: 'project-imported' }, { kind: 'administration', state: 'missing', revision: null }]);
  assert.deepEqual(planned.result.counts, { present: 1, missing: 1, created: 0, otherScopes: 0 });
  assert.equal(planned.result.policyRevision, null);
  const seeded = await seedStudioRegistry({ pool, scope, dryRun: false, actor: 'seed-test' });
  assert.equal(seeded.code, 'seed_studio_registry_seeded');
  assert.deepEqual(seeded.documents.map(row => [row.kind, row.state]), [['project', 'present'], ['administration', 'created']]);
  const after = (await snapshot(pool)).documents;
  assert.deepEqual(after.find(row => row.kind === 'project'), before.find(row => row.kind === 'project'));
  assert.equal((await (await engine(pool)).policy.readSaved()).projectRevision, 'project-imported');
});

test('seed-studio-registry: refuses an inexact scope and a new scope beside an existing one, without writing', async t => {
  const pool = await database(t);
  const empty = await snapshot(pool);
  for (const extra of [{ CROUPIER_STUDIO_ENVIRONMENT_ID: 'Production' }, { CROUPIER_STUDIO_ENVIRONMENT_ID: ' production' },
    { CROUPIER_STUDIO_ENVIRONMENT_ID: undefined }, { CROUPIER_STUDIO_WORKSPACE_ID: '' }, { CROUPIER_STUDIO_WORKSPACE_ID: 'croupier ' },
    { CROUPIER_STUDIO_WORKSPACE_ID: '../croupier' }]) {
    for (const argv of [['--dry-run'], ['--actor', 'seed-test']]) {
      const refused = await cli(pool, argv, { env: environment(extra) });
      assert.deepEqual([refused.code, refused.err, refused.urls], [2, 'studio_invalid_scope', []]);
    }
  }
  assert.deepEqual(await snapshot(pool), empty);
  await assert.rejects(seedStudioRegistry({ pool, scope: { ...scope, extra: 'x' }, dryRun: true }), { code: 'studio_invalid_scope' });

  assert.equal((await cli(pool, ['--actor', 'seed-test'])).code, 0);
  const seeded = await snapshot(pool);
  // A typo'd environment in the same database would seed a scope no service reads.
  for (const argv of [['--dry-run'], ['--actor', 'seed-test']]) {
    const other = await cli(pool, argv, { env: environment({ CROUPIER_STUDIO_ENVIRONMENT_ID: 'prodution' }) });
    assert.equal(other.code, 2);
    assert.match(other.err, /^seed_studio_registry_other_scope_present: /);
  }
  assert.deepEqual(await snapshot(pool), seeded);
});

test('seed-studio-registry: refuses without the Studio schema or product-v1, with a clear code and nothing written', async t => {
  const bare = await database(t, { studio: false });
  for (const argv of [['--dry-run'], ['--actor', 'seed-test']]) {
    const refused = await cli(bare, argv);
    assert.equal(refused.code, 2);
    assert.match(refused.err, /^seed_studio_registry_studio_schema_missing: /);
  }
  assert.equal((await bare.query("SELECT to_regclass('croupier_studio.documents') AS documents")).rows[0].documents, null);

  // An incomplete Studio ledger is the engine's studio_game_schema_unavailable: refused the same way.
  const partial = await database(t);
  // 025 (Studio-jobben), 026 (the larger package limit), 027 (the speech budget ceilings) and 028 (table
  // addresses, with 022's journal list back) follow 023 in the ledger; without them the ledger stops before 023.
  await partial.query('DROP TABLE croupier_studio.operator_table_addresses, croupier_studio.operator_portal_settings');
  await partial.query(PARTNER_JOURNAL_ALTER);
  await partial.query("DELETE FROM croupier_studio.storage_migrations WHERE version='028'");
  await partial.query('ALTER TABLE croupier_studio.gpu_budget_policies DROP CONSTRAINT gpu_budget_policies_daily_budget_micro_usd_check, ADD CONSTRAINT gpu_budget_policies_daily_budget_micro_usd_check CHECK (daily_budget_micro_usd BETWEEN 1 AND 60000000)');
  await partial.query('ALTER TABLE croupier_studio.gpu_reservations DROP CONSTRAINT gpu_reservations_reserved_micro_usd_check, ADD CONSTRAINT gpu_reservations_reserved_micro_usd_check CHECK (reserved_micro_usd BETWEEN 1 AND 10000000)');
  await partial.query("DELETE FROM croupier_studio.storage_migrations WHERE version='027'");
  await partial.query('DROP TABLE croupier_studio.studio_job_cancellations, croupier_studio.studio_jobs');
  await partial.query("DELETE FROM croupier_studio.storage_migrations WHERE version='025'");
  for (const table of ['operator_packages', 'operator_branding_drafts'])
    await partial.query(`ALTER TABLE croupier_studio.${table} DROP CONSTRAINT ${table}_branding_check, ADD CONSTRAINT ${table}_branding_check CHECK (length(branding) BETWEEN 2 AND 32768)`);
  await partial.query("DELETE FROM croupier_studio.storage_migrations WHERE version='026'");
  await partial.query('ALTER TABLE croupier_studio.operator_packages DROP COLUMN rooms');
  await partial.query("DELETE FROM croupier_studio.storage_migrations WHERE version='023'");
  await assert.rejects(engine(partial), error => error.message === 'studio_game_schema_unavailable');
  assert.match((await cli(partial, ['--actor', 'seed-test'])).err, /^seed_studio_registry_studio_schema_missing: /);
  assert.deepEqual((await snapshot(partial)).documents, []);

  const product = await database(t);
  await product.query("DELETE FROM croupier_game.storage_migrations WHERE version='product-v1'");
  for (const argv of [['--dry-run'], ['--actor', 'seed-test']]) {
    const refused = await cli(product, argv);
    assert.equal(refused.code, 2);
    assert.match(refused.err, /^seed_studio_registry_product_schema_missing: /);
  }
  assert.deepEqual(await snapshot(product), { documents: [], audits: [] });
});

test('seed-studio-registry: arguments, env file and database address', async t => {
  assert.deepEqual(parseSeedArguments(['--dry-run', '--actor', 'a', '--env-file', 'f']), { help: false, dryRun: true, actor: 'a', envFile: 'f' });
  for (const argv of [['--apply'], ['--dry-run', '--dry-run'], ['--actor'], ['--actor', '--dry-run'], ['--env-file'], ['--help', '--dry-run'], ['extra']]) {
    assert.throws(() => parseSeedArguments(argv), { code: 'seed_studio_registry_usage' });
  }
  const pool = await database(t);
  const help = await cli(pool, ['--help']);
  assert.equal(help.code, 0);
  assert.match(help.out, /^Användning: node tools\/seed-studio-registry\.mjs/);
  for (const [extra, code] of [[{ CROUPIER_GAME_DATABASE_URL: undefined }, 'seed_studio_registry_database_required'],
    [{ CROUPIER_GAME_DATABASE_URL: 'not a url' }, 'seed_studio_registry_database_required'],
    [{ CROUPIER_GAME_DATABASE_URL: fixtureDatabaseUrl('postgresql://127.0.0.1/scoutgaming_main?sslmode=verify-full') }, 'seed_studio_registry_host_rejected']]) {
    const refused = await cli(pool, ['--dry-run'], { env: environment(extra) });
    assert.deepEqual([refused.code, refused.err.split(':')[0], refused.urls], [2, code, []]);
  }

  // --env-file supplies the three variables; the terminal may repeat one only with the same value.
  const directory = await mkdtemp(join(tmpdir(), 'seed-studio-registry-')); t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'seed.env');
  await writeFile(file, Object.entries(environment()).map(([name, value]) => `${name}=${value}`).join('\n') + '\n');
  const fromFile = await cli(pool, ['--dry-run', '--env-file', file], { env: { CROUPIER_STUDIO_WORKSPACE_ID: scope.workspaceId } });
  assert.deepEqual([fromFile.code, fromFile.result.code, fromFile.urls], [0, 'seed_studio_registry_planned', [url]]);
  const conflict = await cli(pool, ['--dry-run', '--env-file', file], { env: { CROUPIER_STUDIO_ENVIRONMENT_ID: 'preview' } });
  assert.deepEqual([conflict.code, conflict.err.split(':')[0], conflict.urls], [2, 'seed_studio_registry_env_conflict', []]);
  const missing = await cli(pool, ['--dry-run', '--env-file', join(directory, 'absent.env')], { env: {} });
  assert.deepEqual([missing.code, missing.err.split(':')[0]], [2, 'seed_studio_registry_env_file_unreadable']);
  assert.deepEqual((await snapshot(pool)).documents, []);

  // The script itself: --help, and a refusal before any connection when the scope is absent.
  const cliEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT };
  const usage = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8', env: cliEnv });
  assert.equal(usage.status, 0);
  assert.match(usage.stdout, /--dry-run/);
  const refused = spawnSync(process.execPath, [script, '--dry-run'], { encoding: 'utf8', env: cliEnv });
  assert.deepEqual([refused.status, refused.stdout, refused.stderr.trim()], [2, '', 'studio_invalid_scope']);
});
