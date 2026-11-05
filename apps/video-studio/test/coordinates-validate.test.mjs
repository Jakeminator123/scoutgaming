import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS, isSafeMediaPath, isValidId, kindFromSegment, mediaEntries, parseSource, validateCoordinate, validateDealer, validateScene } from '../lib/coordinates/validate.mjs';
import { validateRoomAnchors, validateRoomLayout } from '../lib/coordinates/room-contract.mjs';
import { getTableGeometry, validateTableDefinition } from '../lib/coordinates/table-geometry.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const read = (kind, id) => JSON.parse(readFileSync(join(app, 'coordinates', KINDS[kind], `${id}.json`), 'utf8'));
const clone = value => structuredClone(value);
const SHA = 'a'.repeat(64);

test('varje koordinatfil i Git följer sitt schema och har id som filnamn', () => {
  let count = 0;
  for (const [kind, folder] of Object.entries(KINDS)) {
    let names = [];
    try { names = readdirSync(join(app, 'coordinates', folder)).filter(name => name.endsWith('.json')); } catch { continue; }
    for (const name of names) {
      const doc = JSON.parse(readFileSync(join(app, 'coordinates', folder, name), 'utf8'));
      assert.equal(`${doc.id}.json`, name, `${folder}/${name}`);
      assert.doesNotThrow(() => validateCoordinate(kind, doc), `${folder}/${name}`);
      for (const { entry } of mediaEntries(doc)) assert.match(entry.sha256, /^[0-9a-f]{64}$/, `${folder}/${name}: ${entry.path}`);
      count++;
    }
  }
  assert.ok(count >= 4, 'minst bakgrunder och bord finns');
});

test('id:n som agent C refererar finns', () => {
  for (const id of ['palma-photo-front-v1', 'palma-react-room-v1', 'lounge-dealer-room-v1', 'paow-varm-lounge-v1']) assert.equal(read('background', id).id, id);
  for (const id of ['olive-blackjack-v1', 'navy-blackjack-v1', 'paow-gron-filt-v1']) assert.equal(read('table', id).id, id);
  assert.equal(read('table', 'paow-gron-filt-v1').filmTemplate.schema, 'scoutgaming-table-template/1');
  assert.equal(read('chair', 'lounge-chair-v1').model.source, 'palma:source/apps/studio/components/lounge-assets/lounge-chair.json');
});

test('id, sökvägar och källor är strikta', () => {
  for (const id of ['olive-blackjack-v1', 'a', 'palma-man']) assert.ok(isValidId(id), id);
  for (const id of ['', '-a', 'a-', 'A', 'a_b', '../x', 'a/b', 'a.json', 'x'.repeat(81)]) assert.ok(!isValidId(id), id);
  for (const path of ['tables/olive.webp', 'dealers/palma-man/clips/palma-man_idle_01.mp4']) assert.ok(isSafeMediaPath(path), path);
  for (const path of ['../x.webp', 'a/../b', '/abs.webp', 'a\\b', 'a//b', '.hidden/x', 'a/./b', 'C:/x', '']) assert.ok(!isSafeMediaPath(path), path);
  assert.deepEqual(parseSource('palma:source/a.webp'), { root: 'palma', relative: 'source/a.webp' });
  for (const source of ['palma:../x', 'palma:/abs', 'palma:C:/x', 'nope', 'Palma:x', 'palma:a\\b']) assert.equal(parseSource(source), null, source);
  assert.equal(kindFromSegment('tables'), 'table');
  assert.equal(kindFromSegment('table'), 'table');
  assert.equal(kindFromSegment('../tables'), null);
});

test('rumskontraktet (Palma) avvisar okända namn, punkter utanför ramen och ofullständigt gästplan', () => {
  const doc = read('background', 'palma-photo-front-v1');
  assert.doesNotThrow(() => validateRoomLayout({ schemaVersion: 1, id: 'x', label: 'x', renderer: 'image', frame: doc.frame, anchors: doc.anchors }));
  assert.throws(() => validateRoomAnchors({ ...doc.anchors, sparkle: [1, 1] }, doc.frame), /Okänt ankare/);
  assert.throws(() => validateRoomAnchors({ ...doc.anchors, lamp: [2000, 1] }, doc.frame), /lamp/);
  assert.throws(() => validateRoomAnchors({ ...doc.anchors, lampHit: [1, 1, 0, 5] }, doc.frame), /lampHit/);
  assert.throws(() => validateRoomAnchors({ ...doc.anchors, chair: [1600, 900, 100, 100] }, doc.frame), /chair/);
  const { guestScale, ...partial } = doc.anchors; void guestScale;
  assert.throws(() => validateRoomAnchors(partial, doc.frame), /Gästplanet/);
  assert.throws(() => validateRoomLayout({ schemaVersion: 1, id: 'x', label: 'x', renderer: 'image', frame: doc.frame, anchors: {} }), /Saknat ankare/);
});

