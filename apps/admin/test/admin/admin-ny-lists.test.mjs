import assert from 'node:assert/strict';
import test from 'node:test';
import { dealerStudioStates, displayName, studioPath, tablesText } from '../../components/admin/admin-list-view.mjs';
import { clipBadge, dealerRows } from '../../components/admin/dealer-list.mjs';
import { dealerIntro, dealerLandingsNote, dealerTabs } from '../../components/admin/dealer-page.mjs';
import { studioCopyProfile } from '../../../../test/fixtures/native-room-game-material.mjs';
import { archiveClearView, checkArchiveClear, checkSceneRemoval, clearArchive, dealerMaterialConsequences, removalConsequences, removeScene } from '../../components/admin/scene-archive.mjs';
import { dealerRest, laneCover, resettableScenes, sceneDealers, sceneRows, sceneStandard } from '../../components/admin/scene-list.mjs';
/** Det som avviker standarden (sceneStandard), som märket säger det. */
const standardGaps = (lane, project, manifests) => sceneStandard(lane, project, manifests).gaps;
import { addDealer, createEmptyProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { desktopSceneStill, stillRectPercent } from '../../../../packages/presentation/runtime/scene-still.mjs';
import { createDealerForgeStore } from '../../lib/dealers/dealer-forge-store.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { applyTableStandard, tableContourFor } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { J3_PLACEMENT, NORDIC_J3_MANIFEST, STANDARD_J3_MANIFEST, T2_PLACEMENT, T2_V2_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';

const lane = (id, label, extra = {}) => ({ id, label, composition: null, layers: { background: { mode: 'image', default: null, allowed: [] }, table: { default: null, allowed: [] }, dealer: { default: null, allowed: ['orbit'] } }, ...extra });
const image = (id, role, label = id) => ({ id, role, label, contentType: 'image/png', width: 1920, height: 1080 });
const version = (id, sequence, title, parts = {}) => ({ id, sequence, title, createdAt: 1, manifests: {}, ...parts });

test('Dealers visar bara de som inte är arkiverade, sorterade, med sina öppna spelbord och länken till gamla Admin', () => {
  const rows = dealerRows({
    dealers: [{ id: 'nora', name: 'Nora Berg', archived: false }, { id: 'astrid', name: 'Astrid', archived: true }, { id: 'ali', name: 'Ali', archived: false }],
    rooms: [{ state: 'open', dealers: [{ id: 'nora' }] }, { state: 'paused', dealers: [{ id: 'nora' }, { id: 'ali' }] }, { state: 'archived', dealers: [{ id: 'ali' }] }],
    project: { dealers: [{ id: 'nora', lobby: { still: 'still-1' } }, { id: 'ali', lobby: { still: 'borta' } }], layerAssets: [image('still-1', 'portrait')] },
    coverageOf: id => { if (id === 'ali') throw Error('trasig'); return { complete: true, anyClip: true }; },
  });
  assert.deepEqual(rows.map(row => row.name), ['Ali', 'Nora Berg']);
  assert.equal(rows[0].tables, 'Vid 1 spelbord');
  assert.equal(rows[1].tables, 'Vid 2 spelbord');
  assert.equal(rows[1].image, '/admin-app/api/layer-assets/still-1/preview');
  assert.equal(rows[1].loop, null, 'without a lobby loop the card keeps the still');
  assert.equal(rows[0].image, null, 'en borttagen lobbybild ger initialerna');
  assert.equal(rows[1].initials, 'NB');
  assert.equal(rows[1].href, '/admin/dealers/nora');
  assert.equal(rows[0].clips, null, 'en täckning som inte kan räknas ger inget märke');
  assert.equal(rows[1].clips.label, 'Klipp klara');
});

test('Dealers ger kortet lobbyns loop bara när den är ett lobbyklipp i materialbiblioteket', () => {
  const asset = (id, role, contentType) => ({ id, role, contentType });
  const rows = loop => dealerRows({ dealers: [{ id: 'nora', name: 'Nora', archived: false }], rooms: [], coverageOf: null,
    project: { dealers: [{ id: 'nora', lobby: { still: 'still-1', loop } }], layerAssets: [image('still-1', 'portrait'), asset('loop-1', 'portrait', 'video/mp4'), asset('bg-1', 'background', 'video/mp4')] } });
  assert.equal(rows('loop-1')[0].loop, '/admin-app/api/layer-assets/loop-1');
  assert.equal(rows('bg-1')[0].loop, null, 'another material is never played as the loop');
  assert.equal(rows('borta')[0].loop, null, 'a removed loop leaves the still');
});

test('klippmärket skiljer klart, delvis och inga klipp', () => {
  assert.equal(clipBadge(null), null);
  assert.equal(clipBadge({ complete: false, anyClip: true }).label, 'Klipp saknas');
  assert.equal(clipBadge({ complete: false, anyClip: false }).label, 'Inga klipp');
});

test('Scener delas i miljöer vid spelbord, miljöer utan spelbord och ett arkiv med dealernas versioner', () => {
  const background = image('bg', 'background'), table = image('tb', 'table');
  const { used, unused, archive } = sceneRows({
    states: [{ dealer: { id: 'kevin', label: 'Kevin' }, materials: [], versions: [version('v1', 1, 'Kevin V3 · stabil vila · b511e4f6', { background, table }), version('v2', 2, '')] }],
    project: { dealers: [], layerAssets: [background], lanes: [lane('lounge', 'Lounge'), lane('anna', 'Anna', { layers: { ...lane().layers, background: { mode: 'image', default: 'bg', allowed: ['bg'] } } }), lane('arkivbord', 'Stängd')] },
    rooms: [{ name: 'Privé', state: 'open', compositionId: 'lounge' }, { name: 'Pausat', state: 'paused', compositionId: 'lounge' }, { name: 'Stängt', state: 'archived', compositionId: 'arkivbord' }],
  });
  assert.deepEqual(used.map(row => row.name), ['Lounge']);
  assert.equal(used[0].lines[0], 'Spelbord: Privé, Pausat');
  assert.equal(used[0].href, '/admin/scenes/lounge');
  assert.deepEqual(unused.map(row => row.name), ['Anna', 'Stängd'], 'ett arkiverat spelbord håller inte kvar scenen');
  assert.equal(unused[0].cover.background.url, '/admin-app/api/layer-assets/bg/preview');
  assert.deepEqual(archive.map(row => row.name), ['Scen 2', 'Kevin · stabil vila']);
  assert.deepEqual(archive[1].lines, ['Dealer: Kevin'], 'en version kan inte ha spelbord och säger inget om det');
  assert.deepEqual(archive[1].remove, { dealerId: 'kevin', versionId: 'v1' });
  assert.equal(used[0].remove, undefined, 'en miljö tas inte bort från arkivets knapp');
  assert.equal(archive[1].href, '/admin/dealers/kevin?flik=miljo&version=v1');
  assert.equal(archive[1].cover.background.url, '/admin-app/api/forge/kevin/studio/v1/background/preview');
});

test('Följer standarden kräver standardbordet (bord A), bakgrund i minst 1920 × 1080 (16:9, 4:3-ramen eller ett panorama) och bordets uppmätta placering', () => {
  const OLIVE = '22222222-2222-4222-8222-222222222222', NORDIC = '44444444-4444-4444-8444-444444444444', T2 = '11111111-1111-4111-8111-111111111111';
  const wide = image('wide', 'background'), small = { ...image('small', 'background'), width: 1280, height: 720 };
  const panorama = { ...image('panorama', 'background'), width: 3840, height: 1080 }, frame = { ...image('frame', 'background'), width: 1920, height: 1440 }, la = { ...image('la', 'background'), width: 1774, height: 887 };
  const project = { dealers: [], layerAssets: [wide, small, panorama, frame, la, tableAssetFor(STANDARD_J3_MANIFEST, OLIVE), tableAssetFor(NORDIC_J3_MANIFEST, NORDIC), tableAssetFor(T2_V2_MANIFEST, T2)] };
  const manifests = [STANDARD_J3_MANIFEST, NORDIC_J3_MANIFEST, T2_V2_MANIFEST];
  const scene = (tableId, { backgroundId = 'wide', placement = J3_PLACEMENT, shift = 0 } = {}) => {
    // The standard writes the deep table's contour on its row (Bordsstandarden); a scene without it is not the standard.
    const composition = applyTableStandard(null, { tableId, placement, contour: tableContourFor(project.layerAssets.find(row => row.id === tableId)) });
    composition.desktop.table.y += shift;
    return lane('s', 'S', { composition, layers: { ...lane().layers, background: { mode: 'image', default: backgroundId, allowed: [backgroundId] }, table: { default: tableId, allowed: [tableId] } } });
  };
  assert.deepEqual(standardGaps(scene(OLIVE), project, manifests), []);
  assert.deepEqual(standardGaps(scene(NORDIC), project, manifests), [], 'det nordiska bordet är inte bord A men har dess ram, kontur och plats: bara utseendet skiljer');
  assert.deepEqual(standardGaps(scene(NORDIC), project, [STANDARD_J3_MANIFEST]), ['bord', 'bordets plats'], 'utan eget manifest är det ett annat bord');
  assert.deepEqual(standardGaps(scene(OLIVE, { backgroundId: 'small' }), project, manifests), ['bakgrund']);
  assert.deepEqual(standardGaps(scene(OLIVE, { backgroundId: 'la' }), project, manifests), ['bakgrund'], '1774 × 887 är för liten');
  assert.deepEqual(standardGaps(scene(OLIVE, { backgroundId: 'panorama' }), project, manifests), [], 'ett panorama i 3840 × 1080 är standard');
  assert.deepEqual(standardGaps(scene(OLIVE, { backgroundId: 'frame' }), project, manifests), [], '4:3-ramen i 1920 × 1440 är standard');
  assert.deepEqual(standardGaps(scene(OLIVE, { shift: .01 }), project, manifests), ['bordets plats']);
  const withoutContour = scene(OLIVE);delete withoutContour.composition.blackjackTables[0].contour;
  assert.deepEqual(standardGaps(withoutContour, project, manifests), ['bordets plats'], 'a scene placed before the contour is reset to the standard');
  const threeSeats = scene(OLIVE);threeSeats.composition.blackjackTables[0].mobile.seats = threeSeats.composition.blackjackTables[0].mobile.seats.slice(2, 5);
  assert.deepEqual(standardGaps(threeSeats, project, manifests), [], 'three saved phone seats are the same seven');
  assert.deepEqual(standardGaps(scene(T2, { placement: T2_PLACEMENT }), project, manifests), ['bord', 'bordets plats'], '3D-bordet hör inte till standarden');
  assert.deepEqual(standardGaps(scene(OLIVE), project, []), ['bordets plats'], 'utan manifest går placeringen inte att jämföra');
  const { used } = sceneRows({ states: [], rooms: [{ name: 'A', state: 'open', compositionId: 's' }], project: { ...project, lanes: [scene(T2, { backgroundId: 'small' })] } });
  assert.deepEqual(used[0].badge, { label: 'Avviker: bord, bakgrund och bordets plats', tone: 'warn' }, 'utan manifest räknas placeringen också');
  assert.equal(used[0].gaps, 'Avviker: bord, bakgrund och bordets plats');
  assert.deepEqual([used[0].version, used[0].follows, used[0].resettable], ['v2', false, true]);
  assert.deepEqual(resettableScenes(used), [{ id: 's', name: 'S' }]);
  const measured = [{ materials: manifests.map(manifest => ({ role: 'table', manifest })), versions: [] }];
  const follows = sceneRows({ states: measured, rooms: [], project: { ...project, lanes: [scene(OLIVE)] } }).unused[0];
  assert.deepEqual([follows.badge, follows.follows, follows.resettable], [{ label: 'Följer standarden', tone: 'ok' }, true, false]);
  const onlyBackground = sceneRows({ states: measured, rooms: [], project: { ...project, lanes: [scene(OLIVE, { backgroundId: 'small' })] } }).unused;
  assert.deepEqual(resettableScenes(onlyBackground), [], 'bakgrunden byts på scenens sida, inte med Återställ');
});

test('en äldre scens bild: sparad bild före delarna, och en ärlig text när bakgrunden saknas', () => {
  const picture = image('p', 'illustration');
  assert.equal(laneCover(lane('a', 'A', { illustration: 'p' }), [picture]).picture, '/admin-app/api/layer-assets/p/preview');
  assert.equal(laneCover(lane('a', 'A'), []).caption, 'Ingen bakgrund vald');
  const baked = lane('b', 'B', { layers: { background: { mode: 'baked', default: null, allowed: [] }, table: { default: null, allowed: [] } } });
  assert.equal(laneCover(baked, []).caption, 'Bakgrund i dealerfilmen');
});

test('dealernas uppmätta underlag: en trasig profil hör till failed, en dealer utan profil är tom', () => {
  const dealers = [{ id: 'a', label: 'A', extra: 1 }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }];
  const profiles = [{ dealerId: 'a', profile: { studioVersions: [{ id: 'v' }], studioMaterials: [{ id: 'm' }] } }, { dealerId: 'b', profile: { bad: true } }];
  const { states, failed } = dealerStudioStates(dealers, profiles, profile => { if (profile.bad) throw Error('ogiltig'); return profile; });
  assert.deepEqual(states, [{ dealer: { id: 'a', label: 'A' }, versions: [{ id: 'v' }], materials: [{ id: 'm' }] }, { dealer: { id: 'c', label: 'C' }, versions: [], materials: [] }]);
  assert.deepEqual(failed, [{ id: 'b', label: 'B' }]);
});

