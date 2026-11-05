// Klippassning: the maths that measures a filmed dealer clip against its dealer's base loop (VIDEO4's
// clip-fit, now the product's). A generated take can be framed differently from the base loop (Emil was up
// to 27 % smaller in later blocks with the table rail 95 px higher), and a clip that starts on its
// conditioning keyframe shows 1–3 rest frames before a hard cut to the block's own frame.
//   R = s · C + t   (C = clip source pixel, R = reference pixel of the base loop's frame 0; s scale, t px)
// Anchors: the table rail (where the table cuts the body) vertically and the neck centre horizontally.
// Scale: the median of three body measures in VILA (crown→rail, head width, head height).
// Noise: the body measures are whole source pixels, so each measurement point is the median over a few frames of
// the same still pose, and a fit within the noise of identity is identity (FIT_DEAD_ZONE, fitFromMeasures).
// The dealer's frame: the plane every clip is expressed in is the frame the deal clips were landed in
// (VIDEO4: the deal clips' median frame). It is carried by the base loop's own saved fit, so a clip measured
// against the base loop is composed with that frame before it is saved (`dealerFitFrame`, `composeFits`).
// Browser-safe: pure functions over RGB byte planes; decoding lives in packages/presentation/server.
export const FIT_MEASURE_VERSION = 1;
export const SOURCE_W = 1080, SOURCE_H = 1920;
/** A measured scale outside this range is not a camera frame but a failed measurement: left unchanged. */
export const FIT_SCALE_LIMITS = Object.freeze([0.7, 1.45]);
export const IDENTITY_FIT = Object.freeze({ s: 1, tx: 0, ty: 0 });

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** The keyer's coverage (same band as the game's green key: threshold .23, softness .15) for one 0–255 pixel. */
export function keyAlpha(r, g, b, threshold = 0.23, softness = 0.15) {
  const R = r / 255, G = g / 255, B = b / 255;
  const dominance = (G - Math.max(R, B)) / Math.max(G, 0.001);
  const k = smooth(threshold, threshold + softness, dominance) * smooth(0.012, 0.065, G);
  return Math.min(1, Math.max(0, (1 - k - 0.04) / 0.92));
}
export const median = values => { const v = values.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : NaN; };