test('en bakgrund kan bara lista händelser som har sina ankare', () => {
  const paow = read('background', 'paow-varm-lounge-v1');
  assert.throws(() => validateCoordinate('background', { ...paow, events: ['left-curtain'] }), /curtainLeft/);
  assert.throws(() => validateCoordinate('background', { ...paow, events: ['no-such-event'] }), /okänd händelse/);
  const room = read('background', 'palma-react-room-v1');
  assert.throws(() => validateCoordinate('background', { ...room, assets: undefined }), /assets/);
});

test('bordsgeometrin (Palma) kontrollerar platser, placering och ankare', () => {
  const olive = read('table', 'olive-blackjack-v1');
  assert.doesNotThrow(() => validateTableDefinition(olive));
  const fewer = clone(olive); fewer.layouts.desktop.anchors.seats.pop();
  assert.throws(() => validateTableDefinition(fewer), /bordsankare: desktop/);
  const outside = clone(olive); outside.layouts.mobile.anchors.seats[0].card.x = 1.2;
  assert.throws(() => validateTableDefinition(outside), /bordsankare: mobile/);
  const wide = clone(olive); wide.layouts.desktop.placement.width = 5;
  assert.throws(() => validateTableDefinition(wide), /placering/);
  const pivot = clone(olive); pivot.pivot = { x: .4, y: 0 };
  assert.throws(() => validateTableDefinition(pivot), /pivot/);
  const bounds = clone(olive); bounds.media.alphaBounds.width = 5000;
  assert.throws(() => validateTableDefinition(bounds), /alfagränser/);
  const paow = read('table', 'paow-gron-filt-v1');
  const aspect = clone(paow); aspect.filmTemplate.tableGraphic.height = 1080;
  assert.throws(() => validateTableDefinition(aspect), /proportion/);
});

test('bordsrektangeln räknas med produktens tableRect och ankarna projiceras på den', () => {
  const olive = read('table', 'olive-blackjack-v1');
  const g = getTableGeometry(olive, 'desktop');
  const width = .8597301349325337 * 1920;
  assert.ok(Math.abs(g.rect[2] - width) < 1e-9);
  assert.ok(Math.abs(g.rect[3] - width * 768 / 2048) < 1e-9);
  assert.ok(Math.abs(g.rect[1] - .47596701649175405 * 1080) < 1e-9);
  assert.ok(Math.abs(g.dealer.x - (g.rect[0] + g.rect[2] * .5)) < 1e-9);
  assert.equal(g.seats.length, 7);
  assert.equal(getTableGeometry(olive, 'mobile').seats.length, 3);
  assert.ok(Math.abs(g.contactY - (g.rect[1] + g.rect[3] * 183 / 768)) < 1e-9);
});

