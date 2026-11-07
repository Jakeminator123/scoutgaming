import {normalizeCardView} from '../../../../packages/presentation/contracts/card-view.mjs';
import {filmedFaceAtTime} from '../../../../packages/presentation/contracts/filmed-profile.mjs';
import {BLACKJACK_SEATS} from '../../../../packages/presentation/contracts/composition-settings.mjs';
// A measured face belongs to the dealer's source plane, never directly to a
// movable table. Bind both planes for one take; resizing revokes that binding.
const point = p => p && Number.isFinite(p.cx) && Number.isFinite(p.cy);
const plane = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.scale) && p.scale > 0;
export function filmedTableBinding(profile, projection) {
  const layout = projection?.filmedLayout, source = layout?.sourcePlane;
  if (!profile || profile.version !== 1 || layout?.profileId !== profile.id
    || !['mobile', 'desktop'].includes(layout.layout) || typeof layout.tableId !== 'string' || !layout.tableId
    || !plane(source) || !plane(projection) || !point(projection.positions?.dealer)
    || !Array.isArray(projection.boxes) || projection.boxes.length === 0
    || projection.geometryWarning || !Number.isFinite(profile.plane?.fps) || profile.plane.fps <= 0) return null;
  // The binding covers every box the table shows. Bordsstandarden (91befd72e, 7 Nov 2026) shows all seven on a
  // phone too; the three that were required here were the old phone's window of boxes 2-4, which no table shows now.
  const boxes = projection.boxes;
  if (boxes.length !== BLACKJACK_SEATS
    || boxes.some(box => !Number.isInteger(box) || box < 0 || box > 6 || !point(projection.positions[String(box + 1)]))
    || new Set(boxes).size !== boxes.length) return null;
  const offsets = projection.offsets ?? {};
  if (['dealer', ...boxes.map(box => String(box + 1))].some(seat => !Number.isFinite(offsets[seat] ?? 0))) return null;
  const positions = Object.fromEntries(['dealer', ...boxes.map(box => String(box + 1))]
    .map(seat => [seat, {cx: projection.positions[seat].cx + (offsets[seat] ?? 0), cy: projection.positions[seat].cy}]));
  const value = {profileId: profile.id, tableId: layout.tableId, layout: layout.layout,
    source: {x: source.x, y: source.y, scale: source.scale},
    destination: {x: projection.x, y: projection.y, scale: projection.scale}, positions, boxes: [...boxes], cardView:normalizeCardView(projection.cardView)};
  return {...value, key: JSON.stringify(value)};
}

export function filmedTransferTiming(profile, take) {
  const release = take?.releaseFrame ?? take?.clearFrame;
  if (!Number.isInteger(release) || release < 0 || release < take.firstFaceFrame || !Number.isInteger(take?.frames) || release >= take.frames - 1
    || !Number.isFinite(profile?.plane?.fps) || profile.plane.fps <= 0) return null;
  // clearFrame is Kevin's runtime landing cue, not visual approval of fingers
  // releasing the prop. Acceptance must inspect that cue in the exact film.
  // The card stands in its place at release; end only closes the step, a few frames later.
  return {release, end: Math.min(take.frames - 1, release + 8), fps: profile.plane.fps};
}

const polygon = (value, size) => Array.isArray(value) && (!size || value.length === size)
  && value.length >= 3 && value.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));

// The filmed card keyed out of the dealer once the game's card stands in for it, in the film's plane, or null. Her hands
// lie above the game's cards (compositor.js render front), so the filmed card must go wherever the game's card is.
// Along the track that is the tracked card's own four corners, {quad}, for the whole movement, tilted or flat: the
// compositor keys them out with a soft edge and keeps her skin, as Kevin's dealer-layer.js:246-262 does. From its
// landing frame the resting card {x, y, width, height} goes too, grey edge and shadow included. A profile without a
// track (a measured landing) keeps the rectangle alone, from its landing.
const PROP_MARGIN = 5;
export function filmedPropRect(profile, take, time, {measuredLanding = false} = {}) {
  const origin = profile?.positions?.[['hole', 'flip'].includes(take?.target) ? 'dealer' : take?.target], card = profile?.card, fps = profile?.plane?.fps;
  if (!point(origin) || !(card?.width > 0) || !(card?.height > 0) || !(fps > 0) || !Number.isFinite(time) || time < 0) return null;
  const landed = Math.floor(time * fps + 1e-5) >= take.landFrame;
  const rest = {x: origin.cx - card.width / 2 - PROP_MARGIN, y: origin.cy - card.height / 2 - PROP_MARGIN,
    width: card.width + 2 * PROP_MARGIN, height: card.height + 2 * PROP_MARGIN};
  const q = measuredLanding ? null : filmedFaceAtTime(profile, take, time)?.q;
  const area = polygon(q, 4) ? Math.abs(q.reduce((sum, [x, y], i) => sum + x * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * y, 0)) / 2 : 0;
  if (!(area > 0)) return landed ? rest : null;
  const quad = q.map(([x, y]) => [origin.cx + x, origin.cy + y]);
  return landed ? {...rest, quad} : {quad};
}

