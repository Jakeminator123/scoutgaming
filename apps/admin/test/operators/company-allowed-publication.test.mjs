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
import { canonicalStudioJson, StudioStorageError } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { layerMeasurementAuthority } from '../../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import { NATIVE_FILMED_PLANNING_MUTATION } from '../../lib/presentation-runtime-readiness.mjs';
import { registeredDesignCatalog } from '../../lib/design-preview-catalog.mjs';
import { allowedModel } from '../../components/admin/company-allowed.mjs';
import { baselineOf, planLanes, sliceOf, startDraft } from '../../components/admin/company-allowed-flow.mjs';
import { addDealer } from '../../../../packages/presentation/contracts/studio-model.mjs';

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
// terrace: spelbordens scen har bara dragan och bildscenen (Terrassen) bara paow, som granskningens Orbit.
async function company(t, { tableScene = false, terrace = false } = {}) {
  const f = await partnerPostgresFixture(t, terrace ? { laneDealers: ['dragan'] } : {});
  const doc = await f.raw.readDocument('project'), extra = structuredClone(f.lane);
  extra.id = 'image-scene'; extra.label = 'Bildscen'; extra.operatorAdjustable = []; extra.layers.background = image(HALL);
  if (terrace) { extra.label = 'Terrassen'; extra.dealers = ['paow']; extra.layers.dealer = { ...extra.layers.dealer, default: 'paow', allowed: ['paow'] }; }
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

// Sidans underlag ur samma katalog som Admins sida läser (design-preview-catalog.mjs), bockarna från det publicerade med
// ändringen ovanpå, och scenplanen som sidan skickar (company-allowed-flow.mjs planLanes).
async function pagePlan(f, change = draft => draft) {
  const policy = { readSaved: async () => { const project = await f.raw.readDocument('project'), administration = await f.raw.readDocument('administration');
    return { project: project.value, administration: administration.value, projectRevision: project.revision, administrationRevision: administration.revision }; } };
  const { administration } = await registeredDesignCatalog({ store: f.direct, policy }), project = (await f.raw.readDocument('project')).value;
  const slice = sliceOf(administration, 'north'), model = allowedModel({ administration, project, company: administration.operators.find(row => row.id === 'north') });
  const draft = change(startDraft(baselineOf(slice, model), slice, model));
  const assignment = { allow: { ...draft.allow }, limitPresets: [...draft.limitPresets], languages: [...draft.languages], dealers: [...draft.dealers], backgrounds: [...draft.backgrounds], tables: [...draft.tables] };
  return { slice, model, draft, assignment, ...planLanes({ slice, model, draft }) };
}
const mismatch = { error: 'studio_company_lanes_mismatch', code: 'studio_company_lanes_mismatch' };

// Granskningens fynd 2: Terrassen (bildscenen, inget spelbord) är publicerad med paow (granskningens Orbit). I projektet är
// den sedan sparad med dealern Nova, och en ny scen åt paow finns där, men inget av det är publicerat. Admin ändrar bara en
// bakgrund i listorna. Sidan räknar bolagets scener på de frysta dealerna, och servern nekar scener räknade på projektet.
test('a changed background keeps a published scene with its frozen dealer; nothing is taken from the project', async t => {
  const { f, extra, post, pack, lists, body, snapshot } = await company(t, { terrace: true });
  const explicit = await post(await body('publish-company-assignment', await lists({ dealers: ['dragan', 'paow'] })));
  assert.equal(explicit.status, 200, JSON.stringify(explicit.body));
  const before = await pack(), frozen = readPackagePresentation(before), terrace = frozen.lanes.find(row => row.id === extra.id);
  assert.deepEqual([terrace.label, terrace.layers.dealer.default, terrace.layers.dealer.allowed], ['Terrassen', 'paow', ['paow']]);
  // Sparat i projektet men inte publicerat: Terrassen får Nova, och paow får en ny scen.
  const doc = await f.raw.readDocument('project'), value = addDealer(doc.value, 'nova', 'Nova'), saved = value.lanes.find(row => row.id === extra.id);
  value.lanes.push({ ...structuredClone(saved), id: 'paow-ny', label: 'Paow ny' });
  Object.assign(saved, { label: 'Terrassen sparad', dealers: ['nova'], layers: { ...saved.layers, dealer: { ...saved.layers.dealer, default: 'nova', allowed: ['nova'] } } });
  await f.raw.saveDocument('project', { value, expectedRevision: doc.revision, actor: 'fixture', layerMeasurementAuthority });
  const project = await f.raw.readDocument('project');
  const page = await pagePlan(f, draft => ({ ...draft, backgrounds: [HALL, TERRACE] }));
  assert.deepEqual(page.slice.laneDealers[extra.id], ['paow'], 'the catalog gives the frozen dealer, not the saved Nova');
  assert.deepEqual(page.draft.dealers, ['dragan', 'paow']);
  assert.deepEqual([[...page.lanes].sort(), page.create], [[f.lane.id, extra.id].sort(), []], 'Terrassen stays, and no scene for paow is taken from the project');
  const request = (action, lanes) => ({ action, operatorId: 'north', expectedPackageRevision: before.revision, lanes, assignment: page.assignment });

  await t.test('scenes counted on the project are refused, in the preview and the publication, and nothing is written', async () => {
    // Det sidan räknade förut (Terrassen släpps och paows nya scen hämtas), bara Terrassen släppt, och en ny scen åt en dealer som bolaget har fryst.
    for (const lanes of [[f.lane.id, 'paow-ny'], [f.lane.id], [f.lane.id, extra.id, 'paow-ny']]) {
      for (const action of ['preview-company-assignment', 'publish-company-assignment']) {
        const unchanged = await snapshot(), response = await post(request(action, lanes));
        assert.equal(response.status, 422, `${action} ${lanes}: ${JSON.stringify(response.body)}`);
        assert.deepEqual(response.body, mismatch);
        assert.deepEqual(await snapshot(), unchanged, `${action} ${lanes}: inget ändrat`);
      }
    }
  });

  await t.test('the page\'s scenes publish the lists only: the frozen Terrassen stays with paow, the project\'s changes stay out', async () => {
    const preview = await post(request('preview-company-assignment', page.lanes));
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.deepEqual([preview.body.rooms, preview.body.paused], [[], []], 'the tables\' scene is untouched');
    const response = await post(request('publish-company-assignment', page.lanes));
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const after = await pack(), next = readPackagePresentation(after), lane = next.lanes.find(row => row.id === extra.id);
    assert.equal(after.revision, before.revision + 1);
    assert.deepEqual([...after.lanes].sort(), [f.lane.id, extra.id].sort(), 'Terrassen is still published; the new scene for paow is not');
    assert.deepEqual([lane.label, lane.dealers, lane.layers.dealer.default, lane.layers.dealer.allowed], ['Terrassen', ['paow'], 'paow', ['paow']],
      'the frozen scene with its frozen dealer, not the saved Nova');
    assert.deepEqual(lane.layers.background, { ...image(HALL), allowed: [HALL, TERRACE] }, 'only the list changes it');
    assert.deepEqual([next.registeredDealers, next.playback], [frozen.registeredDealers, frozen.playback], 'no dealer or clip is captured');
    assert.ok(!JSON.stringify(next).includes('nova'), 'Nova is nowhere in the publication');
    assert.deepEqual(await f.raw.readDocument('project'), project, 'the project is not changed');
  });
});

// Granskningens fynd 3: en ny scen åt paow tar med dragan, som bolaget redan har, och projektets lobbybild för dragan följer
// med när scenen fångas (presentation-room-api.mjs mergePresentation). Förhandsvisningen fångar på samma sätt som
// skrivningen och säger samma spelbord.
test('the preview counts a new scene on the same capture as the publication', async t => {
  const { f, extra, post, pack, lists, body, hashes } = await company(t, { terrace: true });
  // Bolaget har bara spelbordens scen (dragan): Terrassen går när paow bockas ur.
  const narrowed = await post({ ...await body('publish-company-assignment', await lists({ dealers: ['dragan'] })), lanes: [f.lane.id] });
  assert.equal(narrowed.status, 200, JSON.stringify(narrowed.body));
  const STILL = '99999999-9999-4999-8999-999999999999', still = { schemaVersion: 1, id: STILL, role: 'portrait', label: 'Dragan lobby', sha256: 'c'.repeat(64), size: 1000,
    contentType: 'image/webp', width: 720, height: 720 };
  const doc = await f.raw.readDocument('project'), value = doc.value;
  value.layerAssets = [...value.layerAssets, { ...still, pathname: layerAssetPath(still) }];
  value.dealers.find(row => row.id === 'dragan').lobby = { still: STILL, loop: null, source: { id: '12121212-1212-4212-8212-121212121212', sha256: 'd'.repeat(64) } };
  // Terrassen, inte längre bolagets, sparas med dragan som tillåten dealer; den blir paows nya scen.
  const scene = value.lanes.find(row => row.id === extra.id);
  scene.dealers = ['paow', 'dragan']; scene.layers.dealer = { ...scene.layers.dealer, default: 'paow', allowed: ['paow', 'dragan'] };
  await f.raw.saveDocument('project', { value, expectedRevision: doc.revision, actor: 'fixture', layerMeasurementAuthority });
  const page = await pagePlan(f, draft => ({ ...draft, dealers: ['dragan', 'paow'] }));
  assert.deepEqual([page.lanes, page.create], [[f.lane.id, extra.id], []], 'paow is new to the company: its scene comes from the project');
  const request = action => ({ action, operatorId: 'north', expectedPackageRevision: (narrowed.body.packageRevision), lanes: page.lanes, assignment: page.assignment });
  const roomHashes = await hashes();
  const preview = await post(request('preview-company-assignment'));
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  const response = await post(request('publish-company-assignment'));
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const after = await hashes(), changed = Object.keys(after).filter(id => after[id] !== roomHashes[id]).sort();
  assert.deepEqual(readPackagePresentation(await pack()).registeredDealers.find(row => row.id === 'dragan').lobby?.still, STILL, 'the captured scene brought dragan\'s lobby image');
  assert.ok(changed.length > 0, 'the tables with dragan get a new frozen content');
  assert.deepEqual(preview.body.rooms.map(row => row.id).sort(), changed, 'the preview named exactly the tables the publication changed');
});

// Granskningens fynd 6: ett fruset klipp eller material som tagits bort sedan publiceringen, och scener som inte stämmer,
// når sidan med sin kod (company-allowed-flow.mjs säger dem med egna ord), aldrig som ett naket "Conflict".
test('a removed frozen clip or material and mismatched scenes reach the page by their code', async () => {
  const scope = { environment: 'company-codes', workspaceId: 'isolated' };
  for (const [code, status] of [['studio_presentation_resource_unavailable', 409], ['studio_layer_asset_deletion_pending', 409], ['studio_company_lanes_mismatch', 422]]) {
    const route = 'POST /admin-app/api/admin/operator-package';
    const http = createStudioAdminApi({ authorize: async () => ({ ...admin, scope }), allowedOrigins: [origin], publicHosts: ['studio.fixture.invalid'],
      handlers: new Map([[route, async () => ({ ok: true })]]), preparations: new Map([[route, async () => { throw new StudioStorageError(code, status); }]]),
      mutationTransaction: async work => work() });
    for (const action of ['publish-company-assignment', 'preview-company-assignment']) {
      const response = await http.handle(new Request(`${origin}/admin-app/api/admin/operator-package`, { method: 'POST',
        headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
        body: JSON.stringify({ action, operatorId: 'north', expectedPackageRevision: 3, lanes: ['scen'], assignment: { dealers: ['orbit'] } }) }));
      assert.deepEqual([response.status, await response.json()], [status, { error: code, code }], `${action} ${code}`);
    }
  }
});

// Fynd 6: en dealer som har tagits bort (inte längre i bolagets frysta scener) visas aldrig som ett rått id.
test('a listed dealer the published scenes no longer carry is left out of the company\'s assignment', () => {
  const presentation = { lanes: [{ id: 'scen', layers: { dealer: { default: 'orbit', allowed: ['orbit'] }, background: { allowed: [] }, table: { allowed: [] } }, dealers: ['orbit'], operatorAdjustable: [] }],
    assets: [], registeredDealers: [{ id: 'orbit', label: 'Orbit' }] };
  const pack = { branding: { [PARTNER_ASSIGNMENT_KEY]: { allow: { dealer: true }, dealers: ['orbit', 'borttagen'] } } };
  assert.deepEqual(companyAssignment(pack, presentation).dealers, [{ id: 'orbit', label: 'Orbit' }]);
});
