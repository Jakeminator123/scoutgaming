// Databasrollerna (docs/operations/DATABASE-ROLES.md): ops/neon-game/roles och ops/neon-studio/roles
// körs oförändrade på PGlite (PostgreSQL 18, samma som Neon) i databaserna croupier_game,
// croupier_staging och scoutgaming_main (produktionens nya databas), med migratorn som ägare och
// rollerna skapade av en CREATEROLE-roll som neondb_owner. Proven visar exakt matris och
// idempotens i alla tre, att rollnamnen följer databasen och andra databaser nekas, att motorns och
// Studios skrivvägar fungerar som approllen, att läsrollen läser readiness men inte kan skriva,
// att default privileges täcker en ny tabell och att matrisen är exakt det koden skriver. Readiness
// jämför matrisen med approllens rättigheter (releaseordningen), lösenord sätts bara som SCRAM-hash
// och restorefiltret behåller just de default privileges som restorerollen kan återskapa.
// PGlite har en session: inloggning, lösenord, Neons pooler och rollens ALTER ROLE SET
// (gäller vid inloggning) provas inte här; verify.sql kontrollerar dem i Neon.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createPgliteRoleDatabase } from '../fixtures/pglite-roles.mjs';
import { GAME_MIGRATIONS } from '../fixtures/pglite-pool.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../ops/neon-studio/migrations.mjs';
import { planGameMigrations } from '../../ops/neon-game/migrations.mjs';
import { checkMigrationReadiness, countPackagesWithoutRooms, grantLines, planAppGrants, readinessOutput } from '../../tools/check-migration-readiness.mjs';
import { ROLE_NAMES, loadRoleMatrix, parseRoleMatrix, readAppGrants } from '../../ops/neon-game/roles/matrix.mjs';
import { prepareApiKeyOperator } from '../../tools/prepare-api-key-operator.mjs';
import { prepareLissabonRetirement } from '../../tools/prepare-lissabon-retirement.mjs';
import { createPostgresStore } from '../../services/game/storage/postgres-store.mjs';
import { createPostgresNativeTableCommand } from '../../services/game/postgres-native-table.mjs';
import { createPlayerAdministration } from '../../packages/storage/server/player-administration.mjs';
import { craigIdentity } from '../../packages/studio-access/server/craig-identity.mjs';
import { installBoAuthEpoch } from '../../packages/studio-access/server/bo-auth-epoch.mjs';
import { installPartnerApi } from '../../services/game/storage/async-partner-api.mjs';
import { createPlayerChatMemory } from '../../services/game/storage/async-player-chat-memory.mjs';
import { createPlayerProbeStore } from '../../services/game/storage/async-player-probe-store.mjs';
import { createDefaultProbePolicy } from '../../packages/presentation/contracts/probe-policy.mjs';
import { command as shoeCommand, newGame } from '../../services/game/shoe-game.mjs';
import { createPostgresTableStore } from '../../services/game/games/blackjack/table/postgres-store.mjs';
import { createTableCoordinator } from '../../services/game/games/blackjack/table/coordinator.mjs';
import { createOperatorStore } from '../../packages/operators/server/operator-store.mjs';
import { DEFAULT_CONFIG } from '../fixtures/blackjack/table-memory-store.mjs';
import { deterministicRandom } from '../fixtures/blackjack/deterministic-random.mjs';

const root = new URL('../../', import.meta.url);
const source = path => readFile(new URL(path, root), 'utf8').then(text => text.replace(/\r\n/g, '\n'));
const FILES = Object.freeze({ roles: 'ops/neon-game/roles/01-roles.sql', password: 'ops/neon-game/roles/02-password.sql',
  game: 'ops/neon-game/roles/03-grants.sql', studio: 'ops/neon-studio/roles/01-grants.sql', verify: 'ops/neon-game/roles/verify.sql' });
const ENVIRONMENTS = Object.freeze({
  production: Object.freeze({ database: 'croupier_game', migrator: 'croupier_game', app: 'croupier_game_app', readonly: 'croupier_game_readonly' }),
  preview: Object.freeze({ database: 'croupier_staging', migrator: 'croupier_staging_migrator', app: 'croupier_staging_app', readonly: 'croupier_staging_readonly' }),
  // Production after the fresh start (plan Ren produktion, still stamped production): a new database.
  main: Object.freeze({ database: 'scoutgaming_main', migrator: 'scoutgaming_main_migrator', app: 'scoutgaming_main_app', readonly: 'scoutgaming_main_readonly' }),
});
const SCHEMAS = Object.freeze(['croupier_auth', 'croupier_game', 'croupier_studio']);
const READONLY_TABLES = Object.freeze(['croupier_game.storage_migrations', 'croupier_studio.operator_packages', 'croupier_studio.storage_migrations']);
const DENIED = '42501';
const sha256 = text => createHash('sha256').update(text).digest('hex');
const ident = name => '"' + name.replaceAll('"', '""') + '"';
const errorCode = async promise => { try { await promise; return null; } catch (error) { return error.code ?? error.message; } };

// The matrix exactly as the grant files state it (ops/neon-game/roles/matrix.mjs, which readiness
// also uses). verify.sql's copy must agree.
const MATRIX = await loadRoleMatrix();

