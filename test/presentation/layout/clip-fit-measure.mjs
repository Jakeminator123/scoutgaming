import test from 'node:test';
import assert from 'node:assert/strict';
import { measureFrame, detectCuts, segmentsOf, leadOf, scaleBetween, transformFor, composeFits, invertFit, dealerFitFrame, clipFitFromSegments, fitMagnitude, IDENTITY_FIT, SOURCE_W, SOURCE_H } from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { clipFitEligible, clipFitDeviation, describeClipFit, clipsNeedingFit, CLIP_FIT_DEVIATION } from '../../../packages/presentation/contracts/clip-fit-status.mjs';
import { validateDealerSourceFit } from '../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { syntheticDealer, emptyGreen } from '../../fixtures/synthetic-dealer.mjs';

const plane = { width: SOURCE_W, height: SOURCE_H, fps: 24 };
const kevinBaseFit = { schemaVersion: 1, plane, lead: 0, cuts: [], fits: [[0.9696, 15.2, 9.5]] };
const action = { label: 'pos1', dealerId: 'kevin-v3', eventId: 'deal.player.left', kind: 'action', role: 'standard', situation: 'box0', notes: '', playback: 'once', startPose: 'REDO', endPose: 'REDO' };

test('body measures in a frame: rail, crown, head, neck and where the torso ends', () => {
  const m = measureFrame(syntheticDealer());
  assert.ok(m.ok); assert.ok(Math.abs(m.rail - 820) <= 2, `rail ${m.rail}`); assert.ok(Math.abs(m.crown - 120) <= 3, `crown ${m.crown}`);
  assert.ok(Math.abs(m.headWidth - 200) <= 8, `head ${m.headWidth}`); assert.ok(Math.abs(m.neckX - 540) <= 3); assert.ok(Math.abs(m.cut - 817) <= 3, `torso ends ${m.cut}`);
  assert.equal(measureFrame(emptyGreen()).ok, false, 'an empty green screen has no dealer to measure');
});

test('a smaller, shifted dealer gives the scale and anchors back to the reference; compose and invert round-trip', () => {
  const ref = measureFrame(syntheticDealer()), small = measureFrame(syntheticDealer({ s: 0.8, rail: 740, shiftX: -30 }));
  const { scale } = scaleBetween(ref, small);
  assert.ok(Math.abs(scale - 1.25) < 0.04, `scale ${scale}`);
  const fit = transformFor(ref, small, scale);
  assert.ok(Math.abs(fit.s * small.rail + fit.ty - ref.rail) < 0.5, 'the rail lands on the reference rail');
  assert.ok(Math.abs(fit.s * small.neckX + fit.tx - ref.neckX) < 0.5, 'the neck on the reference neck');
  assert.ok(fitMagnitude(fit, ref) > 60);
  const back = composeFits(invertFit(fit), fit);
  assert.ok(Math.abs(back.s - 1) < 1e-9 && Math.abs(back.tx) < 1e-6 && Math.abs(back.ty) < 1e-6);
  const frame = { s: 0.9696, tx: 15.2, ty: 9.5 }, composed = composeFits(frame, { s: 1.25, tx: -128, ty: -103 });
  assert.deepEqual([composed.s, composed.tx, composed.ty].map(v => Math.round(v * 1000) / 1000), [1.212, -108.909, -90.369]);
});

test('hard cuts: a keyframe lead (pos1-i) and two cuts (pos3-i); ordinary motion is no cut', () => {
  const pos1i = [0, 12.6, 0.9, 1.4, 0.9, 1.0, 1.0, 1.6, 1.5, 1.7, 1.7, 2.1, 1.9, 1.9];
  assert.deepEqual(detectCuts(pos1i), [1]); assert.equal(leadOf(segmentsOf(60, [1]), 'VILA'), 1);
  const pos3i = [0, 1.4, 0.7, 0.8, 7.0, 1.6, 1.5, 1.7, 1.9, 2.4, 2.5, 2.5, 2.5, 2.9, 2.6, 2.5, 2.0, 12.3, 1.9, 1.3, 0.9, 1.6, 1.4];
  const cuts = detectCuts(pos3i); assert.deepEqual(cuts, [4, 17]);
  assert.deepEqual(segmentsOf(60, cuts), [[0, 3], [4, 16], [17, 59]]); assert.equal(leadOf(segmentsOf(60, cuts), 'VILA'), 4);
  assert.equal(leadOf(segmentsOf(60, [10]), 'VILA'), 0, 'a long first segment is not a keyframe');
  assert.equal(leadOf(segmentsOf(39, [1]), 'REDO'), 0, 'only clips that start in VILA');
  assert.deepEqual(detectCuts([0, 1, 1.2, 0.9, 1.1, 1.3, 1.0]), [], 'ordinary motion is no cut');
});

