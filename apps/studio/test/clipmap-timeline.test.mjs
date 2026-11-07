// Tidslinjens matematik (lib/clipmap/timeline.mjs): hela rutor i 24 fps, clipAt i gränsfallen, varningar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, clipAt, clipAtFrame, frameToMs, msToFrame, TIMELINE_FPS, TRANSITION_BLEND_FRAMES } from '../lib/clipmap/timeline.mjs';

const sha = n => String(n).padStart(64, '0');
const clip = (slot, path, frames, extra = {}) => ({ slot, path, sha256: sha(path.length), frames, sourceFit: null, ...extra });
const DEALER = {
  plane: { width: 1080, height: 1920, fps: 24 },
  clips: [
    clip('idle.ready/', 'd/idle.mp4', 39),
    clip('transition.shoe/to-shoe', 'd/vila_till_redo.mp4', 21),
    clip('transition.shoe/from-shoe', 'd/redo_till_vila.mp4', 21),
    clip('deal.player.right/box5', 'd/pos6.mp4', 39, { variant: 'base' }),
    clip('deal.player.right/box5', 'd/pos6-i.mp4', 60, { variant: 'i' }),
    clip('deal.player.right/box5', 'd/pos6-v.mp4', 52, { variant: 'v' }),
    clip('deal.player.right/box5', 'd/pos6-iv.mp4', 73, { variant: 'iv' }),
    clip('deal.dealer/dealer-hole', 'd/hole.mp4', 39, { variant: 'base' }),
    clip('deal.dealer/dealer-hole', 'd/hole-i.mp4', 60, { variant: 'i' }),
    clip('reveal.dealer/dealer-hole', 'd/flip.mp4', 56),
    clip('speak.other/win', 'd/win-sv-1.mp4', 78, { hasAudio: true }),
    clip('transition.scene/enter', 'd/enter.mp4', 192, { fullScene: true }),
  ],
};
const steps = sequence => ({ sequence });
const ms = frames => frames * 1000 / 24;

test('rutor läggs efter varandra i hela rutor, ms = rutor · 1000 / 24', () => {
  const timeline = buildTimeline(steps([
    { slot: 'idle.ready/' }, { slot: 'transition.shoe/to-shoe' }, { slot: 'deal.player.right/box5', clip: 'd/pos6.mp4' },
    { slot: 'transition.shoe/from-shoe' },
  ]), DEALER);
  assert.equal(timeline.fps, TIMELINE_FPS);
  assert.deepEqual(timeline.warnings, []);
  assert.deepEqual(timeline.items.map(item => [item.startFrame, item.endFrame, item.frames]), [[0, 39, 39], [39, 60, 21], [60, 99, 39], [99, 120, 21]]);
  assert.deepEqual(timeline.items.map(item => [item.startMs, item.endMs]), [[0, 1625], [1625, 2500], [2500, 4125], [4125, 5000]]);
  assert.equal(timeline.durationFrames, 120);
  assert.equal(timeline.durationMs, 5000);
  const [first] = timeline.items;
  for (const key of ['slot', 'path', 'sha256', 'startMs', 'endMs', 'frames', 'sourceFit', 'fullScene']) assert.ok(Object.hasOwn(first, key), key);
  assert.equal(first.sourceFit, null);
  assert.equal(first.fullScene, false);
});