test('listProfiles läser alla dealers i en scopad fråga', async () => {
  const calls = [], client = { query: async (sql, values) => { calls.push({ sql, values }); return { rows: [{ dealer_id: 'a', revision: '3', profile: { x: 1 } }] }; } };
  const repository = { transaction: work => work(), withTransactionClient: work => work(client) };
  const rows = await createDealerForgeStore({ repository, scope: { environment: 'test', workspaceId: 'w' } }).listProfiles();
  assert.deepEqual(rows, [{ dealerId: 'a', revision: 3, profile: { x: 1 } }]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /environment_id=\$1 AND workspace_id=\$2/);
  assert.deepEqual(calls[0].values, ['test', 'w']);
});

test('namn och texter: standardens beteckning syns inte och adresser får /admin-app en gång', () => {
  assert.equal(displayName('Kevin V3 · stabil vila'), 'Kevin · stabil vila');
  assert.equal(displayName('v2 Lounge'), 'Lounge');
  assert.equal(displayName('V3', 'Reserv'), 'Reserv');
  assert.equal(displayName('Kev3 Bar'), 'Kev3 Bar');
  assert.equal(studioPath('/api/forge/a'), '/admin-app/api/forge/a');
  assert.equal(studioPath('/admin-app/api/forge/a'), '/admin-app/api/forge/a');
  assert.equal(tablesText([]), 'Inget spelbord');
  assert.equal(tablesText(['A', 'B', 'C', 'D', 'E']), 'Spelbord: A, B, C och 2 till');
});

