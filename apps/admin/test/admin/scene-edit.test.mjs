import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { addDealer, createEmptyProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { tableStandardFor } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { standardScene, standardBackgrounds } from '../../components/admin/dealer-table-flow.mjs';
import { detailPlacePercent, dropsMotion, sceneBackgroundOptions, sceneBackgrounds, sceneChanged, sceneDetails, sceneFor, sceneHref, sceneTables, sceneStandardQuery, sceneTablesInUse, withBackground, withDetail, withDetailPlace, withScene, withScenesReset, withTable } from '../../components/admin/scene-edit.mjs';
import { sceneRows, standardFourGaps } from '../../components/admin/scene-list.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { NORDIC_J3_MANIFEST, OLIVE_J3_MANIFEST, STANDARD_J3_MANIFEST, T2_V2_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';

const OLIVE = '22222222-2222-4222-8222-222222222222', NORDIC = '44444444-4444-4444-8444-444444444444', T2 = '11111111-1111-4111-8111-111111111111';
const HALL = '55555555-5555-4555-8555-555555555555', BAR = '66666666-6666-4666-8666-666666666666', OWN = '77777777-7777-4777-8777-777777777777', LA = '88888888-8888-4888-8888-888888888888';
const manifests = [STANDARD_J3_MANIFEST, NORDIC_J3_MANIFEST, T2_V2_MANIFEST];
const backdrop = (id, label, extra = {}) => ({ schemaVersion: 1, id, role: 'background', label, sha256: 'b'.repeat(64), size: 48, contentType: 'image/png', pathname: `croupier/media/backgrounds/${id}/${'b'.repeat(64)}.png`, width: 1920, height: 1080, ...extra });
const ownTable = { ...tableAssetFor({ ...OLIVE_J3_MANIFEST, sha256: 'd'.repeat(64) }, OWN, 'Marinblått bord (v2)'), width: 2046, height: 768 };

/** Ett projekt med en dealer och en Standard 4-scen på olivbordet framför Hall. */
function seed() {
  const base = { ...addDealer(createEmptyProject(), 'clown', 'Clown'), revision: 'p1',
    // Bord A (#1094, the printed olive table) is the bank's standard, as in dealer-table-flow.test.mjs.
    layerAssets: [tableAssetFor(STANDARD_J3_MANIFEST, OLIVE, 'Djupt olivbord J3 · oliv läder (2048×928)'), tableAssetFor(NORDIC_J3_MANIFEST, NORDIC, 'Djupt nordiskt bord J3 (2048×928)'), tableAssetFor(T2_V2_MANIFEST, T2, 'Bord 3D'), ownTable,
      backdrop(HALL, 'Hall (V3)'), backdrop(BAR, 'Bar'), backdrop(LA, 'La panorama', { width: 1774, height: 887 })] };
  const standard = tableStandardFor({ dealerId: 'clown', project: base, manifests });
  const plan = standardScene({ project: base, dealerId: 'clown', dealerLabel: 'Clown', background: standardBackgrounds(base).find(row => row.id === HALL), standard, newKey: () => '00000000-0000-4000-8000-000000000001' });
  return { project: plan.project, lane: plan.project.lanes.at(-1) };
}

test('scenens adress och uppslag: ett trasigt eller okänt id är ingen scen', () => {
  const { project, lane } = seed();
  assert.equal(sceneHref('a b'), '/admin/scenes/a%20b');
  assert.equal(sceneFor(project, encodeURIComponent(lane.id)).id, lane.id);
  assert.equal(sceneFor(project, 'saknas'), null);
  assert.equal(sceneFor(project, '%E0%A4%A'), null);
});

test('borden att välja är standardbordet (bord A), och scenens eget bord när det är ett annat', () => {
  const { project, lane } = seed();
  assert.deepEqual(sceneTables(project, lane), [{ id: OLIVE, name: 'Djupt olivbord J3', own: false }], 'det nordiska bordet och 3D-bordet hör inte till standarden');
  const custom = structuredClone(lane); custom.layers.table = { enabled: true, default: OWN, allowed: [OWN] };
  assert.deepEqual(sceneTables(project, custom)[0], { id: OWN, name: 'Marinblått bord', own: true });
});

test('en annan bakgrund håller scenen fast och Standard 4, och rörelsen följer inte med', () => {
  const { project, lane } = seed();
  const moving = { ...structuredClone(lane), backgroundExperience: { backgroundId: HALL, media: [] } };
  const small = 'Avviker: för liten (minst 1920 × 1080)';
  assert.deepEqual(sceneBackgrounds(project, moving).map(row => [row.name, row.gap ?? null]), [['Bar', null], ['Hall', null], ['La panorama', small]], 'den för lilla visas sist med sin etikett');
  const onSmall = structuredClone(lane); onSmall.layers.background = { enabled: true, mode: 'image', default: LA, allowed: [LA] };
  assert.deepEqual(sceneBackgrounds(project, onSmall).map(row => [row.name, row.gap ?? null]), [['La panorama', small], ['Bar', null], ['Hall', null]], 'scenens egen står först, med etiketten, och bara en gång');
  const next = withBackground(moving, moving, BAR);
  assert.deepEqual(next.layers.background, { enabled: true, mode: 'image', default: BAR, allowed: [BAR] });
  assert.equal(dropsMotion(moving, next), true);
  assert.equal(sceneChanged(moving, next), true);
  assert.deepEqual(standardFourGaps(next, project, manifests), []);
  assert.doesNotThrow(() => validateProject(withScene(project, next)));
  const back = withBackground(moving, next, HALL);
  assert.deepEqual(Object.keys(back).at(-1), 'backgroundExperience', 'nycklarnas ordning skiljer, innehållet inte');
  assert.equal(sceneChanged(moving, back), false, 'den sparade bakgrunden ger tillbaka rörelsen');
});

test('scenens egen för lilla bakgrund går att välja tillbaka när utkastet har bytt bakgrund', () => {
  const { project, lane } = seed();
  const saved = structuredClone(lane); saved.layers.background = { enabled: true, mode: 'image', default: LA, allowed: [LA] };
  saved.backgroundExperience = { backgroundId: LA, media: [] };
  const draft = withBackground(saved, saved, BAR), small = 'Avviker: för liten (minst 1920 × 1080)';
  assert.equal(dropsMotion(saved, draft), true, 'texten ber om att välja den gamla bakgrunden igen');
  const options = sceneBackgroundOptions(sceneBackgrounds(project, saved), saved, draft);
  assert.deepEqual(options.map(([id, , off]) => [id, off]), [[LA, false], [BAR, false], [HALL, false]], 'den egna är valbar trots etiketten');
  assert.equal(options[0][1], `La panorama · ${small}`);
  assert.equal(sceneChanged(saved, withBackground(saved, draft, LA)), false, 'valet ger tillbaka scenen med rörelsen');
  // En annan scens för lilla bakgrund går fortfarande inte att välja.
  const other = sceneBackgroundOptions(sceneBackgrounds(project, lane), lane, lane);
  assert.deepEqual(other.map(([id, , off]) => [id, off]), [[BAR, false], [HALL, false], [LA, true]]);
});

test('bakgrunden följer standarden med samma regel som materialet: en video i 1920 × 1080 avviker', () => {
  const { project, lane } = seed();
  const video = { ...backdrop('99999999-9999-4999-8999-999999999999', 'Film'), contentType: 'video/mp4' };
  const start = { ...project, layerAssets: [...project.layerAssets, video] };
  const onVideo = structuredClone(lane); onVideo.layers.background = { enabled: true, mode: 'image', default: video.id, allowed: [video.id] };
  assert.deepEqual(standardFourGaps(lane, start, manifests), []);
  assert.deepEqual(standardFourGaps(onVideo, start, manifests), ['bakgrund']);
});

test('ett standardbord får sin uppmätta placering, också från ett eget bord', () => {
  const { project, lane } = seed();
  const custom = structuredClone(lane); custom.layers.table = { enabled: true, default: OWN, allowed: [OWN] }; custom.composition.desktop.table.y += .05;
  custom.composition.blackjackTables = custom.composition.blackjackTables.map(row => ({ ...row, tableId: OWN }));
  const start = withScene(project, custom);
  assert.deepEqual(standardFourGaps(custom, start, manifests), ['bord', 'bordets plats']);
  const standard = tableStandardFor({ dealerId: 'clown', project: start, manifests, tableId: OLIVE });
  const next = withTable(start, custom, OLIVE, standard);
  assert.equal(next.layers.table.default, OLIVE);
  assert.deepEqual(standardFourGaps(next, withScene(start, next), manifests), []);
  assert.doesNotThrow(() => validateProject(withScene(start, next)));
  assert.equal(withTable(start, custom, NORDIC, standard), null, 'ett bord utanför standarden har ingen standard att få');
  assert.equal(withTable(start, custom, OLIVE, { ...standard, status: 'placement-missing' }), null, 'utan uppmätt placering byts inget');
});

test('spelborden som visar scenen pekar till sitt bolag, och arkiverade räknas inte', () => {
  const catalog = { administration: { operators: [{ id: 'north', name: 'North' }], rooms: [{ id: 'r1', name: 'Bord 1', operatorId: 'north', compositionId: 's', state: 'live' },
    { id: 'r2', name: 'Gammalt', operatorId: 'north', compositionId: 's', state: 'archived' }, { id: 'r3', name: 'Annat', operatorId: 'north', compositionId: 't', state: 'live' }] } };
  assert.deepEqual(sceneTablesInUse(catalog, 's'), [{ id: 'r1', name: 'Bord 1', company: 'North', href: '/admin/companies/north' }]);
  assert.deepEqual(sceneTablesInUse(null, 's'), []);
});

test('listans kort leder till scenens sida, och sidan ritas med kortets märke', async () => {
  const { project, lane } = seed();
  const rows = sceneRows({ states: [], project, rooms: [] });
  assert.equal(rows.unused[0].href, sceneHref(lane.id));
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const seen = [];
  const overrides = { '@/components/admin/scene-edit.mjs': await import('../../components/admin/scene-edit.mjs'), '@/components/admin/scene-list.mjs': await import('../../components/admin/scene-list.mjs'),
    '@/components/admin/scene-editor': { SceneEditor: props => { seen.push(props); return React.createElement('i'); } },
    '@/lib/admin-pages': { readAdminCatalog: async () => ({ administration: { rooms: [] } }), readAdminSaved: async () => ({ project }), readAdminDealerStudios: async () => ({ states: [] }) },
    'next/navigation': { notFound() { throw new Error('not-found'); } } };
  const Page = jsxRequire(import.meta.url, overrides)('../../app/admin/scenes/[id]/page.tsx').default;
  renderToStaticMarkup(await Page({ params: Promise.resolve({ id: lane.id }) }));
  assert.deepEqual([seen[0].sceneId, seen[0].name, seen[0].badge.label], [lane.id, 'Clown · Hall', 'Avviker: bordets plats'], 'utan manifest går placeringen inte att jämföra');
  assert.equal(seen[0].gaps, 'Avviker: bordets plats');
  await assert.rejects(Page({ params: Promise.resolve({ id: 'saknas' }) }), /not-found/);
});

test('sidans verktyg ritas innan scenen är läst, med Spara avstängd', () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const { SceneEditor } = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) } })('../../components/admin/scene-editor.tsx');
  const html = renderToStaticMarkup(React.createElement(SceneEditor, { sceneId: 's', name: 'Clown · Hall', badge: { label: 'Följer standarden', tone: 'ok' }, gaps: null }));
  assert.match(html, /Clown · Hall/); assert.match(html, /Följer standarden/); assert.match(html, /Läser scenen/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Spara</);
});

