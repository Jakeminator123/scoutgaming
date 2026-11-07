import test from 'node:test';
import assert from 'node:assert/strict';
import { measureFrame, detectCuts, segmentsOf, leadOf, scaleBetween, transformFor, composeFits, invertFit, dealerFitFrame, clipFitFromSegments, fitMagnitude, IDENTITY_FIT, SOURCE_W, SOURCE_H,
  stillWindow, medianFit, fitShift, withinFitNoise, fitFromMeasures, roundFit, fitFromTriple, fitTriple, FIT_DEAD_ZONE, FIT_MEASURE_WINDOW, FIT_STILL_DIFF } from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { clipFitEligible, clipFitDeviation, describeClipFit, clipsNeedingFit, CLIP_FIT_DEVIATION } from '../../../packages/presentation/contracts/clip-fit-status.mjs';
import { validateDealerSourceFit } from '../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { syntheticDealer, emptyGreen } from '../../fixtures/synthetic-dealer.mjs';
import { VERA, KEVIN, MANNEN, bodyMeasures } from '../../fixtures/clip-fit-noise.mjs';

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
  assert.match(deviating.summary, /^Avviker från dealerns ram: skala −4\.1 %/); assert.match(deviating.warning, /1 klippning/); assert.match(deviating.advice, /skarven i spelet/);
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

// Measurement noise: a point is the median over the still frames next to it, and a fit inside the dead zone is identity.
const asFit = triple => fitFromTriple(triple);
const veraRef = bodyMeasures(VERA.reference), kevinRef = { ...bodyMeasures(KEVIN.reference), cut: KEVIN.referenceCut }, mannenRef = bodyMeasures(MANNEN.reference);

test('the noise thresholds are named: 2.5 % scale, 6 px at the neck, five still frames per point', () => {
  assert.deepEqual(FIT_DEAD_ZONE, { scale: 0.025, shiftPx: 6 }); assert.equal(Object.isFrozen(FIT_DEAD_ZONE), true);
  assert.equal(FIT_MEASURE_WINDOW, 5); assert.equal(FIT_STILL_DIFF, 1.5);
  assert.ok(FIT_DEAD_ZONE.scale <= CLIP_FIT_DEVIATION.scale, 'nothing the status calls a deviation is ever dropped as noise');
  assert.equal(CLIP_FIT_DEVIATION.scale, 0.025, 'the warning and the dead zone mean the same scale');
  assert.ok(FIT_DEAD_ZONE.shiftPx <= CLIP_FIT_DEVIATION.shiftPx);
});

test('scale dead zone at 2.5 %: a head turn with median 1.021 is identity, a real 1.03 is scaled', () => {
  // A synthetic series of five still frames: the head measures alone read larger (a head turn changes head width and
  // height in whole pixels), the neck and the rail stay put. Fits are scaled about the neck, so the shift is the rail's lever.
  const ref = { ok: true, rail: null, crown: 140, crownToRail: null, headWidth: 200, headHeight: 228, neckX: 540, neckY: 368, cut: null };
  const series = scales => scales.map(k => ({ ...ref, headWidth: ref.headWidth / k, headHeight: ref.headHeight / k }));
  const turn = fitFromMeasures(ref, series([1.017, 1.021, 1.026, 1.019, 1.023]));
  assert.equal(turn.frames, 5); assert.ok(Math.abs(turn.measured.s - 1.021) < 1e-4, `median ${turn.measured.s}`);
  assert.ok(fitShift(turn.measured, ref) < 0.1, 'scaled about the neck (tx, ty rounded to 0.1 px)');
  assert.equal(turn.settled, true, 'above the old 2 %, inside 2.5 %'); assert.deepEqual(turn.fit, IDENTITY_FIT);
  const real = fitFromMeasures(ref, series([1.028, 1.03, 1.031, 1.03, 1.029]));
  assert.ok(Math.abs(real.measured.s - 1.03) < 1e-4); assert.equal(real.settled, false); assert.deepEqual(real.fit, real.measured);
});

