import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { addDealer, createEmptyProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { tablePlacementForTable, tableStandardFor } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { standardScene, standardBackgrounds } from '../../components/admin/dealer-table-flow.mjs';
import { detailPlacePercent, dropsMotion, sceneBackgroundOptions, sceneBackgrounds, sceneChanged, sceneDetails, sceneFor, sceneHref, sceneTables, sceneStandardQuery, sceneTablesInUse, withBackground, withDetail, withDetailPlace, withScene, withScenesReset, withTable } from '../../components/admin/scene-edit.mjs';
import { sceneRows, sceneStandard, standardBadge } from '../../components/admin/scene-list.mjs';
/** Det som avviker standarden (sceneStandard), som märket säger det. */
const standardGaps = (lane, project, manifests) => sceneStandard(lane, project, manifests).gaps;
import { putMaterialInScene, sceneUseChoices, sceneUseTargets } from '../../components/admin/material-scene-use.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { J3_PLACEMENT, NORDIC_J3_MANIFEST, OLIVE_J3_MANIFEST, STANDARD_J3_MANIFEST, T2_V2_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';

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

test('borden att välja: standardbordet (bord A) först, sedan borden som är uppmätta för dealerns filmbank, och scenens eget bord när det är ett annat', () => {
  const { project, lane } = seed();
  assert.deepEqual(sceneTables(project, lane), [{ id: OLIVE, name: 'Djupt olivbord J3', own: false, standard: true, sameMeasures: true }], 'utan manifest finns bara standardbordet');
  assert.deepEqual(sceneTables(project, lane, manifests).map(row => [row.name, row.standard, row.sameMeasures]),
    [['Djupt olivbord J3', true, true], ['Bord 3D', false, false], ['Djupt nordiskt bord J3', false, true]], 'det nordiska bordet har bord A:s mått, 3D-bordet egna');
  const otherBank = { ...NORDIC_J3_MANIFEST, placements: [{ ...J3_PLACEMENT, filmBank: 'kevin-astrid2-99d6447b' }] };
  assert.deepEqual(sceneTables(project, lane, [STANDARD_J3_MANIFEST, otherBank]).map(row => row.id), [OLIVE], 'ett bord uppmätt för en annan filmbank går inte att välja');
  const custom = structuredClone(lane); custom.layers.table = { enabled: true, default: OWN, allowed: [OWN] };
  assert.deepEqual(sceneTables(project, custom, manifests)[0], { id: OWN, name: 'Marinblått bord', own: true, standard: false, sameMeasures: false });
});

test('ett uppmätt bord utanför standarden går att välja, och tillbaka efter bord A; märket säger Följer standardens mått', () => {
  const { project, lane } = seed();
  const placement = tableId => tablePlacementForTable({ filmBank: 'kevin-paow-c7138759', project, manifests, tableId });
  const nordic = withTable(project, lane, NORDIC, placement(NORDIC));
  assert.equal(nordic.layers.table.default, NORDIC);
  const onNordic = withScene(project, nordic);
  assert.deepEqual(sceneStandard(nordic, onNordic, manifests), { gaps: [], sameMeasures: true });
  assert.deepEqual(standardBadge([], true), { label: 'Följer standardens mått', tone: 'ok' });
  const row = sceneRows({ states: [{ materials: manifests.map(manifest => ({ role: 'table', manifest })), versions: [] }], project: onNordic, rooms: [] }).unused[0];
  assert.deepEqual([row.badge, row.follows, row.sameMeasures, row.resettable], [{ label: 'Följer standardens mått', tone: 'ok' }, true, true, false]);
  const back = withTable(onNordic, nordic, OLIVE, tableStandardFor({ dealerId: 'clown', project: onNordic, manifests }));
  assert.equal(back.layers.table.default, OLIVE);
  assert.deepEqual(sceneTables(withScene(onNordic, back), back, manifests).map(row => row.id), [OLIVE, T2, NORDIC], 'det nordiska bordet står kvar i listan efter bytet');
  assert.deepEqual(sceneStandard(back, withScene(onNordic, back), manifests), { gaps: [], sameMeasures: false });
  const t2 = withTable(project, lane, T2, placement(T2));
  assert.deepEqual(sceneStandard(t2, withScene(project, t2), manifests), { gaps: ['bord', 'bordets plats'], sameMeasures: false }, '3D-bordet har egna mått: det avviker');
  const moved = structuredClone(nordic); moved.composition.desktop.table.y += .02;
  assert.deepEqual(sceneStandard(moved, withScene(project, moved), manifests), { gaps: ['bordets plats'], sameMeasures: true }, 'flyttat avviker platsen');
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
  assert.deepEqual(standardGaps(next, project, manifests), []);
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
  assert.deepEqual(standardGaps(lane, start, manifests), []);
  assert.deepEqual(standardGaps(onVideo, start, manifests), ['bakgrund']);
});

test('ett standardbord får sin uppmätta placering, också från ett eget bord', () => {
  const { project, lane } = seed();
  const custom = structuredClone(lane); custom.layers.table = { enabled: true, default: OWN, allowed: [OWN] }; custom.composition.desktop.table.y += .05;
  custom.composition.blackjackTables = custom.composition.blackjackTables.map(row => ({ ...row, tableId: OWN }));
  const start = withScene(project, custom);
  assert.deepEqual(standardGaps(custom, start, manifests), ['bord', 'bordets plats']);
  const standard = tableStandardFor({ dealerId: 'clown', project: start, manifests, tableId: OLIVE });
  const next = withTable(start, custom, OLIVE, standard);
  assert.equal(next.layers.table.default, OLIVE);
  assert.deepEqual(standardGaps(next, withScene(start, next), manifests), []);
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
  assert.deepEqual(seen[0].tables.map(row => row.id), [OLIVE], 'sidan räknar borden ur dealernas manifest');
  assert.equal(seen[0].gaps, 'Avviker: bordets plats');
  await assert.rejects(Page({ params: Promise.resolve({ id: 'saknas' }) }), /not-found/);
});

test('sidans verktyg ritas innan scenen är läst, med Spara avstängd', () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const { SceneEditor } = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) } })('../../components/admin/scene-editor.tsx');
  const html = renderToStaticMarkup(React.createElement(SceneEditor, { sceneId: 's', name: 'Clown · Hall', badge: { label: 'Följer standarden', tone: 'ok' }, gaps: null, tables: [] }));
  assert.match(html, /Clown · Hall/); assert.match(html, /Följer standarden/); assert.match(html, /Läser scenen/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Spara utkast</);
});