test('Detaljer: scenen erbjuder det filmbanken har plats för, och valet lägger detaljen på bankens plats', () => {
  const asset = { id: '22222222-2222-4222-8222-222222222222', role: 'detail', label: 'Sko (V3)' };
  const lane = { id: 'scen', layers: { dealer: { default: 'orbit', allowed: ['orbit'] } }, composition: { tableFront: false } };
  const project = { dealers: [], layerAssets: [asset, { id: 'x', role: 'table', label: 'Bord' }], lanes: [lane] };
  const [detail] = sceneDetails(project, lane);
  assert.deepEqual(sceneDetails(project, lane).map(row => row.kind), ['sko'], 'standarden har ingen markerbricka (Jakob 7 nov 2026)');
  assert.deepEqual([detail.kind, detail.label, detail.assetId, detail.assets], ['sko', 'Sko', '', [{ id: asset.id, name: 'Sko' }]]);
  const chosen = withDetail(lane, detail, asset.id);
  assert.deepEqual(chosen.composition.details, [{ kind: 'sko', assetId: asset.id, ...detail.place }]);
  assert.equal(sceneDetails(project, chosen)[0].assetId, asset.id);
  assert.equal(Object.hasOwn(withDetail(chosen, detail, '').composition, 'details'), false, 'Ingen tar bort den');
  assert.deepEqual(sceneDetails(project, { ...lane, composition: undefined }), [], 'en scen utan placering har ingen plats för detaljen');
});

