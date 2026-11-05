// Övertoningen mellan dealerklipp (blendIn, 3 rutor) och tidslinjens varianter och kedjebrott.
// Ren: samma ruta ska alltid ge samma bild (fast klocka och export), helscen klipps hårt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blendWeight, buildTimeline, frameAt, frameAtMs, TRANSITION_BLEND_FRAMES } from '../lib/clipmap/timeline.mjs';

const sha = n => String(n).padStart(64, '0');
const clip = (slot, path, frames, extra = {}) => ({ slot, path, sha256: sha(path.length), frames, sourceFit: null, ...extra });
const DEALER = {
  plane: { width: 1080, height: 1920, fps: 24 },
  clips: [
    clip('idle.ready/', 'd/idle.mp4', 39),
    clip('transition.shoe/to-shoe', 'd/vila_till_redo.mp4', 21),
    clip('transition.shoe/from-shoe', 'd/redo_till_vila.mp4', 21),
    clip('deal.player.centre/box2', 'd/pos3.mp4', 30, { variant: 'base' }),
    clip('deal.player.centre/box2', 'd/pos3-iv.mp4', 40, { variant: 'iv' }),
    clip('deal.dealer/dealer-hole', 'd/hole.mp4', 28, { variant: 'base' }),
    clip('reveal.dealer/dealer-hole', 'd/flip.mp4', 26),
    clip('transition.scene/enter', 'd/enter.mp4', 48, { fullScene: true }),
  ],
};

test('vikterna: 1/4, 2/4, 3/4 under tre rutor, sedan 1; utanför blandningen 1', () => {
  assert.equal(TRANSITION_BLEND_FRAMES, 3);
  assert.deepEqual([0, 1, 2, 3, 4].map(k => blendWeight(k, 3)), [.25, .5, .75, 1, 1]);
  assert.deepEqual([0, 1].map(k => blendWeight(k, 1)), [.5, 1]);
  for (const [k, n] of [[-1, 3], [0, 0], [1.5, 3], [0, 2.5], [Number.NaN, 3]]) assert.equal(blendWeight(k, n), 1, `${k}/${n}`);
  // Vikterna stiger strikt och summan av lagren är alltid 1.
  for (let k = 0; k < 3; k += 1) {
    const w = blendWeight(k, 3);
    assert.ok(w > 0 && w < 1);
    assert.ok(k === 0 || w > blendWeight(k - 1, 3));
    assert.equal(w + (1 - w), 1);
  }
});

test('frameAt: under blendIn hålls föregående klipps sista ruta; samma ruta ger samma svar', () => {
  const timeline = buildTimeline({ sequence: [{ slot: 'idle.ready/' }, { slot: 'transition.shoe/to-shoe' }, { slot: 'deal.player.centre/box2', clip: 'd/pos3.mp4' }] }, DEALER);
  const [, shoe, deal] = timeline.items;
  assert.deepEqual(shoe.blendIn, { frames: 3, fromIndex: 0, mode: 'crossfade' });
  // Ruta 38 är vilans sista; 39–41 tonar in till skon; 42 är skon ensam.
  assert.equal(frameAt(timeline, 38).blend, null);
  const rows = [39, 40, 41, 42].map(frame => frameAt(timeline, frame));
  assert.deepEqual(rows.map(row => row.item.slot), Array(4).fill('transition.shoe/to-shoe'));
  assert.deepEqual(rows.map(row => row.frame), [0, 1, 2, 3]);
  assert.deepEqual(rows.slice(0, 3).map(row => [row.blend.from.slot, row.blend.fromFrame, row.blend.weight]),
    [['idle.ready/', 38, .25], ['idle.ready/', 38, .5], ['idle.ready/', 38, .75]]);
  assert.equal(rows[3].blend, null);
  // Nästa byte: skon (21 rutor, sista = 20) → given.
  const into = frameAt(timeline, deal.startFrame);
  assert.deepEqual([into.blend.from.slot, into.blend.fromFrame, into.blend.weight], ['transition.shoe/to-shoe', 20, .25]);
  // Deterministiskt: samma ruta, samma svar; ms och ruta ger samma.
  assert.deepEqual(frameAt(timeline, 40), frameAt(timeline, 40));
  assert.deepEqual(frameAtMs(timeline, 40 * 1000 / 24), frameAt(timeline, 40));
  assert.equal(frameAt(timeline, 0).blend, null); // första klippet har inget att tona från
  assert.equal(frameAt(timeline, timeline.durationFrames), null);
});

test('en loopad vila (holdMs) tonar från sitt eget sista varv, och nästa klipp från den kapade rutan', () => {
  const timeline = buildTimeline({ sequence: [{ slot: 'idle.ready/', holdMs: 2000 }, { slot: 'transition.shoe/to-shoe' }] }, DEALER);
  const [hold, shoe] = timeline.items;
  assert.equal(hold.itemFrames, 48);
  const first = frameAt(timeline, shoe.startFrame);
  // Vilan har 39 rutor; steget är 48 rutor, så sista visade rutan är (48 − 1) mod 39 = 8.
  assert.equal(first.blend.fromFrame, 8);
});

test('helscen klipps hårt: ingen blendIn in i eller ut ur en helscen', () => {
  const timeline = buildTimeline({ sequence: [{ slot: 'transition.scene/enter' }, { slot: 'idle.ready/' }, { slot: 'transition.scene/enter' }] }, DEALER);
  const [enter, rest, again] = timeline.items;
  assert.equal(enter.fullScene, true);
  assert.equal(rest.blendIn, null);
  assert.equal(again.blendIn, null);
  assert.equal(frameAt(timeline, rest.startFrame).blend, null);
  assert.equal(frameAt(timeline, again.startFrame).blend, null);
});

test('varje block bär variant och kedjebrott', () => {
  const timeline = buildTimeline({ sequence: [
    { slot: 'idle.ready/' }, { slot: 'deal.player.centre/box2', clip: 'd/pos3-iv.mp4' }, { slot: 'deal.player.centre/box2', clip: 'd/pos3.mp4' },
    { slot: 'deal.dealer/dealer-hole' }, { slot: 'reveal.dealer/dealer-hole' },
  ] }, DEALER);
  const items = timeline.items;
  assert.deepEqual(items.map(item => item.variant), [null, 'iv', 'base', 'base', null]);
  assert.deepEqual(items.map(item => item.poses && `${item.poses.start}→${item.poses.end}`), ['VILA→VILA', 'VILA→VILA', 'REDO→REDO', 'REDO→VILA', 'VILA→VILA']);
  // iv slutar i VILA men basgiven börjar i REDO: brott. Dolt kort (REDO → VILA) → vändning (VILA) håller.
  assert.deepEqual(items.map(item => item.chainBreak), [null, null, { from: 'VILA', to: 'REDO' }, null, null]);
  assert.ok(timeline.warnings.some(warning => warning.code === 'pose-chain' && warning.index === 2));
});