/** Step 2 of the role guide's plan for scoutgaming_main: the SQL block that hands the database to the migrator. */
async function handoverStatements() {
  const guide = await source('docs/operations/DATABASE-ROLES.md');
  const block = /```sql\n((?:(?!```)[\s\S])*ALTER DATABASE scoutgaming_main OWNER TO scoutgaming_main_migrator;(?:(?!```)[\s\S])*)```/.exec(guide)?.[1];
  assert.ok(block, 'the role guide shows the handover of scoutgaming_main');
  return block.split('\n').map(line => line.trim()).filter(Boolean);
}

async function runScript(pool, sql) {
  const client = await pool.connect();
  try { await client.query(sql); } finally { await client.release(); }
}

// One database per environment, shaped like Neon on 2026-11-03: the migrator owns everything,
// neondb_owner (CREATEROLE, pg_read_all_data via neon_superuser in Neon) creates roles. Production
// also has Studio 016's table owned by neondb_owner and game-011 applied; preview still has the
// broad croupier_staging_app (DML on every table, SELECT on the ledgers) and lacks 016-022's tables.
// scoutgaming_main follows the role guide's step plan for the new database: neondb_owner creates it
// empty and runs 01-roles.sql, hands it to the migrator with the guide's own statements, and the
// migrator builds production's schema, so nothing else owns a table.
async function environment(name) {
  const env = ENVIRONMENTS[name], preview = name === 'preview', fresh = name === 'main';
  const bootstrap = ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE CREATEDB', 'GRANT pg_read_all_data TO neondb_owner'];
  if (!fresh) bootstrap.push(`CREATE ROLE ${ident(env.migrator)} LOGIN`);
  if (preview) bootstrap.push(`CREATE ROLE ${ident(env.app)} LOGIN NOINHERIT`);
  const cluster = await createPgliteRoleDatabase({ database: env.database, owner: fresh ? 'neondb_owner' : env.migrator, bootstrap });
  const superuser = cluster.as(null), migrator = cluster.as(env.migrator), neondb = cluster.as('neondb_owner');
  if (fresh) {
    await neondb.query(await source(FILES.roles));
    for (const statement of await handoverStatements()) await neondb.query(statement);
  } else {
    // The pre-PostgreSQL-15 default that let every role create objects in public.
    await superuser.query('GRANT CREATE ON SCHEMA public TO PUBLIC');
  }
  const product = await source('ops/neon-game/product-schema.sql');
  await migrator.query(product);
  await migrator.query('INSERT INTO croupier_game.storage_migrations(version,checksum,source_hashes,applied_at) VALUES ($1,$2,$3,$4)',
    ['product-v1', sha256(product), '{}', new Date(0).toISOString()]);
  for (const file of GAME_MIGRATIONS) await migrator.query(await source(`ops/neon-game/${file}`));
  const plan = await planStudioMigrations({ pool: migrator });
  await applyStudioMigrations({ pool: migrator, expectedTarget: plan.target, confirm: true,
    deferOptional: preview ? ['016', '018', '019', '021', '022'] : [] });
  const evidence = { database: env.database, role: env.migrator, releaseSha: '1'.repeat(40), rollbackSha: '2'.repeat(40) };
  if (!preview) await runScript(migrator, (await prepareLissabonRetirement({ ...evidence, consumerInventorySha256: '3'.repeat(64),
    backupSha256: '4'.repeat(64), restoreReceiptSha256: '5'.repeat(64) })).sql);
  await runScript(migrator, (await prepareApiKeyOperator({ ...evidence, backupSha256: '3'.repeat(64) })).sql);
  if (preview) {
    for (const schema of SCHEMAS) {
      await migrator.query(`GRANT USAGE ON SCHEMA ${schema} TO ${env.app}`);
      await migrator.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${env.app}`);
    }
    await migrator.query(`REVOKE INSERT, UPDATE, DELETE ON croupier_game.storage_migrations, croupier_studio.storage_migrations FROM ${env.app}`);
    await migrator.query(`GRANT CONNECT ON DATABASE ${env.database} TO ${env.app}`);
  } else if (name === 'production') {
    await superuser.query('GRANT USAGE, CREATE ON SCHEMA croupier_studio TO neondb_owner');
    await superuser.query('ALTER TABLE croupier_studio.moving_drift_control OWNER TO neondb_owner');
    await neondb.query(`GRANT SELECT, INSERT, UPDATE ON croupier_studio.moving_drift_control TO ${env.migrator}`);
  }
  return { ...env, name, cluster, superuser, migrator, neondb, app: cluster.as(env.app), readonly: cluster.as(env.readonly) };
}

/** The documented order: roles as neondb_owner, then both grant files as the migrator, and in
 * production Studio's file once more as neondb_owner for moving_drift_control. */
async function applyRoleFiles(env) {
  env.cluster.notices.length = 0;
  await env.neondb.query(await source(FILES.roles));
  await env.migrator.query(await source(FILES.game));
  await env.migrator.query(await source(FILES.studio));
  if (env.name === 'production') await env.neondb.query(await source(FILES.studio));
  return [...env.cluster.notices];
}

const environments = new Map();
function prepared(name) {
  if (!environments.has(name)) environments.set(name, (async () => {
    const env = await environment(name);
    env.before = await env.neondb.query(await source(FILES.verify));
    env.firstNotices = await applyRoleFiles(env);
    return env;
  })());
  return environments.get(name);
}
after(async () => { for (const env of environments.values()) await (await env).cluster.end(); });

const PRIVILEGES = Object.freeze(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']);
async function privilegeSnapshot(env, role) {
  const rows = (await env.superuser.query(`SELECT n.nspname || '.' || c.relname AS name, ${PRIVILEGES.map(p =>
    `has_table_privilege($1, c.oid, '${p}') AS "${p}"`).join(', ')}
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'croupier_auth', 'croupier_game', 'croupier_studio') AND c.relkind IN ('r', 'p', 'v', 'S')
    ORDER BY 1`, [role])).rows;
  return Object.fromEntries(rows.map(row => [row.name, PRIVILEGES.filter(p => row[p])]));
}
async function aclSnapshot(env) {
  const { rows } = await env.superuser.query(`SELECT 'schema ' || nspname AS name, coalesce(nspacl::text, '') AS acl FROM pg_namespace
      WHERE nspname IN ('public', 'croupier_auth', 'croupier_game', 'croupier_studio')
    UNION ALL SELECT 'database', coalesce(datacl::text, '') FROM pg_database WHERE datname = current_database()
    UNION ALL SELECT 'default ' || pg_get_userbyid(defaclrole) || ' ' || coalesce(n.nspname, '') || ' ' || defaclobjtype::text, defaclacl::text
      FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
    ORDER BY 1`);
  return rows;
}

test('the three copies of the matrix agree and every row names known privileges', async () => {
  const verify = parseRoleMatrix(await source(FILES.verify));
  assert.deepEqual([...verify.keys()].sort(), [...MATRIX.keys()]);
  for (const [name, privileges] of MATRIX) {
    assert.deepEqual(verify.get(name), privileges, `${name}: verify.sql differs from the grant files`);
    assert.ok(privileges.every(p => ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].includes(p)), name);
    assert.ok(!privileges.length || privileges[0] === 'SELECT', `${name}: every write also reads`);
  }
});

for (const name of ['production', 'preview', 'main']) {
  test(`${name}: the role files leave exactly the matrix, idempotently, and verify.sql shows no deviation`, async () => {
    const env = await prepared(name);
    const tables = (await env.superuser.query(`SELECT n.nspname || '.' || c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('croupier_auth', 'croupier_game', 'croupier_studio') AND c.relkind = 'r' ORDER BY 1`)).rows.map(row => row.name);
    for (const table of tables) assert.ok(MATRIX.has(table), `${table} has no row in the role matrix`);
    const app = await privilegeSnapshot(env, env.app.role), readonly = await privilegeSnapshot(env, env.readonly.role);
    for (const table of tables) {
      assert.deepEqual(app[table], MATRIX.get(table), `${env.app.role} on ${table}`);
      assert.deepEqual(readonly[table], READONLY_TABLES.includes(table) ? ['SELECT'] : [], `${env.readonly.role} on ${table}`);
    }
    for (const [object, privileges] of Object.entries(app)) if (!tables.includes(object)) assert.deepEqual(privileges, [], `${env.app.role} on ${object}`);
    const schema = async (role, nspname, privilege) => (await env.superuser.query('SELECT has_schema_privilege($1, $2, $3) AS ok', [role, nspname, privilege])).rows[0].ok;
    for (const nspname of ['public', ...SCHEMAS]) {
      // USAGE on public follows PUBLIC (no tables there); CREATE is what matters.
      if (nspname !== 'public') {
        assert.equal(await schema(env.app.role, nspname, 'USAGE'), true, `${env.app.role} USAGE ${nspname}`);
        assert.equal(await schema(env.readonly.role, nspname, 'USAGE'), nspname !== 'croupier_auth', `${env.readonly.role} USAGE ${nspname}`);
      }
      for (const role of [env.app.role, env.readonly.role, 'public']) assert.equal(await schema(role, nspname, 'CREATE'), false, `${role} CREATE ${nspname}`);
    }
    const database = (await env.superuser.query(`SELECT has_database_privilege($1, current_database(), 'CONNECT') AS connect,
      has_database_privilege($1, current_database(), 'CREATE') AS create`, [env.app.role])).rows[0];
    assert.deepEqual(database, { connect: true, create: false });
    const roles = (await env.superuser.query(`SELECT rolname, rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls AS elevated,
      rolcanlogin, rolconfig FROM pg_roles WHERE rolname IN ($1, $2) ORDER BY 1`, [env.app.role, env.readonly.role])).rows;
    assert.deepEqual(roles.map(row => [row.rolname, row.elevated, row.rolcanlogin]).sort(), [[env.app.role, false, true], [env.readonly.role, false, true]].sort());
    assert.deepEqual(roles.find(row => row.rolname === env.readonly.role).rolconfig, ['default_transaction_read_only=on']);
    if (name === 'production') {
      assert.ok(env.firstNotices.some(notice => /roles_other_owner.*moving_drift_control/.test(notice)), 'the migrator run names the table neondb_owner owns');
      assert.ok(env.firstNotices.some(notice => /roles_granted som neondb_owner: moving_drift_control$/.test(notice)));
      assert.ok(env.firstNotices.some(notice => /roles_absent_tables.*lissabon_profile_sessions, croupier_game\.lissabon_profiles/.test(notice)));
    }
    // The files pick the names from current_database(), and in the new database the migrator owns every table.
    assert.ok(env.firstNotices.includes(`roles_ready: migrator ${env.migrator.role}, app ${env.app.role}, readonly ${env.readonly.role}`), env.firstNotices.join('\n'));
    if (name === 'main') assert.equal(env.firstNotices.some(notice => notice.startsWith('roles_other_owner')), false);
    assert.equal(env.firstNotices.some(notice => notice.startsWith('roles_unlisted_tables')), false);

    // verify.sql before: production has no app role yet; the new database's app role (from step 1)
    // holds nothing yet; preview's app role is broader than the matrix.
    const deviations = results => results[4].rows;
    if (name === 'production') assert.ok(deviations(env.before).length === tables.length && deviations(env.before).every(row => row.app_exists === false));
    else if (name === 'main') assert.ok(deviations(env.before).length > 0 && deviations(env.before).every(row => row.app_exists === true && row.actual === ''));
    else assert.ok(deviations(env.before).some(row => row.table_name === 'transactions' && row.actual === 'SELECT, INSERT, UPDATE, DELETE'));
    // verify.sql after, as the read-only role itself: no deviations and the documented shape.
    const verify = await env.readonly.query(await source(FILES.verify));
    assert.equal(verify.length, 10);
    assert.deepEqual(deviations(verify), []);
    assert.deepEqual(verify[5].rows.map(row => [`${row.schema_name}.${row.table_name}`, row.privileges]), READONLY_TABLES.map(table => [table, 'SELECT']));
    assert.deepEqual(verify[2].rows.find(row => row.rolname === env.readonly.role), { rolname: env.readonly.role, writable_tables: '0',
      creatable_schemas: '0', write_all: false, neon_superuser: false, login: true });
    assert.equal(verify[9].rows[0].game_ledger > 0, true);
    // Readiness, as the read-only role, finds this database's app role and nothing to report.
    assert.deepEqual(await readAppGrants({ pool: env.readonly, matrix: MATRIX }),
      { status: 'checked', database: env.database, app: env.app.role, missing: [], extra: [], unlisted: [] });

    // A second run changes nothing.
    const before = [app, readonly, await aclSnapshot(env)];
    await applyRoleFiles(env);
    assert.deepEqual([await privilegeSnapshot(env, env.app.role), await privilegeSnapshot(env, env.readonly.role), await aclSnapshot(env)], before);
  });
}

test('every role file, verify.sql and readiness name the same roles per database', async () => {
  const databases = Object.keys(ROLE_NAMES).sort();
  assert.deepEqual(Object.values(ENVIRONMENTS).map(env => env.database).sort(), databases);
  for (const env of Object.values(ENVIRONMENTS)) assert.deepEqual(ROLE_NAMES[env.database], { migrator: env.migrator, app: env.app, readonly: env.readonly });
  const rows = text => [...text.matchAll(/\('([a-z_]+)', '([a-z_]+)', '([a-z_]+_app)', '([a-z_]+_readonly)'\)/g)]
    .map(([, database, migrator, app, readonly]) => [database, { migrator, app, readonly }]);
  for (const file of [FILES.roles, FILES.game, FILES.studio, FILES.verify]) {
    const found = rows(await source(file));
    assert.deepEqual([...new Set(found.map(([database]) => database))].sort(), databases, `${file} names every database`);
    for (const [database, names] of found) assert.deepEqual(names, ROLE_NAMES[database], `${file}: ${database}`);
  }
  // verify.sql's narrower lists (the app role, the read-only role or both) name every database too.
  const verify = await source(FILES.verify);
  const blocks = [...verify.matchAll(/WITH env\(database_name, ([a-z, ]+)\) AS \(VALUES([^;]*?\))\)/g)];
  assert.equal(blocks.length, verify.split('WITH env(').length - 1, 'every env list in verify.sql is read');
  for (const [, columns, body] of blocks) {
    const tuples = [...body.matchAll(/\(([^()]*)\)/g)].map(([, tuple]) => tuple.split(', ').map(value => value.replace(/^'|'$/g, '')));
    assert.deepEqual(tuples.map(([database]) => database).sort(), databases, `verify.sql env(${columns})`);
    for (const [database, ...names] of tuples) {
      assert.deepEqual(names, columns.split(', ').map(column => ROLE_NAMES[database][column]), `verify.sql env(${columns}): ${database}`);
    }
  }
});

test('scoutgaming_main: 01-roles.sql creates all three roles in a new database, and the grant files wait for the handover and the schema', async () => {
  const names = ROLE_NAMES.scoutgaming_main;
  const fresh = await createPgliteRoleDatabase({ database: 'scoutgaming_main', owner: 'neondb_owner',
    bootstrap: ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE CREATEDB'] });
  try {
    const neondb = fresh.as('neondb_owner'), migrator = fresh.as(names.migrator);
    await neondb.query(await source(FILES.roles));
    assert.deepEqual(fresh.notices.filter(notice => notice.startsWith('roles_')), [
      ...[names.migrator, names.app, names.readonly].map(role => `roles_created: ${role}`),
      `roles_ready: migrator ${names.migrator}, app ${names.app}, readonly ${names.readonly}`]);
    const roles = (await fresh.as(null).query(`SELECT rolname, rolcanlogin, rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls AS elevated
      FROM pg_roles WHERE rolname LIKE 'scoutgaming_main%' ORDER BY 1`)).rows;
    assert.deepEqual(roles, [names.app, names.migrator, names.readonly].map(rolname => ({ rolname, rolcanlogin: true, elevated: false })));
    // Readiness finds this database's app role; with no schema yet only schema USAGE is missing.
    assert.deepEqual(await readAppGrants({ pool: neondb, matrix: MATRIX }), { status: 'checked', database: 'scoutgaming_main', app: names.app,
      missing: SCHEMAS.map(schema => `${schema}:USAGE`), extra: [], unlisted: [] });
    // Before the handover: the grant files refuse, and CREATEROLE alone cannot hand the database over (PostgreSQL 16+).
    await assert.rejects(migrator.query(await source(FILES.game)), /roles_database_owner: scoutgaming_main_migrator/);
    await assert.rejects(neondb.query(`ALTER DATABASE scoutgaming_main OWNER TO ${names.migrator}`), /must be able to SET ROLE/);
    const memberships = async () => (await fresh.as(null).query(`SELECT a.admin_option, a.inherit_option, a.set_option FROM pg_auth_members a
      WHERE a.roleid = $1::regrole AND a.member = 'neondb_owner'::regrole ORDER BY 1, 2, 3`, [names.migrator])).rows;
    const before = await memberships();
    for (const statement of await handoverStatements()) await neondb.query(statement);
    assert.equal((await fresh.as(null).query('SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()')).rows[0].owner, names.migrator);
    assert.deepEqual(await memberships(), before, 'the handover gives back the SET it took');
    // Before the schema: both grant files refuse.
    await assert.rejects(migrator.query(await source(FILES.game)), /roles_schema_owner/);
    await assert.rejects(migrator.query(await source(FILES.studio)), /roles_schema_owner/);
  } finally { await fresh.end(); }
});

test('the role files refuse another database, the wrong runner and a console-created role', async () => {
  const env = await prepared('preview');
  await assert.rejects(env.neondb.query(await source(FILES.game)), /roles_run_as_migrator/);
  await assert.rejects(env.readonly.query(await source(FILES.studio)), /roles_run_as_owner/);
  await assert.rejects(env.app.query(await source(FILES.roles)), /roles_requires_createrole/);

  // Only the exact names in ROLE_NAMES count: a restore of preview or of the new production database
  // is refused, even on a branch whose cluster already has that environment's roles.
  const restores = [
    ['croupier_staging_restore', 'croupier_staging_migrator', ['CREATE ROLE croupier_game LOGIN', 'CREATE ROLE croupier_game_app LOGIN', 'GRANT neon_superuser TO croupier_game_app']],
    ['scoutgaming_main_restore', 'scoutgaming_main_migrator', ['CREATE ROLE scoutgaming_main_app LOGIN', 'CREATE ROLE scoutgaming_main_readonly LOGIN']],
  ];
  for (const [database, owner, roles] of restores) {
    const other = await createPgliteRoleDatabase({ database, owner,
      bootstrap: ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE', `CREATE ROLE ${owner} LOGIN`, ...roles] });
    try {
      for (const file of [FILES.roles, FILES.game, FILES.studio]) {
        await assert.rejects(other.as('neondb_owner').query(await source(file)), new RegExp(`_unknown_database: ${database}`), `${file} in ${database}`);
      }
      // Readiness skips the grant comparison in a restore database instead of guessing role names.
      assert.equal((await readAppGrants({ pool: other.as('neondb_owner'), matrix: MATRIX })).status, 'unknown_database');
    } finally { await other.end(); }
  }
  const consoleRole = await createPgliteRoleDatabase({ database: 'croupier_game', owner: 'croupier_game',
    bootstrap: ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE', 'CREATE ROLE croupier_game LOGIN',
      'CREATE ROLE croupier_game_app LOGIN', 'GRANT neon_superuser TO croupier_game_app'] });
  try {
    await assert.rejects(consoleRole.as('neondb_owner').query(await source(FILES.roles)), /roles_unsafe_role: croupier_game_app är medlem/);
    await assert.rejects(consoleRole.as('croupier_game').query(await source(FILES.game)), /roles_missing/);
  } finally { await consoleRole.end(); }
});

// Statement probes that PostgreSQL privilege-checks before touching any row.
const PROBES = Object.freeze({
  SELECT: table => `SELECT 1 FROM ${table} LIMIT 0`,
  INSERT: table => `INSERT INTO ${table} SELECT * FROM ${table} WHERE false`,
  UPDATE: (table, column) => `UPDATE ${table} SET ${ident(column)} = ${ident(column)} WHERE false`,
  DELETE: table => `DELETE FROM ${table} WHERE false`,
  TRUNCATE: table => `TRUNCATE ${table}`,
  LOCK: table => `SELECT 1 FROM ${table} WHERE false FOR UPDATE`,
});
async function probe(pool, sql) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    try { await client.query(sql); return true; } catch (error) { if (error.code === DENIED) return false; throw error; }
  } finally { await client.release(); }
}

// scoutgaming_main is left out here: its privileges equal the matrix exactly (above), and PostgreSQL enforces them the same way.
for (const name of ['production', 'preview']) {
  test(`${name}: PostgreSQL enforces the matrix for the app role and denies every write and all DDL to the read-only role`, async () => {
    const env = await prepared(name);
    const columns = (await env.superuser.query(`SELECT DISTINCT ON (n.nspname, c.relname) n.nspname || '.' || c.relname AS name, a.attname
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE n.nspname IN ('croupier_auth', 'croupier_game', 'croupier_studio') AND c.relkind = 'r' ORDER BY n.nspname, c.relname, a.attnum`)).rows;
    for (const { name: table, attname } of columns) {
      const granted = MATRIX.get(table);
      for (const [kind, statement] of Object.entries(PROBES)) {
        const sql = statement(table, attname);
        const expected = kind === 'LOCK' ? granted.includes('UPDATE') : granted.includes(kind);
        assert.equal(await probe(env.app, sql), expected, `${env.app.role}: ${sql}`);
        assert.equal(await probe(env.readonly, sql), kind === 'SELECT' && READONLY_TABLES.includes(table), `${env.readonly.role}: ${sql}`);
      }
    }
    for (const role of [env.app, env.readonly]) {
      for (const schema of ['public', ...SCHEMAS]) assert.equal(await probe(role, `CREATE TABLE ${schema}.role_probe (id int)`), false, `${role.role} CREATE TABLE in ${schema}`);
      assert.equal(await probe(role, 'CREATE SCHEMA role_probe'), false);
      for (const sql of ['ALTER TABLE croupier_game.players ADD COLUMN role_probe int', 'DROP TABLE croupier_studio.documents',
        'CREATE INDEX role_probe ON croupier_game.transactions (at)', 'ALTER TABLE croupier_auth.api_keys DISABLE TRIGGER api_keys_operator_immutable']) {
        assert.equal(await errorCode(role.query(sql)), DENIED, `${role.role}: ${sql}`);
      }
    }
  });
}

test('app role: the engine plays, pays, authenticates, journals partner rounds and keeps chat memory and probes', async () => {
  const env = await prepared('production'), pool = env.app;
  const store = createPostgresStore({ pool }), { db, boDb } = store;
  await db.assertInstalled();
  assert.deepEqual((await planGameMigrations({ pool })).pending, []);
  const actor = 'role-proof', password = 'Synthetic-Only-Password-4173', iso = new Date().toISOString();
  const admin = createPlayerAdministration({ db });
  const player = await admin.create({ username: 'role-proof', password, actor, reason: 'synthetic role proof' });
  const bets = [{ main: 5, pp: 0, tp: 0 }, ...Array.from({ length: 6 }, () => ({ main: 0, pp: 0, tp: 0 }))];
  const command = createPostgresNativeTableCommand({ pool: store.gamePool });
  await command({ id: player.id, op: 'start', version: 0, requestId: 'role-proof-start', bets });
  assert.equal((await db.prepare('SELECT balance FROM players WHERE id=?').get(player.id)).balance, 995);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM transactions WHERE player_id=? AND type='start'").get(player.id)).n, 1);

  // Back office: the account update fires bump_auth_epoch as the app role.
  const identity = craigIdentity(boDb), epoch = installBoAuthEpoch(boDb), salt = randomBytes(16).toString('hex');
  const userId = (await pool.query('INSERT INTO croupier_auth.users(username,salt,hash,role,created_at) VALUES($1,$2,$3,$4,$5) RETURNING id',
    ['role-proof-admin', salt, scryptSync(password, salt, 64).toString('hex'), 'admin', iso])).rows[0].id;
  assert.equal((await identity.authenticate('role-proof-admin', password)).id, userId);
  await boDb.prepare('UPDATE users SET role=? WHERE id=?').run('reader', userId);
  assert.equal(await epoch(userId), 1);

  // Partner API: Studio stores the company-bound key (game-012); the engine credits, plays and journals.
  const key = { id: randomUUID(), key: 'synthetic-role-key', secret: 'synthetic-role-secret' };
  await boDb.prepare('INSERT INTO api_keys (id,name,key,secret,scopes,created_at,operator_id) VALUES (?,?,?,?,?,?,?)')
    .run(key.id, 'Role proof', key.key, key.secret, JSON.stringify(['play', 'wallet', 'history']), iso, 'role-proof-company');
  const origin = 'https://partner.example.invalid';
  const partner = installPartnerApi({ db, boDb, shoeCommand, newGame, getPlayer: id => db.prepare('SELECT * FROM players WHERE id=?').get(id),
    logTx: (id, type, amount, currency, meta) => db.prepare('INSERT INTO transactions(player_id,type,amount,currency,meta,at) VALUES(?,?,?,?,?,?)')
      .run(id, type, amount, currency, meta, new Date().toISOString()),
    jwtSign: () => 'synthetic', publicUrl: origin, root: '.' });
  const signed = async (path, input) => {
    const body = JSON.stringify(input), ts = String(Math.floor(Date.now() / 1000)), url = new URL(origin + path);
    const response = { writeHead(status) { this.status = status; }, end(text = '') { this.body = text; } };
    await partner.handle({ url: url.pathname, method: 'POST', headers: { host: url.host, 'x-api-key': key.key, 'x-timestamp': ts,
      'x-signature': createHmac('sha256', key.secret).update(`${ts}.POST.${path}.${body}`).digest('hex') },
    socket: { encrypted: true, remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { yield body; } }, response, url.pathname);
    return { status: response.status, json: JSON.parse(response.body) };
  };
  assert.equal((await signed('/api/v1/demo-credit', { playerId: 'synthetic-partner', amount: 100 })).status, 200);
  const round = { playerId: 'synthetic-partner', op: 'start', requestId: 'role-proof-partner', version: 0, bets };
  assert.equal((await signed('/api/v1/table', round)).status, 200);
  assert.equal((await signed('/api/v1/history', { playerId: 'synthetic-partner' })).json.count, 1);
  await boDb.prepare('UPDATE api_keys SET wallet_url=?, last_used=? WHERE id=?').run(null, iso, key.id);
  // game-012's trigger has EXECUTE revoked from PUBLIC; it still runs for the app role.
  await assert.rejects(pool.query("UPDATE croupier_auth.api_keys SET operator_id='other-company' WHERE id=$1", [key.id]), /api_key_operator_immutable/);

  // Chat memory and probes.
  const memory = await createPlayerChatMemory(db), scope = { playerId: player.id, dealerId: 'astrid' };
  const pending = await memory.begin({ ...scope, requestId: 'role-chat-1', message: 'Retain this synthetic history' });
  await pending.commit({ kind: 'generatedText', exactText: 'Synthetic response' });
  assert.equal((await memory.profile(scope)).history.length, 2);
  const probes = await createPlayerProbeStore(db, memory, { random: () => 0 });
  const policy = { ...createDefaultProbePolicy(), mode: 'automatic', probability: 1, inactivityMs: 0, cooldownMs: 0, maxPerHour: 10 };
  const flags = { present: true, quiet: true, typing: false, enabled: true, sound: true };
  await probes.observe(scope, { owner: 'role-owner', tab: 'role-tab', flags, policy, revision: 'role-policy' });
  const reserved = await probes.reserve(scope, { requestId: 'role-probe-1', owner: 'role-owner', tab: 'role-tab', policy, revision: 'role-policy', quiet: true });
  assert.equal(reserved.reason, 'reserved');
  await probes.generated(scope, reserved.ticket, { speak: true, text: 'A synthetic initiative.', topicId: 'role-topic', memoryIds: [] });
  assert.equal(await probes.finish(scope, reserved.ticket, 'playing'), true);
  assert.equal(await probes.finish(scope, reserved.ticket, 'played'), true);
  await memory.forget(scope);
  assert.equal((await memory.profile(scope)).history.length, 0);

  // Account lifecycle: block, reactivate and close after the round is cleared.
  await admin.setStatus({ playerId: player.id, status: 'blocked', actor, reason: 'synthetic block' });
  await admin.setStatus({ playerId: player.id, status: 'active', actor, reason: 'synthetic reactivate' });
  await db.prepare('UPDATE blackjack_tables SET state=? WHERE player_id=?').run(JSON.stringify({ version: 1, shoe: null, round: null, paid: false, last: null }), player.id);
  await admin.setStatus({ playerId: player.id, status: 'closed', actor, reason: 'synthetic close' });
  assert.equal((await db.prepare('SELECT status FROM players WHERE id=?').get(player.id)).status, 'closed');
  // The wallet journal is append-only for the app role.
  assert.equal(await errorCode(pool.query('UPDATE croupier_game.transactions SET amount=0')), DENIED);
  assert.equal(await errorCode(pool.query('DELETE FROM croupier_game.transactions')), DENIED);
});

test('app role: a shared-table hand settles through the coordinator and the demo wallet', async () => {
  const env = await prepared('preview'), pool = env.app, ROOM = 'role-room';
  for (const id of ['alice', 'bob']) await pool.query('INSERT INTO croupier_game.players(id,name,balance,created_at) VALUES($1,$2,$3,$4)',
    [id, `Synthetic ${id}`, 1000, '2026-11-03T00:00:00.000Z']);
  const store = createPostgresTableStore({ pool, walletMode: 'demo' });
  await store.assertInstalled();
  await store.config.publish(ROOM, 'v1', structuredClone(DEFAULT_CONFIG));
  let time = 1_800_000_000_000, n = 0;
  const table = createTableCoordinator({ store, clock: { now: () => time }, random: deterministicRandom('role-room') });
  const snap = who => table.snapshot(ROOM, who);
  const send = (who, op, fields = {}) => table.command({ actorId: who }, { roomId: ROOM, op, commandId: `c${++n}`, ...fields });
  const drain = async () => { for (let i = 0; i < 100; i++) { const due = await table.dueTicks(); if (!due.length) return; for (const d of due) await table.tick(d); } };
  const joined = await snap('alice');
  await send('alice', 'join', { seats: [1], seatGens: { 1: joined?.seatGen[1] ?? 0 }, memberGen: joined?.me.memberGen ?? 0 });
  const window = await snap('alice');
  await send('alice', 'bet', { seat: 1, field: 'main', chip: 5, windowId: window.windowId });
  await send('alice', 'ready', { windowId: window.windowId });
  let state;
  for (let i = 0; i < 40; i++) {
    state = await snap('alice');
    if (state.phase === 'settled') break;
    const hand = state.round?.hands?.[state.round.active];
    if (state.phase === 'round' && state.round.phase === 'decisions' && hand) {
      time = Math.max(time, state.plan.turnAt);
      await send(state.owners[hand.box], 'act', { action: 'stand', roundId: state.roundId, turnSeq: state.turnSeq, box: hand.box, handIndex: state.round.active });
      continue;
    }
    time = Math.max(time, state.plan?.endAt ?? time, state.actionDeadline ?? time); await drain();
  }
  assert.equal(state.phase, 'settled');
  const audit = (await pool.query('SELECT count(*)::integer AS n FROM croupier_game.shared_table_audit WHERE room_id=$1', [ROOM])).rows[0].n;
  assert.ok(audit > 0);
  assert.ok((await pool.query("SELECT count(*)::integer AS n FROM croupier_game.transactions WHERE player_id='alice'")).rows[0].n > 0, 'the stake and the settlement are journalled');
  assert.equal((await pool.query('SELECT count(*)::integer AS n FROM croupier_game.shared_wallet_reservations')).rows[0].n, 0, 'reservations are released');
});

test('app role: Studio publishes a company package, saves a draft and passes its startup schema check', async () => {
  const env = await prepared('production'), pool = env.app, scope = { environment: 'qa', workspaceId: 'role-proof' }, actor = 'role-proof';
  const plan = await planStudioMigrations({ pool });
  assert.equal(plan.target.role, env.app.role);
  assert.deepEqual(plan.pending, []);
  const store = await createOperatorStore({ sql: pool, scope });
  await store.createOperator({ operatorId: 'north', slug: 'north', name: 'Bolag north', status: 'active', actor });
  const published = await store.publishPackage({ actor, operatorId: 'north', expectedRevision: null, lanes: ['lane-a'], games: ['blackjack'],
    tables: [], rooms: [], branding: { name: 'north' } });
  assert.equal(published.revision, 1);
  await store.saveBrandingDraft({ operatorId: 'north', actor, expectedDraftRevision: 0, expectedPackageRevision: 1, branding: { color: '#112233' } });
  assert.ok(await store.getBrandingDraft('north'));
  assert.ok((await pool.query("SELECT count(*)::integer AS n FROM croupier_studio.operator_audit_events WHERE operator_id='north'")).rows[0].n > 0);
  // Published packages are immutable for the app role; only permanent company deletion removes them.
  assert.equal(await errorCode(pool.query('UPDATE croupier_studio.operator_packages SET branding=branding')), DENIED);
  assert.equal(await errorCode(pool.query('UPDATE croupier_studio.audit_events SET actor=actor')), DENIED);
  assert.equal(await errorCode(pool.query("INSERT INTO croupier_studio.storage_migrations(version,checksum,structure_checksum) VALUES ('999','x','y')")), DENIED);
});

test('read-only role: readiness reads both ledgers and the package count; --apply and every write fail', async () => {
  const env = await prepared('preview');
  const ready = await checkMigrationReadiness({ pool: env.readonly, planGame: planGameMigrations });
  assert.equal(ready.exitCode, 0);
  assert.equal(ready.role, env.readonly.role);
  assert.deepEqual(ready.optionalPending, ['016', '018', '019', '021', '022']);
  assert.deepEqual(await countPackagesWithoutRooms({ pool: env.readonly }), { total: 0, scopes: [] });
  const ledger = async () => (await env.migrator.query('SELECT version FROM croupier_studio.storage_migrations ORDER BY version')).rows;
  const before = await ledger();
  const applied = await checkMigrationReadiness({ pool: env.readonly, apply: true, confirm: true, planGame: planGameMigrations });
  assert.equal(applied.exitCode, 2);
  assert.deepEqual(await ledger(), before, 'nothing was applied as the read-only role');
  // The same apply as the migrator works: the ledger owner runs DDL.
  const migrated = await checkMigrationReadiness({ pool: env.migrator, apply: true, confirm: true, only: ['016'], planGame: planGameMigrations });
  assert.equal(migrated.exitCode, 0);
  assert.deepEqual(migrated.appliedNow, ['016']);
  // 016 has no GRANT (Studio sources may not contain one); default privileges give the app role DML.
  assert.deepEqual((await privilegeSnapshot(env, env.app.role))['croupier_studio.moving_drift_control'], ['SELECT', 'INSERT', 'UPDATE', 'DELETE']);
  assert.deepEqual((await privilegeSnapshot(env, env.readonly.role))['croupier_studio.moving_drift_control'], []);
  // Re-running Studio's file narrows the new table to its matrix row.
  await env.migrator.query(await source(FILES.studio));
  assert.deepEqual((await privilegeSnapshot(env, env.app.role))['croupier_studio.moving_drift_control'], MATRIX.get('croupier_studio.moving_drift_control'));
});

test('a table without a matrix row keeps the app role\'s default privileges and is named in a notice', async () => {
  const env = await prepared('production');
  await env.migrator.query('CREATE TABLE croupier_game.role_future (id text PRIMARY KEY, serial_id bigserial)');
  try {
    const expected = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
    assert.deepEqual((await privilegeSnapshot(env, env.app.role))['croupier_game.role_future'], expected);
    assert.deepEqual((await privilegeSnapshot(env, env.readonly.role))['croupier_game.role_future'], []);
    await env.app.query("INSERT INTO croupier_game.role_future(id) VALUES ('serial default uses the sequence')");
    env.cluster.notices.length = 0;
    await env.migrator.query(await source(FILES.game));
    assert.ok(env.cluster.notices.some(notice => /roles_unlisted_tables.*croupier_game\.role_future/.test(notice)));
    assert.deepEqual((await privilegeSnapshot(env, env.app.role))['croupier_game.role_future'], expected);
    // Studio's runner does not insist on the migrator; production applied 016 as neondb_owner.
    await env.neondb.query('CREATE TABLE croupier_studio.role_future_owner (id text PRIMARY KEY)');
    assert.deepEqual((await privilegeSnapshot(env, env.app.role))['croupier_studio.role_future_owner'], expected);
    assert.deepEqual((await privilegeSnapshot(env, env.readonly.role))['croupier_studio.role_future_owner'], []);
  } finally {
    await env.migrator.query('DROP TABLE croupier_game.role_future');
    await env.neondb.query('DROP TABLE IF EXISTS croupier_studio.role_future_owner');
  }
});

// psql's \password and Neon's reset send only a SCRAM verifier. The file has no statement, so a
// password never sits in statement text that pg_stat_statements keeps.
function scramVerifier(secret, salt = randomBytes(16), iterations = 4096) {
  const salted = pbkdf2Sync(secret.normalize('NFKC'), salt, iterations, 32, 'sha256');
  const hmac = (key, text) => createHmac('sha256', key).update(text).digest();
  const stored = createHash('sha256').update(hmac(salted, 'Client Key')).digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${stored.toString('base64')}:${hmac(salted, 'Server Key').toString('base64')}`;
}
test('passwords: 02-password.sql holds no statement, and a pre-hashed SCRAM verifier is stored as sent', async () => {
  const text = await source(FILES.password);
  assert.equal(text.split('\n').filter(line => line.trim() && !line.trim().startsWith('--')).length, 0, '02-password.sql is instructions only');
  assert.match(text, /\\password croupier_game_app/);
  assert.match(text, /pg_stat_statements_reset\(\)/);
  const doc = await source('docs/operations/DATABASE-ROLES.md');
  assert.match(doc, /\\password croupier_staging_readonly/);
  assert.match(doc, /pg_stat_statements_reset\(\)/);
  assert.doesNotMatch(doc, /`02-password\.sql`\)/, 'no step runs 02-password.sql');
  const env = await prepared('preview'), secret = randomBytes(32).toString('base64url'), verifier = scramVerifier(secret);
  // What psql sends for \password: ALTER ROLE with the verifier as the literal.
  await env.neondb.query(`ALTER ROLE ${ident(env.readonly.role)} PASSWORD '${verifier}'`);
  assert.equal((await env.superuser.query('SELECT rolpassword FROM pg_authid WHERE rolname = $1', [env.readonly.role])).rows[0].rolpassword, verifier);
});

test('readiness: the app role is compared with the matrix, silent before the switch and red when a PR widens the matrix first', async () => {
  // Production before the switch: no app role, so nothing to compare and nothing blocks.
  const before = await createPgliteRoleDatabase({ database: 'croupier_game', owner: 'croupier_game', bootstrap: ['CREATE ROLE croupier_game LOGIN'] });
  try {
    const state = await readAppGrants({ pool: before.as('croupier_game'), matrix: MATRIX });
    assert.deepEqual(state, { status: 'role_missing', database: 'croupier_game', app: 'croupier_game_app', missing: [], extra: [], unlisted: [] });
    assert.deepEqual(grantLines({ ...state, role: state.app }), ['roles_app_missing croupier_game_app: grantkontrollen väntar på rollbytet (docs/operations/DATABASE-ROLES.md)']);
  } finally { await before.end(); }

  const env = await prepared('production'), planGame = planGameMigrations;
  const ready = await checkMigrationReadiness({ pool: env.readonly, planGame, planGrants: planAppGrants });
  assert.equal(ready.exitCode, 0);
  assert.deepEqual(ready.grants, { status: 'checked', role: env.app.role, missing: [], extra: [], unlisted: [], ready: true });
  assert.deepEqual(readinessOutput(ready).grants, { status: 'checked', role: env.app.role, missing: [] });

  // A PR that lets Studio update materials: its matrix asks for UPDATE before the grant file ran.
  const widenedStudio = (await source(FILES.studio)).replace(/\('operator_materials',(\s*)'SELECT, INSERT'\)/, "('operator_materials',$1'SELECT, INSERT, UPDATE')");
  assert.notEqual(widenedStudio, await source(FILES.studio));
  const widened = new Map(MATRIX).set('croupier_studio.operator_materials', ['SELECT', 'INSERT', 'UPDATE']);
  const planWidened = ({ pool }) => planAppGrants({ pool, matrix: widened });
  const red = await checkMigrationReadiness({ pool: env.readonly, planGame, planGrants: planWidened });
  assert.equal(red.exitCode, 1);
  assert.equal(red.ready, false);
  assert.deepEqual(red.grants.missing, ['croupier_studio.operator_materials:UPDATE']);
  assert.match(red.message, /^Approllen croupier_game_app saknar croupier_studio\.operator_materials:UPDATE\. Kör ops\/neon-game\/roles\/03-grants\.sql och ops\/neon-studio\/roles\/01-grants\.sql i miljön innan merge/);
  assert.equal(await errorCode(env.app.query('UPDATE croupier_studio.operator_materials SET operator_id = operator_id WHERE false')), DENIED, 'merged now, runtime would get 42501');
  try {
    // Jakob runs the PR's Studio file as the migrator before merge: readiness turns green.
    await env.migrator.query(widenedStudio);
    const green = await checkMigrationReadiness({ pool: env.readonly, planGame, planGrants: planWidened });
    assert.equal(green.exitCode, 0);
    assert.deepEqual(green.grants.missing, []);
    // Until the PR merges, main's matrix is narrower: reported, never blocking.
    const extra = await checkMigrationReadiness({ pool: env.readonly, planGame, planGrants: planAppGrants });
    assert.equal(extra.exitCode, 0);
    assert.deepEqual(grantLines(extra.grants), ['roles_app_extra croupier_game_app: croupier_studio.operator_materials:UPDATE']);
  } finally {
    await env.migrator.query(await source(FILES.studio));
  }
  assert.deepEqual((await readAppGrants({ pool: env.readonly, matrix: MATRIX })).extra, []);
  // Schema USAGE and a serial sequence behind an INSERT count too: both would be 42501 at runtime.
  await env.migrator.query('CREATE TABLE croupier_game.role_serial (id bigserial PRIMARY KEY)');
  try {
    await env.migrator.query(`REVOKE USAGE ON SEQUENCE croupier_game.role_serial_id_seq FROM ${env.app.role}; REVOKE USAGE ON SCHEMA croupier_auth FROM ${env.app.role}`);
    const withSerial = new Map(MATRIX).set('croupier_game.role_serial', ['SELECT', 'INSERT']);
    assert.deepEqual((await readAppGrants({ pool: env.readonly, matrix: withSerial })).missing, ['croupier_auth:USAGE', 'croupier_game.role_serial_id_seq:USAGE']);
  } finally {
    await env.migrator.query('DROP TABLE croupier_game.role_serial');
    await env.migrator.query(await source(FILES.game));
  }
  assert.deepEqual((await readAppGrants({ pool: env.readonly, matrix: MATRIX })).missing, []);
  // An unreadable grant report is a safe exit 2, never a pass.
  const broken = await checkMigrationReadiness({ pool: env.readonly, planGame, planGrants: async () => ({ status: 'checked', app: env.app.role, missing: ['x; DROP'], extra: [], unlisted: [] }) });
  assert.equal(broken.exitCode, 2);
  assert.equal(broken.code, 'migration_check_grants_unreadable');
});

test('the release rule for grants stands in the publishing order, the delivery guide and the role guide', async () => {
  const rule = /en PR som vidgar matrisen kräver att grant-filen körts i preview och produktion före merge/i;
  for (const file of ['START-HERE.md', 'docs/operations/CLOUD-DELIVERY.md', 'docs/operations/DATABASE-ROLES.md']) {
    assert.match((await source(file)).replace(/\*\*/g, ''), rule, file);
  }
  const start = await source('START-HERE.md');
  const order = start.slice(start.indexOf('## Publiceringsordning'), start.indexOf('2. Merge till `main`'));
  assert.match(order, rule, 'the rule precedes the merge step');
});

// A restore runs as croupier_game. Default privileges FOR ROLE neondb_owner (Studio's file run as
// neondb_owner) and FOR ROLE cloud_admin (Neon) cannot be recreated by it, so the guide's list
// filter must drop exactly those, and its step 6 must recreate neondb_owner's.
test('restore: the guide keeps only default privileges croupier_game can set and step 6 recreates the rest', async () => {
  const guide = await source('docs/operations/ENVIRONMENT-RESTORATION.md');
  const program = /pg_restore --list <dump> \| awk -v keep=croupier_game '([^']+)'/.exec(guide)?.[1];
  assert.equal(program, '!/ DEFAULT ACL / || $NF == keep', 'step 5 filters the list with awk, keeping the restore role');
  const env = await prepared('production');
  const owners = (await env.superuser.query('SELECT DISTINCT pg_get_userbyid(defaclrole) AS role FROM pg_default_acl ORDER BY 1')).rows.map(row => row.role);
  assert.deepEqual(owners, ['croupier_game', 'neondb_owner']);
  // What pg_restore --list prints for those entries, plus Neon's own and an ordinary table line.
  const list = [
    '; Archive created at 2026-11-04', '4001; 1259 16400 TABLE croupier_studio documents croupier_game',
    ...owners.flatMap(role => ['TABLES', 'SEQUENCES'].map((kind, i) => `${4100 + i}; 826 1640${i} DEFAULT ACL croupier_studio DEFAULT PRIVILEGES FOR ${kind} ${role}`)),
    '4200; 826 16500 DEFAULT ACL - DEFAULT PRIVILEGES FOR TABLES cloud_admin', '4201; 826 16501 DEFAULT ACL public DEFAULT PRIVILEGES FOR SEQUENCES cloud_admin',
  ].join('\n') + '\n';
  // awk where it exists (CI, Git Bash); otherwise the same program in JavaScript, which the exact
  // string check above pins.
  const awk = spawnSync('awk', ['-v', 'keep=croupier_game', program], { input: list, encoding: 'utf8' });
  const kept = (awk.error?.code === 'ENOENT'
    ? list.split('\n').filter(line => !line.includes(' DEFAULT ACL ') || line.split(/\s+/).at(-1) === 'croupier_game').join('\n')
    : (assert.equal(awk.status, 0, awk.stderr), awk.stdout)).trim().split('\n');
  assert.deepEqual(kept.filter(line => line.includes(' DEFAULT ACL ')).map(line => line.split(' ').at(-1)), ['croupier_game', 'croupier_game']);
  assert.ok(kept.includes('4001; 1259 16400 TABLE croupier_studio documents croupier_game'));
  // Why: croupier_game can set its own default privileges but not neondb_owner's.
  assert.equal(await errorCode(env.migrator.query(`ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA croupier_studio GRANT SELECT ON TABLES TO ${env.app.role}`)), DENIED);
  // Step 6 run as neondb_owner restores exactly what the role files made.
  const statements = [...guide.matchAll(/ALTER DEFAULT PRIVILEGES IN SCHEMA croupier_studio GRANT [A-Z, ]+ ON (?:TABLES|SEQUENCES) TO croupier_game_app;/g)].map(match => match[0]);
  assert.equal(statements.length, 2);
  const before = await aclSnapshot(env);
  await env.neondb.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA croupier_studio REVOKE ALL ON TABLES FROM ${env.app.role}; ALTER DEFAULT PRIVILEGES IN SCHEMA croupier_studio REVOKE ALL ON SEQUENCES FROM ${env.app.role}`);
  assert.notDeepEqual(await aclSnapshot(env), before);
  for (const statement of statements) await env.neondb.query(statement);
  assert.deepEqual(await aclSnapshot(env), before);
});

// The matrix's writes are exactly what the runtime code writes: the engine (services/game), Studio
// (apps/studio outside the browser client), the shared packages and the DML tools Jakob runs as the
// app role (ops/neon-studio runners, tools/republish-rooms.mjs). SQL is read from string literals.
const RUNTIME = Object.freeze(['apps/studio', 'apps/web', 'apps/speech', 'packages', 'services/game', 'ops/neon-studio', 'tools/republish-rooms.mjs']);
const MIGRATOR_ONLY = new Set(['ops/neon-studio/migrations.mjs']);
// Table names built at runtime: each list is the code's own array at that call site.
const DYNAMIC = Object.freeze({
  'apps/studio/lib/permanent-deletion-api.mjs': { DELETE: ['croupier_studio.operator_branding_drafts', 'croupier_studio.operator_audit_events',
    'croupier_studio.operator_packages', 'croupier_studio.operator_memberships', 'croupier_studio.operator_roles',
    'croupier_studio.operator_material_policies', 'croupier_studio.operator_ai_attempts'] },
  'packages/storage/server/player-administration.mjs': { DELETE: ['croupier_game.player_sessions', 'croupier_game.preview_sessions'] },
  'services/game/games/blackjack/presentation/postgres-receiver.mjs': { INSERT: ['croupier_game.shared_table_presentation_receiver'],
    UPDATE: ['croupier_game.shared_table_presentation_receiver'] },
});
// Writes made by trigger functions, which run with the privileges of the role that fired them.
const TRIGGERS = Object.freeze({ 'croupier_game.players': ['UPDATE'], 'croupier_auth.bo_auth_epochs': ['INSERT', 'UPDATE'] });

// A regex literal may contain quotes, so a '/' after an operator or keyword starts one.
const REGEX_BEFORE = /(?:^|[(,=:[!&|?{};+\-*%<>~^])$|(?:^|[^\w$.])(?:return|typeof|case|in|of|new|delete|void|throw|await|yield)$/;
function literals(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2); if (i < 0) break; i++; continue; }
    if (c === '/' && REGEX_BEFORE.test(text.slice(Math.max(0, i - 12), i).trimEnd())) {
      let j = i + 1, klass = false;
      while (j < text.length && text[j] !== '\n' && (klass || text[j] !== '/')) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === '[') klass = true; else if (text[j] === ']') klass = false;
        j++;
      }
      i = j; continue;
    }
    if (c !== "'" && c !== '"' && c !== '`') continue;
    let j = i + 1, value = '', depth = 0;
    while (j < text.length && (depth > 0 || text[j] !== c) && (c === '`' || text[j] !== '\n')) {
      if (text[j] === '\\') { value += text[j + 1] ?? ''; j += 2; continue; }
      if (c === '`' && text[j] === '$' && text[j + 1] === '{') { depth++; value += '${'; j += 2; continue; }
      if (depth > 0 && text[j] === '{') depth++;
      if (depth > 0 && text[j] === '}') depth--;
      value += text[j++];
    }
    out.push(value); i = j;
  }
  return out;
}
// Every SQL keyword in a file must lie inside a literal the scan read; otherwise a regex or
// comment desynchronized it and the check below would miss that file's statements.
const SQL_KEYWORDS = /\bINSERT\s+INTO\s+\S|\bDELETE\s+FROM\s+\S|\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b|\bFOR\s+(?:KEY\s+)?SHARE\b|\bON\s+CONFLICT\b|\bUPDATE\s+\S+\s+SET\b/g;
const keywordCount = text => (text.replace(/\s+/g, ' ').match(SQL_KEYWORDS) ?? []).length;