test('dealerns flikar: Klipp, Röst och Används av är dealerns egna sidor', () => {
  const tabs = dealerTabs('d e', 'rost');
  assert.deepEqual(tabs.filter(tab => tab.current).map(tab => tab.id), ['rost']);
  assert.equal(tabs.find(tab => tab.id === 'klipp').href, '/admin/dealers/d%20e');
  assert.equal(tabs.find(tab => tab.id === 'rost').href, '/admin/dealers/d%20e/rost');
  assert.equal(tabs.find(tab => tab.id === 'anvands').href, '/admin/dealers/d%20e/anvands');
});

test('raden under dealerns namn säger bolag, spelbord och scener', () => {
  assert.equal(dealerIntro({ operators: [{ name: 'Norr' }, { name: 'Syd' }], rooms: 3, scenes: 1 }), 'Används av Norr, Syd · 3 spelbord · 1 scen');
  assert.equal(dealerIntro({ operators: [], rooms: 0, scenes: 2 }), 'Inget bolag använder dealern · 0 spelbord · 2 scener');
});

test('dealerns sida säger när dealern ärver Standard (PAOW) i stället för egna landningar', () => {
  const project = { dealers: [{ id: 'gammal', label: 'Gammal' }, { id: 'ny', label: 'Ny', filmedProfile: studioCopyProfile('ny', 'kevin-astrid2-99d6447b') }] };
  assert.equal(dealerLandingsNote(project, 'gammal'), 'Ärver Standard (PAOW): dealern har inga egna landningar.');
  assert.equal(dealerLandingsNote(project, 'ny'), null);
  assert.equal(dealerLandingsNote(project, 'dragan'), null);
});

