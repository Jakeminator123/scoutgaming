// Scenens geometri: bakgrund (cover), bord, stol och dealer i samma scenplan (dator 1920×1080,
// mobil 1080×1920). Dealern placeras med Palmas regel om gemensam kontaktpunkt
// (lounge-view-geometry.ts, fitDealerToTable): midjan möter bordets kontaktrad.
import { backgroundRect } from '../../../packages/presentation/compositor/geometry.js';
import { fittedDealerRect, sourceFitFrame } from '../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { SCENE_DIMENSIONS, getTableGeometry } from '../lib/coordinates/table-geometry.mjs';

export { getTableGeometry, SCENE_DIMENSIONS };
export const sceneDims = layout => [...(SCENE_DIMENSIONS[layout] ?? SCENE_DIMENSIONS.desktop)];

/** Palmas referensbredd: oliv-/marinbordet på dator (1920 · 0,8597…). */
export const PALMA_REFERENCE_TABLE_WIDTH = 1920 * .8597301349325337;
/** Tre källpixlars överlapp döljer fotokanten vid midjan utan att sträcka kroppen (Palma). */
export const CONTACT_OVERLAP_PX = 3;

export function backgroundLayout(frame, layout) {
  const dims = sceneDims(layout);
  return backgroundRect({ layout, backgroundFit: 'cover' }, frame, dims);
}

/** Dealerns skala i scenpixlar per källpixel. Ordning:
 *  1. bordets filmmall (PAOW): scenbredd per bord-px · bord-px per film-px,
 *  2. dealerns Palma-kalibrering (lounge.desktop.scale), Palmas formel,
 *  3. annars kortregeln: bordets kortbredd i scenen / dealerns kortbredd i källan. */
export function dealerScale(dealer, table, geometry, layout) {
  const width = geometry.rect[2];
  const graphic = table.filmTemplate?.tableGraphic;
  if (graphic) return { s: width / graphic.width * graphic.tablePxPerFilmPx, rule: 'filmTemplate' };
  const lounge = dealer.lounge?.desktop?.scale;
  if (Number.isFinite(lounge) && lounge > 0) return { s: .5625 * lounge * width / PALMA_REFERENCE_TABLE_WIDTH, rule: 'palma' };
  const cardWidth = table.layouts[layout].anchors.cardWidth * width;
  return { s: cardWidth / dealer.card.width, rule: 'card' };
}

/** Hela dealerplanets rektangel i scenen och kontaktraden. Med `fit` (scenens dealerFit för vyn,
 *  Admins dealer {scale, x, y}) gäller passningen i stället för regeln om gemensam kontaktpunkt. */
export function dealerPlacement(dealer, table, geometry, layout, fit = null) {
  if (fit) return placementFromComposition(dealer, fit, layout, geometry.contactY);
  const { s, rule } = dealerScale(dealer, table, geometry, layout);
  const [x, , w] = geometry.rect, contactY = geometry.contactY;
  const plane = dealer.plane;
  return {
    x: x + w / 2 - plane.width / 2 * s,
    y: contactY + (CONTACT_OVERLAP_PX - dealer.body.waistY) * s,
    width: plane.width * s, height: plane.height * s, s, contactY, rule,
  };
}

export const planeToScene = (placement, cx, cy) => ({ x: placement.x + cx * placement.s, y: placement.y + cy * placement.s });
export const sceneToPlane = (placement, x, y) => ({ cx: (x - placement.x) / placement.s, cy: (y - placement.y) / placement.s });

/** Rektangeln dealerklippet ritas i för en bildruta: `sourceFit` flyttar bara dealerns pixlar. */
export function dealerDrawRect(placement, clip, frame, sourceWidth, sourceHeight) {
  const rect = [placement.x, placement.y, placement.width, placement.height];
  if (!clip?.sourceFit) return rect;
  return fittedDealerRect(rect, clip.sourceFit, frame, sourceWidth ?? clip.sourceFit.plane.width, sourceHeight ?? clip.sourceFit.plane.height);
}
export { sourceFitFrame };

