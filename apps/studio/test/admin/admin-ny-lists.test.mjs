import assert from 'node:assert/strict';
import test from 'node:test';
import { dealerStudioStates, displayName, studioPath, tablesText } from '../../components/admin/admin-list-view.mjs';
import { clipBadge, dealerRows } from '../../components/admin/dealer-list.mjs';
import { dealerIntro, dealerTabs } from '../../components/admin/dealer-page.mjs';
import { materialFilter, materialFilterHref, materialRows, materialUploadHref } from '../../components/admin/material-list.mjs';
import { laneCover, sceneRows } from '../../components/admin/scene-list.mjs';
import { createDealerForgeStore } from '../../lib/dealers/dealer-forge-store.mjs';

const lane = (id, label, extra = {}) => ({ id, label, composition: null, layers: { background: { mode: 'image', default: null, allowed: [] }, table: { default: null, allowed: [] } }, ...extra });
const image = (id, role, label = id) => ({ id, role, label, contentType: 'image/png', width: 1920, height: 1080 });
const version = (id, sequence, title, parts = {}) => ({ id, sequence, title, createdAt: 1, manifests: {}, ...parts });
const material = (id, role, label) => ({ kind: 'studio-material', id, role, label, contentType: 'image/webp', width: 800, height: 600, sha256: 'a'.repeat(64) });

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
  assert.equal(rows[1].image, '/studio/api/layer-assets/still-1/preview');
  assert.equal(rows[0].image, null, 'en borttagen lobbybild ger initialerna');
  assert.equal(rows[1].initials, 'NB');
  assert.equal(rows[1].href, '/admin/ny/dealers/nora');
  assert.equal(rows[0].clips, null, 'en täckning som inte kan räknas ger inget märke');
  assert.equal(rows[1].clips.label, 'Klipp klara');
});

test('klippmärket skiljer klart, delvis och inga klipp', () => {
  assert.equal(clipBadge(null), null);
  assert.equal(clipBadge({ complete: false, anyClip: true }).label, 'Klipp saknas');
  assert.equal(clipBadge({ complete: false, anyClip: false }).label, 'Inga klipp');
});

test('Scener är en lista: uppmätta först, äldre märkta Ej uppmätt, med sina spelbord', () => {
  const background = image('bg', 'background'), table = image('tb', 'table');
  const rows = sceneRows({
    states: [{ dealer: { id: 'kevin', label: 'Kevin' }, versions: [version('v1', 1, 'Kevin V3 · stabil vila · b511e4f6', { background, table }), version('v2', 2, '')] }],
    lanes: [lane('lounge', 'Lounge'), lane('anna', 'Anna', { layers: { background: { mode: 'image', default: 'bg', allowed: ['bg'] }, table: { default: null, allowed: [] } } })],
    assets: [background],
    rooms: [{ name: 'Privé', state: 'open', compositionId: 'lounge' }, { name: 'Stängt', state: 'archived', compositionId: 'lounge' }],
  });
  assert.deepEqual(rows.map(row => row.name), ['Scen 2', 'Kevin · stabil vila', 'Anna', 'Lounge']);
  assert.equal(rows[1].dealer, 'Kevin');
  assert.equal(rows[1].tables, 'Inget spelbord');
  assert.equal(rows[1].href, '/admin/dealers/kevin?flik=miljo&version=v1');
  assert.equal(rows[1].cover.background.url, '/studio/api/forge/kevin/studio/v1/background/preview');
  assert.equal(rows[3].badge.label, 'Ej uppmätt');
  assert.equal(rows[3].tables, 'Spelbord: Privé');
  assert.equal(rows[3].href, '/admin/scenes?composition=lounge');
  assert.equal(rows[2].cover.background.url, '/studio/api/layer-assets/bg/preview');
});

test('en äldre scens bild: sparad bild före delarna, och en ärlig text när bakgrunden saknas', () => {
  const picture = image('p', 'illustration');
  assert.equal(laneCover(lane('a', 'A', { illustration: 'p' }), [picture]).picture, '/studio/api/layer-assets/p/preview');
  assert.equal(laneCover(lane('a', 'A'), []).caption, 'Ingen bakgrund vald');
  const baked = lane('b', 'B', { layers: { background: { mode: 'baked', default: null, allowed: [] }, table: { default: null, allowed: [] } } });
  assert.equal(laneCover(baked, []).caption, 'Bakgrund i dealerfilmen');
});