/** Body measures in one RGB frame (w×h source pixels): rail, crown, head, neck and where the torso ends mid-frame. */
export function measureFrame(rgb, w = SOURCE_W, h = SOURCE_H) {
  const at = (x, y) => (y * w + x) * 3;
  const fg = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 3) fg[i] = keyAlpha(rgb[p], rgb[p + 1], rgb[p + 2]) > 0.5 ? 1 : 0;
  // The rail: the brightest green row in the side columns (the table's back edge), searched between 31 % and 52 % of the height.
  const sx = Math.round(w * 0.019), sw = Math.round(w * 0.12), y0 = Math.round(h * 0.31), y1 = Math.round(h * 0.52);
  const side = new Float64Array(h);
  for (let y = y0 - 2; y < y1 + 2; y++) { let sum = 0, n = 0; for (const x0 of [sx, w - sx - sw]) for (let x = x0; x < x0 + sw; x++) { sum += rgb[at(x, y) + 1]; n++; } side[y] = sum / n; }
  let rail = null, best = -1;
  const sideMedian = median(Array.from(side.subarray(y0, y1)));
  for (let y = y0; y < y1; y++) { const v = (side[y - 1] + side[y] + side[y + 1]) / 3; if (v > best) { best = v; rail = y; } }
  const railStrength = best - sideMedian;
  if (railStrength < 12) rail = null; // no distinct rail (a filmed table without a green edge)
  // Rows: the longest contiguous foreground run between 18.5 % and 81.5 % of the width.
  const xa = Math.round(w * 0.185), xb = Math.round(w * 0.815);
  const runOf = y => { let bestLen = 0, bestA = -1, bestB = -1, a = -1, gap = 0; for (let x = xa; x <= xb; x++) { if (fg[y * w + x]) { if (a < 0) a = x; gap = 0; const len = x - a; if (len > bestLen) { bestLen = len; bestA = a; bestB = x; } } else if (a >= 0 && ++gap > 3) { a = -1; gap = 0; } } return bestA < 0 ? null : [bestA, bestB]; };
  let crown = null;
  for (let y = 0; y < h * 0.5; y++) { let n = 0; for (let x = xa; x <= xb; x++) n += fg[y * w + x]; if (n > 25 * w / SOURCE_W) { crown = y; break; } }
  if (crown === null) return { ok: false, rail, railStrength: Math.round(railStrength), crown: null };
  const span = Math.round(420 * h / SOURCE_H), widths = [];
  for (let y = crown; y < Math.min(h, crown + span); y++) { const r = runOf(y); widths.push(r ? r[1] - r[0] : 0); }
  const sm = widths.map((_, i) => { let s = 0, n = 0; for (let j = i - 2; j <= i + 2; j++) if (j >= 0 && j < widths.length) { s += widths[j]; n++; } return s / n; });
  const headZone = Math.round(200 * h / SOURCE_H);
  let headIndex = 0; for (let i = 1; i < Math.min(headZone, sm.length); i++) if (sm[i] > sm[headIndex]) headIndex = i;
  const headWidth = sm[headIndex];
  let stop = sm.length - 1; for (let i = headIndex; i < sm.length; i++) if (sm[i] > 1.5 * headWidth) { stop = i; break; }
  let neckIndex = headIndex; for (let i = headIndex; i < stop; i++) if (sm[i] < sm[neckIndex]) neckIndex = i;
  const neckY = crown + neckIndex, neckRun = runOf(neckY), neckX = neckRun ? (neckRun[0] + neckRun[1]) / 2 : w / 2;
  // Where the torso ends straight below the neck (the table's cut in the picture): the last foreground row downwards.
  let cut = neckY, misses = 0; const cx = Math.round(neckX);
  for (let y = neckY; y < h; y++) { let n = 0; for (let x = Math.max(0, cx - 8); x <= Math.min(w - 1, cx + 8); x++) n += fg[y * w + x]; if (n >= 9) { cut = y; misses = 0; } else if (++misses > 4) break; }
  // The fingertips: the lowest foreground row in the middle.
  let hands = cut; for (let y = cut; y < h; y++) { let n = 0; for (let x = xa; x <= xb; x++) n += fg[y * w + x]; if (n > 12) hands = y; else if (y - hands > 12) break; }
  return { ok: true, rail, railStrength: Math.round(railStrength), crown, headWidth: Math.round(headWidth * 10) / 10, headHeight: neckIndex, neckY, neckX: Math.round(neckX * 10) / 10, cut, hands, crownToRail: rail === null ? null : rail - crown };
}

/** Difference between two frames (mean |Δ| over every `step`:th pixel in each direction, 0–255). */
export function frameDiff(a, b, w = SOURCE_W, h = SOURCE_H, step = 8) {
  let sum = 0, n = 0;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const p = (y * w + x) * 3; sum += Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]); n += 3; }
  return sum / n;
}
/** Hard cuts in a clip: a frame difference ≥ `min` and ≥ `factor`× the local median (±6 frames). Index = first frame after the cut. */
export function detectCuts(diffs, { min = 6, factor = 4 } = {}) {
  const cuts = [];
  for (let i = 1; i < diffs.length; i++) {
    const around = []; for (let j = Math.max(1, i - 6); j <= Math.min(diffs.length - 1, i + 6); j++) if (j !== i) around.push(diffs[j]);
    if (diffs[i] >= min && diffs[i] >= factor * Math.max(median(around), 0.5)) cuts.push(i);
  }
  return cuts;
}
/** Segments [from, to] between the cuts. */
export function segmentsOf(frames, cuts) { const starts = [0, ...cuts]; return starts.map((from, i) => [from, (starts[i + 1] ?? frames) - 1]); }
/** Leading keyframe: a first segment of at most `maxLead` frames in a clip that starts in VILA is skipped. */
export function leadOf(segments, startPose, maxLead = 4) { return segments.length > 1 && startPose === 'VILA' && segments[0][1] - segments[0][0] + 1 <= maxLead ? segments[1][0] : 0; }
/** Scale from body measures in VILA against the reference: the median of crown→rail, head width and head height. */
export function scaleBetween(ref, m) {
  const ratios = [ref.crownToRail && m.crownToRail ? ref.crownToRail / m.crownToRail : NaN, ref.headWidth / m.headWidth, ref.headHeight / m.headHeight];
  return { scale: median(ratios), ratios: ratios.map(v => Math.round(v * 1000) / 1000) };
}
/** The transform R = s·C + t that puts the clip's anchors (neck, rail) on the reference's. Without a rail the neck height is used. */
export function transformFor(ref, m, scale) {
  const ay = ref.rail !== null && m.rail !== null ? [m.rail, ref.rail] : [m.neckY, ref.neckY];
  const s = scale, tx = ref.neckX - s * m.neckX, ty = ay[1] - s * ay[0];
  return roundFit({ s, tx, ty });
}
export const roundFit = f => ({ s: Math.round(f.s * 10000) / 10000, tx: Math.round(f.tx * 10) / 10, ty: Math.round(f.ty * 10) / 10 });