/** Bordsremsan: bordets kant ritas igen över midjan (Palma: källpixel 460–620, 12 px hög, vid 1080 bred). */
export function tableStripRect(placement, dealer) {
  const k = dealer.plane.width / 1080;
  return [placement.x + 460 * k * placement.s, placement.contactY, 160 * k * placement.s, 12 * placement.s];
}

/** Stolen: x och y är mittpunkten nedtill, bredden en andel av scenens bredd. */
export function chairRect(chair, layout, override) {
  const dims = sceneDims(layout), l = override ?? chair.layouts[layout];
  const width = l.width * dims[0], height = width * chair.media.height / chair.media.width;
  return [l.x * dims[0] - width / 2, l.y * dims[1] - height, width, height];
}

/** Scenpunkt → normaliserad punkt i bordsgrafiken (för att dra kort- och insatsplatser). */
export const sceneToTablePoint = (rect, x, y) => ({ x: (x - rect[0]) / rect[2], y: (y - rect[1]) / rect[3] });
export const clampUnit = value => Math.max(0, Math.min(1, value));
export const round = (value, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

// --- Kalibrering dealer ↔ bord ---------------------------------------------------------------
// Dealerns kortpositioner (positions, källpixlar i dealerplanet) ska landa på bordets kortplatser.
// Passningen är skala och förskjutning (ingen rotation) med minsta kvadrat, och sparas som Admins
// kompositionsfält dealer {scale, x, y} (composition-settings.mjs; stageGeometry i compositor/geometry.js):
//   s = min(W / planbredd, H / planhöjd) · scale,  x = (W − planbredd · s) / 2 + x · W,  y = (H − planhöjd · s) / 2 + y · H.

/** Admins gränser för dealer {scale, x, y} (composition-settings.mjs placement). */
export const COMPOSITION_LIMITS = Object.freeze({ scale: [.1, 4], offset: [-2, 2] });
const stageBase = (layout, plane) => { const [W, H] = sceneDims(layout); return Math.min(W / plane.width, H / plane.height); };

/** Admins dealer {scale, x, y} → dealerplanets rektangel i scenen. `contactY` följer bordet (bordsremsan). */
export function placementFromComposition(dealer, composition, layout, contactY = null) {
  const [W, H] = sceneDims(layout), plane = dealer.plane, s = stageBase(layout, plane) * composition.scale;
  return { x: (W - plane.width * s) / 2 + composition.x * W, y: (H - plane.height * s) / 2 + composition.y * H, width: plane.width * s, height: plane.height * s, s, contactY, rule: 'fit' };
}

/** Dealerplanets placering i scenen → Admins dealer {scale, x, y}. */
export function compositionFromPlacement(dealer, placement, layout) {
  const [W, H] = sceneDims(layout), plane = dealer.plane, s = placement.s;
  return { scale: s / stageBase(layout, plane), x: (placement.x - (W - plane.width * s) / 2) / W, y: (placement.y - (H - plane.height * s) / 2) / H };
}

/** Bordets plats i (0-baserad) → dealerns position. Dator: plats i = position i + 1. Färre platser
 *  (mobilens tre) ligger runt position 4, som produktens standardfönster (box 3–5). */
export function seatPositionName(index, count) {
  if (count >= 7) return String(index + 1);
  return String(4 - Math.floor(count / 2) + index);
}

/** Par av dealerns position och bordets kortplats (scenpixlar): platserna i bordets ordning och dealerns kort. */
export function calibrationPairs(dealer, tableGeometry) {
  const positions = dealer?.positions ?? {}, pairs = [];
  if (!tableGeometry) return pairs;
  const count = tableGeometry.seats.length;
  tableGeometry.seats.forEach((seat, index) => {
    const name = seatPositionName(index, count), p = positions[name];
    if (p && Number.isFinite(p.cx) && Number.isFinite(p.cy)) pairs.push({ name, label: `Plats ${index + 1}`, seat: index, plane: { cx: p.cx, cy: p.cy }, target: { ...seat.card } });
  });
  const d = positions.dealer;
  if (d && Number.isFinite(d.cx) && Number.isFinite(d.cy)) pairs.push({ name: 'dealer', label: 'Dealerns kort', seat: null, plane: { cx: d.cx, cy: d.cy }, target: { ...tableGeometry.dealer } });
  return pairs;
}

/** Avvikelse per par i scenpixlar för en placering: dx, dy och avstånd, plus rms och störst. */
export function placementDeviations(placement, pairs) {
  if (!placement || !pairs.length) return { rows: [], rms: null, max: null, worst: null };
  const rows = pairs.map(pair => {
    const at = planeToScene(placement, pair.plane.cx, pair.plane.cy), dx = at.x - pair.target.x, dy = at.y - pair.target.y;
    return { ...pair, at, dx, dy, distance: Math.hypot(dx, dy) };
  });
  const worst = rows.reduce((a, b) => (b.distance > a.distance ? b : a));
  return { rows, rms: Math.sqrt(rows.reduce((sum, row) => sum + row.distance ** 2, 0) / rows.length), max: worst.distance, worst };
}

/**
 * Minsta kvadrat för scen = (x + s·cx, y + s·cy): s = Σ(c − c̄)·(q − q̄) / Σ|c − c̄|², x = q̄x − s·c̄x, y = q̄y − s·c̄y.
 * Kräver minst två olika punkter och en positiv skala.
 */
export function fitScaleOffset(pairs) {
  if (pairs.length < 2) throw new RangeError('Passningen kräver minst två kortplatser med dealerposition.');
  const n = pairs.length;
  const mean = pick => pairs.reduce((sum, pair) => sum + pick(pair), 0) / n;
  const cx = mean(p => p.plane.cx), cy = mean(p => p.plane.cy), qx = mean(p => p.target.x), qy = mean(p => p.target.y);
  let num = 0, den = 0;
  for (const p of pairs) {
    const ax = p.plane.cx - cx, ay = p.plane.cy - cy;
    num += ax * (p.target.x - qx) + ay * (p.target.y - qy); den += ax * ax + ay * ay;
  }
  if (!(den > 1e-9)) throw new RangeError('Dealerns positioner ligger på samma punkt; skalan går inte att räkna.');
  const s = num / den;
  if (!(s > 0)) throw new RangeError('Passningen gav ingen positiv skala; kontrollera att platserna hör ihop.');
  return { s, x: qx - s * cx, y: qy - s * cy };
}

/**
 * Passa dealern till bordet i en vy: minsta kvadrat över calibrationPairs, avrundat till Admins
 * fält (6 decimaler) och kontrollerat mot Admins gränser. Avvikelsen räknas med det avrundade värdet.
 */
export function fitDealerToTable(dealer, tableGeometry, layout, contactY = tableGeometry?.contactY ?? null) {
  const pairs = calibrationPairs(dealer, tableGeometry);
  const raw = fitScaleOffset(pairs);
  const exact = compositionFromPlacement(dealer, raw, layout);
  const composition = { scale: round(exact.scale, 6), x: round(exact.x, 6), y: round(exact.y, 6) };
  const [lo, hi] = COMPOSITION_LIMITS.scale, [olo, ohi] = COMPOSITION_LIMITS.offset;
  if (composition.scale < lo || composition.scale > hi || [composition.x, composition.y].some(v => v < olo || v > ohi)) {
    throw new RangeError(`Passningen hamnar utanför Admins gränser (scale ${lo}–${hi}, x och y ${olo}–${ohi}).`);
  }
  const placement = placementFromComposition(dealer, composition, layout, contactY);
  return { composition, placement, pairs, deviation: placementDeviations(placement, pairs) };
}

/** Scenfilens dealerFit för vyn, bara när den gäller just det här bordet och den här dealern. Annars null. */
export function activeDealerFit(fit, layout, tableId, dealerId) {
  if (!fit || typeof fit !== 'object' || fit.table !== tableId || fit.dealer !== dealerId) return null;
  const c = fit[layout];
  if (!c || ![c.scale, c.x, c.y].every(Number.isFinite)) return null;
  const [lo, hi] = COMPOSITION_LIMITS.scale, [olo, ohi] = COMPOSITION_LIMITS.offset;
  if (c.scale < lo || c.scale > hi || [c.x, c.y].some(v => v < olo || v > ohi)) return null;
  return { scale: c.scale, x: c.x, y: c.y };
}
