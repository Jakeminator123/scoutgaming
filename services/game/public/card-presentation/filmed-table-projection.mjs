import {normalizeCardView} from '../../../../packages/presentation/contracts/card-view.mjs';
import {filmedFaceAtTime} from '../../../../packages/presentation/contracts/filmed-profile.mjs';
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
  const boxes = projection.boxes;
  if (boxes.length !== (layout.layout === 'mobile' ? 3 : 7)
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
  return {release, end: Math.min(take.frames - 1, release + 8), fps: profile.plane.fps};
}

const polygon = (value, size) => Array.isArray(value) && (!size || value.length === size)
  && value.length >= 3 && value.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));

// The filmed card keyed out of the dealer once the game's card stands in for it: a rectangle in the film's plane, or
// null. Along the track it is the tracked card; from its landing frame the resting card too, grey edge and shadow
// included. The compositor cuts a rectangle, so a card still tilted in the hand is left alone: its corners would take
// the cuff with them, and the game's face covers it there anyway. A measured profile has no track, only its landing.
const PROP_MARGIN = 5, PROP_MAX_SLACK = 1.35;
const bounds = rects => {
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
  return {x, y, width: Math.max(...rects.map(r => r.x + r.width)) - x, height: Math.max(...rects.map(r => r.y + r.height)) - y};
};
export function filmedPropRect(profile, take, time, {measuredLanding = false} = {}) {
  const origin = profile?.positions?.[['hole', 'flip'].includes(take?.target) ? 'dealer' : take?.target], card = profile?.card, fps = profile?.plane?.fps;
  if (!point(origin) || !(card?.width > 0) || !(card?.height > 0) || !(fps > 0) || !Number.isFinite(time) || time < 0) return null;
  const landed = Math.floor(time * fps + 1e-5) >= take.landFrame;
  const rest = {x: origin.cx - card.width / 2 - PROP_MARGIN, y: origin.cy - card.height / 2 - PROP_MARGIN,
    width: card.width + 2 * PROP_MARGIN, height: card.height + 2 * PROP_MARGIN};
  const q = measuredLanding ? null : filmedFaceAtTime(profile, take, time)?.q;
  if (!polygon(q, 4)) return landed ? rest : null;
  const xs = q.map(p => p[0]), ys = q.map(p => p[1]), left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const area = Math.abs(q.reduce((sum, [x, y], i) => sum + x * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * y, 0)) / 2;
  const tracked = {x: origin.cx + left - PROP_MARGIN, y: origin.cy + top - PROP_MARGIN, width: width + 2 * PROP_MARGIN, height: height + 2 * PROP_MARGIN};
  if (landed) return bounds([rest, tracked]);
  return area > 0 && width * height <= area * PROP_MAX_SLACK ? tracked : null;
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
  const q = face.q.map(project);
  if (frame < timing.release) return {q, p: face.p.map(project), body: face.body.map(project), paper: face.paper};
  const progress = (frame - timing.release) / (timing.end - timing.release);
  const ease = 1 - (1 - progress) ** 3;
  const target = [[-width / 2, -height * depth / 2], [width / 2, -height * depth / 2], [width / 2, height * depth / 2], [-width / 2, height * depth / 2]];
  const released = q.map((p, i) => p.map((v, axis) => v + (target[i][axis] - v) * ease));
  return {q: released, p: released, body: released, paper: face.paper};
}
