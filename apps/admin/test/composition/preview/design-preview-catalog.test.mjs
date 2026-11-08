import test from 'node:test';
import assert from 'node:assert/strict';
import { registeredDesignCatalog, serveDesignCatalog } from '../../../lib/design-preview-catalog.mjs';
import { createPortraitRoomEntryFixture } from '../../../../../test/fixtures/portrait-room-entry.mjs';
import { addDealer } from '../../../../../packages/presentation/contracts/studio-model.mjs';
import { parseLobbyCatalog, lobbySelection, playUrlFor } from '../../../client/lobby/lib/catalog.mjs';
import {withOperatorLifecycle} from '../../../../../packages/operators/server/operator-lifecycle.mjs';
import {readPackagePresentation,withPackagePresentation} from '../../../../../packages/presentation/server/presentation-package.mjs';
import {materialSource} from '../../../../../packages/presentation/contracts/material-catalog.mjs';
import {cardImageVersion} from '../../../../../packages/presentation/contracts/room-environment.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';

const SETTINGS = 'room-config-00000000-0000-4000-8000-000000000001';
function fixture() {
  const f = createPortraitRoomEntryFixture({ operator: 'north', dealer: 'linnea' });
  // The room's published game settings: without this binding the shared table admits no seat
  // and the room is shown as being prepared (see the test for an unbound room below).
  f.pack.branding = { ...f.pack.branding, roomGameConfigVersions: { [f.room.id]: SETTINGS } };
  f.project = addDealer(f.project, 'unpublished', 'Unpublished dealer');
  const operators = [{ id: f.room.operatorId, slug: 'north', name: 'North', status: 'active', secret: 'private-operator-field' },
    { id: 'another', slug: 'another', name: 'Another', status: 'suspended' }];
  f.administration.rooms.push({ ...f.room, id: 'not-published', name: 'Draft room' },
    { ...f.room, id: 'other-room', operatorId: 'another', name: 'Another room' });
  const saved = { project: f.project, administration: f.administration, projectRevision: 'project-7', administrationRevision: 'admin-3' };
  const store = { listOperatorPublications: async () => operators.map(operator => ({ operator, package: operator.id === f.room.operatorId ? f.pack : null, draft: null })) };
  const policy = { readSaved: async () => saved };
  return { ...f, saved, store, policy, operators };
}