// How far the filmed card has travelled, 0 at its first face frame and 1 where it is released. The track's sub-pixel
// jitter on a card at rest is no travel, so when the filmed card stands still the game's card does too.
const travels = new WeakMap();
function trackTravel(track) {
  if (!travels.has(track)) {
    let sum = 0;
    const centre = q => q.reduce(([x, y], p) => [x + p[0] / 4, y + p[1] / 4], [0, 0]);
    travels.set(track, track.frames.map((row, i) => {
      if (i) sum += Math.max(0, Math.hypot(...centre(row.q).map((v, axis) => v - centre(track.frames[i - 1].q)[axis])) - .8);
      return sum;
    }));
  }
  return travels.get(track);
}
export function filmedTrackLean(profile, take, time) {
  const timing = filmedTransferTiming(profile, take), track = profile?.tracks?.[take?.track];
  if (!timing || !Number.isFinite(time)) return 1;
  // A measured landing has no track, only its own frames: nothing moves before the card touches down.
  if (!track?.frames?.length) {
    const from = take.contactFrame ?? take.landFrame, to = take.landFrame, now = Math.floor(time * timing.fps + 1e-5);
    return to > from ? Math.max(0, Math.min(1, (now - from) / (to - from))) : now >= to ? 1 : 0;
  }
  const start = (take.offsetFrames ?? 0) + track.firstFrame, sums = trackTravel(track), at = frame => sums[Math.max(0, Math.min(frame - start, sums.length - 1))];
  const total = at(timing.release), frame = Math.floor(time * timing.fps + 1e-5);
  if (frame <= start) return 0;
  // A card that hardly moves on its track still has its frames to reach its place in.
  return Math.min(1, total < 1 ? (frame - start) / Math.max(1, timing.release - start) : at(frame) / total);
}

// Track points are relative to the source manifest's landing centre. Translate
// them through the actual composited dealer before expressing them relative to
// the rendered card node. No table movement can drag ink away from the fingers.
export function projectFilmedFace(profile, take, face, binding, pose, time, width, height, depth=1) {
  const timing = filmedTransferTiming(profile, take);
  const origin = profile?.positions?.[['hole', 'flip'].includes(take?.target) ? 'dealer' : take?.target];
  if (!timing || !point(origin) || !binding || !Number.isFinite(time) || time < 0
    || !Number.isFinite(pose?.x) || !Number.isFinite(pose?.y) || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0
    || !polygon(face?.q, 4) || !polygon(face?.p) || !polygon(face?.body)
    || !Array.isArray(face.paper) || face.paper.length !== 3 || !face.paper.every(Number.isFinite)) return null;
  const frame = Math.floor(time * timing.fps + 1e-5);
  if (frame >= timing.end) return null;
  const {source, destination} = binding;
  const project = ([x, y]) => [
    (source.x + (origin.cx + x) * source.scale - destination.x) / destination.scale - pose.x,
    (source.y + (origin.cy + y) * source.scale - destination.y) / destination.scale - pose.y,
  ];
  const target = [[-width / 2, -height * depth / 2], [width / 2, -height * depth / 2], [width / 2, height * depth / 2], [-width / 2, height * depth / 2]];
  if (frame >= timing.release) return {q: target, p: target, body: target, paper: face.paper};
  // The card leans from the filmed card into its own place as far as it has travelled, so it arrives there as the filmed
  // card touches down. A move that starts after the landing reads as the card sliding on by itself.
  const lean = filmedTrackLean(profile, take, time), rest = (filmedFaceAtTime(profile, take, timing.release / timing.fps)?.q ?? face.q).map(project);
  const offset = target.map((p, i) => p.map((v, axis) => (v - rest[i][axis]) * lean));
  const mean = [0, 1].map(axis => offset.reduce((sum, p) => sum + p[axis], 0) / 4);
  const moved = points => points.map(project).map((p, i) => p.map((v, axis) => v + (points.length === 4 ? offset[i][axis] : mean[axis])));
  return {q: moved(face.q), p: moved(face.p), body: moved(face.body), paper: face.paper};
}