const { reconcileSceneDraft, isRevisionConflict } = jsxRequire(import.meta.url)('../../components/admin/scene-draft.tsx');

test('omläsning behåller mitt namn, andras scenändring och senaste projektets övriga innehåll', () => {
  const { project, lane } = seed(), mine = { ...lane, label: 'Mitt namn' };
  const remote = withBackground(lane, lane, BAR);
  const latest = { ...project, revision: 'p2', lanes: [remote, { ...lane, id: 'annan-scen', label: 'Annan ändring' }] };
  const before = structuredClone({ project, mine, latest });
  const result = reconcileSceneDraft(lane, mine, remote);
  assert.deepEqual(result.unresolved, []);
  assert.equal(result.draft.label, 'Mitt namn');
  assert.deepEqual(result.draft.layers.background, remote.layers.background);
  const ready = withScene(latest, result.draft);
  assert.equal(ready.revision, 'p2');
  assert.deepEqual(ready.lanes[1], latest.lanes[1]);
  assert.deepEqual({ project, mine, latest }, before, 'varken utkast eller inlästa data ändras på plats');
});

test('samma samtidiga val är ingen konflikt; nyckelordning påverkar inte jämförelsen', () => {
  const { lane } = seed(), mine = { ...lane, label: 'Samma namn' };
  const latest = Object.fromEntries(Object.entries(mine).reverse());
  assert.deepEqual(reconcileSceneDraft(lane, mine, latest).unresolved, []);
});

