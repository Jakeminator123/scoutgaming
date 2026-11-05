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

/** Hela dealerplanets rektangel i scenen och kontaktraden. */
export function dealerPlacement(dealer, table, geometry, layout) {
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