test('clipAt i gränsfallen: halvöppna intervall, sista rutan, före och efter', () => {
  const timeline = buildTimeline(steps([{ slot: 'idle.ready/' }, { slot: 'transition.shoe/to-shoe' }]), DEALER);
  assert.equal(clipAt(timeline, -0.001), null);
  assert.equal(clipAt(timeline, NaN), null);
  assert.equal(clipAt(timeline, Infinity), null);
  assert.equal(clipAt(timeline, timeline.durationMs), null, 'durationMs ligger utanför');
  assert.equal(clipAt(null, 0), null);
  let hit = clipAt(timeline, 0);
  assert.equal(hit.item.index, 0); assert.equal(hit.frame, 0); assert.equal(hit.mediaTimeSec, 0);
  hit = clipAt(timeline, ms(39));
  assert.equal(hit.item.index, 1, 'gränsen hör till nästa klipp'); assert.equal(hit.frame, 0);
  hit = clipAt(timeline, ms(39) - 0.01);
  assert.equal(hit.item.index, 0); assert.equal(hit.frame, 38); assert.equal(hit.mediaTimeSec, 38 / 24);
  hit = clipAt(timeline, timeline.durationMs - 0.01);
  assert.equal(hit.item.index, 1); assert.equal(hit.frame, 20); assert.equal(hit.timelineFrame, 59);
  hit = clipAt(timeline, ms(1));
  assert.equal(hit.frame, 1, 'ruta 1 börjar på exakt 1000/24 ms trots flyttal');
  // Varje ruta: clipAt(frameToMs(k)) och clipAtFrame(k) ger samma klipp och ruta.
  for (let k = 0; k < timeline.durationFrames; k++) {
    const a = clipAt(timeline, frameToMs(k)), b = clipAtFrame(timeline, k);
    assert.equal(a.item, b.item); assert.equal(a.frame, b.frame); assert.equal(a.timelineFrame, k);
    assert.equal(msToFrame(frameToMs(k)), k);
  }
  assert.equal(clipAtFrame(timeline, 60), null);
  assert.equal(clipAtFrame(timeline, -1), null);
  assert.equal(clipAtFrame(timeline, 1.5), null);
});

test('holdMs fylls med vilan: exakt antal rutor, loopad och kapad', () => {
  const timeline = buildTimeline(steps([{ slot: 'idle.ready/', holdMs: 2000 }]), DEALER);
  const [item] = timeline.items;
  assert.equal(item.itemFrames, 48);
  assert.equal(item.frames, 39);
  assert.equal(item.hold, true);
  assert.equal(item.loops, 2);
  assert.equal(timeline.durationMs, 2000);
  assert.equal(clipAt(timeline, ms(38)).frame, 38);
  const second = clipAt(timeline, ms(39));
  assert.equal(second.frame, 0); assert.equal(second.loop, 1); assert.equal(second.itemFrame, 39);
  assert.equal(clipAt(timeline, ms(47)).frame, 8);
  assert.equal(clipAt(timeline, 2000), null);
  // Avrundning till närmaste hela ruta: 1000 ms = 24 rutor, 1010 ms = 24, 1030 ms = 25.
  assert.equal(buildTimeline(steps([{ slot: 'idle.ready/', holdMs: 1010 }]), DEALER).durationFrames, 24);
  assert.equal(buildTimeline(steps([{ slot: 'idle.ready/', holdMs: 1030 }]), DEALER).durationFrames, 25);
  assert.equal(buildTimeline(steps([{ slot: 'idle.ready/', holdMs: 10 }]), DEALER).durationFrames, 1);
});

test('holdMs på ett annat fack: klippet och sedan vilan', () => {
  const timeline = buildTimeline(steps([{ slot: 'speak.other/win', holdMs: 1000 }]), DEALER);
  assert.deepEqual(timeline.items.map(item => [item.slot, item.itemFrames, item.hold]), [['speak.other/win', 78, false], ['idle.ready/', 24, true]]);
  assert.equal(timeline.durationFrames, 102);
  const without = buildTimeline(steps([{ slot: 'speak.other/win', holdMs: 1000 }]), { clips: DEALER.clips.filter(c => c.slot !== 'idle.ready/') });
  assert.equal(without.durationFrames, 78);
  assert.ok(without.warnings.some(w => w.code === 'hold-without-idle'));
});