test('Markerbrickan ingår inte i standarden, men en scen som redan har en kan behålla, flytta eller ta bort den', () => {
  const shoe = { id: '22222222-2222-4222-8222-222222222222', role: 'detail', label: 'Sko' }, tray = { ...shoe, id: '33333333-3333-4333-8333-333333333333', label: 'Markerbricka' };
  const lane = { id: 'scen', layers: { dealer: { default: 'orbit', allowed: ['orbit'] } },
    composition: { tableFront: false, details: [{ kind: 'bricka', assetId: tray.id, x: .08, y: .36, width: .83 }] } };
  const project = { dealers: [], layerAssets: [shoe, tray], lanes: [lane] };
  const rows = sceneDetails(project, lane);
  assert.deepEqual(rows.map(row => [row.kind, row.label, row.assetId]), [['bricka', 'Markerbricka', tray.id], ['sko', 'Sko', '']], 'i ritordning');
  assert.deepEqual(rows[0].place, { x: .08, y: .36, width: .83 }); assert.deepEqual(rows[0].standard, rows[0].place, 'scenens egen plats');
  const without = withDetail(lane, rows[0], '');
  assert.equal(Object.hasOwn(without.composition, 'details'), false, 'Ingen tar bort brickan');
  assert.deepEqual(sceneDetails(project, without).map(row => row.kind), ['sko'], 'och den erbjuds inte igen');
});

