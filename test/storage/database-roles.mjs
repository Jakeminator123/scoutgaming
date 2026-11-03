// Databasrollerna (docs/operations/DATABASE-ROLES.md): ops/neon-game/roles och ops/neon-studio/roles
// körs oförändrade på PGlite (PostgreSQL 18, samma som Neon) i databaserna croupier_game och
// croupier_staging, med migratorn som ägare och rollerna skapade av en CREATEROLE-roll som
// neondb_owner. Proven visar exakt matris och idempotens i båda miljöerna, att motorns och
// Studios skrivvägar fungerar som approllen, att läsrollen läser readiness men inte kan skriva,
// att default privileges täcker en ny tabell och att matrisen är exakt det koden skriver.
// PGlite har en session: inloggning, lösenord, Neons pooler och rollens ALTER ROLE SET
// (gäller vid inloggning) provas inte här; verify.sql kontrollerar dem i Neon.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID, scryptSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createPgliteRoleDatabase } from '../fixtures/pglite-roles.mjs';
import { GAME_MIGRATIONS } from '../fixtures/pglite-pool.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../ops/neon-studio/migrations.mjs';
import { planGameMigrations } from '../../ops/neon-game/migrations.mjs';
import { checkMigrationReadiness, countPackagesWithoutRooms } from '../../tools/check-migration-readiness.mjs';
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
});
const SCHEMAS = Object.freeze(['croupier_auth', 'croupier_game', 'croupier_studio']);
const READONLY_TABLES = Object.freeze(['croupier_game.storage_migrations', 'croupier_studio.operator_packages', 'croupier_studio.storage_migrations']);
const DENIED = '42501';
const sha256 = text => createHash('sha256').update(text).digest('hex');
const ident = name => '"' + name.replaceAll('"', '""') + '"';
const errorCode = async promise => { try { await promise; return null; } catch (error) { return error.code ?? error.message; } };

// The matrix exactly as each file states it. All three copies must agree.
function matrixRows(text, studioOnly) {
  const rows = new Map();
  const pattern = studioOnly ? /\('([a-z_]+)',\s*'([A-Z, ]*)'\)/g : /\('(croupier_[a-z]+)',\s*'([a-z_]+)',\s*'([A-Z, ]*)'\)/g;
  for (const match of text.matchAll(pattern)) {
    const [name, privileges] = studioOnly ? ['croupier_studio.' + match[1], match[2]] : [match[1] + '.' + match[2], match[3]];
    assert.equal(rows.has(name), false, `${name} appears twice in one matrix`);
    rows.set(name, privileges ? privileges.split(', ') : []);
  }
  return rows;
}
const MATRIX = await (async () => {
  const game = matrixRows(await source(FILES.game), false), studio = matrixRows(await source(FILES.studio), true);
  return new Map([...game, ...studio].sort(([a], [b]) => a.localeCompare(b)));
})();

async function runScript(pool, sql) {
  const client = await pool.connect();
  try { await client.query(sql); } finally { await client.release(); }
}

// One database per environment, shaped like Neon on 2026-11-03: the migrator owns everything,
// neondb_owner (CREATEROLE, pg_read_all_data via neon_superuser in Neon) creates roles. Production
// also has Studio 016's table owned by neondb_owner and game-011 applied; preview still has the
// broad croupier_staging_app (DML on every table, SELECT on the ledgers) and lacks 016-022's tables.
async function environment(name) {
  const env = ENVIRONMENTS[name], preview = name === 'preview';
  const bootstrap = ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE CREATEDB',
    'GRANT pg_read_all_data TO neondb_owner', `CREATE ROLE ${ident(env.migrator)} LOGIN`];
  if (preview) bootstrap.push(`CREATE ROLE ${ident(env.app)} LOGIN NOINHERIT`);
  const cluster = await createPgliteRoleDatabase({ database: env.database, owner: env.migrator, bootstrap });
  const superuser = cluster.as(null), migrator = cluster.as(env.migrator), neondb = cluster.as('neondb_owner');
  // The pre-PostgreSQL-15 default that let every role create objects in public.
  await superuser.query('GRANT CREATE ON SCHEMA public TO PUBLIC');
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
  } else {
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
  const verify = matrixRows(await source(FILES.verify), false);
  assert.deepEqual([...verify.keys()].sort(), [...MATRIX.keys()]);
  for (const [name, privileges] of MATRIX) {
    assert.deepEqual(verify.get(name), privileges, `${name}: verify.sql differs from the grant files`);
    assert.ok(privileges.every(p => ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].includes(p)), name);
    assert.ok(!privileges.length || privileges[0] === 'SELECT', `${name}: every write also reads`);
  }
});

