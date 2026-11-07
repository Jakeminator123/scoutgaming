import assert from 'node:assert/strict';
import test from 'node:test';
import { dealerStudioStates, displayName, studioPath, tablesText } from '../../components/admin/admin-list-view.mjs';
import { clipBadge, dealerRows } from '../../components/admin/dealer-list.mjs';
import { dealerIntro, dealerLandingsNote, dealerTabs } from '../../components/admin/dealer-page.mjs';
import { studioCopyProfile } from '../../../../test/fixtures/native-room-game-material.mjs';
import { archiveClearView, checkArchiveClear, checkSceneRemoval, clearArchive, dealerMaterialConsequences, removalConsequences, removeScene } from '../../components/admin/scene-archive.mjs';
import { laneCover, resettableScenes, sceneDealers, sceneRows, standardFourGaps } from '../../components/admin/scene-list.mjs';
import { createDealerForgeStore } from '../../lib/dealers/dealer-forge-store.mjs';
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
  assert.equal(rows[0].image, null, 'en borttagen lobbybild ger initialerna');
  assert.equal(rows[1].initials, 'NB');
  assert.equal(rows[1].href, '/admin/dealers/nora');
  assert.equal(rows[0].clips, null, 'en täckning som inte kan räknas ger inget märke');
  assert.equal(rows[1].clips.label, 'Klipp klara');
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
  assert.deepEqual(standardFourGaps(scene(OLIVE), project, manifests), []);
  assert.deepEqual(standardFourGaps(scene(NORDIC), project, manifests), ['bord', 'bordets plats'], 'det nordiska bordet har samma mått men är inte standardbordet');
  assert.deepEqual(standardFourGaps(scene(OLIVE, { backgroundId: 'small' }), project, manifests), ['bakgrund']);
  assert.deepEqual(standardFourGaps(scene(OLIVE, { backgroundId: 'la' }), project, manifests), ['bakgrund'], '1774 × 887 är för liten');
  assert.deepEqual(standardFourGaps(scene(OLIVE, { backgroundId: 'panorama' }), project, manifests), [], 'ett panorama i 3840 × 1080 är standard');
  assert.deepEqual(standardFourGaps(scene(OLIVE, { backgroundId: 'frame' }), project, manifests), [], '4:3-ramen i 1920 × 1440 är standard');
  assert.deepEqual(standardFourGaps(scene(OLIVE, { shift: .01 }), project, manifests), ['bordets plats']);
  const withoutContour = scene(OLIVE);delete withoutContour.composition.blackjackTables[0].contour;
  assert.deepEqual(standardFourGaps(withoutContour, project, manifests), ['bordets plats'], 'a scene placed before the contour is reset to the standard');
  const threeSeats = scene(OLIVE);threeSeats.composition.blackjackTables[0].mobile.seats = threeSeats.composition.blackjackTables[0].mobile.seats.slice(2, 5);
  assert.deepEqual(standardFourGaps(threeSeats, project, manifests), [], 'three saved phone seats are the same seven');
  assert.deepEqual(standardFourGaps(scene(T2, { placement: T2_PLACEMENT }), project, manifests), ['bord', 'bordets plats'], '3D-bordet hör inte till standarden');
  assert.deepEqual(standardFourGaps(scene(OLIVE), project, []), ['bordets plats'], 'utan manifest går placeringen inte att jämföra');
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
  assert.match(html, /^<li><div class="room-card with-foot"><a href="\/x" class="room-card-link">.*<\/a><div class="room-card-foot"><button>Ta bort<\/button><\/div><\/div><\/li>$/);
  assert.match(card({}), /^<li><a href="\/x" class="room-card">/, 'utan fot är hela kortet länken som förut');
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
    ['Sparade scener i Arkivet som tas bort med materialet: Lounge vila.', 'Blir kvar utan materialet, eftersom de bär bordets uppmätta plats: Bord.']);
  assert.deepEqual(dealerMaterialConsequences({ archive: [] }), ['Ingen scen och inget spelbord använder materialet.']);
});