test('still window: the frames of one still pose next to the measured frame, inside its segment', () => {
  const diffs = [0, 0.4, 0.5, 0.3, 2.6, 0.2, 0.3, 0.4, 0.6, 0.5];
  assert.deepEqual(stillWindow(diffs, 0, [0, 9]), [0, 1, 2, 3], 'forwards from a first frame until the picture moves (frame 4)');
  assert.deepEqual(stillWindow(diffs, 9, [4, 9]), [9, 8, 7, 6, 5], 'backwards from a last frame, at most five');
  assert.deepEqual(stillWindow(diffs, 9, [7, 9]), [9, 8, 7], 'never outside the segment');
  assert.deepEqual(stillWindow(diffs, 9, [4, 9], { size: 2 }), [9, 8]);
  assert.deepEqual(stillWindow(diffs, 4, [4, 4]), [4], 'a one-frame segment');
  assert.deepEqual(stillWindow([0, 3, 0.1], 0, [0, 2]), [0], 'motion right after the measured frame');
  assert.deepEqual(stillWindow([], 5, [0, 5]), [5], 'without frame differences only the measured frame');
  assert.deepEqual(stillWindow([0, 0.4, FIT_STILL_DIFF], 0, [0, 2]), [0, 1], 'a difference exactly at the threshold is motion');
  // Vera's posdealer-v ends moving into VILA: only its last three frames are still.
  const { from, diffs: tail } = VERA.posdealerTail, all = Array(from).fill(0).concat(tail);
  assert.deepEqual(stillWindow(all, 46, [0, 46]), [46, 45, 44]);
});

test('median of a point: one deviating frame moves nothing (Vera posdealer-v and a synthetic outlier)', () => {
  const fits = [[1.004, 2, -3], [1.003, 1, -2], [1.09, -40, -60], [1.004, 2, -3], [1.005, 3, -4]].map(asFit);
  assert.deepEqual(roundFit(medianFit(fits)), { s: 1.004, tx: 2, ty: -3 });
  // posdealer-v's last frame alone gave the saved 1.0183 (and moved her head 6.7 px at the neck); its still frames do not.
  const { frames } = VERA.posdealerTail, window = [46, 45, 44].map(index => bodyMeasures(frames[index - 39]));
  const last = fitFromMeasures(veraRef, window.slice(0, 1));
  assert.deepEqual(fitTriple(last.measured), [1.0183, -9.8, -13.6], 'one frame reproduces the receipt');
  assert.equal(last.settled, false); assert.ok(Math.abs(fitShift(last.measured, veraRef) - 6.7) < 0.05);
  const point = fitFromMeasures(veraRef, window);
  assert.deepEqual(fitTriple(point.measured), [1.0091, -4.9, -6.7]); assert.equal(point.frames, 3);
  assert.equal(point.settled, true); assert.deepEqual(point.fit, IDENTITY_FIT);
  // A segment inheriting a fit dropped as noise reports that noise too.
  const noise = { s: 1.004, tx: 2, ty: -3 }, inherited = clipFitFromSegments({ plane, frames: 60, cuts: [30],
    segments: [{ from: 0, to: 29, fit: IDENTITY_FIT, noise, source: 'VILA ruta 0' }, { from: 30, to: 59, fit: null, source: 'REDO' }] });
  assert.deepEqual(inherited.sourceFit.fits, [[1, 0, 0], [1, 0, 0]]); assert.deepEqual(inherited.segments.map(row => row.noise), [noise, noise]);
  // Frames without a dealer are left out; a point without any is unmeasured.
  assert.deepEqual(fitFromMeasures(veraRef, [{ ok: false }, ...window]).measured, point.measured);
  assert.equal(fitFromMeasures(veraRef, [{ ok: false }, null]), null);
});