for (const name of ['production', 'preview']) {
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
    assert.equal(env.firstNotices.some(notice => notice.startsWith('roles_unlisted_tables')), false);

    // verify.sql before: production has no app role yet; preview's app role is broader than the matrix.
    const deviations = results => results[4].rows;
    if (name === 'production') assert.ok(deviations(env.before).length === tables.length && deviations(env.before).every(row => row.app_exists === false));
    else assert.ok(deviations(env.before).some(row => row.table_name === 'transactions' && row.actual === 'SELECT, INSERT, UPDATE, DELETE'));
    // verify.sql after, as the read-only role itself: no deviations and the documented shape.
    const verify = await env.readonly.query(await source(FILES.verify));
    assert.equal(verify.length, 10);
    assert.deepEqual(deviations(verify), []);
    assert.deepEqual(verify[5].rows.map(row => [`${row.schema_name}.${row.table_name}`, row.privileges]), READONLY_TABLES.map(table => [table, 'SELECT']));
    assert.deepEqual(verify[2].rows.find(row => row.rolname === env.readonly.role), { rolname: env.readonly.role, writable_tables: '0',
      creatable_schemas: '0', write_all: false, neon_superuser: false, login: true });
    assert.equal(verify[9].rows[0].game_ledger > 0, true);

    // A second run changes nothing.
    const before = [app, readonly, await aclSnapshot(env)];
    await applyRoleFiles(env);
    assert.deepEqual([await privilegeSnapshot(env, env.app.role), await privilegeSnapshot(env, env.readonly.role), await aclSnapshot(env)], before);
  });
}

test('the role files refuse another database, the wrong runner and a console-created role', async () => {
  const env = await prepared('preview');
  await assert.rejects(env.neondb.query(await source(FILES.game)), /roles_run_as_migrator/);
  await assert.rejects(env.readonly.query(await source(FILES.studio)), /roles_run_as_owner/);
  await assert.rejects(env.app.query(await source(FILES.roles)), /roles_requires_createrole/);
  // Placeholders and foreign roles are refused; a real password is set without echoing it.
  const password = await source(FILES.password);
  await assert.rejects(env.neondb.query(password), /password_unknown_role/);
  await assert.rejects(env.neondb.query(password.replace("'<ROLL>'", `'${env.readonly.role}'`)), /password_placeholder_or_short/);
  await assert.rejects(env.neondb.query(password.replace("'<ROLL>'", "'neondb_owner'")), /password_unknown_role/);
  const secret = randomBytes(32).toString('base64url');
  await env.neondb.query(password.replace("'<ROLL>'", `'${env.readonly.role}'`).replace("'<LÖSENORD>'", `'${secret}'`));
  assert.equal((await env.superuser.query("SELECT rolpassword LIKE 'SCRAM-SHA-256$%' AS scram FROM pg_authid WHERE rolname = $1", [env.readonly.role])).rows[0].scram, true);
  assert.equal(env.cluster.notices.some(notice => notice.includes(secret)), false);

  const other = await createPgliteRoleDatabase({ database: 'croupier_staging_restore', owner: 'croupier_staging_migrator',
    bootstrap: ['CREATE ROLE neon_superuser NOLOGIN', 'CREATE ROLE neondb_owner LOGIN CREATEROLE',
      'CREATE ROLE croupier_staging_migrator LOGIN', 'CREATE ROLE croupier_game LOGIN',
      'CREATE ROLE croupier_game_app LOGIN', 'GRANT neon_superuser TO croupier_game_app'] });
  try {
    for (const file of [FILES.roles, FILES.game, FILES.studio, FILES.password]) {
      await assert.rejects(other.as('neondb_owner').query(await source(file)), /_unknown_database: croupier_staging_restore/, file);
    }
  } finally { await other.end(); }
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
