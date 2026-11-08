import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPglitePool } from '../fixtures/pglite-pool.mjs';
import { planStudioMigrations, applyStudioMigrations, isStudioMigrationPlanReady } from '../../ops/neon-studio/migrations.mjs';
import { createOperatorStore } from '../../packages/operators/server/operator-store.mjs';
import { StudioStorageError } from '../../packages/studio-registry/server/document-contract.mjs';
import { TABLE_ADDRESS_HISTORY_LIMIT, PORTAL_LOGO_MAX_BYTES } from '../../packages/operators/server/operator-portal-store.mjs';

// Studio 028 (operatörsvägen, P2) on real PostgreSQL SQL (PGlite, one session): the reviewed DDL
// and its CHECKs, the address rules (unique per company, previous names locked to their table,
// revision conflicts, the history cap), company isolation, the journal and the tolerant store
// without 028. Cross-session races stay with CI's isolated PostgreSQL (see the PGlite fixture);
// here the partial unique index is proven by a direct insert.
const scope = { environment: 'isolated-portal', workspaceId: 'north-qa' };
const otherWorkspace = { environment: 'isolated-portal', workspaceId: 'south-qa' };
const at = Date.UTC(2026, 10, 8, 12);
let tick = at; // A moving clock orders the journal; equal times would tie on random event ids.
const now = () => tick++;
const partner = () => ({ actorId: 'partner-1', accessClass: 'partner', requestId: randomUUID() });
const admin = () => ({ actorId: 'staff-1', accessClass: 'internal-admin', requestId: randomUUID() });
const code = (expected, status) => error => error instanceof StudioStorageError && error.code === expected && (status === undefined || error.statusCode === status);
const room = n => `room-${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const NORTH = [room(1), room(2), room(3)], SOUTH = [room(11)];
const png = (size = 64) => { const bytes = Buffer.alloc(size, 7); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes); return bytes; };
const webp = () => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(20, 1)]);

async function studioPool({ defer = [] } = {}) {
  const pool = await createPglitePool({ migrations: [] });
  const plan = await planStudioMigrations({ pool });
  const applied = await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true, deferOptional: defer });
  for (const target of [scope, otherWorkspace]) {
    const operators = await createOperatorStore({ sql: pool, scope: target, now });
    for (const id of ['north', 'south']) await operators.createOperator({ actor: 'fixture', operatorId: id, slug: id, name: id });
    // The published package's tables are what a company owns; seeded as rows, not through the publisher.
    for (const [id, tables] of [['north', NORTH], ['south', SOUTH]]) await pool.query(`INSERT INTO croupier_studio.operator_packages
      (environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms)
      VALUES ($1,$2,$3,1,'["lane-a"]','["blackjack"]',$4,'{}',$5)`, [target.environment, target.workspaceId, id, JSON.stringify(tables), at]);
  }
  return { pool, applied };
}
const storeFor = (pool, target = scope) => createOperatorStore({ sql: pool, scope: target, now });
const rename = (store, roomId, address, expectedRevision, operatorId = 'north') =>
  store.setTableAddress({ actor: 'partner-1', audit: partner(), operatorId, roomId, address, expectedRevision });

test('028 installs on PostgreSQL, stays optional for readiness and its CHECKs and index refuse invalid rows', async t => {
  const without = await studioPool({ defer: ['028'] }); t.after(() => without.pool.end());
  assert.equal(isStudioMigrationPlanReady(without.applied), true, 'missing 028 never blocks readiness');
  assert.deepEqual(without.applied.optionalPending.map(row => row.version), ['028']);
  const { pool, applied } = await studioPool(); t.after(() => pool.end());
  assert.equal(isStudioMigrationPlanReady(applied), true); assert.deepEqual(applied.optionalPending, []);
  // The ledgered proofs of 006 and 022 still verify after 028 widened the action CHECK.
  assert.equal(isStudioMigrationPlanReady(await planStudioMigrations({ pool })), true);
  const address = values => pool.query(`INSERT INTO croupier_studio.operator_table_addresses
    (environment_id,workspace_id,operator_id,address,room_id,state,revision,actor_id,occurred_at_ms) VALUES ($1,$2,$3,$4,$5,$6,$7,'staff-1',1)`, values);
  const row = (patch = {}) => Object.values({ env: scope.environment, ws: scope.workspaceId, operator: 'north', address: 'maud-skogen', room: NORTH[0], state: 'current', revision: 1, ...patch });
  for (const [patch, sqlState] of [[{ address: 'Maud' }, '23514'], [{ address: 'a' }, '23514'], [{ address: 'x'.repeat(49) }, '23514'], [{ address: 'maud--skogen' }, '23514'],
    [{ address: '-maud' }, '23514'], [{ room: 'Room-1' }, '23514'], [{ room: 'prototype' }, '23514'], [{ state: 'released' }, '23514'], [{ revision: 0 }, '23514'],
    [{ operator: 'unknown' }, '23503']]) {
    await assert.rejects(address(row(patch)), error => error.code === sqlState, JSON.stringify(patch));
  }
  await address(row());
  await assert.rejects(address(row({ room: NORTH[1] })), error => error.code === '23505', 'one company, one owner per name');
  await assert.rejects(address(row({ address: 'maud-2' })), error => error.code === '23505', 'one current address per table');
  await address(row({ address: 'maud-2', state: 'previous' }));
  await address(row({ operator: 'south', room: SOUTH[0] }));
  const settings = values => pool.query(`INSERT INTO croupier_studio.operator_portal_settings
    (environment_id,workspace_id,operator_id,accent,logo,logo_type,embed_origins,revision,actor_id,occurred_at_ms)
    VALUES ($1,$2,'north',$3,decode($4,'hex'),$5,$6,1,'staff-1',1)`, [scope.environment, scope.workspaceId, ...values]);
  const big = 'ab'.repeat(PORTAL_LOGO_MAX_BYTES + 1), origin = n => `"https://shop${n}.example"`;
  for (const values of [['#ABCDEF', null, null, '[]'], ['#abcde', null, null, '[]'], [null, '00', null, '[]'], [null, null, 'image/png', '[]'],
    [null, big, 'image/png', '[]'], [null, '00', 'image/svg+xml', '[]'], [null, null, null, '["http://shop.example"]'], [null, null, null, '["https://shop.example/"]'],
    [null, null, null, '[ "https://shop.example"]'], [null, null, null, `[${[1, 2, 3, 4, 5, 6].map(origin).join(',')}]`], [null, null, null, '']]) {
    await assert.rejects(settings(values), error => error.code === '23514', JSON.stringify(values).slice(0, 80));
  }
  await settings(['#0a0b0c', '89504e470d0a1a0a', 'image/png', `[${[1, 2, 3, 4, 5].map(origin).join(',')}]`]);
  await assert.rejects(settings([null, null, null, '[]']), error => error.code === '23505', 'one row per company');
});

test('without 028 reads are null and writes are refused with their own code; the rest of the store keeps working', async t => {
  const { pool } = await studioPool({ defer: ['028'] }); t.after(() => pool.end());
  const store = await storeFor(pool);
  assert.equal(await store.tableAddressesAvailable(), false);
  assert.equal(await store.listTableAddresses('north'), null);
  assert.equal(await store.resolveTableAddress('north', 'maud-skogen'), null);
  assert.equal(await store.getPortalSettings('north'), null);
  assert.equal(await store.getPortalLogo('north'), null);
  await assert.rejects(rename(store, NORTH[0], 'maud-skogen', 0), code('table_addresses_unavailable', 503));
  await assert.rejects(store.setPortalSettings({ actor: 'staff-1', audit: admin(), operatorId: 'north', expectedRevision: 0, accent: '#112233', embedOrigins: [] }),
    code('portal_settings_unavailable', 503));
  // Nothing was written and the same connection still serves ordinary reads and journal writes.
  assert.equal((await pool.query("SELECT to_regclass('croupier_studio.operator_table_addresses') AS t")).rows[0].t, null);
  await store.recordPartnerRequest({ actor: 'partner-1', audit: partner(), operatorId: 'north', action: 'request.material', message: 'Ny logga' });
  assert.deepEqual((await store.listAuditEvents('north')).entries.map(entry => entry.action), ['request.material', 'operator.create']);
  assert.equal((await store.getCurrentPackage('north')).revision, 1);
  // Applying 028 later is seen by the same store without a restart.
  const plan = await planStudioMigrations({ pool });
  assert.deepEqual((await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true })).appliedNow, ['028']);
  assert.equal(await store.tableAddressesAvailable(), true);
  assert.deepEqual(await store.listTableAddresses('north'), []);
  assert.equal((await rename(store, NORTH[0], 'maud-skogen', 0)).revision, 1);
});

test('a table address is unique per company, keeps previous names locked to its table and checks the revision', async t => {
  const { pool } = await studioPool(); t.after(() => pool.end());
  const store = await storeFor(pool);
  const first = await rename(store, NORTH[0], 'maud-skogen', 0);
  assert.deepEqual({ ...first, previous: [...first.previous] }, { operatorId: 'north', roomId: NORTH[0], address: 'maud-skogen', revision: 1, previous: [], changed: true });
  await assert.rejects(rename(store, NORTH[0], 'maud-annan', 0), code('studio_conflict', 409), 'a stale revision');
  await assert.rejects(rename(store, NORTH[1], 'maud-skogen', 0), code('table_address_taken', 409), 'another table cannot take a current name');
  const again = await rename(store, NORTH[0], 'maud-skogen', 1);
  assert.equal(again.changed, false); assert.equal(again.revision, 1);
  const second = await rename(store, NORTH[0], 'maud-dalen', 1);
  assert.equal(second.revision, 2); assert.deepEqual([...second.previous], ['maud-skogen']);
  assert.deepEqual(await store.resolveTableAddress('north', 'maud-skogen'), { roomId: NORTH[0], state: 'previous', current: 'maud-dalen' });
  assert.deepEqual(await store.resolveTableAddress('north', 'maud-dalen'), { roomId: NORTH[0], state: 'current', current: 'maud-dalen' });
  assert.equal(await store.resolveTableAddress('north', 'okant-bord'), null);
  assert.equal(await store.resolveTableAddress('north', 'Not An Address'), null);
  await assert.rejects(rename(store, NORTH[1], 'maud-skogen', 0), code('table_address_taken', 409), 'an old name stays with its table');
  // The same table takes its old name back: one previous becomes current, the current becomes previous.
  const back = await rename(store, NORTH[0], 'maud-skogen', 2);
  assert.equal(back.revision, 3); assert.deepEqual([...back.previous], ['maud-dalen']);
  assert.deepEqual((await store.listTableAddresses('north')).map(({ roomId, address, state, revision }) => [roomId, address, state, revision]),
    [[NORTH[0], 'maud-skogen', 'current', 3], [NORTH[0], 'maud-dalen', 'previous', 2]]);
  await assert.rejects(rename(store, NORTH[0], 'Maud', 3), code('table_address_invalid', 422));
  await assert.rejects(rename(store, 'room-not-in-package', 'ny-adress', 0), code('table_not_found', 404));
  await assert.rejects(rename(store, NORTH[0], 'ny-adress', 3, 'nobody'), code('studio_operator_not_found', 404));
});

test('a table keeps at most ten previous names; the eleventh rename is refused and nothing changes', async t => {
  const { pool } = await studioPool(); t.after(() => pool.end());
  const store = await storeFor(pool);
  let revision = 0;
  for (let n = 0; n <= TABLE_ADDRESS_HISTORY_LIMIT; n++) revision = (await rename(store, NORTH[2], `bord-${n}`, revision)).revision;
  const before = await store.listTableAddresses('north');
  assert.equal(before.filter(row => row.state === 'previous').length, TABLE_ADDRESS_HISTORY_LIMIT);
  await assert.rejects(rename(store, NORTH[2], 'bord-ny', revision), code('table_address_history_full', 422));
  assert.deepEqual(await store.listTableAddresses('north'), before);
  // Taking back an own previous name does not grow the history.
  assert.equal((await rename(store, NORTH[2], 'bord-0', revision)).revision, revision + 1);
});

test('no company sees or takes another company\'s addresses, in the same or another workspace', async t => {
  const { pool } = await studioPool(); t.after(() => pool.end());
  const north = await storeFor(pool), elsewhere = await storeFor(pool, otherWorkspace);
  await rename(north, NORTH[0], 'maud-skogen', 0);
  // The same name is free for another company: unique per company, not globally.
  assert.equal((await rename(north, SOUTH[0], 'maud-skogen', 0, 'south')).revision, 1);
  assert.equal(await north.resolveTableAddress('north', 'maud-skogen').then(row => row.roomId), NORTH[0]);
  assert.equal(await north.resolveTableAddress('south', 'maud-skogen').then(row => row.roomId), SOUTH[0]);
  // A company cannot give another company's table an address.
  await assert.rejects(rename(north, SOUTH[0], 'kapad', 0, 'north'), code('table_not_found', 404));
  await assert.rejects(rename(north, NORTH[1], 'kapad', 0, 'south'), code('table_not_found', 404));
  assert.deepEqual((await north.listTableAddresses('south')).map(row => row.roomId), [SOUTH[0]]);
  // Another workspace has its own companies of the same id and sees nothing of this one.
  assert.deepEqual(await elsewhere.listTableAddresses('north'), []);
  assert.equal(await elsewhere.resolveTableAddress('north', 'maud-skogen'), null);
  assert.equal((await rename(elsewhere, NORTH[0], 'maud-skogen', 0)).revision, 1);
});

test('every change is one journal entry in the same transaction', async t => {
  const { pool } = await studioPool(); t.after(() => pool.end());
  const store = await storeFor(pool);
  await rename(store, NORTH[0], 'maud-skogen', 0);
  await rename(store, NORTH[0], 'maud-dalen', 1);
  await rename(store, NORTH[0], 'maud-dalen', 2); // unchanged: no entry
  await assert.rejects(rename(store, NORTH[1], 'maud-skogen', 0), code('table_address_taken', 409));
  const entries = (await store.listAuditEvents('north', { actions: ['table-address.update'] })).entries;
  assert.deepEqual(entries.map(({ action, accessClass, actor, resourceType, resourceId, beforeRevision, afterRevision, changes }) =>
    ({ action, accessClass, actor, resourceType, resourceId, beforeRevision, afterRevision, changes })), [
    { action: 'table-address.update', accessClass: 'partner', actor: 'partner-1', resourceType: 'package', resourceId: NORTH[0], beforeRevision: 1, afterRevision: 2,
      changes: { before: { address: 'maud-skogen' }, after: { address: 'maud-dalen' } } },
    { action: 'table-address.update', accessClass: 'partner', actor: 'partner-1', resourceType: 'package', resourceId: NORTH[0], beforeRevision: null, afterRevision: 1,
      changes: { before: null, after: { address: 'maud-skogen' } } },
  ]);
  // The journal row is part of the write: a refused journal leaves no address behind.
  await assert.rejects(store.setTableAddress({ actor: 'partner-1', audit: { ...partner(), accessClass: 'player' }, operatorId: 'north', roomId: NORTH[1], address: 'utan-journal', expectedRevision: 0 }),
    code('studio_invalid_data', 422));
  assert.equal(await store.resolveTableAddress('north', 'utan-journal'), null);
  const rows = (await pool.query('SELECT actor_id FROM croupier_studio.operator_table_addresses WHERE operator_id=$1 ORDER BY address', ['north'])).rows;
  assert.deepEqual(rows.map(row => row.actor_id), ['partner-1', 'partner-1']);
});

test('portal settings: accent, logo and embed origins with revision, journal and strict validation', async t => {
  const { pool } = await studioPool(); t.after(() => pool.end());
  const store = await storeFor(pool), south = await storeFor(pool, otherWorkspace);
  assert.deepEqual(await store.getPortalSettings('north'), { operatorId: 'north', revision: 0, accent: null, logoType: null, logoSize: null, logoSha256: null, embedOrigins: [], updatedAtMs: null });
  assert.equal(await store.getPortalLogo('north'), null);
  const save = patch => store.setPortalSettings({ actor: 'staff-1', audit: admin(), operatorId: 'north', expectedRevision: 0, accent: '#112233',
    embedOrigins: ['https://www.unibet.se', 'https://casino.example:8443'], logo: png(), logoType: 'image/png', ...patch });
  for (const [patch, expected] of [[{ accent: '#ABCDEF' }, 'portal_settings_invalid'], [{ accent: 'red' }, 'portal_settings_invalid'],
    [{ embedOrigins: ['http://shop.example'] }, 'portal_settings_invalid'], [{ embedOrigins: ['https://shop.example/'] }, 'portal_settings_invalid'],
    [{ embedOrigins: ['https://Shop.example'] }, 'portal_settings_invalid'], [{ embedOrigins: ['https://shop.example:443'] }, 'portal_settings_invalid'],
    [{ embedOrigins: ['https://[::1]'] }, 'portal_settings_invalid'], [{ embedOrigins: ['https://a.example', 'https://a.example'] }, 'portal_settings_invalid'],
    [{ embedOrigins: [1, 2, 3, 4, 5, 6].map(n => `https://shop${n}.example`) }, 'portal_settings_invalid'], [{ embedOrigins: 'https://shop.example' }, 'portal_settings_invalid'],
    [{ logoType: 'image/svg+xml' }, 'portal_logo_invalid'], [{ logoType: 'image/webp' }, 'portal_logo_invalid'], [{ logo: png(PORTAL_LOGO_MAX_BYTES + 1) }, 'portal_logo_invalid'],
    [{ logo: Buffer.from('<svg/>') }, 'portal_logo_invalid'], [{ logo: 'data:image/png;base64,AAAA' }, 'portal_logo_invalid'], [{ logo: null, logoType: 'image/png' }, 'portal_logo_invalid']]) {
    await assert.rejects(save(patch), code(expected, 422), JSON.stringify(patch).slice(0, 80));
  }
  const first = await save();
  assert.equal(first.revision, 1); assert.deepEqual([...first.embedOrigins], ['https://casino.example:8443', 'https://www.unibet.se']);
  assert.equal(first.logoType, 'image/png'); assert.equal(first.logoSize, 64);
  const logo = await store.getPortalLogo('north');
  assert.equal(logo.type, 'image/png'); assert.deepEqual(logo.bytes, png()); assert.equal(logo.sha256, first.logoSha256);
  await assert.rejects(save(), code('studio_conflict', 409), 'a stale revision');
  // Without the logo key the saved logo stays; null removes it; WebP replaces it.
  const kept = await store.setPortalSettings({ actor: 'staff-1', audit: admin(), operatorId: 'north', expectedRevision: 1, accent: '#445566', embedOrigins: [] });
  assert.equal(kept.revision, 2); assert.equal(kept.logoSha256, first.logoSha256); assert.deepEqual([...kept.embedOrigins], []);
  const replaced = await save({ expectedRevision: 2, logo: webp(), logoType: 'image/webp', accent: null });
  assert.equal(replaced.logoType, 'image/webp'); assert.equal(replaced.accent, null);
  const removed = await save({ expectedRevision: 3, logo: null, logoType: undefined });
  assert.equal(removed.logoType, null); assert.equal(removed.logoSize, null); assert.equal(await store.getPortalLogo('north'), null);
  // Company isolation: the other company and the other workspace see nothing.
  assert.equal((await store.getPortalSettings('south')).revision, 0);
  assert.equal((await south.getPortalSettings('north')).revision, 0);
  // The journal names the change but never carries the logo bytes.
  const entries = (await store.listAuditEvents('north', { actions: ['portal-settings.update'] })).entries;
  assert.deepEqual(entries.map(entry => [entry.resourceType, entry.resourceId, entry.beforeRevision, entry.afterRevision]),
    [['operator', 'north', 3, 4], ['operator', 'north', 2, 3], ['operator', 'north', 1, 2], ['operator', 'north', null, 1]]);
  assert.deepEqual(entries.at(-1).changes, { before: null, after: { accent: '#112233', logoType: 'image/png', logoSize: 64, logoSha256: first.logoSha256,
    embedOrigins: ['https://casino.example:8443', 'https://www.unibet.se'] } });
  assert.ok(entries.every(entry => !JSON.stringify(entry.changes).includes(png().toString('base64'))));
});
