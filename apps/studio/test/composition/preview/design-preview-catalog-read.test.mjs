import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { createPglitePool } from '../../../../../test/fixtures/pglite-pool.mjs';
import { createPortraitRoomEntryFixture } from '../../../../../test/fixtures/portrait-room-entry.mjs';
import { createDesignCatalogReader, serveDesignCatalog } from '../../../lib/design-preview-catalog.mjs';
import { createOperatorStore } from '../../../../../packages/operators/server/operator-store.mjs';
import { readPackagePresentation, runWithPresentationMemo, withPackagePresentation } from '../../../../../packages/presentation/server/presentation-package.mjs';
import { canonicalStudioJson } from '../../../../../packages/studio-registry/server/document-contract.mjs';
import { createStudioRepository } from '../../../../../packages/studio-registry/server/document-repository.mjs';
import { applyStudioMigrations, planStudioMigrations } from '../../../../../ops/neon-studio/migrations.mjs';

// The catalogue's read path on real SQL (PGlite: one session, so it counts statements and proves
// freshness, not network latency). Nothing is cached by time: what can change is read for every request.
const SETTINGS = 'room-config-00000000-0000-4000-8000-000000000001';
const actor = 'catalog-fixture';
// Every decompression in presentation-package.mjs goes through these two builtins.
function countDecompressions(t) {
  const original = { gunzipSync: zlib.gunzipSync, brotliDecompressSync: zlib.brotliDecompressSync }, counted = { calls: 0 };
  for (const [name, decompress] of Object.entries(original)) zlib[name] = (...args) => { counted.calls++; return decompress(...args); };
  syncBuiltinESMExports();
  t.after(() => { Object.assign(zlib, original); syncBuiltinESMExports(); });
  return counted;
}
async function catalogFixture(t, { companies = 1 } = {}) {
  const scope = { environment: 'catalog-read', workspaceId: 'isolated' }, f = createPortraitRoomEntryFixture({ operator: 'north', dealer: 'linnea' });
  const pool = await createPglitePool(); t.after(() => pool.end());
  const plan = await planStudioMigrations({ pool }); await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true });
  const statements = [], counted = { query: (text, values) => { statements.push(text); return pool.query(text, values); } };
  const repository = createStudioRepository({ pool, scope });
  await repository.initializeDocument('project', { value: f.project, revision: f.project.revision, actor });
  // The stored document has no rooms: the repository projects them from the published packages.
  await repository.initializeDocument('administration', { value: { ...f.administration, rooms: [] }, revision: 'admin-1', actor });
  const store = await createOperatorStore({ sql: pool, scope });
  await store.createOperator({ actor, operatorId: f.room.operatorId, slug: 'north', name: 'North' });
  for (let index = 1; index < companies; index++) await store.createOperator({ actor, operatorId: `company-${index}`, slug: `company-${index}`, name: `Company ${index}` });
  // Rows as the writers leave them. The writers also prove media that this fixture never registers, and
  // these tests are about the reads: a new package is a new row, so the store's own publish is not needed.
  const publish = async (revision, branding, rooms = f.pack.rooms) => {
    await pool.query(`INSERT INTO croupier_studio.operator_packages(environment_id,workspace_id,operator_id,package_revision,lanes,games,tables,branding,published_at_ms,rooms)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [scope.environment, scope.workspaceId, f.room.operatorId, revision, ...[f.pack.lanes, f.pack.games, f.pack.tables, branding].map(canonicalStudioJson), 1, canonicalStudioJson(rooms)]);
    return store.getCurrentPackage(f.room.operatorId);
  };
  const first = await publish(1, f.pack.branding);
  // The binding a room release leaves in the newest package.
  const bind = async () => {
    const pack = await store.getCurrentPackage(f.room.operatorId);
    await pool.query('UPDATE croupier_studio.operator_packages SET branding=$1 WHERE environment_id=$2 AND workspace_id=$3 AND operator_id=$4 AND package_revision=$5',
      [canonicalStudioJson({ ...pack.branding, roomGameConfigVersions: { [f.room.id]: SETTINGS } }), scope.environment, scope.workspaceId, f.room.operatorId, pack.revision]);
  };
  const policy = { readSaved: async () => {
    const project = await repository.readDocument('project'), administration = await repository.readDocument('administration');
    return { project: project.value, administration: administration.value, projectRevision: project.revision, administrationRevision: administration.revision };
  } };
  return { ...f, scope, pool, counted, statements, repository, store, publish, bind, first, policy, read: createDesignCatalogReader({ pool: counted, scope, policy }) };
}
const roomOf = (catalog, id) => catalog.administration.rooms.find(row => row.id === id);

test('the statements of one read do not grow with the number of companies', async t => {
  const counts = [];
  for (const companies of [1, 4]) {
    const f = await catalogFixture(t, { companies });
    await f.bind();
    const catalog = await f.read();
    assert.equal(catalog.administration.operators.length, companies);
    counts.push(f.statements.map(text => /\/\* (operator-store:[a-z-]+) \*\//.exec(text)?.[1]));
  }
  assert.deepEqual(counts[0], ['operator-store:operator-publications', 'operator-store:room-config-heads', 'operator-store:room-limit-presets']);
  assert.deepEqual(counts[1], counts[0]);
});

test('one read decodes a package once and later reads of the same package not at all', async t => {
  const f = await catalogFixture(t), decompressions = countDecompressions(t);
  const first = await f.read();
  assert.equal(first.lobby.catalogs[0].rooms.length, 1);
  assert.equal(decompressions.calls, 1);
  assert.deepEqual({ ...await f.read(), readAt: null }, { ...first, readAt: null });
  assert.equal(decompressions.calls, 1);
  const frozen = structuredClone(readPackagePresentation(f.first));
  frozen.lanes[0].label = 'Changed presentation';
  await f.publish(2, withPackagePresentation(f.first.branding, frozen));
  decompressions.calls = 0;
  assert.equal((await f.read()).lobby.catalogs[0].rooms[0].presentation.label, 'Changed presentation');
  assert.equal(decompressions.calls, 1, 'a new publication is new bytes');
});

test('the next read after every kind of write shows the new state', async t => {
  const f = await catalogFixture(t);
  const before = await f.read(), id = f.room.id;
  assert.equal(before.administration.operators[0].packageRevision, f.first.revision);
  assert.equal(before.administration.operators[0].appearanceDraft, false);
  assert.equal(roomOf(before, id).settingsMissing, true, 'no settings published');

  // Publishing: a new package revision and the room's new name.
  const second = await f.publish(2, { ...f.first.branding, tableColor: '#112233' }, [{ ...f.room, name: 'Published room' }]);
  const republished = await f.read();
  assert.equal(republished.administration.operators[0].packageRevision, second.revision);
  assert.equal(roomOf(republished, id).name, 'Published room');

  // Saving an appearance draft, then publishing it.
  const draft = await f.store.saveBrandingDraft({ actor, operatorId: f.room.operatorId, expectedDraftRevision: 0, expectedPackageRevision: second.revision, branding: { tableColor: '#445566' } });
  assert.equal((await f.read()).administration.operators[0].appearanceDraft, true);
  const published = await f.publish(3, { ...second.branding, tableColor: '#445566' });
  await f.pool.query(`INSERT INTO croupier_studio.operator_branding_drafts(environment_id,workspace_id,operator_id,draft_revision,base_package_revision,branding,published_package_revision,action,event_id,actor_id,access_class,occurred_at_ms,request_id,changes)
    SELECT environment_id,workspace_id,operator_id,draft_revision+1,base_package_revision,branding,$1::bigint,'draft.publish',$2,actor_id,access_class,occurred_at_ms,$3,changes
    FROM croupier_studio.operator_branding_drafts WHERE environment_id=$4 AND draft_revision=$5`, [published.revision, randomUUID(), randomUUID(), f.scope.environment, draft.revision]);
  const after = await f.read();
  assert.equal(after.administration.operators[0].appearanceDraft, false);
  assert.equal(after.administration.operators[0].packageRevision, published.revision);

  // Saving the project and the administration document.
  const project = await f.repository.readDocument('project');
  await f.repository.saveDocument('project', { value: { ...project.value, dealers: project.value.dealers.map(row => ({ ...row, label: row.label + ' saved' })) }, expectedRevision: project.revision, actor });
  const renamed = await f.read();
  assert.ok(renamed.administration.dealers.every(row => row.name.endsWith(' saved')));
  const administration = await f.repository.readDocument('administration');
  await f.repository.saveDocument('administration', { value: { ...administration.value, gameLanes: administration.value.gameLanes.map(row => ({ ...row, label: 'Saved lane' })) }, expectedRevision: administration.revision, actor });
  const saved = await f.read();
  assert.equal(saved.administration.revisions.administration, (await f.repository.readDocument('administration')).revision);
  assert.notEqual(saved.administration.revisions.administration, renamed.administration.revisions.administration);

  // Publishing the game settings: rows that no package or document revision changes.
  await f.bind();
  assert.equal(roomOf(await f.read(), id).settingsMissing, true, 'bound, without a published head');
  await f.pool.query('INSERT INTO croupier_game.shared_table_configs(room_id,version,body) VALUES($1,$2,$3)', [id, SETTINGS,
    JSON.stringify({ configVersion: SETTINGS, roomId: id, operatorId: f.room.operatorId, limitPreset: 'high' })]);
  const stillWithoutHead = await f.read();
  assert.equal(stillWithoutHead.lobby.catalogs[0].rooms[0].limitPreset, 'high');
  assert.equal(roomOf(stillWithoutHead, id).settingsMissing, true);
  await f.pool.query('INSERT INTO croupier_game.shared_table_config_heads(room_id,version) VALUES($1,$2)', [id, SETTINGS]);
  assert.equal(roomOf(await f.read(), id).settingsMissing, undefined);
});

test('a session is authorized before every read, also when the reader is warm, and nothing is read for a refused one', async t => {
  const f = await catalogFixture(t), url = 'https://studio.test/admin/_data/catalog';
  const order = [], options = { authorize: async () => { order.push('authorize'); }, readCatalog: async () => { order.push('read'); return f.read(); } };
  for (let index = 0; index < 2; index++) {
    const response = await serveDesignCatalog(new Request(url), options);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('vary'), 'Cookie');
    assert.equal(response.headers.get('etag'), null);
  }
  assert.deepEqual(order, ['authorize', 'read', 'authorize', 'read']);
  f.statements.length = 0;
  const refused = Object.assign(new Error('refused'), { statusCode: 403 });
  await assert.rejects(serveDesignCatalog(new Request(url), { ...options, authorize: async () => { throw refused; } }), error => error === refused);
  assert.deepEqual(f.statements, [], 'a refused session reaches no SQL and no memory of an earlier read');
});

test('decoded packages shared by a read are frozen and a failed decode is not kept', async () => {
  const f = createPortraitRoomEntryFixture({ operator: 'north', dealer: 'linnea' }), memo = new Map();
  const shared = runWithPresentationMemo(memo, () => readPackagePresentation(f.pack));
  assert.equal(runWithPresentationMemo(memo, () => readPackagePresentation(f.pack)), shared);
  assert.throws(() => { shared.lanes[0].layers.dealer.allowed.push('other'); }, TypeError);
  assert.notEqual(readPackagePresentation(f.pack), shared, 'readers outside a memo keep their own copy');
  const envelope = f.pack.branding._scoutPresentation, corrupt = { ...f.pack, branding: { ...f.pack.branding, _scoutPresentation: { ...envelope, sha256: 'a'.repeat(64) } } };
  const before = memo.size;
  assert.throws(() => runWithPresentationMemo(memo, () => readPackagePresentation(corrupt)), error => error.statusCode === 503);
  assert.equal(memo.size, before);
  // The same claimed hash over other bytes is judged by its bytes, never served from the memo.
  const wrongBytes = { ...f.pack, branding: { ...f.pack.branding, _scoutPresentation: { ...envelope, data: envelope.data + 'A' } } };
  assert.throws(() => runWithPresentationMemo(memo, () => readPackagePresentation(wrongBytes)), error => error.statusCode === 503);
});

test('an unreadable appearance draft is left out of the catalogue with a log line instead of failing every company', async t => {
  const f = await catalogFixture(t, { companies: 2 }), north = catalog => catalog.administration.operators.find(row => row.id === f.room.operatorId);
  await f.store.saveBrandingDraft({ actor, operatorId: f.room.operatorId, expectedDraftRevision: 0, expectedPackageRevision: f.first.revision, branding: { tableColor: '#445566' } });
  assert.equal(north(await f.read()).appearanceDraft, true);
  await f.pool.query('UPDATE croupier_studio.operator_branding_drafts SET branding=$1 WHERE environment_id=$2 AND operator_id=$3', ['{"broken"', f.scope.environment, f.room.operatorId]);
  const warn = t.mock.method(console, 'warn', () => {});
  const catalog = await f.read();
  assert.equal(catalog.administration.operators.length, 2);
  assert.equal(north(catalog).appearanceDraft, false);
  assert.ok(roomOf(catalog, f.room.id), 'the company keeps its rooms');
  assert.deepEqual(warn.mock.calls.map(call => call.arguments[0]), ['operator_store_catalogue_draft_skipped']);
  assert.equal(warn.mock.calls[0].arguments[1].operatorId, f.room.operatorId);
  // The writers still refuse the unreadable draft.
  await assert.rejects(() => f.store.getBrandingDraft(f.room.operatorId));
});
