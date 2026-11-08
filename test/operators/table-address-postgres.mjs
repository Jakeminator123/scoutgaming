import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPglitePool } from '../fixtures/pglite-pool.mjs';
import { planStudioMigrations, applyStudioMigrations } from '../../ops/neon-studio/migrations.mjs';
import { createOperatorStore } from '../../packages/operators/server/operator-store.mjs';
import { createTableAddressApi } from '../../services/game/operators/table-address-api.mjs';
import { OPERATOR_NOT_FOUND_HTML } from '../../packages/navigation/operator-entry.mjs';
import { canonicalStudioJson } from '../../packages/studio-registry/server/storage-contract.mjs';

// Operatörsvägen P3 on real PostgreSQL SQL (PGlite): the engine's table address handler over the real
// operator store and Studio 028, with and without the migration. The rename rules themselves are
// proven in operator-portal-postgres.mjs; here only what the address answers.
const scope = { environment: 'isolated-address', workspaceId: 'north-qa' };
const at = Date.UTC(2026, 10, 8, 12);
let tick = at;
const now = () => tick++;
const roomId = n => `room-${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const room = (id, extra = {}) => ({ schemaVersion: 2, id, name: `Bord ${id.slice(5, 13)}`, operatorId: 'jakob', presentationLaneId: 'lane-a', gameLaneId: 'lane-a', state: 'live', ...extra });
const BLACKJACK = roomId(1), ROULETTE = roomId(2), PENDING = roomId(3);
const ROOMS = [room(BLACKJACK), room(ROULETTE, { game: 'roulette' }), room(PENDING, { state: 'pending' })];
const origin = 'https://www.example.test';

async function studioPool({ defer = [] } = {}) {
  const pool = await createPglitePool({ migrations: [] });
  const plan = await planStudioMigrations({ pool });
  await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true, deferOptional: defer });
  const operators = await createOperatorStore({ sql: pool, scope, now });
  await operators.createOperator({ actor: 'fixture', operatorId: 'jakob', slug: 'jakobsspel', name: 'Jakobs spel' });
  await operators.createOperator({ actor: 'fixture', operatorId: 'other', slug: 'annat-bolag', name: 'Annat bolag' });
  await pool.query(`INSERT INTO croupier_studio.operator_packages
    (environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms,rooms)
    VALUES ($1,$2,'jakob',1,'["lane-a"]','["blackjack","roulette"]',$3,'{}',$4,$5)`,
  [scope.environment, scope.workspaceId, JSON.stringify(ROOMS.map(item => item.id).sort()), at, canonicalStudioJson(ROOMS)]);
  return pool;
}
// Counts every statement the store sends, so a refused form is proven to ask nothing.
function counted(pool) {
  const seen = { count: 0 };
  const proxy = new Proxy(pool, { get(target, key) {
    if (key === 'query') return (...args) => { seen.count += 1; return target.query(...args); };
    const value = Reflect.get(target, key);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  return { pool: proxy, seen };
}
const rename = (store, table, address, expectedRevision) => store.setTableAddress({ actor: 'partner-1',
  audit: { actorId: 'partner-1', accessClass: 'partner', requestId: randomUUID() }, operatorId: 'jakob', roomId: table, address, expectedRevision });
const ask = (api, path, method = 'GET') => api(new Request(origin + path, { method }));
async function assertNotFound(response, message) {
  assert.equal(response.status, 404, message);
  assert.equal(response.headers.get('location'), null, message);
  assert.equal(await response.text(), OPERATOR_NOT_FOUND_HTML, message);
}

test('with 028 the real store gives 307 to the game start, 307 for an old name or a wrong game, and one 404', async t => {
  const pool = await studioPool(); t.after(() => pool.end());
  const store = await createOperatorStore({ sql: pool, scope, now });
  await rename(store, BLACKJACK, 'maud-dalen', 0);
  await rename(store, BLACKJACK, 'maud-skogen', 1);
  await rename(store, ROULETTE, 'hjulet', 0);
  await rename(store, PENDING, 'vantar', 0);
  const api = createTableAddressApi({ store });
  const current = await ask(api, '/jakobsspel/blackjack/maud-skogen?launch=a.b.c');
  assert.equal(current.status, 307);
  assert.equal(current.headers.get('location'), `/game?game=blackjack&operator=jakobsspel&table=${BLACKJACK}&launch=a.b.c`);
  assert.equal((await ask(api, '/jakobsspel/roulette/hjulet')).headers.get('location'), `/game?game=roulette&operator=jakobsspel&table=${ROULETTE}`);
  const previous = await ask(api, '/jakobsspel/blackjack/maud-dalen?launch=a.b.c');
  assert.equal(previous.status, 307);
  assert.equal(previous.headers.get('location'), '/jakobsspel/blackjack/maud-skogen?launch=a.b.c');
  const wrongGame = await ask(api, '/jakobsspel/blackjack/hjulet');
  assert.equal(wrongGame.status, 307);
  assert.equal(wrongGame.headers.get('location'), '/jakobsspel/roulette/hjulet');
  for (const [path, message] of [['/okant-bolag/blackjack/maud-skogen', 'unknown company'], ['/jakobsspel/blackjack/okant-bord', 'unknown name'],
    ['/annat-bolag/blackjack/maud-skogen', 'another company\'s name'], ['/jakobsspel/blackjack/vantar', 'a table that is not live']]) {
    await assertNotFound(await ask(api, path), message);
  }
  // A suspended company's addresses close with it (the status row directly; the lifecycle is the store's own test).
  await pool.query("UPDATE croupier_studio.operators SET status='suspended' WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='jakob'", [scope.environment, scope.workspaceId]);
  assert.equal((await store.getOperatorBySlug('jakobsspel')).status, 'suspended');
  await assertNotFound(await ask(api, '/jakobsspel/blackjack/maud-skogen'), 'suspended company');
});

test('a wrong form and a reserved first segment send no statement to the database', async t => {
  const pool = await studioPool(); t.after(() => pool.end());
  const { pool: watched, seen } = counted(pool);
  const store = await createOperatorStore({ sql: watched, scope, now });
  const api = createTableAddressApi({ store });
  const before = seen.count;
  for (const path of ['/jakobsspel/blackjack', '/jakobsspel/poker/maud-skogen', '/jakobsspel/blackjack/Maud', '/admin/blackjack/maud-skogen',
    '/lobby/blackjack/maud-skogen', '/play/blackjack/maud-skogen', '/api/blackjack/maud-skogen']) assert.equal(await ask(api, path), null, path);
  assert.equal((await ask(api, '/jakobsspel/blackjack/maud-skogen', 'POST')).status, 405);
  assert.equal(seen.count, before, 'no statement for a refused form or method');
  await ask(api, '/jakobsspel/blackjack/maud-skogen');
  assert.ok(seen.count > before, 'a valid form does ask');
});

test('a hit reads the package once: company, name and package, plus the 028 check when its cache is cold', async t => {
  const pool = await studioPool(); t.after(() => pool.end());
  const { pool: watched, seen } = counted(pool);
  const store = await createOperatorStore({ sql: watched, scope, now });
  await rename(store, BLACKJACK, 'maud-dalen', 0);
  await rename(store, BLACKJACK, 'maud-skogen', 1);
  const api = createTableAddressApi({ store });
  // The 028 check is cached per pool (60 s), so a warm hit is the steady state: three statements.
  for (const [path, status] of [['/jakobsspel/blackjack/maud-skogen', 307], ['/jakobsspel/blackjack/maud-dalen', 307]]) {
    const before = seen.count;
    assert.equal((await ask(api, path)).status, status, path);
    assert.equal(seen.count - before, 3, `${path}: operator, name, package`);
  }
  // The store still checks the table against the company's current package: a package without the
  // table closes the address (no fourth read for it).
  await pool.query(`INSERT INTO croupier_studio.operator_packages
    (environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms,rooms)
    VALUES ($1,$2,'jakob',2,'["lane-a"]','["blackjack","roulette"]',$3,'{}',$4,$5)`,
  [scope.environment, scope.workspaceId, JSON.stringify([ROULETTE]), at + 1, canonicalStudioJson([room(ROULETTE, { game: 'roulette' })])]);
  const before = seen.count;
  await assertNotFound(await ask(api, '/jakobsspel/blackjack/maud-skogen'), 'table no longer in the current package');
  assert.equal(seen.count - before, 3);
});

test('without 028 every address is the same 404 and the store keeps working', async t => {
  const pool = await studioPool({ defer: ['028'] }); t.after(() => pool.end());
  const store = await createOperatorStore({ sql: pool, scope, now });
  assert.equal(await store.tableAddressesAvailable(), false);
  const api = createTableAddressApi({ store });
  for (const path of ['/jakobsspel/blackjack/maud-skogen', '/okant-bolag/blackjack/maud-skogen']) await assertNotFound(await ask(api, path), path);
  assert.equal((await store.getCurrentPackage('jakob')).revision, 1);
});