test('krockande namn kräver ett uttryckligt val och båda alternativen fungerar', () => {
  const { lane } = seed(), mine = { ...lane, label: 'Mitt' }, latest = { ...lane, label: 'Annat' };
  assert.deepEqual(reconcileSceneDraft(lane, mine, latest).unresolved, ['label']);
  assert.equal(reconcileSceneDraft(lane, mine, latest, { label: 'latest' }).draft.label, 'Annat');
  const result = reconcileSceneDraft(lane, mine, latest, { label: 'mine' });
  assert.equal(result.draft.label, 'Mitt'); assert.deepEqual(result.unresolved, []);
});

test('bild, geometri och klipp blandas inte automatiskt mellan två samtidiga scenändringar', () => {
  const { lane } = seed(), mine = withBackground(lane, lane, BAR);
  const latest = structuredClone(lane); latest.composition = { ...latest.composition, tableFront: !latest.composition?.tableFront };
  assert.deepEqual(reconcileSceneDraft(lane, mine, latest).unresolved, ['content']);
  assert.deepEqual(reconcileSceneDraft(lane, mine, latest, { content: 'mine' }).draft, mine);
  assert.deepEqual(reconcileSceneDraft(lane, mine, latest, { content: 'latest' }).draft, latest);
});

test('omläsning byter inte scenidentitet och bara 409 behandlas som sparandekonflikt', () => {
  const { lane } = seed();
  assert.throws(() => reconcileSceneDraft(lane, lane, { ...lane, id: 'annan' }), /identitet/);
  assert.equal(isRevisionConflict(Object.assign(new Error('conflict'), { statusCode: 409 })), true);
  for (const problem of [null, '409', new Error('network'), { statusCode: 403 }, { statusCode: 422 }]) assert.equal(isRevisionConflict(problem), false);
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
  assert.deepEqual(standardGaps(read(lane.id), next, manifests), [], 'platsen är standardens igen');
  assert.equal(read('egen').layers.table.default, OLIVE, 'ett bord utanför standarden byts mot standardbordet');
  assert.deepEqual(standardGaps(read('egen'), next, manifests), []);
  assert.doesNotThrow(() => validateProject(next));
  assert.deepEqual(withScenesReset(value, [{ id: lane.id, name: 'Hall' }], { [lane.id]: null }).failed, ['Hall'], 'utan läst standard ändras inget');
});

test('Använd i scen: scenerna att välja, och sparningen sätter bakgrunden eller bordet som scenens sida gör', async () => {
  const { project, lane } = seed();
  const administration = { operators: [{ id: 'north', name: 'North' }], rooms: [{ id: 'r1', name: 'Bord 1', operatorId: 'north', compositionId: lane.id, state: 'live' }] };
  const choices = sceneUseChoices({ project, manifests, administration });
  assert.deepEqual(choices.scenes.map(scene => [scene.name, scene.companies]), [['Clown · Hall', [{ name: 'North', href: '/admin/companies/north' }]]]);
  assert.deepEqual(sceneUseTargets(choices, { id: HALL, role: 'background' }).map(scene => scene.current), [true], 'scenen har redan Hall');
  assert.deepEqual(sceneUseTargets(choices, { id: BAR, role: 'background' }).map(scene => scene.current), [false]);
  assert.deepEqual(sceneUseTargets(choices, { id: LA, role: 'background' }), [], 'en för liten bakgrund kan inte sättas');
  assert.deepEqual(sceneUseTargets(choices, { id: NORDIC, role: 'table' }).map(scene => scene.id), [lane.id], 'ett bord uppmätt för scenens filmbank');
  assert.deepEqual(sceneUseTargets(choices, { id: OWN, role: 'table' }), [], 'ett bord utan uppmätt plats kan inte sättas');
  assert.deepEqual(sceneUseTargets(choices, { id: 'x', role: 'detail' }), []);

  const saved = [];
  const client = { load: async () => ({ project: structuredClone(project) }), save: async next => { saved.push(next); return next; } };
  const readPlacement = async (dealerId, sceneId, tableId) => { assert.deepEqual([dealerId, sceneId], ['clown', lane.id]); return tablePlacementForTable({ filmBank: 'kevin-paow-c7138759', project, manifests, tableId }); };
  const sceneOf = next => next.lanes.find(row => row.id === lane.id);
  assert.deepEqual(await putMaterialInScene({ client, readPlacement, sceneId: lane.id, material: { id: BAR, role: 'background' } }), { changed: true });
  assert.deepEqual(sceneOf(saved.at(-1)).layers.background, { enabled: true, mode: 'image', default: BAR, allowed: [BAR] });
  assert.doesNotThrow(() => validateProject(saved.at(-1)));
  assert.deepEqual(await putMaterialInScene({ client, readPlacement, sceneId: lane.id, material: { id: HALL, role: 'background' } }), { changed: false }, 'samma bakgrund sparas inte igen');
  assert.equal(saved.length, 1);
  assert.deepEqual(await putMaterialInScene({ client, readPlacement, sceneId: lane.id, material: { id: NORDIC, role: 'table' } }), { changed: true });
  const nordic = sceneOf(saved.at(-1));
  assert.equal(nordic.layers.table.default, NORDIC);
  assert.deepEqual(sceneStandard(nordic, saved.at(-1), manifests), { gaps: [], sameMeasures: true }, 'bordet står på sin uppmätta plats');
  await assert.rejects(putMaterialInScene({ client, readPlacement, sceneId: lane.id, material: { id: OWN, role: 'table' } }), /inte uppmätt/);
  await assert.rejects(putMaterialInScene({ client, readPlacement, sceneId: 'borta', material: { id: BAR, role: 'background' } }), /finns inte längre/);
  assert.equal(saved.length, 2, 'ett misslyckat val sparar inget');
});