test('dead zone on its thresholds: just inside is identity, exactly on a threshold the fit is kept', () => {
  const ref = { neckX: 534.5, neckY: 380 };
  const scaled = s => ({ s, tx: -(s - 1) * ref.neckX, ty: -(s - 1) * ref.neckY }); // scaled about the neck: no shift there
  assert.ok(fitShift(scaled(1.0249), ref) < 1e-9);
  assert.equal(withinFitNoise(scaled(1.0249), ref), true); assert.equal(withinFitNoise(scaled(0.9751), ref), true);
  assert.equal(withinFitNoise(scaled(1.0251), ref), false); assert.equal(withinFitNoise(scaled(0.975), ref), false);
  assert.equal(withinFitNoise({ s: 1, tx: 5.9, ty: 0 }, ref), true); assert.equal(withinFitNoise({ s: 1, tx: 0, ty: -5.9 }, ref), true);
  assert.equal(withinFitNoise({ s: 1, tx: 6, ty: 0 }, ref), false); assert.equal(withinFitNoise({ s: 1, tx: 0, ty: -6 }, ref), false);
  assert.equal(withinFitNoise({ s: 1, tx: 4.3, ty: 4.3 }, ref), false, 'the shift is the distance, not each axis');
  // A scale error about the rail shows at the neck: 1.5 % with the rail fixed at 740 moves the neck 5.4 px; 1.7 % moves it 6.1 px.
  assert.equal(withinFitNoise({ s: 1.015, tx: -0.015 * 534.5, ty: -0.015 * 740 }, ref), true);
  assert.equal(withinFitNoise({ s: 1.017, tx: -0.017 * 534.5, ty: -0.017 * 740 }, ref), false);
  // Where the table cuts the body counts too: 1 % larger with the table 6 px higher keeps the neck within 2 px but moves the rail 6.06 px.
  const railed = { neckX: 523.5, neckY: 356, rail: 756 }, table = clipRail => ({ s: 1.01, tx: -0.01 * 523.5, ty: 756 - 1.01 * clipRail });
  assert.ok(Math.abs(fitShift(table(750), { ...railed, rail: null }) - 2.06) < 0.01);
  assert.equal(withinFitNoise(table(750), railed), false); assert.equal(withinFitNoise(table(751), railed), true, '5 px at the rail');
  assert.equal(withinFitNoise(table(750), { ...railed, rail: null, cut: 756 }), false, 'without a rail the torso\'s cut is the row');
  assert.deepEqual(fitFromMeasures(veraRef, [veraRef]).fit, IDENTITY_FIT, 'the reference itself');
  // One point never mixes the rail anchor with the neck fallback: frames that lost the rail are left out.
  const lost = { ...bodyMeasures(VERA.points[0].frames[0]), rail: null, crownToRail: null, neckY: 400 };
  assert.deepEqual(fitFromMeasures(veraRef, [lost, veraRef, lost]).measured, IDENTITY_FIT); assert.equal(fitFromMeasures(veraRef, [lost, veraRef, lost]).frames, 1);
  assert.equal(fitFromMeasures(veraRef, [lost]).frames, 1, 'with no railed frame the neck anchor is used');
  assert.equal(withinFitNoise({ s: 1.019, tx: 0, ty: 0 }, ref, { scale: 0.01, shiftPx: 100 }), false, 'a zone can be passed');
});

test('Vera: every clip measured on its still frames is inside the dead zone and is saved as identity', () => {
  const saved = new Map();
  for (const point of VERA.points) {
    const frames = point.frames.map(bodyMeasures);
    assert.deepEqual(fitTriple(fitFromMeasures(veraRef, frames.slice(0, 1)).measured), point.receipt, `${point.clip}: its measured frame alone is the receipt`);
    const measured = fitFromMeasures(veraRef, frames);
    assert.equal(measured.frames, point.window.length);
    // The still medians stay within 0.91 % and 5 px; the silent gesture, measured on one frame only, at 1.44 % and 5.2 px.
    const [scaleLimit, shiftLimit] = point.window.length > 1 ? [0.0091, 5] : [0.0144, 5.2];
    assert.ok(Math.abs(measured.measured.s - 1) <= scaleLimit + 1e-9 && fitShift(measured.measured, veraRef) <= shiftLimit, `${point.clip}: ${JSON.stringify(measured.measured)}`);
    assert.equal(measured.settled, true, point.clip); assert.deepEqual(measured.fit, IDENTITY_FIT);
    const built = clipFitFromSegments({ plane, frames: 60, segments: [{ from: 0, to: 59, fit: measured.fit, noise: measured.measured, source: 'VILA' }] });
    assert.deepEqual(built.sourceFit.fits, [[1, 0, 0]]); assert.deepEqual(built.segments[0].noise, measured.measured, 'the dropped median is reported, not saved');
    saved.set(point.clip, built.sourceFit);
  }
  for (const [clip, donor] of VERA.redo) { assert.ok(saved.has(donor), clip); saved.set(clip, saved.get(donor)); }
  assert.equal(saved.size, 38, 'all 38 measured clips: 29 with their own VILA frame, the silent gesture and 8 REDO takes');
  const before = [...VERA.points.map(point => point.receipt), ...VERA.redo.map(([, , receipt]) => receipt)].filter(fit => fit.join() !== '1,0,0');
  assert.equal(before.length, 33, 'before, 33 of the 38 moved her in the picture');
  // Identity is a measured fit, not a missing one.
  const timing = { video: { fps: 24, frameCount: 60 } };
  const read = describeClipFit({ classification: { ...action, dealerId: 'vera', sourceFit: saved.get('posdealer-v') }, mediaTiming: timing });
  assert.equal(read.state, 'ok'); assert.equal(read.verified, true); assert.equal(read.summary, 'Passning uppmätt · inga klippningar'); assert.equal(read.warning, undefined);
});

