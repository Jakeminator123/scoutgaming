// Spela sekvensen (scene/playback.mjs): klocka → steg och mediatid, klippbyten, förladdning och
// glidningens rättning. Exakt spolning bara när klockan står still; under Spela aldrig en per ruta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline } from '../lib/clipmap/timeline.mjs';
import {
  dealerClockMode, playbackAt, preloadItem, stepChange, syncCorrection,
  JUMP_MS, MAX_RATE_DELTA, SEEK_COOLDOWN_MS, SEEK_DRIFT_SECONDS, SYNC_CHECK_MS,
} from '../scene/playback.mjs';

const sha = n => String(n).padStart(64, '0');
const clip = (slot, path, frames, extra = {}) => ({ slot, path, sha256: sha(path.length), frames, sourceFit: null, ...extra });
const DEALER = {
  plane: { width: 1080, height: 1920, fps: 24 },
  clips: [
    clip('idle.ready/', 'd/idle.mp4', 39),
    clip('transition.shoe/to-shoe', 'd/vila_till_redo.mp4', 21),
    clip('transition.shoe/from-shoe', 'd/redo_till_vila.mp4', 21),
  ],
};
// Vilan två varv (0–78), till skon (78–99, övertoning från steg 0), från skon (99–120, från steg 1).
const TIMELINE = buildTimeline({ sequence: [{ slot: 'idle.ready/', loops: 2 }, { slot: 'transition.shoe/to-shoe' }, { slot: 'transition.shoe/from-shoe' }] }, DEALER);
const ms = frames => frames * 1000 / 24;
const FRAME = 1 / 24;

test('dealerns klocka: exakt spolning bara när klockan står still (paus, spelhuvud, stegning, export)', () => {
  assert.equal(dealerClockMode('live', false), 'live');
  assert.equal(dealerClockMode('live', true), 'live');
  assert.equal(dealerClockMode('fixed', true), 'play');
  assert.equal(dealerClockMode('fixed', false), 'exact');
});

test('klocka → steg, ruta och kontinuerlig mediatid, med vilans varv', () => {
  assert.deepEqual(TIMELINE.items.map(item => [item.startFrame, item.endFrame, item.frames, item.blendIn?.fromIndex ?? null]), [[0, 78, 39, null], [78, 99, 21, 0], [99, 120, 21, 1]]);
  const start = playbackAt(TIMELINE, 0);
  assert.equal(start.index, 0); assert.equal(start.frame, 0); assert.equal(start.mediaSec, 0); assert.equal(start.looping, true);
  assert.equal(start.clipSec, 39 / 24);
  // Andra varvet av vilan: mediatiden börjar om vid klippets sömm.
  const second = playbackAt(TIMELINE, ms(39) + 10);
  assert.equal(second.index, 0); assert.equal(second.frame, 0);
  assert.ok(Math.abs(second.mediaSec - .01) < 1e-9, String(second.mediaSec));
  const shoe = playbackAt(TIMELINE, ms(80.5));
  assert.equal(shoe.index, 1); assert.equal(shoe.itemFrame, 2); assert.equal(shoe.frame, 2); assert.equal(shoe.looping, false);
  assert.ok(Math.abs(shoe.mediaSec - 2.5 / 24) < 1e-9);
  assert.equal(playbackAt(TIMELINE, TIMELINE.durationMs), null);
  assert.equal(playbackAt(TIMELINE, -1), null);
  // Mediatiden ligger alltid i rutan som clipAt säger (samma rutnät som exporten).
  for (let n = 0; n < TIMELINE.durationFrames; n++) for (const into of [0, .3, .97]) {
    const hit = playbackAt(TIMELINE, ms(n + into));
    assert.equal(Math.floor(hit.mediaSec * 24 + 1e-6), hit.frame, `ruta ${n} + ${into}`);
  }
});