test('Ta bort i arkivet: kontrollen och raderingen går till dealerns adress, och serverns text visas', async () => {
  const calls = [], reply = (ok, body) => ({ ok, json: async () => body });
  const fetchImpl = answer => async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return answer; };
  const scene = { dealerId: 'vera v1', versionId: 'v1' };
  assert.equal((await checkSceneRemoval(scene, fetchImpl(reply(true, { token: 't' })))).token, 't');
  await removeScene(scene, 't', fetchImpl(reply(true, { removed: 'v1' })));
  assert.match(calls[0].url, /\/api\/forge\/vera%20v1\/studio\/v1\/delete-check$/);
  assert.match(calls[1].url, /\/api\/forge\/vera%20v1\/studio\/v1\/delete$/);
  assert.deepEqual(calls[1].body, { token: 't' });
  await assert.rejects(removeScene(scene, 't', fetchImpl(reply(false, { message: 'Uppgifterna har ändrats. Kontrollera igen.' }))), /har ändrats/);
  await assert.rejects(removeScene(scene, 't', fetchImpl({ ok: false, json: async () => { throw Error('inte json'); } })), /kunde inte tas bort/);
  assert.deepEqual(removalConsequences({ keeps: ['Stol', 'Bord'], source: 'video' }), ['Materialet ligger kvar: Stol, Bord.', 'Filmen ligger kvar bland dealerns klipp.', 'Dealerns övriga scener i arkivet får nya nummer.']);
  assert.deepEqual(removalConsequences({ keeps: [], source: 'image' }), ['Dealerns övriga scener i arkivet får nya nummer.']);
});