// Measurement noise, measured on Vera's generated clips (2026-11-05): the clips hold still at their seams (head
// within 3 px at rest, the rail at y 740 in every block), yet one frame per point gave s 0.9966–1.0183 and moved
// her head up to 9 px. One pixel of a head about 222 px high is 0.45 % of scale, the scale is the median of three
// such whole-pixel ratios, and the rail anchor sits about 470 px below the head, so a single frame's rounding is
// enough. A measurement point therefore takes the median over a few frames of the same still pose, and a fit
// inside the dead zone is noise, not a reframing: the clip is drawn in the base loop's own frame (identity).
/** Frames per measurement point: the point's VILA frame and up to four neighbours of the same still pose. */
export const FIT_MEASURE_WINDOW = 5;
/** A neighbour is the same still pose while the quarter-resolution frame difference (frameDiff, 0–255) stays below
 * this: resting generated frames differ by 0.2–1.3, a dealer still moving into VILA by 1.5–4, a hard cut by ≥ 6. */
export const FIT_STILL_DIFF = 1.5;
/**
 * Dead zone. Scale: 2.5 % (about 5.5 px of head height). It was 2 %; the robot measurement of 2026-11-05
 * (scoutgaming-recovery/2026-11-05/ny-dealer/klippgranser-matning.md) showed that one whole-pixel step of the head
 * measures is about 0.44 % of scale, and that a head turn or glance alone reads as about 2.1 % (robot_vila_blick_01:
 * s 1.0214 with the head 0.1 export px from idle), just over 2 %: scaled, such a clip gets seams of about 4 export px
 * (7 source px) that the source never had. Shift: 6 px both
 * where the head sits (the reference neck, which also carries a scale error's lever from the rail anchor) and where
 * the table cuts the body (the rail row): twice the 3 px a still clip's head moves at rest (fitShift). A fit with
 * |s − 1| below the scale and a shift below the pixels is identity; exactly on a threshold it is kept.
 */
export const FIT_DEAD_ZONE = Object.freeze({ scale: 0.025, shiftPx: 6 });

/**
 * The frames of one still pose next to a measured frame `at` in its segment [from, to]: from `at` into the segment
 * (backwards from a segment's last frame, forwards otherwise), up to `size` frames, stopping where the picture
 * moves. `diffs[i]` is frame i's difference to frame i − 1 (detectCuts' input); without one the window ends.
 */
export function stillWindow(diffs, at, [from, to], { size = FIT_MEASURE_WINDOW, still = FIT_STILL_DIFF } = {}) {
  const step = at === to && at > from ? -1 : 1, frames = [at];
  for (let index = at; frames.length < size;) {
    const next = index + step;
    if (next < from || next > to || !(diffs?.[step > 0 ? next : index] < still)) break;
    frames.push(next); index = next;
  }
  return frames;
}
/** The median of several transforms, component by component: one deviating frame moves none of them. */
export function medianFit(fits) {
  return { s: median(fits.map(fit => fit.s)), tx: median(fits.map(fit => fit.tx)), ty: median(fits.map(fit => fit.ty)) };
}
/**
 * How far a transform moves the dealer (reference px) for the dead zone: the larger of the displacement at the
 * reference neck (the head) and the vertical displacement at the reference rail (the torso's cut without a rail),
 * where the table cuts the body. Without either row, the neck alone.
 */