test('Återställ alla scener: ett bord med standardens mått behåller sitt utseende och får bara tillbaka sin plats', () => {
  const { project, lane } = seed();
  const table = tablePlacementForTable({ filmBank: 'kevin-paow-c7138759', project, manifests, tableId: NORDIC });
  const nordic = withTable(project, lane, NORDIC, table), moved = structuredClone(nordic); moved.composition.desktop.table.y += .02;
  const value = withScene(project, moved);
  assert.deepEqual(standardGaps(moved, value, manifests), ['bordets plats']);
  const standard = tableStandardFor({ dealerId: 'clown', project: value, manifests });
  const { project: next, done } = withScenesReset(value, [{ id: lane.id, name: 'Natt' }], { [lane.id]: standard }, { [lane.id]: table });
  const reset = next.lanes.find(row => row.id === lane.id);
  assert.deepEqual(done, ['Natt']);
  assert.equal(reset.layers.table.default, NORDIC, 'bordet byts inte');
  assert.deepEqual(reset.composition.desktop.table, nordic.composition.desktop.table);
  assert.deepEqual(standardGaps(reset, next, manifests), []);
  const swapped = withScenesReset(value, [{ id: lane.id, name: 'Natt' }], { [lane.id]: standard }).project.lanes.find(row => row.id === lane.id);
  assert.equal(swapped.layers.table.default, OLIVE, 'utan bordets egen plats byts bordet mot standardbordet, som förut');
});

test('bordsväljaren: bara standardens eget bord är standardbordet; en kopia med samma bytes är ett vanligt uppmätt bord', () => {
  const { project, lane } = seed();
  const COPY = '99999999-9999-4999-8999-999999999999';
  const copy = { ...project.layerAssets.find(row => row.id === OLIVE), id: COPY, label: 'Bord A kopia', pathname: `croupier/media/tables/${COPY}/x.png` };
  const value = { ...project, layerAssets: [...project.layerAssets, copy] };
  const rows = sceneTables(value, lane, manifests);
  assert.deepEqual(rows.filter(row => row.standard).map(row => row.id), [OLIVE], 'en enda standard');
  assert.deepEqual(rows.find(row => row.id === COPY), { id: COPY, name: 'Bord A kopia', own: false, standard: false, sameMeasures: true });
  const onCopy = withTable(value, lane, COPY, tablePlacementForTable({ filmBank: 'kevin-paow-c7138759', project: value, manifests, tableId: COPY }));
  assert.deepEqual(sceneStandard(onCopy, withScene(value, onCopy), manifests), { gaps: [], sameMeasures: true }, 'märket och väljaren säger samma sak');
});