test('en knapp i kortets fot ligger inne i kortets ram och utanför länken', async () => {
  const { createRequire } = await import('node:module'), { jsxRequire } = await import('../fixtures/jsx-require.mjs');
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const { ListCard } = jsxRequire(import.meta.url)('../../components/admin/admin-cards.tsx');
  const card = props => renderToStaticMarkup(React.createElement(ListCard, { href: '/x', thumb: null, title: 'Scen', lines: [], ...props }));
  const html = card({ foot: React.createElement('button', null, 'Ta bort') });
  assert.match(html, /^<li><div class="room-card with-foot sg-lift"><a href="\/x" class="room-card-link">.*<\/a><div class="room-card-foot"><button>Ta bort<\/button><\/div><\/div><\/li>$/);
  assert.match(card({}), /^<li><a href="\/x" class="room-card sg-lift">/, 'utan fot är hela kortet länken som förut');
});

test('Ny scen erbjuder dealers som inte är arkiverade, i namnordning', () => {
  assert.deepEqual(sceneDealers([{ id: 'vera', name: 'Vera' }, { id: 'gammal', name: 'Gammal', archived: true }, { id: 'astrid', name: 'Astrid', image: 'x' }]), [{ id: 'astrid', name: 'Astrid' }, { id: 'vera', name: 'Vera' }]);
});

test('Töm arkivet: dialogen säger hur många som tas bort och varför resten blir kvar, och raderingen skickar kontrollens token', async () => {
  const plan = { removed: [{ dealerId: 'vera', dealerName: 'Vera', id: 'a', title: 'Ett' }, { dealerId: 'orbit', dealerName: 'Orbit', id: 'b', title: 'Två' }],
    kept: [{ dealerName: 'Vera', title: 'Tre', requires: [{ code: 'version_holds_placement', text: 'Den sparade scenen är ensam om bordets uppmätta plats.' }] }], token: 'f'.repeat(64) };
  const view = archiveClearView(plan);
  assert.deepEqual([view.summary, view.ready, view.kept], ['2 sparade scener tas bort när du bekräftar. Det går inte att ångra.', true, ['Tre (Vera): Den sparade scenen är ensam om bordets uppmätta plats.']]);
  assert.equal(archiveClearView({ removed: [], kept: [] }).ready, false);
  const calls = [], fetchImpl = async (url, init) => { calls.push([url, JSON.parse(init.body)]); return Response.json(plan); };
  await checkArchiveClear(fetchImpl); await clearArchive(plan.token, fetchImpl);
  assert.deepEqual(calls, [['/api/forge/studio/archive/delete-check', {}], ['/api/forge/studio/archive/delete', { token: plan.token }]]);
  assert.deepEqual(dealerMaterialConsequences({ archive: [{ name: 'Lounge vila', action: 'remove' }, { name: 'Bord', action: 'strip' }] }),
    ['Sparade scener i Arkivet som tas bort med materialet: Lounge vila.', 'Blir kvar utan materialet, eftersom de bär Standardbordets uppmätta plats: Bord.']);
  assert.deepEqual(dealerMaterialConsequences({ archive: [] }), ['Ingen scen och inget spelbord använder materialet.']);
});