test('klippbyte: nytt steg, varv och hopp; övertoning bara när steget följer direkt', () => {
  const at = t => playbackAt(TIMELINE, t);
  assert.deepEqual(stepChange(null, at(500), 500), { switch: true, blend: false });
  assert.deepEqual(stepChange({ index: 0, ms: 500 }, at(520), 520), { switch: false, blend: false });
  // Nästa steg i tid: byte med övertoning över föregående klipps sista ruta.
  assert.deepEqual(stepChange({ index: 0, ms: ms(78) - 5 }, at(ms(78) + 5), ms(78) + 5), { switch: true, blend: true });
  // Upptäckt först efter övertoningens rutor (t.ex. efter en frysning): byte utan övertoning.
  assert.deepEqual(stepChange({ index: 0, ms: ms(70) }, at(ms(82)), ms(82)), { switch: true, blend: false });
  // Hopp över ett steg: blendIn gäller steget före, alltså ingen övertoning.
  assert.deepEqual(stepChange({ index: 0, ms: 100 }, at(ms(100)), ms(100)), { switch: true, blend: false });
  // Sekvensen varvar (Spela börjar om): första steget har ingen övertoning.
  assert.deepEqual(stepChange({ index: 2, ms: TIMELINE.durationMs - 5 }, at(5), 5), { switch: true, blend: false });
  // Spelhuvudet flyttat bakåt inom samma steg: klippet startas om på rätt ställe.
  assert.deepEqual(stepChange({ index: 0, ms: 1500 }, at(200), 200), { switch: true, blend: false });
  assert.deepEqual(stepChange({ index: 0, ms: 0 }, null, 0), { switch: false, blend: false });
  // Spelhuvudet flyttat framåt inom samma steg: klockan gick mer än JUMP_MS längre än verklig tid.
  assert.deepEqual(stepChange({ index: 0, ms: 200 }, at(1500), 1500, 16), { switch: true, blend: false });
  assert.deepEqual(stepChange({ index: 0, ms: 200 }, at(200 + 16 + JUMP_MS), 200 + 16 + JUMP_MS, 16), { switch: false, blend: false });
  // En sen animationsruta (fliken i bakgrunden) är inget hopp: klockan gick lika långt som tiden.
  assert.deepEqual(stepChange({ index: 0, ms: 200 }, at(1500), 1500, 1300), { switch: false, blend: false });
  // Hopp in i nästa steg: ingen övertoning, klippet startas på rätt ruta.
  assert.deepEqual(stepChange({ index: 0, ms: 100 }, at(ms(78) + 5), ms(78) + 5, 16), { switch: true, blend: false });
  assert.deepEqual(stepChange({ index: 0, ms: ms(78) - 5 }, at(ms(78) + 5), ms(78) + 5, 16), { switch: true, blend: true });
  // Ett enda steg: varvet syns bara som att klockan gick bakåt.
  const single = buildTimeline({ sequence: [{ slot: 'transition.shoe/to-shoe' }] }, DEALER);
  assert.deepEqual(stepChange({ index: 0, ms: single.durationMs - 3 }, playbackAt(single, 4), 4), { switch: true, blend: false });
});

test('förladdning: steget efter det som spelas, efter sista kommer första', () => {
  assert.equal(preloadItem(TIMELINE, 0).path, 'd/vila_till_redo.mp4');
  assert.equal(preloadItem(TIMELINE, 1).path, 'd/redo_till_vila.mp4');
  assert.equal(preloadItem(TIMELINE, 2).path, 'd/idle.mp4');
  assert.equal(preloadItem({ items: [] }, 0), null);
  assert.equal(preloadItem(TIMELINE, -1), null);
  assert.equal(preloadItem(TIMELINE, 1.5), null);
});

test('glidning: inom en ruta ingen rättning, över en ruta hastigheten, stor glidning en enstaka spolning', () => {
  const base = { expectedSec: 1, clipSec: 39 / 24, fps: 24 };
  assert.deepEqual(syncCorrection({ ...base, actualSec: 1 + .9 * FRAME }), { drift: .9 * FRAME + 1 - 1, rate: 1, seekTo: null });
  assert.equal(syncCorrection({ ...base, actualSec: 1 - .9 * FRAME }).rate, 1);
  // Videon före klockan: långsammare; efter: snabbare. Högst ± MAX_RATE_DELTA.
  assert.equal(syncCorrection({ ...base, actualSec: 1.1 }).rate, .9);
  assert.equal(syncCorrection({ ...base, actualSec: .9 }).rate, 1.1);
  assert.equal(syncCorrection({ ...base, actualSec: 1.2 }).rate, 1 - MAX_RATE_DELTA);
  assert.equal(syncCorrection({ ...base, actualSec: 1.2 }).seekTo, null);
  // Över SEEK_DRIFT_SECONDS: en spolning till klockans tid, men högst en per SEEK_COOLDOWN_MS.
  const far = syncCorrection({ ...base, actualSec: 1 + SEEK_DRIFT_SECONDS + .1 });
  assert.equal(far.seekTo, 1); assert.equal(far.rate, 1);
  const soon = syncCorrection({ ...base, actualSec: 1.5, sinceSeekMs: SEEK_COOLDOWN_MS - 1 });
  assert.equal(soon.seekTo, null); assert.equal(soon.rate, 1 - MAX_RATE_DELTA);
  assert.equal(syncCorrection({ ...base, actualSec: .4, sinceSeekMs: 10 }).rate, 1 + MAX_RATE_DELTA);
  // En pågående rättning fortsätter under en ruta och släpper under en kvarts ruta.
  assert.equal(syncCorrection({ ...base, actualSec: 1.02, rate: .97 }).rate, .98);
  assert.equal(syncCorrection({ ...base, actualSec: 1.005, rate: .97 }).rate, 1);
  // Loopande steg: glidningen räknas runt sömmen (videon strax före slutet, klockan strax efter början).
  const seam = syncCorrection({ expectedSec: .01, actualSec: 39 / 24 - .01, clipSec: 39 / 24, looping: true, fps: 24 });
  assert.ok(Math.abs(seam.drift + .02) < 1e-9, String(seam.drift)); assert.equal(seam.rate, 1); assert.equal(seam.seekTo, null);
  // Utan loop är samma läge en stor glidning; spolningen hamnar inom klippet.
  assert.equal(syncCorrection({ expectedSec: 5, actualSec: 0, clipSec: 39 / 24, fps: 24 }).seekTo, 39 / 24 - .5 / 24);
});

