// Port av Palma Lounges dealer-table-geometry.mjs (slutversion 08) till studions bordsfil
// (README §4, tables/<id>.json). Bordsrektangeln räknas med produktens tableRect.
import { tableRect } from '../../../../packages/presentation/compositor/geometry.js';

export const SCENE_DIMENSIONS = Object.freeze({ desktop: Object.freeze([1920, 1080]), mobile: Object.freeze([1080, 1920]) });
export const SEAT_COUNT = Object.freeze({ desktop: 7, mobile: 3 });
const finite = value => Number.isFinite(value);
const fail = message => { throw Object.assign(new TypeError(message), { statusCode: 422 }); };
const point = value => value && ['x', 'y'].every(key => finite(value[key]) && value[key] >= 0 && value[key] <= 1);

/** Samma gränser som Palma och Admins fält Bord (composition-settings.mjs). */
export function assertPlacement(placement) {
  if (!placement || !finite(placement.width) || placement.width < .1 || placement.width > 4
    || ['x', 'y'].some(key => !finite(placement[key]) || Math.abs(placement[key]) > 2)) {
    fail('Ogiltig bordsplacering');
  }
  return placement;
}

function assertBounds(bounds, media, name) {
  if (!bounds || !['x', 'y', 'width', 'height', 'threshold'].every(field => Number.isSafeInteger(bounds[field]))
    || bounds.x < 0 || bounds.y < 0 || bounds.width <= 0 || bounds.height <= 0
    || bounds.x + bounds.width > media.width || bounds.y + bounds.height > media.height
    || bounds.threshold < 1 || bounds.threshold > 255) fail(`Ogiltiga alfagränser: ${name}`);
}

/** Bordsmallens omräkning film-px ↔ bord-px (scoutgaming-table-template/1, PAOW). */
export function validateFilmTemplate(template, media) {
  if (template === null || template === undefined) return null;
  if (typeof template !== 'object' || template.schema !== 'scoutgaming-table-template/1') fail('Ogiltig bordsmall');
  const graphic = template.tableGraphic;
  if (!graphic || !finite(graphic.width) || !finite(graphic.height) || graphic.width <= 0 || graphic.height <= 0
    || !finite(graphic.tablePxPerFilmPx) || graphic.tablePxPerFilmPx <= 0) fail('Ogiltig bordsgrafik i bordsmallen');
  if (Math.abs(graphic.width / graphic.height - media.width / media.height) > 1e-3) fail('Bordsmallen har inte bildens proportion');
  const cover = graphic.coversFilmPx;
  if (!cover || !['x0', 'x1', 'y0', 'y1'].every(key => finite(cover[key]))) fail('Bordsmallen saknar filmtäckning');
  return template;
}

/** Bordsfilen. Ankarna är normaliserade mot hela bordsgrafiken, inklusive alfamarginal. */
export function validateTableDefinition(definition) {
  if (definition?.schemaVersion !== 1 || definition.kind !== 'table' || typeof definition.id !== 'string') fail('Ogiltig bordsfil');
  if (definition.pivot?.x !== .5 || definition.pivot?.y !== 0) fail('Bordets pivot ska vara x 0,5, y 0');
  const media = definition.media;
  if (!media || !['width', 'height'].every(key => Number.isSafeInteger(media[key]) && media[key] > 0)) fail('Ogiltiga bordsmått');
  for (const key of ['alphaBounds', 'visibleBounds']) if (media[key] !== undefined) assertBounds(media[key], media, key);
  if (!finite(definition.contactFraction) || definition.contactFraction <= 0 || definition.contactFraction >= 1) fail('Ogiltig kontaktfraktion');
  for (const layout of Object.keys(SCENE_DIMENSIONS)) {
    const profile = definition.layouts?.[layout];
    if (!profile) fail(`Bordet saknar layout: ${layout}`);
    assertPlacement(profile.placement);
    const anchors = profile.anchors;
    if (!anchors || !finite(anchors.cardWidth) || anchors.cardWidth < .02 || anchors.cardWidth > .15
      || !point(anchors.dealer) || !Array.isArray(anchors.seats) || anchors.seats.length !== SEAT_COUNT[layout]
      || anchors.seats.some(seat => !point(seat?.card) || !point(seat?.bet))) fail(`Ogiltiga bordsankare: ${layout}`);
  }
  validateFilmTemplate(definition.filmTemplate, media);
  if (definition.calibration !== undefined && (typeof definition.calibration?.status !== 'string')) fail('Ogiltig kalibrering');
  return definition;
}

export function projectTablePoint(rect, p) {
  return { x: rect[0] + rect[2] * p.x, y: rect[1] + rect[3] * p.y };
}

export function getTableGeometry(definition, layout = 'desktop', placement) {
  validateTableDefinition(definition);
  if (!Object.hasOwn(SCENE_DIMENSIONS, layout)) fail('Ogiltig layout');
  const profile = definition.layouts[layout];
  const selectedPlacement = assertPlacement(placement ?? profile.placement);
  const dims = [...SCENE_DIMENSIONS[layout]];
  // Produktens tableRect, med hela alfamarginalen.
  const rect = tableRect({ tablePlacement: selectedPlacement }, definition.media, { dims, x: 0, y: 0, s: 1 });
  const boundsRect = bounds => bounds ? [rect[0] + rect[2] * bounds.x / definition.media.width,
    rect[1] + rect[3] * bounds.y / definition.media.height,
    rect[2] * bounds.width / definition.media.width, rect[3] * bounds.height / definition.media.height] : null;
  return {
    dims, rect, placement: selectedPlacement,
    alphaRect: boundsRect(definition.media.alphaBounds), visibleRect: boundsRect(definition.media.visibleBounds),
    contactY: rect[1] + rect[3] * definition.contactFraction,
    dealer: projectTablePoint(rect, profile.anchors.dealer),
    cardWidth: rect[2] * profile.anchors.cardWidth,
    seats: profile.anchors.seats.map(seat => ({ card: projectTablePoint(rect, seat.card), bet: projectTablePoint(rect, seat.bet) })),
  };
}