// Dealerns grundloop som klippregistret och projektet visar den (cloud-presentation.mjs): vilan är bunden till klippet.
function withIdle(dealerId, classification = {}) {
  const project = addDealer(createEmptyProject(), dealerId, 'Clown'), id = '0a1b2c3d-0000-4000-8000-000000000001', sha256 = 'e'.repeat(64);
  const idle = project.lines.find(line => line.dealerId === dealerId && line.eventId === 'idle.ready');
  idle.variants.find(variant => variant.id === idle.baselineVariantId).videoGenerationId = id;
  const meta = { dealerId, eventId: 'idle.ready', kind: 'idle', role: 'alternative', situation: '', label: 'vila', notes: '',
    compositing: { mode: 'green-screen', threshold: .2, softness: .1, despill: 0 }, ...classification };
  return { project, inventory: { videos: [{ id, sha256, bytes: 4096, dealer: dealerId, available: true, classification: meta }] }, id };
}

test('dealerns vila i scenens bild: grundloopens första ruta, nycklad som i spelet och på dealerns plats', () => {
  const { project, inventory, id } = withIdle('clown', { framing: { scale: 1.1, x: 0, y: .1 } });
  const rest = dealerRest(project, inventory, 'clown');
  assert.equal(rest.url, `/admin-app/api/videos/${id}`);
  assert.deepEqual([rest.framing, rest.compositing, rest.sourceFit, rest.frame, rest.time], [{ scale: 1.1, x: 0, y: .1 }, { mode: 'green-screen', threshold: .2, softness: .1, despill: 0 }, null, 0, 0]);
  assert.equal(dealerRest(project, inventory, 'okänd'), null, 'en dealer utan grundloop ger ingen vila');
  assert.equal(dealerRest(project, null, 'clown'), null, 'utan klippregistret visas bakgrund och bord som förut');
  assert.equal(dealerRest(project, withIdle('clown', { framing: { scale: 9, x: 0, y: 0 } }).inventory, 'clown'), null, 'trasig inramning ger ingen vila');
  assert.notEqual(dealerRest(project, withIdle('clown', { framing: { scale: 1, x: 0, y: 0 } }).inventory, 'clown').key, rest.key, 'en ändrad inramning är en annan ruta');
  const fit = { schemaVersion: 1, plane: { width: 1920, height: 1080, fps: 25 }, lead: 2, cuts: [10], fits: [[1, 4, 0], [1, 0, 0]] };
  const fitted = dealerRest(project, withIdle('clown', { sourceFit: fit }).inventory, 'clown');
  assert.deepEqual([fitted.frame, fitted.time, fitted.sourceFit.fits, fitted.sourceFit.cuts], [2, .1, [[1, 4, 0]], []], 'klippassningens första visade ruta, sökt till rutans mitt');

  const TB = '22222222-2222-4222-8222-222222222222';
  const background = image('bg', 'background'), table = { ...image(TB, 'table'), width: 2048, height: 928 };
  const composition = applyTableStandard(null, { tableId: TB, placement: J3_PLACEMENT, contour: tableContourFor(table) }, { dealerSplit: true });
  const scene = lane('s', 'S', { composition, layers: { background: { mode: 'image', default: 'bg', allowed: ['bg'] }, table: { default: TB, allowed: [TB] }, dealer: { default: 'clown', allowed: ['clown'] } } });
  const cover = laneCover(scene, [background, table], rest);
  const still = desktopSceneStill({ composition, background, table, tableId: TB, dealer: true });
  const box = stillRectPercent(still.layers.find(layer => layer.role === 'dealer').rect);
  assert.deepEqual(cover.dealer.style, { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }, 'samma geometri som spelets stillbild');
  const row = composition.dealerSplit.y;
  assert.equal(row, .3925);
  assert.deepEqual(cover.dealer.parts, [{ under: true, clip: 'inset(0% 0 60.75% 0)' }, { under: false, clip: 'inset(39.25% 0 0% 0)' }], 'kroppen bakom bordet, händerna framför');
  const whole = { ...scene, composition: applyTableStandard(null, { tableId: TB, placement: J3_PLACEMENT, contour: tableContourFor(table) }) };
  assert.deepEqual(laneCover(whole, [background, table], rest).dealer.parts, [{ under: false, clip: null }], 'utan delning står hela dealern efter bordet');
  assert.equal(laneCover(scene, [background, table]).dealer, null, 'utan vila: bakgrund och bord');
  const baked = lane('b', 'B', { layers: { background: { mode: 'baked', default: null, allowed: [] }, table: { default: null, allowed: [] } } });
  assert.equal(laneCover(baked, [], rest).dealer, null, 'en film med inbakad miljö har redan dealern');
  const { used } = sceneRows({ states: [], project: { ...project, layerAssets: [background, table], lanes: [scene] }, rooms: [{ name: 'A', state: 'open', compositionId: 's' }], inventory });
  assert.equal(used[0].cover.dealer.source.url, rest.url, 'Scener får vilan ur klippregistret');
});