test('the dealer frame is the base loop\'s own saved fit; a base loop without one defines the frame', () => {
  assert.deepEqual(dealerFitFrame(null), IDENTITY_FIT);
  assert.deepEqual(dealerFitFrame(kevinBaseFit), { s: 0.9696, tx: 15.2, ty: 9.5 });
  assert.deepEqual(dealerFitFrame({ ...kevinBaseFit, lead: 1, cuts: [1], fits: [[0.9, 1, 1], [0.9696, 15.2, 9.5]] }), { s: 0.9696, tx: 15.2, ty: 9.5 }, 'the first presented segment');
});

test('segments become one saved fit in the dealer frame: unmeasured REDO segments inherit, never from a skipped keyframe; impossible scales are dropped with a warning', () => {
  const frame = { s: 0.9696, tx: 15.2, ty: 9.5 };
  const built = clipFitFromSegments({ plane, frames: 60, lead: 1, cuts: [1, 40], frame,
    segments: [{ from: 0, to: 0, fit: { s: 1.03, tx: -12, ty: 9 }, source: 'VILA ruta 0' }, { from: 1, to: 39, fit: null, source: 'REDO' }, { from: 40, to: 59, fit: { s: 1.02, tx: -7, ty: 1 }, source: 'VILA ruta 59' }] });
  assert.deepEqual(validateDealerSourceFit(built.sourceFit), built.sourceFit);
  assert.deepEqual(built.sourceFit.cuts, [1, 40]); assert.equal(built.sourceFit.lead, 1);
  assert.deepEqual(built.sourceFit.fits[1], built.sourceFit.fits[2], 'the REDO segment inherits the measured VILA end, not the skipped keyframe');
  assert.ok(built.segments[1].inherited); assert.match(built.segments[1].source, /ärvs från ruta 40–59/);
  assert.deepEqual(built.sourceFit.fits[0], [Math.round(0.9696 * 1.03 * 1e4) / 1e4, Math.round((0.9696 * -12 + 15.2) * 10) / 10, Math.round((0.9696 * 9 + 9.5) * 10) / 10]);
  assert.match(built.warnings[0], /REDO efter en klippning/);
  const borrowed = clipFitFromSegments({ plane, frames: 39, frame, segments: [{ from: 0, to: 38, fit: { s: 0.99, tx: 5.7, ty: 8 }, source: 'REDO: ärvs från pos1-v ruta 59', inherited: true }] });
  assert.deepEqual(borrowed.warnings, []); assert.deepEqual(borrowed.sourceFit.fits, [[Math.round(0.9696 * 0.99 * 1e4) / 1e4, Math.round((0.9696 * 5.7 + 15.2) * 10) / 10, Math.round((0.9696 * 8 + 9.5) * 10) / 10]]);
  const wild = clipFitFromSegments({ plane, frames: 39, segments: [{ from: 0, to: 38, fit: { s: 1.9, tx: 0, ty: 0 } }] });
  assert.deepEqual(wild.sourceFit.fits, [[1, 0, 0]]); assert.match(wild.warnings[0], /skala 1.900 utanför 0.7–1.45/);
  const unmeasured = clipFitFromSegments({ plane, frames: 39, segments: [{ from: 0, to: 38, fit: null }] });
  assert.deepEqual(unmeasured.sourceFit.fits, [[1, 0, 0]]); assert.match(unmeasured.warnings[0], /kunde inte mätas/);
  const base = clipFitFromSegments({ plane, frames: 172, frame, asBase: true, segments: [{ from: 0, to: 171, fit: null }] });
  assert.deepEqual(base.sourceFit.fits, [[0.9696, 15.2, 9.5]], 'a clip drawn like the base loop carries the frame itself'); assert.deepEqual(base.warnings, []);
  assert.throws(() => clipFitFromSegments({ plane, frames: 10, cuts: [12], segments: [{ from: 0, to: 11, fit: null }, { from: 12, to: 20, fit: null }] }), /clip_fit_frames_mismatch/);
});