test('Material filtreras, och Bord motsvaras av gamla Admins bordsgrafik', () => {
  assert.equal(materialFilter('stol').role, 'chair');
  assert.equal(materialFilter(['bord', 'stol']).role, 'table');
  assert.equal(materialFilter('annat').id, 'bakgrund');
  assert.equal(materialFilter().id, 'bakgrund');
  assert.equal(materialFilterHref(materialFilter('bord')), '/admin/ny/material?filter=bord');
  assert.equal(materialUploadHref(materialFilter('bord')), '/admin/material?filter=bordsgrafik');
  assert.equal(materialUploadHref(materialFilter('stol')), '/admin/material?filter=stol');
});

test('Material visar uppmätt före äldre och kortstorlek när en scen använder filen', () => {
  const used = material('m1', 'background', 'Salong V3'), unused = material('m2', 'background', 'Terrass');
  const states = [{ dealer: { id: 'kevin', label: 'Kevin' }, materials: [used, unused, material('m3', 'chair', 'Stol')], versions: [version('v1', 1, 'A', { background: used })] }];
  const assets = [image('a1', 'background', 'Hall'), { ...image('a2', 'background', 'Film'), contentType: 'video/mp4' }, image('a3', 'table', 'Filt')];
  const rows = materialRows({ filter: materialFilter('bakgrund'), states, assets });
  assert.deepEqual(rows.map(row => [row.name, row.measured]), [['Salong', true], ['Terrass', true], ['Film', false], ['Hall', false]]);
  assert.equal(rows[0].image, '/studio/api/forge/kevin/studio/v1/background/preview');
  assert.equal(rows[1].image, '/studio/api/forge/kevin/studio/materials/m2', 'utan scen finns bara originalet');
  assert.equal(rows[2].image, null, 'en video har ingen miniatyr');
  assert.equal(rows[3].image, '/studio/api/layer-assets/a1/preview');
  assert.deepEqual(materialRows({ filter: materialFilter('stol'), states, assets }).map(row => row.name), ['Stol']);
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

test('namn och texter: standardens beteckning syns inte och adresser får /studio en gång', () => {
  assert.equal(displayName('Kevin V3 · stabil vila'), 'Kevin · stabil vila');
  assert.equal(displayName('v2 Lounge'), 'Lounge');
  assert.equal(displayName('V3', 'Reserv'), 'Reserv');
  assert.equal(displayName('Kev3 Bar'), 'Kev3 Bar');
  assert.equal(studioPath('/api/forge/a'), '/studio/api/forge/a');
  assert.equal(studioPath('/studio/api/forge/a'), '/studio/api/forge/a');
  assert.equal(tablesText([]), 'Inget spelbord');
  assert.equal(tablesText(['A', 'B', 'C', 'D', 'E']), 'Spelbord: A, B, C och 2 till');
});

test('dealerns flikar: Klipp och Röst är nya sidor, resten leder till gamla Admin tills de flyttats', () => {
  const tabs = dealerTabs('d e', 'rost');
  assert.deepEqual(tabs.filter(tab => tab.current).map(tab => tab.id), ['rost']);
  assert.equal(tabs.find(tab => tab.id === 'klipp').href, '/admin/ny/dealers/d%20e');
  assert.equal(tabs.find(tab => tab.id === 'rost').href, '/admin/ny/dealers/d%20e/rost');
  assert.equal(tabs.find(tab => tab.id === 'anvands').href, '/admin/dealers/d%20e?flik=anvands');
  assert.equal(tabs.find(tab => tab.id === 'installningar').href, '/admin/dealers/d%20e?flik=installningar');
});

test('raden under dealerns namn säger bolag, spelbord och scener', () => {
  assert.equal(dealerIntro({ operators: [{ name: 'Norr' }, { name: 'Syd' }], rooms: 3, scenes: 1 }), 'Används av Norr, Syd · 3 spelbord · 1 scen');
  assert.equal(dealerIntro({ operators: [], rooms: 0, scenes: 2 }), 'Inget bolag använder dealern · 0 spelbord · 2 scener');
});