export function fitShift(fit, ref) {
  const neck = Math.hypot((fit.s - 1) * ref.neckX + fit.tx, (fit.s - 1) * ref.neckY + fit.ty), table = ref.rail ?? ref.cut;
  return Number.isFinite(table) ? Math.max(neck, Math.abs((fit.s - 1) * table + fit.ty)) : neck;
}
/** True when a transform is inside the dead zone: within the measurement noise of identity. */
export function withinFitNoise(fit, ref, zone = FIT_DEAD_ZONE) {
  return Math.abs(fit.s - 1) < zone.scale && fitShift(fit, ref) < zone.shiftPx;
}
const BODY_MEASURES = ['rail', 'crown', 'headWidth', 'headHeight', 'neckX', 'neckY', 'cut'];
/**
 * One measurement point from the body measures of its still frames (measureFrame results, `at` first): each frame's
 * transform to the reference, the median of s, tx and ty, and identity when that median is inside the dead zone.
 * Frames without a dealer or without a scale are left out; null when none is left. When the reference has a rail,
 * frames that found one are used before frames anchored on the neck, so one point never mixes two anchors.
 * `measured` is the median before the dead zone, `settled` whether the dead zone made it identity, `frames` how many
 * frames were used and `body` their median body measures (for reports).
 */
export function fitFromMeasures(ref, measures, { zone = FIT_DEAD_ZONE } = {}) {
  let rows = [];
  for (const m of measures ?? []) {
    if (!m?.ok || !(m.headWidth > 0)) continue;
    const { scale, ratios } = scaleBetween(ref, m);
    if (Number.isFinite(scale)) rows.push({ m, fit: transformFor(ref, m, scale), ratios });
  }
  if (ref.rail != null && rows.some(row => row.m.rail != null)) rows = rows.filter(row => row.m.rail != null);
  if (!rows.length) return null;
  const measured = roundFit(medianFit(rows.map(row => row.fit)));
  const ratios = [0, 1, 2].map(i => Math.round(median(rows.map(row => row.ratios[i])) * 1000) / 1000);
  const body = Object.fromEntries(BODY_MEASURES.map(key => { const value = median(rows.map(row => row.m[key])); return [key, Number.isFinite(value) ? value : null]; }));
  const settled = withinFitNoise(measured, ref, zone);
  return { fit: settled ? { ...IDENTITY_FIT } : measured, measured, ratios, frames: rows.length, body, settled };
}
/** How far a transform moves the dealer (reference px, measured at the neck and the rail): for reports. */
export function fitMagnitude(fit, ref) {
  const px = (x, y) => [fit.s * x + fit.tx - x, fit.s * y + fit.ty - y];
  const [nx, ny] = px(ref.neckX, ref.neckY), [, ry] = px(ref.neckX, ref.rail ?? ref.cut);
  return Math.round(Math.max(Math.hypot(nx, ny), Math.abs(ry)));
}
/** outer ∘ inner: first inner (R₁ = s₁·C + t₁), then outer (R = s₂·R₁ + t₂). */
export function composeFits(outer, inner) {
  return { s: outer.s * inner.s, tx: outer.s * inner.tx + outer.tx, ty: outer.s * inner.ty + outer.ty };
}
export function invertFit(fit) { return { s: 1 / fit.s, tx: -fit.tx / fit.s, ty: -fit.ty / fit.s }; }
export const fitTriple = fit => [fit.s, fit.tx, fit.ty];
export const fitFromTriple = ([s, tx, ty]) => ({ s, tx, ty });