test('status: only blackjack rest, action and silent gesture clips are fitted; missing, stale, deviating and ok read in plain words', () => {
  assert.equal(clipFitEligible(action), true);
  assert.equal(clipFitEligible({ ...action, kind: 'idle', eventId: 'idle.ready' }), true);
  assert.equal(clipFitEligible({ ...action, kind: 'speech', eventId: 'speak.other', silentGesture: true }), true);
  for (const bad of [{ ...action, kind: 'speech', eventId: 'speak.other' }, { ...action, eventId: 'transition.scene', situation: 'enter' }, { ...action, game: 'roulette' }, { ...action, eventId: 'roulette.idle' }, { ...action, mediaType: 'audio' }, { ...action, archived: true }, null])
    assert.equal(clipFitEligible(bad), false, JSON.stringify(bad));
  const timing = { video: { fps: 24, frameCount: 60 } };
  assert.equal(describeClipFit({ classification: { ...action, eventId: 'transition.scene', situation: 'enter' } }).state, 'not-applicable');
  const missing = describeClipFit({ classification: action, mediaTiming: timing });
  assert.equal(missing.state, 'missing'); assert.match(missing.warning, /inte mätt/); assert.match(missing.advice, /Mät/);
  const stale = describeClipFit({ classification: { ...action, sourceFit: { ...kevinBaseFit, lead: 0, cuts: [70], fits: [[1, 0, 0], [1, 0, 0]] } }, mediaTiming: timing });
  assert.equal(stale.state, 'stale'); assert.match(stale.warning, /annat rutnät/); assert.match(stale.warning, /60 rutor/);
  // Kevin's pos7-i as saved: two presented segments, the first 13 frames in the conditioning keyframe's frame, 4 % smaller.
  const pos7i = { ...kevinBaseFit, lead: 0, cuts: [13], fits: [[0.9594, 22.6, 16.3], [1.0191, -7.4, -1.6]] };
  const deviating = describeClipFit({ classification: { ...action, sourceFit: pos7i }, mediaTiming: timing });
  assert.equal(deviating.state, 'deviating'); assert.equal(deviating.verified, true);
  assert.match(deviating.summary, /^Avviker från dealerns ram: skala −4\.1 %/); assert.match(deviating.warning, /1 klippning/); assert.match(deviating.advice, /Provspel/);
  const deviation = clipFitDeviation(pos7i);
  assert.deepEqual(deviation.segments.map(row => [row.from, row.to, row.presented]), [[0, 12, true], [13, null, true]]);
  assert.equal(deviation.segments[1].shiftPx, 17, 'segment 1 sits 17 px from the frame: within the threshold');
  // A skipped keyframe lead is never presented, so it is no deviation; Kevin's pos1-i reads ok.
  const pos1i = { ...kevinBaseFit, lead: 1, cuts: [1], fits: [[0.9681, 17, 14], [0.9893, 5.7, 8]] };
  const ok = describeClipFit({ classification: { ...action, sourceFit: pos1i }, mediaTiming: timing });
  assert.equal(ok.state, 'ok'); assert.match(ok.summary, /uppmätt · 1 klippning, 1 startruta hoppas över$/); assert.equal(ok.warning, undefined);
  const unverified = describeClipFit({ classification: { ...action, sourceFit: { ...kevinBaseFit, fits: [[1, 0, 0]] } } });
  assert.equal(unverified.state, 'ok'); assert.equal(unverified.verified, false); assert.match(unverified.summary, /speltid ej mätt/);
  // The base loop's own fit is the frame; it is read as the frame, not as a 3 % deviation.
  const base = describeClipFit({ classification: { ...action, kind: 'idle', eventId: 'idle.ready', sourceFit: kevinBaseFit }, mediaTiming: timing }, { isBase: true });
  assert.equal(base.state, 'ok'); assert.match(base.summary, /^Basloop · ramen/);
  assert.equal(describeClipFit({ classification: { ...action, sourceFit: kevinBaseFit }, mediaTiming: timing }).state, 'deviating', 'another clip in the base loop\'s frame is 3 % off the deal frame');
  // Just inside the thresholds is ok; just outside is a deviation.
  const near = { ...kevinBaseFit, fits: [[1 + CLIP_FIT_DEVIATION.scale + 0.001, 0, 0]] };
  assert.equal(describeClipFit({ classification: { ...action, sourceFit: near } }).state, 'deviating');
  const tiny = { ...kevinBaseFit, fits: [[1, 10, 10]] };
  assert.equal(describeClipFit({ classification: { ...action, sourceFit: tiny } }).state, 'ok', '14 px is below the 20 px threshold');
  const videos = [{ id: 'a', classification: action }, { id: 'b', classification: { ...action, sourceFit: kevinBaseFit } }, { id: 'c', classification: { ...action, dealerId: 'other' } }, { id: 'd', classification: { ...action, archived: true } }, { id: 'e', classification: action, deletion: { state: 'pending' } }];
  assert.deepEqual(clipsNeedingFit(videos, 'kevin-v3').map(row => row.id), ['a']);
});
