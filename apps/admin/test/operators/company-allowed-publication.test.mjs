// Får använda mot riktig PostgreSQL-SQL (PGlite): Spara och publicera publicerar listorna, inget annat (Jakob 11 november
// 2026). Bolagets frysta scener står kvar och får bara listornas bakgrunder och bord; projektets sparade men opublicerade
// scenändringar följer inte med; ett spelbord vars scen inte berörs behåller sitt frysta innehåll (presentationHash); en
// ändring av bara rättigheter, nivåer eller språk rör ingen scen; ett pausat spelbord stoppar med sitt id och ingen annan
// text; listor som inte ryms nekas och inget sparas. Förhandsvisningen räknar samma sak utan att skriva.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partnerPostgresFixture } from '../fixtures/partner-postgres.mjs';
import { createOperatorPackageApi } from '../../lib/operator-package-api.mjs';
import { createStudioAdminApi } from '../../lib/studio-admin-api.mjs';
import { adminAssignmentView, companyAssignment, PARTNER_ASSIGNMENT_KEY } from '../../lib/partner-assignment.mjs';
import { readPackagePresentation } from '../../../../packages/presentation/server/presentation-package.mjs';
import { roomPresentationEffect } from '../../../../packages/presentation/server/room-game-publication.mjs';
import { listPackageRooms } from '../../../../packages/presentation/server/package-rooms.mjs';
import { LEGACY_BRANDING_LIMIT, PRESENTATION_STORAGE_KEY } from '../../../../packages/presentation/server/presentation-storage.mjs';
import { layerAssetPath } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import { canonicalStudioJson } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { layerMeasurementAuthority } from '../../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import { NATIVE_FILMED_PLANNING_MUTATION } from '../../lib/presentation-runtime-readiness.mjs';

const origin = 'https://studio.fixture.invalid';
const admin = { user: 'assignment-admin', role: 'admin', accountId: '7' };
const HALL = '55555555-5555-4555-8555-555555555555', TERRACE = '66666666-6666-4666-8666-666666666666';
function background(id, label) {
  const row = { schemaVersion: 1, id, role: 'background', label, sha256: id.replaceAll('-', '').padEnd(64, 'a').slice(0, 64), size: 1000, contentType: 'image/webp', width: 1920, height: 1080 };
  return { ...row, pathname: layerAssetPath(row) };
}
const image = id => ({ enabled: true, mode: 'image', default: id, allowed: [id] });