/**
 * The dealer's frame: the transform from the base loop's own frame to the plane every saved fit uses. It is
 * the base loop's saved fit for its first presented frame (VIDEO4 expressed the base loop in the deal clips'
 * median frame). A base loop without a saved fit defines the frame itself (identity).
 */
export function dealerFitFrame(baseFit) {
  if (!baseFit || !Array.isArray(baseFit.fits) || !baseFit.fits.length) return { ...IDENTITY_FIT };
  let index = 0; for (const cut of baseFit.cuts ?? []) if ((baseFit.lead ?? 0) >= cut) index++;
  const [s, tx, ty] = baseFit.fits[Math.min(index, baseFit.fits.length - 1)];
  return { s, tx, ty };
}

/**
 * Build one clip's saved fit from its measured segments. `segments[i].fit` is the segment's transform to the
 * base loop (null when the segment had no VILA frame to measure; a value borrowed from a sibling clip's matching
 * REDO frame is passed in already set, with `inherited`; a fit the dead zone made identity carries the dropped
 * median as `noise`, which is reported and never saved). A segment still without a measurement inherits the
 * nearest measured segment of this clip (earlier first) except a skipped keyframe lead, which shows the base
 * loop's frame and never the block's; an impossible scale is replaced by the unchanged frame. Each such case is
 * a warning. Every fit is then composed with the dealer's frame so landings and cards stay where the deal clips
 * put them.
 */
export function clipFitFromSegments({ plane, frames, lead = 0, cuts = [], segments, frame = IDENTITY_FIT, limits = FIT_SCALE_LIMITS, asBase = false }) {
  if (!Array.isArray(segments) || segments.length !== cuts.length + 1) throw Error('clip_fit_segments_mismatch');
  const warnings = [], rows = segments.map((segment, index) => ({ ...segment, index }));
  for (const row of rows) {
    if (asBase) { row.fit = { ...IDENTITY_FIT }; row.source = row.source ?? 'som basloopen'; continue; }
    if (row.fit && (row.fit.s < limits[0] || row.fit.s > limits[1])) {
      warnings.push(`ruta ${row.from}–${row.to}: skala ${row.fit.s.toFixed(3)} utanför ${limits.join('–')}, oförändrad`);
      row.fit = null; row.source = (row.source ?? 'mätt') + ' · utanför gränserna';
    }
    row.own = Boolean(row.fit) && !(lead > 0 && row.from < lead);
  }
  for (const row of rows) {
    if (row.fit) continue;
    const donor = [...rows.slice(0, row.index).reverse(), ...rows.slice(row.index + 1)].find(other => other.own);
    if (donor) {
      row.fit = { ...donor.fit }; row.source = `${row.source ?? 'REDO'}: ärvs från ruta ${donor.from}–${donor.to}`; row.inherited = true; if (donor.noise) row.noise = { ...donor.noise };
      if (cuts.length) warnings.push(`ruta ${row.from}–${row.to}: REDO efter en klippning utan syskonklipp i VILA, ärver ruta ${donor.from}–${donor.to}`);
    } else { row.fit = { ...IDENTITY_FIT }; row.source = `${row.source ?? 'omätt'}: oförändrad`; if (!asBase) warnings.push(`ruta ${row.from}–${row.to}: kunde inte mätas, oförändrad`); }
  }
  const out = rows.map(row => ({ from: row.from, to: row.to, fit: roundFit(row.fit), frameFit: roundFit(composeFits(frame, row.fit)), source: row.source, ...(row.ratios ? { ratios: row.ratios } : {}), ...(row.noise ? { noise: roundFit(row.noise) } : {}), ...(row.inherited ? { inherited: true } : {}) }));
  const sourceFit = { schemaVersion: 1, plane: { width: plane.width, height: plane.height, fps: plane.fps }, lead, cuts: [...cuts], fits: out.map(row => fitTriple(row.frameFit)) };
  if (!Number.isSafeInteger(frames) || frames < 1 || lead >= frames || cuts.some(cut => cut >= frames)) throw Error('clip_fit_frames_mismatch');
  return { sourceFit, segments: out, warnings, frame: roundFit(frame) };
}
