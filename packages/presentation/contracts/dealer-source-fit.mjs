// Measured placement of one filmed dealer clip on its dealer's reference plane
// (the clip map's clipFit). A generated take can be framed slightly differently
// from its reference, and a take can change framing at a hard cut. Each segment
// between cuts has R = s·C + (tx, ty) in source pixels of `plane`.
// The fit moves only the dealer's pixels. Landings, card tracks, seats and the
// card plane stay in reference coordinates and never receive this transform.
// `lead` leading source frames are not presented when a previous frame of the
// same composition exists: that frame is held, so every event stays on its
// original source frame. The very first frame after a (re)start is drawn with
// its own segment instead of leaving the dealer empty. Browser-safe.
const MAX_CUTS = 64, MAX_LEAD = 240, MAX_FRAME = 28_800;
const fail = () => { throw Object.assign(Error('Ogiltig klippassning.'), { code: 'invalid_dealer_source_fit', statusCode: 422 }); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function exact(value, keys) {
  if (!plain(value) || Object.getOwnPropertySymbols(value).length || Object.keys(value).length !== keys.length
    || Object.getOwnPropertyNames(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) fail();
}
const int = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function validateDealerSourceFit(value) {
  exact(value, ['schemaVersion', 'plane', 'lead', 'cuts', 'fits']);
  exact(value.plane, ['width', 'height', 'fps']);
  const { width, height, fps } = value.plane;
  if (value.schemaVersion !== 1 || !int(width, 16, 8192) || !int(height, 16, 8192)
    || !Number.isFinite(fps) || fps <= 0 || fps > 240 || !int(value.lead, 0, MAX_LEAD)
    || !Array.isArray(value.cuts) || value.cuts.length > MAX_CUTS || !Array.isArray(value.fits)
    || value.fits.length !== value.cuts.length + 1) fail();
  let prior = 0;
  for (const cut of value.cuts) { if (!int(cut, prior + 1, MAX_FRAME)) fail(); prior = cut; }
  const fits = value.fits.map(fit => {
    if (!Array.isArray(fit) || fit.length !== 3 || !fit.every(Number.isFinite)) fail();
    const [s, tx, ty] = fit;
    // A correction, not a reframing tool: framing keeps its own scale range.
    if (s < .5 || s > 2 || Math.abs(tx) > width || Math.abs(ty) > height) fail();
    return [s, tx, ty];
  });
  return { schemaVersion: 1, plane: { width, height, fps }, lead: value.lead, cuts: [...value.cuts], fits };
}

/** Source frame shown at a media time, on the fit's own frame grid. The
 * nearest index, as in every frame-locked player on the same mediaTime
 * (contactFrame's card tracking, performance-player), so dealer pixels and
 * cards agree on one frame. A presented frame's time is index/fps rounded by
 * the container (whole microseconds in media-timing.mjs) and possibly by the
 * browser; rounding down would turn a time just below its exact value into the
 * previous index and move a cut or the end of a lead one frame late. The
 * currentTime fallback has no frame identity and is nearest-frame only. */
export function sourceFitFrame(fit, mediaTime) {
  if (!Number.isFinite(mediaTime) || mediaTime < 0) return 0;
  return Math.round(mediaTime * fit.plane.fps);
}
/** True for the leading source frames that are never presented. */
export function sourceFitHolds(fit, frame) {
  return Boolean(fit) && frame < fit.lead;
}
/** The segment's [s, tx, ty] for one source frame (0 before the first cut). */
export function sourceFitAt(fit, frame) {
  let index = 0;
  for (const cut of fit.cuts) if (frame >= cut) index++;
  return fit.fits[index];
}
/** True when a source of this size has the fit's plane aspect (any rendition). */
export function sourceFitMatches(fit, sourceWidth, sourceHeight) {
  return Boolean(fit) && Number.isFinite(sourceWidth) && Number.isFinite(sourceHeight) && sourceWidth > 0 && sourceHeight > 0
    && Math.abs(sourceWidth / sourceHeight - fit.plane.width / fit.plane.height) <= 1e-3;
}
/** Bounds against the clip's server measurement (frame grid and length). */
export function sourceFitFitsTiming(fit, { fps, frameCount }) {
  return Boolean(fit) && fps === fit.plane.fps && Number.isSafeInteger(frameCount)
    && fit.lead < frameCount && fit.cuts.every(cut => cut < frameCount);
}
/** Apply one segment to the rectangle the whole source would be drawn in.
 * The translation is in plane pixels, so any source with the plane's aspect
 * (a smaller rendition too) keeps the same placement. */
export function fittedDealerRect(rect, fit, frame, sourceWidth, sourceHeight) {
  const [x, y, w, h] = rect;
  if (!sourceFitMatches(fit, sourceWidth, sourceHeight)) throw Error('Klippets bildformat stämmer inte med klippassningen.');
  const [s, tx, ty] = sourceFitAt(fit, frame);
  return [x + tx * w / fit.plane.width, y + ty * h / fit.plane.height, w * s, h * s];
}