// Bolaget north med två publicerade scener: spelbordens (north-a, north-b) och en bildscen utan spelbord.
// tableScene: spelbordens scen har också en bildbakgrund, så att en bakgrundslista ändrar den.
async function company(t, { tableScene = false } = {}) {
  const f = await partnerPostgresFixture(t);
  const doc = await f.raw.readDocument('project'), extra = structuredClone(f.lane);
  extra.id = 'image-scene'; extra.label = 'Bildscen'; extra.operatorAdjustable = []; extra.layers.background = image(HALL);
  doc.value.layerAssets = [...(doc.value.layerAssets ?? []), background(HALL, 'Hall'), background(TERRACE, 'Terrass')];
  if (tableScene) doc.value.lanes.find(row => row.id === f.lane.id).layers.background = image(HALL);
  doc.value.lanes.push(extra);
  await f.raw.saveDocument('project', { value: doc.value, expectedRevision: doc.revision, actor: 'fixture', layerMeasurementAuthority });
  const registry = { loadCaptured: async snapshot => ({ videos: snapshot.mediaRows.map(row => ({ ...row, dealer: row.classification.dealerId, bytes: row.size, available: true, integrity: 'verified' })),
    families: [], summary: { readable: true, snapshotReadable: true } }), verifyCapturedMedia: async () => {} };
  const api = createOperatorPackageApi({ pool: f.pool, scope: f.scope, repository: f.repository, videoRegistry: registry });
  const http = createStudioAdminApi({ authorize: async () => ({ ...admin, scope: f.scope }), allowedOrigins: [origin], publicHosts: ['studio.fixture.invalid'],
    handlers: api.handlers, preparations: api.preparations, mutationTransaction: f.config.presentationTransaction });
  const post = async body => {
    const response = await http.handle(new Request(`${origin}/admin-app/api/admin/operator-package`, { method: 'POST',
      headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  };
  const pack = () => f.direct.getCurrentPackage('north');
  const published = await post({ operatorId: 'north', lanes: [f.lane.id, extra.id], expectedPackageRevision: (await pack()).revision });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  // Sidans listor: det publicerade (härlett eller uttryckligt), med ändringen ovanpå.
  const lists = async (patch = {}) => {
    const current = await pack(), view = adminAssignmentView(current, readPackagePresentation(current));
    return { allow: { ...view.allow }, limitPresets: [...view.limitPresets], languages: [...view.languages], ...view.current, ...patch };
  };
  const body = async (action, assignment) => ({ action, operatorId: 'north', expectedPackageRevision: (await pack()).revision,
    ...(action === 'publish-assignment' ? {} : { lanes: [f.lane.id, extra.id] }), assignment });
  const hashes = async () => {
    const current = await pack(), administration = (await f.raw.readDocument('administration')).value;
    return Object.fromEntries(listPackageRooms({ administration, package: current, operatorId: 'north' }).map(room => [room.id, roomPresentationEffect(current, room).presentationHash]));
  };
  const snapshot = async () => ({ north: await pack(), south: await f.direct.getCurrentPackage('south'), project: await f.raw.readDocument('project'),
    administration: await f.raw.readDocument('administration') });
  return { f, extra, post, pack, lists, body, hashes, snapshot };
}

test('Spara och publicera lays the lists over what is published; saved but unpublished scene changes stay out', async t => {
  const { f, extra, post, pack, lists, body, hashes, snapshot } = await company(t);
  const before = await pack(), frozen = readPackagePresentation(before), roomHashes = await hashes();
  // Sparat i projektet men inte publicerat: båda scenerna byter namn, och bildscenen får en annan bakgrund.
  const doc = await f.raw.readDocument('project');
  doc.value.lanes.find(row => row.id === f.lane.id).label = 'Sparad men inte publicerad';
  Object.assign(doc.value.lanes.find(row => row.id === extra.id), { label: 'Bildscen sparad', layers: { ...extra.layers, background: image(TERRACE) } });
  await f.raw.saveDocument('project', { value: doc.value, expectedRevision: doc.revision, actor: 'fixture', layerMeasurementAuthority });
  const project = await f.raw.readDocument('project');
  const wanted = await lists({ backgrounds: [HALL, TERRACE] });

  await t.test('the preview writes nothing and names no table: their scene does not change', async () => {
    const unchanged = await snapshot(), preview = await post(await body('preview-company-assignment', wanted));
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual(preview.body, { ok: true, operatorId: 'north', packageRevision: before.revision, rooms: [], paused: [] });
    assert.deepEqual(await snapshot(), unchanged);
  });

  await t.test('only the lists are published: frozen scenes stay, the image scene gets the listed background', async () => {
    const response = await post(await body('publish-company-assignment', wanted));
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const after = await pack(), next = readPackagePresentation(after), lane = (presentation, id) => presentation.lanes.find(row => row.id === id);
    assert.equal(after.revision, before.revision + 1);
    assert.deepEqual(lane(next, f.lane.id), lane(frozen, f.lane.id), 'the tables\' scene is exactly what was frozen, not the saved label');
    assert.equal(lane(next, extra.id).label, 'Bildscen', 'the saved but unpublished name does not follow');
    assert.deepEqual(lane(next, extra.id).layers.background, { ...image(HALL), allowed: [HALL, TERRACE] }, 'the frozen default stays; the list adds Terrass');
    assert.deepEqual([next.registeredDealers, next.playback], [frozen.registeredDealers, frozen.playback], 'no dealer or clip is captured again');
    assert.deepEqual(await hashes(), roomHashes, 'a table whose scene is untouched keeps its presentationHash');
    assert.deepEqual(after.branding[PARTNER_ASSIGNMENT_KEY], { allow: wanted.allow, limitPresets: wanted.limitPresets, languages: ['en', 'sv'],
      dealers: wanted.dealers, backgrounds: [HALL, TERRACE], tables: wanted.tables });
    assert.deepEqual(await f.raw.readDocument('project'), project, 'the project is not changed');
  });

  await t.test('rights, levels or languages alone touch no scene', async () => {
    const current = await pack(), response = await post(await body('publish-assignment', await lists({ allow: { ...wanted.allow, pause: true }, languages: ['sv'] })));
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const after = await pack();
    assert.deepEqual(readPackagePresentation(after), readPackagePresentation(current));
    assert.deepEqual(await hashes(), roomHashes);
    assert.deepEqual([after.branding[PARTNER_ASSIGNMENT_KEY].allow.pause, after.branding[PARTNER_ASSIGNMENT_KEY].languages], [true, ['sv']]);
  });

  await t.test('lists that do not fit the company\'s publication are refused, and nothing is saved', async () => {
    // Bolagets egen del av brandingen (utan tilldelning) fylls nästan till gränsen (8 000 byte), så att listorna inte ryms.
    const current = await pack(), branding = { ...current.branding }; delete branding[PARTNER_ASSIGNMENT_KEY];
    const ordinary = { ...branding }; delete ordinary[PRESENTATION_STORAGE_KEY];
    const filler = 'x'.repeat(LEGACY_BRANDING_LIMIT - Buffer.byteLength(canonicalStudioJson(ordinary)) - 60);
    await f.direct.publishPackage({ actor: 'fixture', operatorId: 'north', expectedRevision: current.revision, lanes: current.lanes, games: current.games,
      tables: current.tables, branding: { ...branding, filler } });
    const unchanged = await snapshot(), response = await post(await body('publish-company-assignment', await lists({ backgrounds: [TERRACE, HALL] })));
    assert.equal(response.status, 422, JSON.stringify(response.body));
    assert.deepEqual(response.body, { error: 'assignment_invalid', code: 'assignment_invalid', field: null, id: null, reason: 'too-large' });
    assert.deepEqual(await snapshot(), unchanged);
  });
});

test('a paused table with published settings stops a list change with its id; rights alone never; the preview says it first', async t => {
  const { f, post, pack, lists, body, snapshot } = await company(t, { tableScene: true });
  // north-a får publicerade spelinställningar (partnerns väg) och pausas.
  const grant = async assignment => {
    const current = await pack();
    return f.repository.withMutationContext(() => f.direct.publishPackage({ actor: 'fixture', operatorId: 'north', expectedRevision: current.revision,
      lanes: current.lanes, games: current.games, tables: current.tables, branding: { ...current.branding, [PARTNER_ASSIGNMENT_KEY]: assignment } }), [NATIVE_FILMED_PLANNING_MUTATION]);
  };
  const call = async (action, payload) => { const response = await f.call(action, { body: payload }); return { status: response.status, body: await response.json() }; };
  await grant({ allow: { language: true, limit: true, pause: true }, limitPresets: ['casual', 'prive'] });
  const draft = await call('room-settings', { action: 'save-draft', roomId: f.id('north-a'), expectedPackageRevision: (await pack()).revision, expectedDraftRevision: null,
    gameConfig: { language: 'sv', limitPreset: 'prive' } });
  assert.equal(draft.status, 200, JSON.stringify(draft.body));
  const settings = await call('room-settings', { action: 'publish', roomId: f.id('north-a'), expectedPackageRevision: (await pack()).revision, expectedDraftRevision: draft.body.draft.revision });
  assert.equal(settings.status, 200, JSON.stringify(settings.body));
  const paused = await call('room-state', { roomId: f.id('north-a'), state: 'pending', expectedState: 'live', expectedPackageRevision: (await pack()).revision });
  assert.equal(paused.status, 200, JSON.stringify(paused.body));
  const wanted = await lists({ backgrounds: [HALL, TERRACE] });

  await t.test('the preview names the open table that gets new choices and the paused one that stops the save', async () => {
    const preview = await post(await body('preview-company-assignment', wanted));
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual([preview.body.rooms, preview.body.paused], [[{ id: f.id('north-b'), name: f.id('north-b') }], [{ id: f.id('north-a'), name: f.id('north-a') }]]);
  });

  await t.test('the publication is refused with the paused table\'s id, never a conflict, and nothing changes', async () => {
    const unchanged = await snapshot(), response = await post(await body('publish-company-assignment', wanted));
    assert.equal(response.status, 409, JSON.stringify(response.body));
    assert.deepEqual(response.body, { error: 'studio_company_room_paused', code: 'studio_company_room_paused', roomId: f.id('north-a') });
    assert.deepEqual(await snapshot(), unchanged);
  });

  await t.test('rights, levels or languages are never stopped by a paused table', async () => {
    const response = await post(await body('publish-assignment', await lists({ languages: ['sv'] })));
    assert.equal(response.status, 200, JSON.stringify(response.body));
  });

  await t.test('once the table is open again the lists are published', async () => {
    const opened = await call('room-state', { roomId: f.id('north-a'), state: 'live', expectedState: 'pending', expectedPackageRevision: (await pack()).revision });
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    const response = await post(await body('publish-company-assignment', await lists({ backgrounds: [HALL, TERRACE] })));
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.deepEqual(readPackagePresentation(await pack()).lanes.find(row => row.id === f.lane.id).layers.background.allowed, [HALL, TERRACE]);
  });
});

// Fynd 6: en dealer som har tagits bort (inte längre i bolagets frysta scener) visas aldrig som ett rått id.
test('a listed dealer the published scenes no longer carry is left out of the company\'s assignment', () => {
  const presentation = { lanes: [{ id: 'scen', layers: { dealer: { default: 'orbit', allowed: ['orbit'] }, background: { allowed: [] }, table: { allowed: [] } }, dealers: ['orbit'], operatorAdjustable: [] }],
    assets: [], registeredDealers: [{ id: 'orbit', label: 'Orbit' }] };
  const pack = { branding: { [PARTNER_ASSIGNMENT_KEY]: { allow: { dealer: true }, dealers: ['orbit', 'borttagen'] } } };
  assert.deepEqual(companyAssignment(pack, presentation).dealers, [{ id: 'orbit', label: 'Orbit' }]);
});