test('loops upprepar klippet; en loop som bryter poskedjan varnar', () => {
  const timeline = buildTimeline(steps([{ slot: 'idle.ready/', loops: 3 }]), DEALER);
  assert.equal(timeline.durationFrames, 117);
  assert.equal(clipAt(timeline, ms(80)).frame, 2);
  assert.equal(clipAt(timeline, ms(80)).loop, 2);
  const broken = buildTimeline(steps([{ slot: 'transition.shoe/to-shoe', loops: 2 }]), DEALER);
  assert.ok(broken.warnings.some(w => w.code === 'pose-loop'));
  assert.ok(buildTimeline(steps([{ slot: 'idle.ready/', loops: 0 }]), DEALER).warnings.some(w => w.code === 'loops-invalid'));
});

test('fack utan klipp hoppas över med varning; okänt fack varnar', () => {
  const timeline = buildTimeline(steps([{ slot: 'idle.ready/' }, { slot: 'speak.goodluck/goodluck' }, { slot: 'idle.ready/' }]), DEALER);
  assert.equal(timeline.items.length, 2);
  assert.equal(timeline.durationFrames, 78);
  assert.deepEqual(timeline.warnings.map(w => [w.code, w.index, w.slot]), [['slot-empty', 1, 'speak.goodluck/goodluck']]);
  assert.equal(typeof timeline.warnings[0].message, 'string');
  const unknown = buildTimeline(steps([{ slot: 'deal.player.right/box4' }]), DEALER);
  assert.deepEqual(unknown.warnings.map(w => w.code), ['slot-unknown', 'slot-empty']);
  assert.deepEqual(buildTimeline(steps([{}]), DEALER).warnings.map(w => w.code), ['slot-missing']);
});

test('poskedjan: varning när den bryts, ingen när den håller', () => {
  const ok = buildTimeline(steps([
    { slot: 'idle.ready/' }, { slot: 'transition.shoe/to-shoe' }, { slot: 'deal.player.right/box5', clip: 'd/pos6.mp4' },
    { slot: 'transition.shoe/from-shoe' }, { slot: 'deal.dealer/dealer-hole', clip: 'd/hole-i.mp4' }, { slot: 'reveal.dealer/dealer-hole' },
    { slot: 'speak.other/win' }, { slot: 'idle.ready/' },
  ]), DEALER);
  assert.deepEqual(ok.warnings, []);
  const broken = buildTimeline(steps([{ slot: 'idle.ready/' }, { slot: 'deal.player.right/box5', clip: 'd/pos6.mp4' }]), DEALER);
  assert.deepEqual(broken.warnings.map(w => [w.code, w.index]), [['pose-chain', 1]]);
  assert.match(broken.warnings[0].message, /VILA.*REDO/);
  const hole = buildTimeline(steps([{ slot: 'transition.shoe/to-shoe' }, { slot: 'deal.dealer/dealer-hole', clip: 'd/hole.mp4' }, { slot: 'transition.shoe/from-shoe' }]), DEALER);
  assert.deepEqual(hole.warnings.map(w => w.code), ['pose-chain'], 'dolt kort slutar i VILA, från skon börjar i REDO');
});

test('utan clip väljs ett klipp som håller poskedjan; clip som index eller sökväg', () => {
  const auto = buildTimeline(steps([{ slot: 'idle.ready/' }, { slot: 'deal.player.right/box5' }, { slot: 'idle.ready/' }]), DEALER);
  assert.equal(auto.items[1].path, 'd/pos6-iv.mp4', 'från VILA till VILA');
  assert.deepEqual(auto.warnings, []);
  const intoShoe = buildTimeline(steps([{ slot: 'idle.ready/' }, { slot: 'deal.player.right/box5' }, { slot: 'transition.shoe/from-shoe' }]), DEALER);
  assert.equal(intoShoe.items[1].path, 'd/pos6-i.mp4');
  const fromShoe = buildTimeline(steps([{ slot: 'transition.shoe/to-shoe' }, { slot: 'deal.player.right/box5' }, { slot: 'idle.ready/' }]), DEALER);
  assert.equal(fromShoe.items[1].path, 'd/pos6-v.mp4');
  const byIndex = buildTimeline(steps([{ slot: 'deal.player.right/box5', clip: 1 }]), DEALER);
  assert.equal(byIndex.items[0].path, 'd/pos6-i.mp4');
  assert.equal(byIndex.items[0].clipIndex, 4);
  const missing = buildTimeline(steps([{ slot: 'deal.player.right/box5', clip: 9 }]), DEALER);
  assert.equal(missing.items.length, 1);
  assert.deepEqual(missing.warnings.map(w => w.code), ['clip-missing']);
  const otherSlot = buildTimeline(steps([{ slot: 'deal.player.right/box5', clip: 'd/idle.mp4' }]), DEALER);
  assert.deepEqual(otherSlot.warnings.map(w => w.code), ['clip-missing']);
});

