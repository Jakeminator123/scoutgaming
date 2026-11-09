import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { addDealer, createSeedProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { tablePlacementForTable, tableStandardFor } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { kindForEvent } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { tableRect } from '../../../../packages/presentation/compositor/geometry.js';
import { bindClip, clipSlots } from '../../components/admin/lib/admin-client.mjs';
import { standardScene, standardBackgrounds } from '../../components/admin/dealer-table-flow.mjs';
import { withScene, withTable } from '../../components/admin/scene-edit.mjs';
import { dealerClipFlow } from '../../components/admin/dealer-clips.mjs';
import { applySceneFixes, changedSceneFields, checkScene, measuredLook, draftPrompt, meanLight, notDealer, railMeasure, RAIL_TOLERANCE, SCENE_CHECK_LIMIT, SCENE_CHECK_REMARKS, SCENE_CHECK_VIEWS, SCENE_FIX_FIELDS,
  sceneFixes, sceneLogEntry, toneGap, validateSceneLogEntry } from '../../components/admin/scene-check.mjs';
import { STANDARD_J3_MANIFEST, NORDIC_J3_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';

const OLIVE = '22222222-2222-4222-8222-222222222222', NORDIC = '44444444-4444-4444-8444-444444444444';
const HALL = '55555555-5555-4555-8555-555555555555', WIDE = '66666666-6666-4666-8666-666666666666', SHOE = '99999999-9999-4999-8999-999999999999';
const DEALER = 'clown';
const manifests = [STANDARD_J3_MANIFEST, NORDIC_J3_MANIFEST];
const backdrop = (id, label, width, height) => ({ schemaVersion: 1, id, role: 'background', label, sha256: 'b'.repeat(64), size: 48, contentType: 'image/png',
  pathname: `croupier/media/backgrounds/${id}/${'b'.repeat(64)}.png`, width, height });
const detailAsset = { schemaVersion: 1, id: SHOE, role: 'detail', label: 'Sko', sha256: 'c'.repeat(64), size: 48, contentType: 'image/png', pathname: `croupier/media/details/${SHOE}/${'c'.repeat(64)}.png`, width: 960, height: 550 };
const tone = { scene: { light: .2 }, dealer: { light: .44 } };

/** Dealerns klipp i alla fack som räknas (vila, in och ut, tal), kopplade med klippkartans bindClip. */
function withClips(project, bound = () => true) {
  const inventory = { videos: [] };
  for (const slot of clipSlots(project, inventory, DEALER, 'blackjack')) {
    if (slot.planned || slot.intakeOnly || slot.localOnly || !bound(slot)) continue;
    const hash = createHash('sha256').update(slot.id).digest('hex'), id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
    inventory.videos.push({ id, label: `Clown · ${id}`, available: true, integrity: 'verified', sha256: hash, previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4',
      classification: { label: id, dealerId: DEALER, eventId: slot.eventId, kind: kindForEvent(project.events.find(row => row.id === slot.eventId) ?? { id: slot.eventId, sourceType: slot.sourceType }), role: 'standard', situation: slot.situation, playback: 'once', notes: '', compositing: { mode: 'opaque' } } });
    project = bindClip(project, inventory, DEALER, clipSlots(project, inventory, DEALER, 'blackjack').find(row => row.id === slot.id), id, { durationMs: 3000 });
  }
  return { project, inventory };
}

/** En scen som följer standarden: bord A på sin uppmätta plats framför en 1920 × 1440-bakgrund, och dealerns klipp. */
function seed({ background = [1920, 1440], bound = slot => slot.sourceType !== 'speak' } = {}) {
  const base = { ...addDealer(createSeedProject(), DEALER, 'Clown'), revision: 'p1',
    layerAssets: [tableAssetFor(STANDARD_J3_MANIFEST, OLIVE, 'Djupt olivbord J3 (2048×928)'), tableAssetFor(NORDIC_J3_MANIFEST, NORDIC, 'Djupt nordiskt bord J3 (2048×928)'),
      backdrop(HALL, 'Hall', 1920, 1440), backdrop(WIDE, 'Bred hall', 1920, 1080), detailAsset] };
  const standard = tableStandardFor({ dealerId: DEALER, project: base, manifests });
  const plan = standardScene({ project: base, dealerId: DEALER, dealerLabel: 'Clown', background: standardBackgrounds(base).find(row => row.id === HALL), standard, newKey: () => '00000000-0000-4000-8000-000000000001' });
  const { project, inventory } = withClips(plan.project, bound);
  // Bakgrundens storlek byts efteråt: Sätt vid bord låter inte en för liten bakgrund väljas.
  project.layerAssets = project.layerAssets.map(row => row.id === HALL ? { ...row, width: background[0], height: background[1] } : row);
  return { project, inventory, standard, lane: project.lanes.at(-1) };
}
// Talfacken kräver inspelade tagningar (dealer-clips.test.mjs och talproven visar kopplingen); här räknas de som kopplade.
const speechBound = (project, inventory, dealerId) => dealerClipFlow(project, inventory, dealerId).map(step => step.id === 'speech' ? { ...step, missing: 0 } : step);
const check = args => checkScene({ clipFlow: speechBound, ...args });
const state = (result, id) => result.items.find(row => row.id === id)?.state;
const found = result => result.items.filter(row => row.state === 'fynd').map(row => row.id);

test('en scen som följer standarden ger inga fynd i dator, högt fönster och mobil', () => {
  const { project, lane, standard, inventory } = seed();
  const result = check({ project, lane, standard, inventory, tone });
  assert.deepEqual(found(result), []);
  assert.equal(result.clean, true);
  assert.deepEqual(result.remarks, []);
  assert.ok(result.items.length <= SCENE_CHECK_LIMIT);
  assert.deepEqual(result.views.map(row => row.id), SCENE_CHECK_VIEWS.map(view => view.id));
  for (const view of SCENE_CHECK_VIEWS) {
    const measure = railMeasure(project, lane, view);
    assert.ok(Math.abs(measure.gap) <= RAIL_TOLERANCE, `${view.id}: ${measure.gap}`);
  }
  assert.ok(railMeasure(project, lane, SCENE_CHECK_VIEWS[1]).headroom > 0, 'det höga fönstret visar huvudrummet');
  for (const row of result.items) assert.doesNotMatch(`${row.label} ${row.text}`, /dealerSplit|contour|composition|lane|layer|px\b.*scene/i);
});

test('4:3-bakgrund i högt fönster: gamla koden (bordet räknat från överkanten) hade gett ett fynd, kompositören i dag inget', () => {
  const { project, lane, standard, inventory } = seed();
  // Före bordsgeometrin (f18fc8f70) räknade tableRect bordets plats från dims överkant, inte bandets.
  const oldRect = (scene, asset, g) => tableRect(scene, asset, { dims: g.dims, s: g.s, x: g.x, y: g.y });
  const old = check({ project, lane, standard, inventory, tone, rect: oldRect });
  assert.equal(state(old, 'reling-hogt'), 'fynd');
  assert.equal(state(old, 'reling-mobil'), 'fynd', 'mobilen har också huvudrum');
  assert.equal(state(old, 'reling-dator'), 'ok', 'utan huvudrum gav den gamla koden samma bild');
  assert.equal(old.remarks[0], 'reling-hogt');
  assert.equal(check({ project, lane, standard, inventory, tone }).clean, true);
});

test('en 16:9-bakgrund räcker inte ovanför dealern, och en för liten bakgrund är ett fynd', () => {
  const wide = seed({ background: [1920, 1080] });
  const result = check({ ...wide, tone });
  assert.deepEqual(found(result), ['ram']);
  assert.match(draftPrompt(result), /1920 × 1440/);
  const small = seed({ background: [1280, 720] });
  assert.deepEqual(found(check({ ...small, tone })), ['bakgrund', 'ram']);
});

test('en bakad bakgrund (i dealerns film) är inget fynd: scenen kan ge inga fynd', () => {
  const { project, lane, standard, inventory } = seed();
  const baked = { ...lane, layers: { ...lane.layers, background: { mode: 'baked' } } };
  const result = check({ project, lane: baked, standard, inventory, tone });
  assert.deepEqual([state(result, 'bakgrund'), state(result, 'ram')], ['okänt', 'okänt']);
  assert.match(result.items.find(row => row.id === 'bakgrund').text, /dealerns film/);
  assert.deepEqual(found(result), []);
  assert.equal(result.clean, true);
  const none = { ...lane, layers: { ...lane.layers, background: { mode: 'single', assetId: null } } };
  assert.equal(state(check({ project, lane: none, standard, inventory, tone }), 'bakgrund'), 'fynd', 'utan vald bild är det fortfarande ett fynd');
});

test('saknade klipp för in och ut, vilan och talet blir fynd', () => {
  const { project, lane, standard, inventory } = seed({ bound: slot => slot.sourceType !== 'speak' && slot.eventId !== 'transition.scene' });
  const result = check({ project, lane, standard, inventory, tone });
  assert.equal(state(result, 'in-ut'), 'fynd');
  const idle = seed({ bound: slot => slot.sourceType !== 'speak' && slot.eventId !== 'idle.ready' });
  assert.equal(state(check({ ...idle, tone }), 'vila'), 'fynd');
  const quiet = seed();
  assert.equal(state(check({ ...quiet, tone, clipFlow: dealerClipFlow }), 'tal'), 'fynd');
  assert.equal(state(check({ ...quiet, inventory: null, tone }), 'tal'), 'okänt', 'utan register: kan inte kontrolleras, inget fynd');
});

test('högst tre anmärkningar, i ordningen det syns mest', () => {
  const { project, lane, standard } = seed({ background: [1280, 720] });
  const moved = structuredClone(lane);
  moved.composition.desktop.table.y += .1;
  moved.composition.mobile.table.y += .1;
  const result = check({ project: withScene(project, moved), lane: moved, standard, inventory: { videos: [] }, tone: { scene: { light: .05 }, dealer: { light: .8 } } });
  assert.ok(found(result).length > SCENE_CHECK_REMARKS);
  assert.equal(result.remarks.length, SCENE_CHECK_REMARKS);
  assert.deepEqual(result.remarks, ['reling-hogt', 'reling-dator', 'reling-mobil']);
  assert.equal(state(result, 'ton'), 'fynd');
});

test('Rätta: standardbordet på sin plats och skon bakom dealern, och bara de tillåtna fälten ändras', () => {
  const { project, lane, standard, inventory } = seed();
  const moved = structuredClone(lane);
  moved.layers.table = { enabled: true, default: NORDIC, allowed: [OLIVE, NORDIC] };
  moved.composition.desktop.table.y += .1;
  moved.composition.details = [{ kind: 'sko', assetId: SHOE, x: .5, y: .2, width: .3 }];
  moved.label = 'Egen titel';
  const saved = withScene(project, moved);
  const before = check({ project: saved, lane: moved, standard, inventory, tone });
  assert.deepEqual(sceneFixes(before), ['standard', 'sko']);
  const { lane: fixed, applied } = applySceneFixes(saved, moved, sceneFixes(before), { standard });
  assert.deepEqual(applied, ['standard', 'sko']);
  assert.ok(changedSceneFields(moved, fixed).every(field => SCENE_FIX_FIELDS.includes(field)), changedSceneFields(moved, fixed).join());
  assert.equal(fixed.label, 'Egen titel');
  assert.deepEqual(fixed.layers.background, moved.layers.background);
  assert.doesNotThrow(() => validateProject(withScene(saved, fixed)));
  const after = check({ project: withScene(saved, fixed), lane: fixed, standard, inventory, tone });
  assert.deepEqual(found(after), []);
  assert.equal(fixed.composition.details[0].behind, true);
});

test('Rätta vägrar en rättning som skulle röra något annat än bordet och kompositionen', () => {
  assert.deepEqual(changedSceneFields({ label: 'a', layers: { table: 1, background: 2 } }, { label: 'b', layers: { table: 3, background: 2 } }), ['label', 'layers.table']);
  const { project, lane } = seed();
  // En standard för ett annat bord än det scenens bakgrund får: inget ändras utanför de tillåtna fälten, och utan standard görs inget.
  assert.deepEqual(applySceneFixes(project, lane, ['standard'], { standard: null }), { lane, applied: [], skipped: ['standard'] });
  assert.deepEqual(applySceneFixes(project, lane, ['okänd'], {}).applied, []);
});

test('loggradens form är strikt: mått per fönster, fynd, anmärkningar och åtgärd', () => {
  const { project, lane, standard, inventory } = seed({ background: [1920, 1080] });
  const result = check({ project, lane, standard, inventory, tone });
  const entry = sceneLogEntry(result, { trigger: 'kontroll' });
  assert.deepEqual(Object.keys(entry).sort(), ['action', 'findings', 'schema', 'trigger', 'views']);
  assert.deepEqual(entry.findings, [{ id: 'ram', text: result.items.find(row => row.id === 'ram').text, remark: true }]);
  assert.deepEqual(entry.views.map(row => Object.keys(row).sort()), SCENE_CHECK_VIEWS.map(() => ['height', 'id', 'railPx', 'width']));
  assert.ok(entry.views.every(row => Number.isSafeInteger(row.railPx)));
  assert.doesNotThrow(() => validateSceneLogEntry({ ...entry, trigger: 'rättning', action: { kind: 'rätta', applied: ['standard'] } }));
  assert.doesNotThrow(() => validateSceneLogEntry({ ...entry, trigger: 'nytt-utkast', action: { kind: 'nytt-utkast' } }));
  for (const bad of [{ ...entry, at: 'x' }, { ...entry, trigger: 'annat' }, { ...entry, action: { kind: 'rätta', applied: ['bakgrund'] } }, { ...entry, action: { kind: 'radera' } },
    { ...entry, views: [{ ...entry.views[0], width: 1000 }] }, { ...entry, findings: [{ id: 'X', text: 'a', remark: false }] },
    { ...entry, findings: Array.from({ length: 4 }, (_, index) => ({ id: `f${index}`, text: 'a', remark: true })) }])
    assert.throws(() => validateSceneLogEntry(bad), /invalid_scene_log_entry/);
});

test('ljuset: tillfällig luminansjämförelse utan greenscreen', () => {
  assert.equal(toneGap(null), null);
  assert.equal(toneGap(tone).ok, true);
  assert.deepEqual([toneGap({ scene: { light: .05 }, dealer: { light: .8 } }).ok, toneGap({ scene: { light: .05 }, dealer: { light: .8 } }).darker], [false, true]);
  const pixels = new Uint8ClampedArray([0, 255, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0]);
  assert.equal(meanLight(pixels, 3, 1, { skip: notDealer }), 1, 'grönt och genomskinligt räknas inte');
});

test('ett bord med standardens mått (Natt, Bläck) godtas, och Rätta återställer bara dess plats utan att byta bord', () => {
  const { project, lane, standard, inventory } = seed();
  const table = tablePlacementForTable({ filmBank: standard.filmBank, project, manifests, tableId: NORDIC });
  const nordic = withTable(project, lane, NORDIC, table), onNordic = withScene(project, nordic);
  const ok = check({ project: onNordic, lane: nordic, standard, table, inventory, tone });
  assert.deepEqual([state(ok, 'bord'), state(ok, 'plats')], ['ok', 'ok']);
  assert.match(ok.items.find(row => row.id === 'bord').text, /Följer standardens mått/);
  assert.deepEqual(found(check({ project: onNordic, lane: nordic, standard, inventory, tone })).filter(id => ['bord', 'plats'].includes(id)), ['bord'],
    'utan bordets egen plats är det ett annat bord, som förut');

  const moved = structuredClone(nordic); moved.composition.desktop.table.y += .1;
  const saved = withScene(project, moved);
  const before = check({ project: saved, lane: moved, standard, table, inventory, tone });
  assert.equal(state(before, 'bord'), 'ok');
  assert.deepEqual(sceneFixes(before), ['plats']);
  const { lane: fixed, applied } = applySceneFixes(saved, moved, sceneFixes(before), { standard, table });
  assert.deepEqual(applied, ['plats']);
  assert.equal(fixed.layers.table.default, NORDIC, 'bordet byts inte');
  assert.deepEqual(fixed.composition.desktop.table, nordic.composition.desktop.table, 'platsen ur bordets eget manifest');
  assert.ok(changedSceneFields(moved, fixed).every(field => SCENE_FIX_FIELDS.includes(field)));
  assert.deepEqual(found(check({ project: withScene(saved, fixed), lane: fixed, standard, table, inventory, tone })).filter(id => ['bord', 'plats'].includes(id)), []);
  assert.doesNotThrow(() => sceneLogEntry(before, { trigger: 'rättning', action: { kind: 'rätta', applied: ['plats'] } }));
  assert.deepEqual(applySceneFixes(saved, moved, ['plats'], { standard, table: null }).applied, [], 'utan bordets plats görs inget');
  assert.deepEqual(applySceneFixes(saved, moved, ['plats'], { standard, table: { ...table, tableId: OLIVE } }).applied, [], 'en plats för ett annat bord används inte');
});

test('scenkontrollen godtar inte serverns svar ensamt: bordets bild måste ha standardens mått', () => {
  const { project, lane, standard, inventory } = seed();
  const table = tablePlacementForTable({ filmBank: standard.filmBank, project, manifests, tableId: NORDIC });
  const nordic = withTable(project, lane, NORDIC, table);
  const odd = { ...withScene(project, nordic), layerAssets: project.layerAssets.map(row => row.id === NORDIC ? { ...row, width: 2046, height: 768 } : row) };
  assert.ok(measuredLook(withScene(project, nordic), nordic, table));
  assert.equal(measuredLook(odd, nordic, table), null);
  assert.equal(state(check({ project: odd, lane: nordic, standard, table, inventory, tone }), 'bord'), 'fynd', 'fyndet försvinner inte');
});