test('registered admin and published lobby share exact identities without private media or fixture substitution', async () => {
  const f = fixture(), before = structuredClone(f.saved);
  const result = await registeredDesignCatalog({ ...f, now: () => 0 });
  assert.equal(result.source, 'registered');
  assert.equal(result.readAt, '1970-01-01T00:00:00.000Z');
  assert.equal(result.administration.operators.length, 2);
  assert.equal(result.administration.rooms.length, 3);
  assert.equal(result.administration.operators[0].packageRevision, 7);
  assert.ok(result.administration.dealers.some(row => row.id === 'unpublished'));
  assert.deepEqual(result.lobby.catalogs.map(row => row.operator.slug), ['north']);
  assert.deepEqual(result.lobby.catalogs[0].rooms.map(row => row.id), [f.room.id]);
  assert.deepEqual(result.lobby.catalogs[0].rooms[0].dealers.map(row => row.id), ['linnea']);
  assert.equal(result.administration.rooms.find(row => row.id === 'not-published').playable, false);
  assert.equal(result.administration.rooms.find(row => row.id === 'not-published').environment, null);
  assert.doesNotMatch(JSON.stringify(result), /private-operator-field|sha256|pathname|croupier\/media|_scoutPresentation|salt|password/);
  assert.deepEqual(f.saved, before);
  const lobby = parseLobbyCatalog(result);
  const choice = lobbySelection(lobby, { operatorId: 'north', roomKey: 'north:' + f.room.id, dealerId: 'linnea' });
  const adminRoom = result.administration.rooms.find(row => row.id === f.room.id);
  assert.equal(adminRoom.environment.label, choice.room.environmentLabel);
  assert.equal(adminRoom.environment.fixed, choice.room.environmentFixed);
  assert.equal(playUrlFor(choice), '/game?game=blackjack&operator=north&table=' + f.room.id + '&dealer=linnea');
  assert.equal(lobbySelection(lobby, { operatorId: 'another', roomKey: 'north:' + f.room.id, dealerId: 'linnea' }).dealer, null);
});
test("the lobby shows the published miljöbild, Admin the saved one, and no bet profile picks a picture", async () => {
  const f = fixture();
  f.saved.administration.roomGameConfigs = [{ operatorId: f.room.operatorId, roomId: f.room.id, gameConfig: { language: 'sv', limitPreset: 'high' } }];
  f.store.getPublishedRoomLimitPresets = async () => new Map([[f.room.id, 'casual']]);
  const plain = await registeredDesignCatalog(f);
  assert.equal(plain.lobby.catalogs[0].rooms[0].limitPreset, 'casual');
  assert.equal(Object.hasOwn(plain.administration.rooms.find(row => row.id === f.room.id), 'savedLimitPreset'), false, 'the bet profile is not a picture source');
  assert.equal(parseLobbyCatalog(plain).rooms[0].illustration.image, '/admin/_assets/lobby/images/lobby/room-salongen.png');
  assert.equal(parseLobbyCatalog(plain).rooms[0].image, undefined);
  // Publish a miljöbild with the room's environment, and save a newer one in the project.
  // Each picture has its own hash, so the card version shows which file it came from.
  const picture = (id, label, hex) => { const asset = { schemaVersion: 1, id, role: 'illustration', label, sha256: hex.repeat(64), size: 4096, contentType: 'image/webp', width: 1920, height: 1080 }; asset.pathname = layerAssetPath(asset); return asset; };
  const published = picture('00000000-0000-4000-8000-0000000000a1', 'Studion · miljöbild v1', 'c'), saved = picture('00000000-0000-4000-8000-0000000000a2', 'Studion · miljöbild v2', 'd');
  assert.match(published.pathname, /^croupier\/media\/illustrations\//);
  const frozen = structuredClone(readPackagePresentation(f.pack)), laneId = f.room.presentationLaneId;
  frozen.assets.push(published); frozen.lanes.find(lane => lane.id === laneId).illustration = published.id;
  f.pack.branding = withPackagePresentation(f.pack.branding, frozen);
  f.saved.project = { ...f.saved.project, layerAssets: [...(f.saved.project.layerAssets ?? []), saved],
    lanes: f.saved.project.lanes.map(lane => lane.id === laneId ? { ...lane, illustration: saved.id } : lane) };
  const result = await registeredDesignCatalog(f);
  assert.equal(result.lobby.catalogs[0].rooms[0].illustration, published.id);
  // The catalogue names the small copy of the published miljöbild: its id, and the version from that file's sha256.
  assert.deepEqual(result.lobby.catalogs[0].rooms[0].cardImage, { id: published.id, version: cardImageVersion(published.sha256) });
  const room = parseLobbyCatalog(result).rooms[0], original = '/api/presentation/layers/north/' + published.id;
  assert.equal(room.fullImage, original, 'the lobby reads the published package, never the draft');
  assert.equal(room.image, `${original}/card-${cardImageVersion(published.sha256)}.webp`, 'the card shows the small copy of that published file');
  assert.doesNotMatch(JSON.stringify(result.lobby) + JSON.stringify(room), new RegExp(`${saved.id}|${saved.sha256.slice(0, 12)}`), 'nothing of the draft picture');
  const adminRoom = result.administration.rooms.find(row => row.id === f.room.id);
  assert.equal(adminRoom.illustration, '/admin-app/api/layer-assets/' + saved.id, "Admin's room picture follows the saved environment");
  assert.equal(result.administration.compositions.find(row => row.id === laneId).illustration, '/admin-app/api/layer-assets/' + saved.id);
  assert.doesNotMatch(JSON.stringify(result.lobby), /croupier\/media|sha256/);
});
// Preview 29 Oct 2026: a new room was open and published without game settings; the lobby offered it and the
// shared table refused every seat for a minute. Admin now warns, the lobby says "förbereds" and offers no start.
test('an open published blackjack room without game settings is flagged in Admin and shown as being prepared in the lobby', async () => {
  const f = fixture();
  delete f.pack.branding.roomGameConfigVersions;
  const result = await registeredDesignCatalog(f), admin = result.administration.rooms.find(row => row.id === f.room.id);
  assert.equal(admin.published, true); assert.equal(admin.state, 'live'); assert.equal(admin.settingsMissing, true);
  assert.equal(result.administration.rooms.find(row => row.id === 'not-published').settingsMissing, undefined, 'an unpublished room has its own warning');
  assert.equal(result.lobby.catalogs[0].rooms[0].status, 'preparing');
  const lobby = parseLobbyCatalog(result), choice = lobbySelection(lobby, { operatorId: 'north', roomKey: 'north:' + f.room.id, dealerId: 'linnea' });
  assert.equal(choice.room.preparing, true); assert.equal(playUrlFor(choice), undefined, 'no game start for a room being prepared');
  // Publishing the settings binds them in the package: the warning and the "preparing" state go away.
  f.pack.branding.roomGameConfigVersions = { [f.room.id]: SETTINGS };
  const ready = await registeredDesignCatalog(f);
  assert.equal(ready.administration.rooms.find(row => row.id === f.room.id).settingsMissing, undefined);
  assert.equal(Object.hasOwn(ready.lobby.catalogs[0].rooms[0], 'status'), false);
  const room = parseLobbyCatalog(ready).rooms[0];
  assert.equal(room.preparing, undefined);
});
// Granskning PR #642: the shared table also refuses a binding without its published head. Admin and the lobby
// read the heads once per company and judge the room the same way; a failed read falls back to the binding.
test('a bound room whose settings head is missing is flagged in Admin and the lobby alike, from one read', async () => {
  const f = fixture(), read = [];
  let heads = new Set();
  f.store.getPublishedRoomConfigHeads = async pack => { read.push(pack.operatorId); if (heads instanceof Error) throw heads; return heads; };
  const judged = async () => { const result = await registeredDesignCatalog(f);
    return [result.administration.rooms.find(row => row.id === f.room.id).settingsMissing ?? false,
      result.lobby.catalogs[0].rooms[0].status ?? null]; };
  assert.deepEqual(await judged(), [true, 'preparing']);
  assert.deepEqual(read, [f.room.operatorId], 'one heads read per company, shared by Admin and the lobby');
  heads = new Set([f.room.id]);
  assert.deepEqual(await judged(), [false, null]);
  heads = Object.assign(new Error('heads unavailable'), { code: 'studio_storage_unavailable' });
  const warn = console.warn; console.warn = () => {};
  try { assert.deepEqual(await judged(), [false, null], 'a failed read judges the binding only and never takes the catalogue down'); }
  finally { console.warn = warn; }
});
test('admin and public readers preserve historical sibling grants and expose the new catalogue warning',async()=>{
  const f=fixture(),frozen=structuredClone(readPackagePresentation(f.pack));
  const {kind,hasAlpha,...source}=materialSource('blackjack-green-felt');
  const table={schemaVersion:1,id:'00000000-0000-4000-8000-000000000992',role:'table',label:'Supplied blackjack',...source};table.pathname=layerAssetPath(table);
  frozen.assets=[...frozen.assets,table];frozen.lanes[0].layers.table={...frozen.lanes[0].layers.table,enabled:true,default:table.id,allowed:[table.id]};
  const bad={...f.room,id:'historical-roulette',name:'Historical roulette',game:'roulette'};
  f.administration.rooms.push(bad);f.pack.rooms.push(bad);f.pack.tables.push(bad.id);f.pack.games.push('roulette');f.pack.branding=withPackagePresentation(f.pack.branding,frozen);
  const before=JSON.stringify({saved:f.saved,pack:f.pack});
  const result=await registeredDesignCatalog(f),good=result.administration.rooms.find(row=>row.id===f.room.id),historical=result.administration.rooms.find(row=>row.id===bad.id);
  assert.equal(good.published,true);assert.equal(good.playable,true);assert.ok(good.playUrl);
  assert.equal(historical.published,true);assert.equal(historical.playable,true);assert.ok(historical.playUrl);
  assert.equal(historical.materialWarning,'catalog_game_material_mismatch');
  assert.deepEqual(result.lobby.catalogs[0].rooms.map(row=>row.id),[f.room.id,bad.id]);
  assert.equal(JSON.stringify({saved:f.saved,pack:f.pack}),before);
});
test('registered catalog exposes protected archive identity separately from legacy suspended companies',async()=>{
  const f=fixture(),archivedAt='2026-10-13T00:00:00.000Z';f.operators[0].status='suspended';
  f.pack.branding=withOperatorLifecycle(f.pack.branding,{schemaVersion:1,operator:{archivedAt},rooms:[]});
  const result=await registeredDesignCatalog(f),operators=result.administration.operators;
  const groups={active:operators.filter(row=>row.status==='active'&&!row.archivedAt),trash:operators.filter(row=>Boolean(row.archivedAt)),
    suspended:operators.filter(row=>row.status==='suspended'&&!row.archivedAt)};
  assert.deepEqual(groups.active,[]);assert.deepEqual(groups.trash.map(row=>row.slug),['north']);
  assert.equal(groups.trash[0].archivedAt,archivedAt);assert.deepEqual(groups.suspended.map(row=>row.slug),['another']);
  assert.equal(groups.suspended[0].archivedAt,null);assert.deepEqual(result.lobby.catalogs,[]);
});

test('preview rooms and suspended operators never enter the playable lobby; genuine empty data stays empty', async () => {
  const f = fixture();
  f.administration.rooms[0].state = 'preview';
  assert.deepEqual((await registeredDesignCatalog(f)).lobby.catalogs, []);
  f.administration.rooms[0].state = 'live'; f.operators[0].status = 'suspended';
  assert.deepEqual((await registeredDesignCatalog(f)).lobby.catalogs, []);
  const empty = await registeredDesignCatalog({ store: { listOperatorPublications: async () => [] }, policy: {
    readSaved: async () => ({ project: { dealers: [], lanes: [] }, administration: { rooms: [] }, projectRevision: 'a', administrationRevision: 'b' }),
  } });
  assert.deepEqual(empty.administration.operators, []);
  assert.deepEqual(empty.administration.dealers, []);
  assert.deepEqual(empty.lobby.catalogs, []);
});

test('storage failure and cross-operator package mismatch fail closed', async () => {
  const f = fixture();
  await assert.rejects(registeredDesignCatalog({ ...f, store: { ...f.store, listOperatorPublications: async () => { throw Error('offline'); } } }), /offline/);
  await assert.rejects(registeredDesignCatalog({ ...f, store: { ...f.store, listOperatorPublications: async () => [{ operator: f.operators[0], package: { ...f.pack, operatorId: 'other' }, draft: null }] } }), error => error.statusCode === 503);
});

test('a published non-live room retains frozen dealers after saved composition edits', async () => {
  const f = fixture();
  f.administration.rooms[0].state = 'preview';
  f.project.lanes[0].dealers = ['unpublished'];
  f.project.lanes[0].layers.dealer = { enabled: true, default: 'unpublished', allowed: ['unpublished'] };
  const result = await registeredDesignCatalog(f);
  const room = result.administration.rooms.find(row => row.id === f.room.id);
  assert.equal(room.published, true); assert.equal(room.playable, false);
  assert.deepEqual(room.dealerIds, ['linnea']);
  assert.equal(room.dealerSource, 'published');
  assert.equal(room.dealers[0].name, 'Linnea');
  const draft = result.administration.rooms.find(row => row.id === 'not-published');
  assert.equal(draft.dealerSource, 'saved'); assert.deepEqual(draft.dealerIds, ['unpublished']);
});

test('catalog request reauthorizes before reads, accepts GET/HEAD only and never caches by session', async () => {
  let reads = 0, authorizations = 0;
  const request = new Request('https://studio.test/admin/_data/catalog');
  const options = { authorize: async () => { authorizations++; }, readCatalog: async () => { reads++; return { schemaVersion: 1 }; } };
  const denied = Object.assign(new Error('denied'), { statusCode: 403 });
  await assert.rejects(serveDesignCatalog(request, { ...options, authorize: async () => { throw denied; } }), error => error === denied);
  assert.equal(reads, 0);
  const response = await serveDesignCatalog(request, options);
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { schemaVersion: 1 });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('vary'), 'Cookie');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  const head = await serveDesignCatalog(new Request(request.url, { method: 'HEAD' }), options);
  assert.equal(await head.text(), ''); assert.equal(authorizations, 2); assert.equal(reads, 2);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal((await serveDesignCatalog(new Request(request.url, { method }), options)).status, 405);
  assert.equal(authorizations, 2); assert.equal(reads, 2);
  const query = await serveDesignCatalog(new Request(request.url + '?operator=other'), options);
  assert.equal(query.status, 400); assert.equal(reads, 2);
});
test('Admin sees an open appearance draft per company; a published or missing draft reads as none', async () => {
  const f = fixture();
  const draft = { operatorId: f.room.operatorId, revision: 2, basePackageRevision: 7, action: 'draft.save', branding: {}, sourcePackageRevision: null };
  const read = async draftOf => (await registeredDesignCatalog({ ...f, store: { ...f.store, listOperatorPublications: async () => Promise.all((await f.store.listOperatorPublications())
    .map(async row => ({ ...row, draft: await draftOf(row.operator.id) }))) } })).administration.operators.map(row => row.appearanceDraft);
  assert.deepEqual(await read(async id => id === f.room.operatorId ? draft : null), [true, false]);
  assert.deepEqual(await read(async () => ({ ...draft, action: 'draft.publish' })), [false, false]);
  assert.deepEqual(await read(async () => null), [false, false]);
});