// Webbläsarens film och duk utan webbläsare: en video som laddas (eller inte) och en duk som ger en liten bild.
function fakeDocument(mode) {
  const made = { video: 0 };
  globalThis.document = { createElement(tag) {
    if (tag === 'video') {
      made.video++;
      const listeners = {};
      return { videoWidth: 1920, videoHeight: 1080, addEventListener: (event, handler) => { listeners[event] = handler; }, removeEventListener: event => { delete listeners[event]; },
        set src(value) { queueMicrotask(() => listeners[mode() === 'fail' ? 'error' : 'loadeddata']?.()); }, removeAttribute() {}, load() {} };
    }
    return { getContext: () => ({ clearRect() {}, drawImage() {}, putImageData() {}, getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }) }),
      toBlob: done => done(new Blob(['rest'], { type: 'image/webp' })) };
  } };
  return made;
}

test('dealerns ruta: bara lyckade läsningar sparas, ett misslyckande försöks igen, och den äldsta släpps med sin adress', async () => {
  const { dealerRestImage, DEALER_REST_CACHE } = jsxRequire(import.meta.url)('../../components/admin/dealer-rest.tsx');
  let mode = 'fail';
  const made = fakeDocument(() => mode), revoked = [], revoke = URL.revokeObjectURL;
  URL.revokeObjectURL = url => { revoked.push(url); revoke(url); };
  try {
    const source = key => ({ url: '/admin-app/api/videos/x', key, framing: { scale: 1, x: 0, y: 0 }, compositing: { mode: 'green-screen', threshold: .2, softness: .1, despill: 0 }, sourceFit: null, frame: 0, time: 0 });
    assert.equal(await dealerRestImage(source('a')), null);
    assert.equal(await dealerRestImage(source('a')), null);
    assert.equal(made.video, 2, 'ett misslyckande sparas inte: nästa försök läser filmen igen');
    mode = 'ok';
    const first = await dealerRestImage(source('a'));
    assert.match(first, /^blob:/);
    assert.equal(await dealerRestImage(source('a')), first);
    assert.equal(made.video, 3, 'en lyckad ruta läses en gång');
    for (let i = 0; i < DEALER_REST_CACHE.KEEP; i++) await dealerRestImage(source(`b${i}`));
    assert.deepEqual(revoked, [first], 'den äldsta rutan släpps och dess adress återkallas');
  } finally { URL.revokeObjectURL = revoke; delete globalThis.document; }
});