/**
 * Samma styrning som DealerLayer under Spela, mot en modellerad video: en animationsruta i taget läser
 * klockan, byter steg (förladdat element börjar på klockans tid) och rättar glidningen var
 * SYNC_CHECK_MS. `skew` är videons fel i takt, `stall` [från, till] ms då videon står still.
 */
function simulate(timeline, { passes = 3, skew = 0, stall = null, tickMs = 1000 / 60 } = {}) {
  const fps = timeline.fps, end = timeline.durationMs * passes;
  const video = { t: 0, rate: 1, ended: false };
  let previous = null, lastCheck = -Infinity, lastSeek = -Infinity, switches = 0, seeks = 0, worst = 0, worstLate = 0;
  for (let wall = 0; wall < end; wall += tickMs) {
    const clock = wall % timeline.durationMs, target = playbackAt(timeline, clock);
    if (!target) continue; // flyttalskanten precis före slutet räknas som utanför, som i DealerLayer
    const change = stepChange(previous, target, clock, tickMs);
    previous = { index: target.index, ms: clock };
    if (change.switch) { switches += 1; Object.assign(video, { t: target.mediaSec, rate: 1, ended: false, clipSec: target.clipSec, looping: target.looping }); continue; }
    const stalled = stall && wall >= stall[0] && wall < stall[1];
    if (!stalled && !video.ended) {
      video.t += tickMs / 1000 * video.rate * (1 + skew);
      if (video.t >= video.clipSec) { if (video.looping) video.t %= video.clipSec; else { video.t = video.clipSec; video.ended = true; } }
    }
    let drift = video.t - target.mediaSec;
    if (target.looping) drift = ((drift + target.clipSec / 2) % target.clipSec + target.clipSec) % target.clipSec - target.clipSec / 2;
    if (!video.ended) { worst = Math.max(worst, Math.abs(drift)); if (wall > 1000 && !(stall && wall < stall[1] + 3000)) worstLate = Math.max(worstLate, Math.abs(drift)); }
    // En video som väntar på data (readyState < 3) jämförs inte; den rättas när den spelar igen.
    if (video.ended || stalled || wall - lastCheck < SYNC_CHECK_MS) continue;
    lastCheck = wall;
    const fix = syncCorrection({ expectedSec: target.mediaSec, actualSec: video.t, clipSec: target.clipSec, looping: target.looping, fps, rate: video.rate, sinceSeekMs: wall - lastSeek });
    if (fix.seekTo !== null) { seeks += 1; lastSeek = wall; video.t = fix.seekTo; video.rate = 1; } else video.rate = fix.rate;
  }
  return { switches, seeks, worst, worstLate };
}

test('Spela: ett klippbyte per steg och ingen spolning per ruta; glidningen hålls inom en ruta', () => {
  const steps = TIMELINE.items.length;
  const exact = simulate(TIMELINE);
  assert.equal(exact.switches, 3 * steps);
  assert.equal(exact.seeks, 0);
  assert.ok(exact.worst <= FRAME, String(exact.worst));
  // Videon går 3 % fel i takt: hastigheten rättar, ingen spolning, glidningen stannar runt en ruta.
  for (const skew of [.03, -.03]) {
    const run = simulate(TIMELINE, { skew });
    assert.equal(run.seeks, 0, `skew ${skew}`);
    assert.ok(run.worstLate <= 1.5 * FRAME, `skew ${skew}: ${run.worstLate}`);
  }
});

test('Spela: en frysning rättas med en enstaka spolning, inte en per ruta', () => {
  // Ett långt steg (vilan i 12 s), så att frysningen ligger inom samma klipp.
  const long = buildTimeline({ sequence: [{ slot: 'idle.ready/', holdMs: 12000 }] }, DEALER);
  const run = simulate(long, { passes: 1, stall: [3000, 3800] });
  assert.equal(run.seeks, 1);
  assert.ok(run.worstLate <= 1.5 * FRAME, String(run.worstLate));
  // Kort frysning (under SEEK_DRIFT_SECONDS): bara hastigheten.
  assert.equal(simulate(long, { passes: 1, stall: [3000, 3150] }).seeks, 0);
});