test('Mannen i blått: his real reframing is above the dead zone, so every measured fit is unchanged', () => {
  const frame = asFit(MANNEN.frame);
  for (const segment of MANNEN.segments) {
    const point = fitFromMeasures(mannenRef, [bodyMeasures(segment.measures)]);
    assert.deepEqual(fitTriple(point.measured), segment.receipt, `${segment.clip}: the reconstructed base loop reproduces the receipt`);
    assert.equal(point.settled, false, segment.clip); assert.deepEqual(point.fit, point.measured);
    assert.ok(fitShift(point.fit, mannenRef) > 9, `${segment.clip}: ${fitShift(point.fit, mannenRef).toFixed(1)} px`);
    const saved = fitTriple(roundFit(composeFits(frame, point.fit)));
    assert.ok(Math.abs(saved[0] - segment.saved[0]) <= 0.01 * segment.saved[0] && Math.abs(saved[1] - segment.saved[1]) <= 0.15 && Math.abs(saved[2] - segment.saved[2]) <= 0.15, `${segment.clip}: ${saved} vs ${segment.saved}`);
  }
  assert.equal(MANNEN.segments.length, 29);
  // Five identical frames of one still pose give the same fit as one.
  const segment = MANNEN.segments[0], five = Array(5).fill(bodyMeasures(segment.measures));
  assert.deepEqual(fitTriple(fitFromMeasures(mannenRef, five).fit), segment.receipt);
});

test('Kevin V3: what the threshold gives (his base loop has no rail, so the anchor is the neck itself)', () => {
  const frame = asFit(KEVIN.frame), settled = [], kept = [];
  for (const segment of KEVIN.segments) {
    const point = fitFromMeasures(kevinRef, [bodyMeasures(segment.measures)]);
    assert.deepEqual(fitTriple(point.measured), segment.receipt, `${segment.clip}: the reconstructed base loop reproduces the receipt`);
    const saved = fitTriple(roundFit(composeFits(frame, point.fit)));
    if (point.settled) { settled.push(`${segment.clip} ${segment.from}`); assert.deepEqual(saved, KEVIN.frame, 'a fit inside the noise is saved as the base loop\'s own frame'); }
    else { kept.push(segment.clip); assert.ok(saved.every((value, i) => Math.abs(value - segment.saved[i]) <= (i ? 0.15 : 1e-4)), `${segment.clip}: ${saved} vs ${segment.saved}`); }
  }
  // Inside: pos7-i/-iv's first 13 frames in the keyframe's frame (1.1 %, 3.5 px at the neck, 1.1 px at the torso's cut)
  // and the one-frame keyframe leads, which are never presented. pos2-v (1.0 %) keeps its fit: 4.2 px at the neck but
  // 7.9 px where the table cuts the body. Everything else is 2–5 % larger and keeps its fit.
  assert.deepEqual(settled.sort(), ['pos1-i · 1ef20f4e 0', 'pos1-iv · 464ccffe 0', 'pos7-i · 648efe7d 0', 'pos7-iv · dc2ccc4b 0', 'vila_till_redo · 94b15660 0']);
  assert.equal(kept.length, 28);
  const pos2v = KEVIN.segments.find(row => row.clip.startsWith('pos2-v ')), table = fitFromMeasures(kevinRef, [bodyMeasures(pos2v.measures)]);
  assert.equal(table.settled, false); assert.ok(Math.abs(fitShift(table.fit, { ...kevinRef, cut: null }) - 4.2) < 0.05 && Math.abs(fitShift(table.fit, kevinRef) - 7.9) < 0.05);
  // pos5-i/-iv's first 21 frames (the keyframe's frame) stay just outside: the neck sits 6.3 px lower, above the 6 px.
  const pos5 = KEVIN.segments.find(row => row.clip.startsWith('pos5-i ') && row.from === 0);
  const point = fitFromMeasures(kevinRef, [bodyMeasures(pos5.measures)]);
  assert.equal(point.settled, false); assert.ok(Math.abs(fitShift(point.fit, kevinRef) - 6.3) < 0.05);
  assert.ok(Math.abs(point.fit.s - 1) < 0.001, 'the scale alone would be noise');
});