test('dealer och scen följer README:s scheman (agent C:s filer kan komma senare)', () => {
  const dealer = { schemaVersion: 1, kind: 'dealer', id: 'palma-man', plane: { width: 1080, height: 1920, fps: 24 },
    chroma: { color: '#00FF00', threshold: .23, softness: .15 }, body: { crownY: 165, handY: 915, waistY: 814, cropHeight: 1920 },
    card: { width: 79, height: 106 }, positions: { 1: { cx: 110, cy: 1025 }, dealer: { cx: 540, cy: 895 } },
    reference: { path: 'dealers/palma-man/reference/vila.png', sha256: SHA },
    clips: [{ slot: 'idle.ready/', path: 'dealers/palma-man/clips/palma-man_idle_01.mp4', sha256: SHA, frames: 120, sourceFit: null },
      { slot: 'deal.player.left/box0-1', path: 'dealers/palma-man/clips/pos1.mp4', sha256: SHA, frames: 48,
        sourceFit: { schemaVersion: 1, plane: { width: 1080, height: 1920, fps: 24 }, lead: 0, cuts: [12], fits: [[1, 0, 0], [1.01, 3, -2]] } }] };
  assert.doesNotThrow(() => validateDealer(dealer));
  assert.throws(() => validateDealer({ ...dealer, body: { ...dealer.body, waistY: 3000 } }), /waistY/);
  assert.throws(() => validateDealer({ ...dealer, clips: [{ ...dealer.clips[0], slot: 'Idle Ready' }] }), /fack/);
  assert.throws(() => validateDealer({ ...dealer, clips: [{ ...dealer.clips[1], sourceFit: { ...dealer.clips[1].sourceFit, fits: [[1, 0, 0]] } }] }), /klippassning/);
  assert.throws(() => validateDealer({ ...dealer, chroma: { ...dealer.chroma, color: 'green' } }), /grönnyckel/);
  const scene = { schemaVersion: 1, kind: 'scene', id: 'palma-man-i-boden', background: 'palma-photo-front-v1', table: 'olive-blackjack-v1', chair: 'lounge-chair-v1', dealer: 'palma-man',
    view: 'desktop', tableFront: false, events: { auto: true, pace: 'normal', ids: ['lamp-rests'] },
    sequence: [{ slot: 'idle.ready/' }, { slot: 'transition.shoe/to-shoe' }, { slot: 'idle.ready/', holdMs: 2000 }], export: { width: 1920, height: 1080, fps: 24 } };
  assert.doesNotThrow(() => validateScene(scene));
  assert.throws(() => validateScene(scene, { exists: kind => kind !== 'dealer' }), /dealer: palma-man finns inte/);
  assert.throws(() => validateScene({ ...scene, view: 'tv' }), /view/);
  assert.throws(() => validateScene({ ...scene, events: { ...scene.events, ids: ['x'] } }), /okänd händelse/);
  assert.throws(() => validateScene({ ...scene, background: '../x' }), /background/);
});

test('fackvarianter: role standard eller variant per klipp; scenens variant, behaviour och idle.variants', () => {
  const base = { schemaVersion: 1, kind: 'dealer', id: 'robot', plane: { width: 1080, height: 1920, fps: 24 },
    chroma: { color: '#00FF00', threshold: .23, softness: .15 }, body: { crownY: 156, handY: 841, waistY: 741, cropHeight: 916 }, card: { width: 78, height: 106 },
    clips: [{ slot: 'idle.ready/', path: 'dealers/robot/clips/robot_idle.mp4', sha256: SHA, frames: 39, role: 'standard' },
      { slot: 'idle.ready/', path: 'dealers/robot/clips/robot_vila_blick_01.mp4', sha256: SHA, frames: 121, role: 'variant', behaviour: true },
      { slot: 'idle.ready/', path: 'dealers/robot/clips/utan-roll.mp4', sha256: SHA, frames: 39 }] };
  assert.doesNotThrow(() => validateDealer(base), 'utan role är klippet standard');
  assert.doesNotThrow(() => validateDealer({ ...base, clips: [{ ...base.clips[0], role: null }] }));
  assert.throws(() => validateDealer({ ...base, clips: [{ ...base.clips[1], role: 'beteende' }] }), /role ska vara standard eller variant/);
  assert.throws(() => validateDealer({ ...base, clips: [{ ...base.clips[1], behaviour: 'ja' }] }), /behaviour/);
  const scene = { schemaVersion: 1, kind: 'scene', id: 'robot-orbit', background: 'rw-bg-loop-41c63f73ee-v1', table: 'bord-hog-kant-v1', dealer: 'robot',
    idle: { variants: true },
    sequence: [{ slot: 'idle.ready/', holdMs: 5000 }, { slot: 'idle.ready/', variant: 2 }, { slot: 'idle.ready/', variant: 'dealers/robot/clips/robot_vila_blick_01.mp4', holdMs: 6000 }, { slot: 'idle.ready/', behaviour: true }] };
  assert.doesNotThrow(() => validateScene(scene));
  assert.doesNotThrow(() => validateScene({ ...scene, idle: {} }));
  assert.throws(() => validateScene({ ...scene, idle: { variants: 'ja' } }), /idle/);
  assert.throws(() => validateScene({ ...scene, idle: [] }), /idle/);
  assert.throws(() => validateScene({ ...scene, sequence: [{ slot: 'idle.ready/', variant: -1 }] }), /variant/);
  assert.throws(() => validateScene({ ...scene, sequence: [{ slot: 'idle.ready/', variant: '../x.mp4' }] }), /variant/);
  assert.throws(() => validateScene({ ...scene, sequence: [{ slot: 'idle.ready/', behaviour: 1 }] }), /behaviour/);
});