test('Detaljens plats går att justera i scenen (en ny sko utan kodändring), och ett nytt materialval behåller den', () => {
  const asset = { id: '22222222-2222-4222-8222-222222222222', role: 'detail', label: 'Sko' }, other = { ...asset, id: '33333333-3333-4333-8333-333333333333', label: 'Ny sko' };
  const lane = { id: 'scen', layers: { dealer: { default: 'orbit', allowed: ['orbit'] } }, composition: { tableFront: false } };
  const project = { dealers: [], layerAssets: [asset, other], lanes: [lane] };
  const [detail] = sceneDetails(project, lane), chosen = withDetail(lane, detail, asset.id);
  assert.deepEqual(detail.place, detail.standard, 'först standardens plats');
  let moved = withDetailPlace(chosen, 'sko', 'x', 70.5);moved = withDetailPlace(moved, 'sko', 'width', 40);moved = withDetailPlace(moved, 'sko', 'y', -3.2);
  assert.deepEqual(moved.composition.details[0], { kind: 'sko', assetId: asset.id, x: .705, y: -.032, width: .4, behind: true }, 'skon står bakom dealern');
  const [now] = sceneDetails(project, moved);
  assert.deepEqual(now.place, { x: .705, y: -.032, width: .4, behind: true });assert.deepEqual(now.standard, detail.standard);
  assert.deepEqual(detailPlacePercent(now.place), { x: 70.5, y: -3.2, width: 40 });
  assert.deepEqual(withDetail(moved, now, other.id).composition.details[0], { kind: 'sko', assetId: other.id, x: .705, y: -.032, width: .4, behind: true }, 'ny bild, samma plats');
  // En sko sparad före 7 nov (framför dealern) får standardens bakom när den väljs om.
  const front = structuredClone(moved); delete front.composition.details[0].behind;
  const [old] = sceneDetails(project, front);
  assert.equal(old.place.behind, true); assert.equal(withDetail(front, old, asset.id).composition.details[0].behind, true);
  for (const [field, value] of [['width', 0], ['width', NaN], ['x', 250], ['z', 1]]) assert.equal(withDetailPlace(moved, 'sko', field, value), moved, `${field} ${value}`);
  assert.equal(withDetailPlace(lane, 'sko', 'x', 10), lane, 'utan vald detalj ändras inget');
});

test('Återställ alla scener till standarden: standardbordet på sin plats, ett annat bord byts, en scen utan uppmätt standard lämnas', () => {
  const { project, lane } = seed();
  const moved = structuredClone(lane); moved.composition.desktop.table.y += .02;
  const custom = { ...structuredClone(lane), id: 'egen', label: 'Egen' }; custom.layers.table = { enabled: true, default: OWN, allowed: [OWN] };
  const value = { ...project, lanes: [...project.lanes.filter(row => row.id !== lane.id), moved, custom] };
  assert.deepEqual(sceneStandardQuery(custom), { dealerId: 'clown', tableId: OWN });
  const standard = tableStandardFor({ dealerId: 'clown', project: value, manifests, tableId: OLIVE });
  const { project: next, done, failed } = withScenesReset(value, [{ id: lane.id, name: 'Hall' }, { id: 'egen', name: 'Egen' }, { id: 'borta', name: 'Borta' }],
    { [lane.id]: standard, egen: tableStandardFor({ dealerId: 'clown', project: value, manifests, tableId: OWN }), borta: standard });
  assert.deepEqual([done, failed], [['Hall', 'Egen'], ['Borta']]);
  const read = id => next.lanes.find(row => row.id === id);
  assert.deepEqual(standardFourGaps(read(lane.id), next, manifests), [], 'platsen är standardens igen');
  assert.equal(read('egen').layers.table.default, OLIVE, 'ett bord utanför standarden byts mot standardbordet');
  assert.deepEqual(standardFourGaps(read('egen'), next, manifests), []);
  assert.doesNotThrow(() => validateProject(next));
  assert.deepEqual(withScenesReset(value, [{ id: lane.id, name: 'Hall' }], { [lane.id]: null }).failed, ['Hall'], 'utan läst standard ändras inget');
});