function runtimeNeeds() {
  const byName = new Map();
  for (const name of MATRIX.keys()) {
    const table = name.split('.')[1];
    byName.set(table, byName.has(table) ? null : name);
  }
  const needs = new Map([...MATRIX.keys()].map(name => [name, new Set()]));
  const add = (file, privilege, schema, table) => {
    if (table.startsWith('${')) {
      if (privilege === 'SELECT') return; // Reads of a constant table name (partner-game-readout) are found where it is defined.
      const listed = DYNAMIC[file]?.[privilege === 'LOCK' ? 'UPDATE' : privilege];
      assert.ok(listed, `${file}: ${privilege} on a runtime table name; list it in DYNAMIC`);
      for (const name of listed) needs.get(name).add(privilege === 'LOCK' ? 'UPDATE' : privilege);
      return;
    }
    const name = schema && !schema.startsWith('${') ? `${schema}.${table}` : byName.get(table);
    if (!name || !needs.has(name)) return; // Not a product table (a CTE, a temporary name or a word in text).
    needs.get(name).add(privilege === 'LOCK' ? 'UPDATE' : privilege);
  };
  const files = execFileSync('git', ['ls-files', '--', ...RUNTIME], { cwd: root, encoding: 'utf8' }).split('\n')
    .filter(file => /\.(?:mjs|js|cjs|ts|tsx)$/.test(file) && !/(?:^|\/)test\//.test(file) && !/\.test\.[a-z]+$/.test(file)
      && !file.startsWith('apps/studio/client/') && !file.startsWith('services/game/public/') && !MIGRATOR_ONLY.has(file));
  const ref = String.raw`(?:(croupier_[a-z]+|\$\{[^}]+\})\.)?([a-z_][a-z0-9_]*|\$\{[^}]+\})`;
  for (const file of files) {
    const text = readFileSync(new URL(file, root), 'utf8'), parts = literals(text);
    assert.equal(parts.reduce((sum, part) => sum + keywordCount(part), 0), keywordCount(text), `${file}: the literal scan lost SQL; check regex literals and comments`);
    for (const raw of parts) {
      const sql = raw.replace(/\s+/g, ' ');
      for (const [, schema, table] of sql.matchAll(new RegExp(String.raw`\b(?:FROM|JOIN|INTO|UPDATE)\s+${ref}`, 'g'))) add(file, 'SELECT', schema, table);
      for (const [, schema, table] of sql.matchAll(new RegExp(String.raw`\bINSERT\s+INTO\s+${ref}`, 'g'))) {
        add(file, 'INSERT', schema, table);
        if (/\bON\s+CONFLICT\b[\s\S]*?\bDO\s+UPDATE\b/.test(sql)) add(file, 'UPDATE', schema, table);
      }
      for (const [, schema, table] of sql.matchAll(new RegExp(String.raw`\bUPDATE\s+${ref}(?:\s+(?:AS\s+)?[a-z_]+)?\s+SET\b`, 'g'))) add(file, 'UPDATE', schema, table);
      for (const [, schema, table] of sql.matchAll(new RegExp(String.raw`\bDELETE\s+FROM\s+${ref}`, 'g'))) add(file, 'DELETE', schema, table);
      if (/\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b|\bFOR\s+(?:KEY\s+)?SHARE\b/.test(sql)) {
        for (const [, schema, table] of sql.matchAll(new RegExp(String.raw`\b(?:FROM|JOIN)\s+${ref}`, 'g'))) add(file, 'LOCK', schema, table);
      }
      assert.doesNotMatch(sql, /\bTRUNCATE\s+(?:TABLE\s+)?(?:croupier_|\$\{)|\bLOCK\s+TABLE\b/, `${file}: TRUNCATE and LOCK TABLE need privileges the app role does not have`);
    }
  }
  for (const [name, privileges] of Object.entries(TRIGGERS)) for (const privilege of privileges) needs.get(name).add(privilege);
  return needs;
}

test('the matrix is exactly what the runtime code reads and writes', () => {
  const needs = runtimeNeeds();
  for (const [name, granted] of MATRIX) {
    const used = needs.get(name);
    if (used.size && !used.has('SELECT')) used.add('SELECT'); // A write's WHERE, RETURNING or lock reads the table.
    const order = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
    assert.deepEqual(order.filter(p => used.has(p)), granted, `${name}: the code uses ${[...used].join(', ') || 'nothing'}`);
  }
});