test('helscen: fullScene, ingen poskedja och ingen blandning; övriga byten har 3 rutors blandning som metadata', () => {
  const timeline = buildTimeline(steps([{ slot: 'transition.scene/enter' }, { slot: 'transition.shoe/to-shoe' }, { slot: 'transition.shoe/from-shoe' }]), DEALER);
  assert.deepEqual(timeline.warnings, [], 'helscen bryter ingen poskedja');
  const [enter, toShoe, fromShoe] = timeline.items;
  assert.equal(enter.fullScene, true); assert.equal(enter.poses, null); assert.equal(enter.blendIn, null);
  assert.equal(toShoe.fullScene, false); assert.equal(toShoe.blendIn, null, 'efter helscen klipps det hårt');
  assert.deepEqual(fromShoe.blendIn, { frames: TRANSITION_BLEND_FRAMES, fromIndex: 1, mode: 'crossfade' });
  assert.equal(timeline.blendFrames, 3);
  assert.equal(fromShoe.startFrame, 192 + 21, 'blandningen flyttar inga rutor');
});

test('rutor ur framesFor, fps-omräkning, ogiltig klippassning och saknad dealer', () => {
  const dealer = { clips: [{ slot: 'idle.ready/', path: 'x/idle.mp4', sha256: sha(1) }] };
  assert.equal(buildTimeline(steps([{ slot: 'idle.ready/' }]), dealer, { framesFor: () => 30 }).durationFrames, 30);
  const unknown = buildTimeline(steps([{ slot: 'idle.ready/' }]), dealer);
  assert.equal(unknown.items.length, 0);
  assert.deepEqual(unknown.warnings.map(w => w.code), ['frames-unknown']);
  const thirty = buildTimeline(steps([{ slot: 'idle.ready/' }]), { clips: [{ ...dealer.clips[0], frames: 60, fps: 30 }] });
  assert.equal(thirty.durationFrames, 48);
  assert.deepEqual(thirty.warnings.map(w => w.code), ['clip-fps']);
  const badFit = buildTimeline(steps([{ slot: 'idle.ready/' }]), { clips: [{ ...dealer.clips[0], frames: 10, sourceFit: { nope: 1 } }] });
  assert.equal(badFit.items[0].sourceFit, null);
  assert.deepEqual(badFit.warnings.map(w => w.code), ['source-fit-invalid']);
  const fit = { schemaVersion: 1, plane: { width: 1080, height: 1920, fps: 24 }, lead: 0, cuts: [], fits: [[1, 0, 0]] };
  assert.deepEqual(buildTimeline(steps([{ slot: 'idle.ready/' }]), { clips: [{ ...dealer.clips[0], frames: 10, sourceFit: fit }] }).items[0].sourceFit, fit);
  const none = buildTimeline(steps([{ slot: 'idle.ready/' }]), null);
  assert.equal(none.durationMs, 0); assert.deepEqual(none.items, []); assert.deepEqual(none.warnings.map(w => w.code), ['no-dealer']);
  assert.equal(clipAt(none, 0), null);
  assert.deepEqual(buildTimeline({ export: { fps: 30 } }, DEALER).warnings.map(w => w.code), ['export-fps']);
  assert.equal(buildTimeline({}, DEALER).items[0].slot, 'idle.ready/', 'utan sekvens spelas vilan en gång');
});
