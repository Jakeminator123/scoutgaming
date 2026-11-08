import assert from 'node:assert/strict';
import test from 'node:test';
import { addDealer, createEmptyProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { tableStandardFor } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { createDealerTable, dealerTableHinder, dealerTableView, smallBackgrounds, standardBackgrounds, standardScene } from '../../components/admin/dealer-table-flow.mjs';
import { sceneStandard } from '../../components/admin/scene-list.mjs';
/** Det som avviker standarden (sceneStandard), som märket säger det. */
const standardGaps = (lane, project, manifests) => sceneStandard(lane, project, manifests).gaps;
import { laneEnvironmentFixed } from '../../components/admin/lib/room-quick-create.mjs';
import { J3_PLACEMENT, STANDARD_J3_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';
import { STANDARD_FILM_BANK_ID, registeredFilmedProfileById } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { bankOwnCopyProfile } from '../../../../test/fixtures/native-room-game-material.mjs';

const OLIVE = '22222222-2222-4222-8222-222222222222', BACKDROP = '55555555-5555-4555-8555-555555555555', uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const backdrop = (id, label, extra = {}) => ({ schemaVersion: 1, id, role: 'background', label, sha256: 'b'.repeat(64), size: 48, contentType: 'image/png', pathname: `croupier/media/backgrounds/${id}/${'b'.repeat(64)}.png`, width: 1920, height: 1080, ...extra });
const seed = () => ({ ...addDealer(createEmptyProject(), 'clown', 'Clown'), revision: 'p1', layerAssets: [tableAssetFor(STANDARD_J3_MANIFEST, OLIVE), backdrop(BACKDROP, 'Boden (palma, V3)')] });
const standardOf = project => tableStandardFor({ dealerId: 'clown', project, manifests: [STANDARD_J3_MANIFEST] });
const keys = () => { let n = 0; return () => uuid(++n); };

test('bakgrunderna är de i minst 1920 × 1080 oavsett bredd, utan märkningen i namnet; de för små visas med sin etikett', () => {
  const project = { layerAssets: [backdrop('a', 'Boden (palma, V3)'), backdrop('b', 'Liten', { width: 1280, height: 720 }), backdrop('c', 'Film', { contentType: 'video/mp4' }), { ...backdrop('d', 'Bord'), role: 'table' },
    backdrop('e', 'Vegas panorama', { width: 3840, height: 1080 }), backdrop('f', 'La panorama', { width: 1774, height: 887 }), backdrop('g', 'Ram (4:3)', { width: 1920, height: 1440 })] };
  const rows = standardBackgrounds(project);
  assert.deepEqual(rows.map(row => row.name), ['Boden', 'Ram', 'Vegas panorama'], 'ett panorama och 4:3-ramen passar; en mindre bild och en film gör det inte');
  assert.equal(rows[0].image, '/admin-app/api/layer-assets/a/preview');
  assert.deepEqual(smallBackgrounds(project), [
    { id: 'f', name: 'La panorama', image: '/admin-app/api/layer-assets/f/preview', gap: 'Avviker: för liten (minst 1920 × 1080)' },
    { id: 'b', name: 'Liten', image: '/admin-app/api/layer-assets/b/preview', gap: 'Avviker: för liten (minst 1920 × 1080)' }]);
});

test('den nya scenen är fast, sparbar och räknas som Standard 4', () => {
  const project = seed(), standard = standardOf(project);
  const background = standardBackgrounds(project)[0];
  const plan = standardScene({ project, dealerId: 'clown', dealerLabel: 'Clown', background, standard, newKey: keys() });
  const lane = plan.project.lanes.at(-1);
  assert.equal(lane.id, plan.laneId);
  assert.equal(lane.label, 'Clown · Boden');
  assert.equal(laneEnvironmentFixed(plan.project, lane), true, 'servern kräver en fast scen för ett nytt spelbord');
  assert.doesNotThrow(() => validateProject(plan.project));
  assert.deepEqual(standardGaps(lane, plan.project, [STANDARD_J3_MANIFEST]), []);
  assert.deepEqual(standardScene({ project: plan.project, dealerId: 'clown', dealerLabel: 'Clown', background, standard, newKey: keys() }), { laneId: lane.id, project: null }, 'samma val ger samma scen');
});

test('det som stoppar sägs i klartext innan något har gjorts', () => {
  const ready = standardOf(seed()), companies = [{ id: 'a' }], backgrounds = [{ id: 'b' }];
  const base = { complete: true, standard: ready, companies, backgrounds };
  assert.equal(dealerTableHinder(base), null);
  assert.match(dealerTableHinder({ ...base, complete: false }), /saknar klipp/);
  assert.match(dealerTableHinder({ ...base, standard: null }), /filmbank/);
  assert.match(dealerTableHinder({ ...base, standard: { status: 'table-missing' } }), /finns inte i materialet/);
  assert.match(dealerTableHinder({ ...base, standard: { status: 'ready', placement: { method: 'förslag' } } }), /inte uppmätt för dealern/);
  assert.match(dealerTableHinder({ ...base, companies: [] }), /inget aktivt bolag/);
  assert.match(dealerTableHinder({ ...base, backgrounds: [] }), /ingen bakgrund i minst 1920 × 1080/);
  assert.match(dealerTableHinder({ ...base, backgrounds: [], small: [{ id: 'f' }] }), /för små för spelbilden \(minst 1920 × 1080\)/, 'bara för små bilder: säg det, inte att bakgrund saknas');
  assert.equal(dealerTableHinder({ ...base, small: [{ id: 'f' }] }), null, 'en för liten bild stoppar inget när en passande finns');
});

function chain({ preflight = {}, create = null, more = [] } = {}) {
  let project = seed();
  const calls = { saves: 0, reads: 0, creates: [] };
  const catalog = { source: 'registered', administration: { revisions: {}, operators: [{ id: 'north', slug: 'north', name: 'North', status: 'active', archivedAt: null, packageRevision: 1 }, { id: 'gone', slug: 'gone', name: 'Gone', status: 'suspended', archivedAt: null }, ...more], rooms: [], dealers: [], compositions: [] } };
  const studio = { load: async () => ({ project, catalog, inventory: { videos: [] } }), save: async next => { calls.saves += 1; project = { ...next, revision: `p${calls.saves + 1}` }; return project; } };
  const rooms = { read: async context => { calls.reads += 1; return { ready: true, reason: null, projectRevision: context.projectRevision, administrationRevision: 'a1', packageRevision: 1, ...preflight }; },
    create: async (context, payload) => { calls.creates.push(payload); if (create) return create(payload); return { ok: true, room: { id: 'r1', name: payload.name }, packageRevision: 2, playUrl: '/play/blackjack?room=r1', published: { packageRevision: 2, gameConfig: payload.gameConfig } }; } };
  const fetchImpl = async () => ({ ok: true, json: async () => ({ bankStandard: standardOf(project) }) });
  return { calls, project: () => project, flow: createDealerTable({ dealerId: 'clown', dealerLabel: 'Clown', fetchImpl, studio, rooms, newKey: keys(), coverageOf: () => ({ complete: true }) }) };
}
async function opened(options) {
  const f = chain(options);
  await f.flow.open();
  assert.equal(f.flow.getState().hinder, null);
  return f;
}
async function ready(options) {
  const f = await opened(options);
  f.flow.change({ backgroundId: BACKDROP });
  return f;
}

test('dialogen väljer det enda aktiva bolaget och dealerns namn, men ingen bakgrund', async () => {
  const f = await opened();
  const { choice, companies } = f.flow.getState();
  assert.deepEqual(companies.map(row => row.id), ['north']);
  assert.deepEqual([choice.operatorId, choice.backgroundId, choice.name], ['north', '', 'Clown']);
  assert.equal(dealerTableView(f.flow.getState()).canStart, false, 'bakgrunden väljs alltid');
});

test('Sätt vid bord gör scenen och sedan spelbordet med den scenen, inte bolagets standardscen', async () => {
  const f = await ready();
  await f.flow.start();
  const state = f.flow.getState(), lane = f.project().lanes.at(-1);
  assert.equal(state.result.ok, true, JSON.stringify(state.result));
  assert.equal(f.calls.saves, 1);
  assert.equal(f.calls.creates[0].presentationLaneId, lane.id);
  assert.deepEqual(f.calls.creates[0].gameConfig, { language: 'en', limitPreset: 'prive' });
  assert.equal(f.calls.creates[0].name, 'Clown');
  assert.deepEqual([state.steps.scen.status, state.steps.spelbord.status], ['done', 'done']);
  assert.equal(dealerTableView(state).tableHref, '/admin/companies/north');
});

test('paketgränsen stoppar i klartext med storleken, och nästa försök använder samma scen', async () => {
  const size = { size: 140000, limit: 122880, measure: 'compressed' };
  const f = await ready({ preflight: { ready: false, reason: 'presentation_package_too_large', details: size } });
  await f.flow.start();
  const view = dealerTableView(f.flow.getState());
  assert.equal(f.flow.getState().result.ok, false);
  assert.match(view.stop.text, /140\s000 av högst 122\s880 tecken/);
  assert.equal(f.calls.creates.length, 0, 'inget spelbord skapas');
  await f.flow.start();
  assert.equal(f.calls.saves, 1, 'scenen byggs inte om');
});

test('en annan bakgrund efter ett stopp ger en ny scen', async () => {
  const f = await ready({ preflight: { ready: false, reason: 'presentation_package_too_large', details: { size: 140000, limit: 122880, measure: 'compressed' } } });
  await f.flow.start();
  const other = '66666666-6666-4666-8666-666666666666';
  f.project().layerAssets.push(backdrop(other, 'Salong'));
  await f.flow.reload();
  f.flow.change({ backgroundId: other });
  await f.flow.start();
  assert.equal(f.calls.saves, 2);
});

test('ett osäkert svar låser valen, så nästa försök inte kan skapa ett andra spelbord', async () => {
  const f = await ready({ create: () => { throw Object.assign(Error('Svaret är osäkert.'), { uncertain: true }); } });
  await f.flow.start();
  assert.equal(f.flow.getState().uncertain, true);
  f.flow.change({ name: 'Annat' });
  assert.equal(f.flow.getState().choice.name, 'Clown');
});

test('med flera bolag är inget förvalt, och knappen väntar på både bolag och bakgrund', async () => {
  const f = chain({ more: [{ id: 'alfa', slug: 'alfa', name: 'Alfa', status: 'active', archivedAt: null, packageRevision: 1 }] });
  await f.flow.open();
  assert.deepEqual(f.flow.getState().companies.map(row => row.name), ['Alfa', 'North']);
  assert.equal(f.flow.getState().choice.operatorId, '', 'det första bolaget i listan väljs inte åt användaren');
  f.flow.change({ backgroundId: BACKDROP });
  assert.equal(dealerTableView(f.flow.getState()).canStart, false);
  await f.flow.start();
  assert.equal(f.calls.saves, 0, 'inget skapas utan bolag');
  f.flow.change({ operatorId: 'north' });
  assert.equal(dealerTableView(f.flow.getState()).canStart, true);
  await f.flow.start();
  assert.equal(f.calls.creates[0].operatorId, 'north');
});

test('bankens egen dealer (Astrid, astrid-6, som kopia av Standard 2) får standardbordet och kan sättas vid bord; med egen mätning stoppas hon', () => {
  const s2 = { ...STANDARD_J3_MANIFEST, assetVersion: 'bord-a-K1-9b5cd5453870-standard-2', placements: [{ ...J3_PLACEMENT, filmBank: STANDARD_FILM_BANK_ID, measuredAt: '2026-11-07' }] };
  const project = { ...addDealer(createEmptyProject(), 'astrid-6', 'Astrid'), revision: 'p1', layerAssets: [tableAssetFor(STANDARD_J3_MANIFEST, OLIVE), backdrop(BACKDROP, 'Kasinohallen')] };
  const astrid = project.dealers.find(row => row.id === 'astrid-6'), bank = bankOwnCopyProfile('astrid-6', STANDARD_FILM_BANK_ID);
  const ready = { complete: true, companies: [{ id: 'a' }], backgrounds: standardBackgrounds(project) };
  // Egen mätning (kind measured, som i produktionen före bytet): ingen filmbank, inget standardbord.
  astrid.filmedProfile = { schemaVersion: 1, id: 'studio-astrid-6-fb12d1b9', kind: 'measured', plane: { width: 1080, height: 1920, fps: 24 }, card: { width: 79, height: 106 },
    positions: structuredClone(registeredFilmedProfileById(STANDARD_FILM_BANK_ID).positions), measuredAt: '2026-11-07T12:00:00.000Z', takes: { '1:base': { sha256: bank.takes['1:base'].sha256, frames: 39, startPose: 'REDO', endPose: 'REDO', landFrame: 27 } } };
  validateProject(project);
  assert.equal(tableStandardFor({ dealerId: 'astrid-6', project, manifests: [s2] }), null);
  assert.match(dealerTableHinder({ ...ready, standard: null }), /saknar filmbank/);
  // Kopian av banken med bankens egna klipp: Standard 2:s placering av bord A, och inget stoppar.
  astrid.filmedProfile = bank;
  validateProject(project);
  const standard = tableStandardFor({ dealerId: 'astrid-6', project, manifests: [s2] });
  assert.deepEqual([standard.status, standard.filmBank, standard.filmBankLabel, standard.tableId, standard.placement.filmBank], ['ready', STANDARD_FILM_BANK_ID, 'Standard 2', OLIVE, STANDARD_FILM_BANK_ID]);
  assert.equal(dealerTableHinder({ ...ready, standard }), null);
  const plan = standardScene({ project, dealerId: 'astrid-6', dealerLabel: 'Astrid', background: ready.backgrounds[0], standard, newKey: keys() });
  assert.equal(plan.project.lanes.at(-1).layers.table.default, OLIVE);
  assert.doesNotThrow(() => validateProject(plan.project));
});
