// Miljö v5: bordsbildens kontur, placeringarna per filmbank och bordets V3-manifest, ur kameran och dealerplanet
// (geometri.mjs). Rent och utan filsystem: render.mjs mäter bilden och skriver filerna, proven läser samma funktioner.
import { BAND, LANDINGS, PLANE, TABLE, desktopDealer, desktopTable, landingsOnFelt, mobileFromDesktop, onHeight, railEnvelope, rowAt, simplify } from './geometri.mjs';

const r6 = v => Math.round(v * 1e6) / 1e6;
// Filmbankerna med samma relingsrad (737), landningar och kort som PAOW (filmed-profiles/registry.mjs; Standard 2 är
// mätt lika PAOW 2026-11-07): placeringen är densamma för båda.
export const FILM_BANKS = Object.freeze({ standard2: 'kevin-astrid2-99d6447b', paow: 'kevin-paow-c7138759' });
export const MAX_CONTOUR = 16;

/**
 * Relingens överkant som bordsbildens kontur: kuvertet (railEnvelope) förenklat till högst 16 punkter, lyft liftPx px (så att
 * kantens kantutjämnade rad hamnar under armarna, inte över dem) och uttryckt som
 * [x, y]-bråk av bordsbildens rektangel i bandet. Returnerar även konturen i bandets px och den största avvikelsen.
 */
export function tableContour(cam, tableRectPx, { max = MAX_CONTOUR, liftPx = 0 } = {}) {
  const envelope = railEnvelope(cam), points = simplify(envelope, max);
  const [x0, y0, w, h] = tableRectPx, clamp = v => Math.min(1, Math.max(0, v));
  const fractions = points.map(([x, y]) => [r6(clamp((x - x0) / w)), r6(clamp((y - liftPx - y0) / h))]);
  // Bråken avrundas: en kolumn får inte upprepas (x strikt växande, composition-settings.mjs contour).
  const unique = fractions.filter((p, i) => i === 0 || p[0] > fractions[i - 1][0]);
  const error = Math.max(...envelope.map(([x, y]) => Math.abs(rowAt(points, x) - y)));
  return { envelope, points, fractions: unique, errorPx: error };
}

/** Ring i bild (ellips eller rundad rektangel, bandets px) bakåtprojicerad till trycket på filten: [[x, z], …]. */
function backProject(cam, loop) { return loop.map(([x, y]) => { const p = onHeight(cam, x, y, TABLE.print.y); return [r6(p[0]), r6(p[2])]; }); }
const ellipse = (cx, cy, rx, ry, n = 72) => Array.from({ length: n }, (_, i) => [cx + rx * Math.cos(i / n * 2 * Math.PI), cy + ry * Math.sin(i / n * 2 * Math.PI)]);
function roundedRect(cx, cy, w, h, r, n = 12) {
  const out = [], corners = [[cx + w / 2 - r, cy + h / 2 - r, 0], [cx - w / 2 + r, cy + h / 2 - r, 1], [cx - w / 2 + r, cy - h / 2 + r, 2], [cx + w / 2 - r, cy - h / 2 + r, 3]];
  for (const [x, y, q] of corners) for (let i = 0; i <= n; i++) { const a = (q + i / n) * Math.PI / 2; out.push([x + r * Math.cos(a), y + r * Math.sin(a)]); }
  return out;
}
/**
 * Bordstrycket: en ring per plats runt kortets landning och en rundad ram runt dealerns kort, ritade i bild (så att de
 * har kortets storlek och jämn linje sett från kameran) och bakåtprojicerade till filten. shapes = [[yttre, inre], …].
 */
export function printShapes(cam, dealerRect, { positions = LANDINGS.positions, card = LANDINGS.card, ring = [1.45, 1.15], frame = [1.3, 1.2], line = 7 } = {}) {
  const k = dealerRect[2] / PLANE.width, at = ([cx, cy]) => [dealerRect[0] + cx * k, dealerRect[1] + cy * k], t = line * k;
  const shapes = [], screen = [];
  for (const [id, pos] of Object.entries(positions)) {
    const [x, y] = at(pos);
    if (id === 'dealer') {
      const w = card[0] * k * frame[0], h = card[1] * k * frame[1], r = Math.min(w, h) * .18;
      const outer = roundedRect(x, y, w, h, r), inner = roundedRect(x, y, w - 2 * t, h - 2 * t, Math.max(.5, r - t));
      shapes.push([backProject(cam, outer), backProject(cam, inner)]); screen.push({ id, outer, inner });
    } else {
      const rx = card[0] / 2 * k * ring[0], ry = card[1] / 2 * k * ring[1], outer = ellipse(x, y, rx, ry), inner = ellipse(x, y, rx - t, ry - t);
      shapes.push([backProject(cam, outer), backProject(cam, inner)]); screen.push({ id, outer, inner });
    }
  }
  return { shapes, screen };
}

/**
 * Placeringen för en filmbank (media-standard-v3.mjs tablePlacement): bordets och dealerns plan i båda layouterna,
 * blackjackTables-radens geometri (kort och insats som bråk av bordsbilden, sju platser i båda layouterna, autoScale utan
 * spread) samt kontaktraden. method är alltid 'förslag': ingen har sett den i spelet.
 */
export function placementFor(filmBank, { cam, dealerRect, tableRectPx, contour, measuredAt, note, card = LANDINGS.card }) {
  const k = dealerRect[2] / PLANE.width, landings = landingsOnFelt(cam, dealerRect);
  const frac = ([x, y]) => ({ x: r6((x - tableRectPx[0]) / tableRectPx[2]), y: r6((y - tableRectPx[1]) / tableRectPx[3]) });
  const gap = card[1] * k * 1.1 / tableRectPx[3];
  const seats = ['1', '2', '3', '4', '5', '6', '7'].map(id => { const c = frac(landings[id].screen); return { card: c, bet: { x: c.x, y: r6(Math.min(1, c.y + gap)) } }; });
  const cardWidth = r6(Math.min(.15, Math.max(.02, card[0] * k / tableRectPx[2])));
  const layout = () => ({ cardWidth, dealer: frac(landings.dealer.screen), seats: seats.map(s => ({ card: { ...s.card }, bet: { ...s.bet } })), autoScale: { landing: true, cardSize: true, chips: true } });
  const middle = dealerRect[0] + dealerRect[2] / 2;
  return {
    filmBank, desktop: { table: desktopTable(tableRectPx), dealer: desktopDealer(dealerRect) }, mobile: mobileFromDesktop(dealerRect, tableRectPx),
    geometry: { desktop: layout(), mobile: layout() },
    dealerSplit: { y: r6(PLANE.railRow / PLANE.height) },
    contactY: r6((rowAt(contour.points, middle) - tableRectPx[1]) / tableRectPx[3]),
    measuredAt, method: 'förslag', ...(note ? { note } : {}),
  };
}

/** Bordsbildens V3-manifest (kind table) med placeringar och, utanför V3:s nycklar, konturen (avvikelse, se README). */
export function tableManifest({ id, recipeVersion, bytes, placements, contour }) {
  return {
    schemaVersion: 1, standard: { id: 'scoutgaming-media-v3', revision: 1 }, kind: 'table',
    assetVersion: `miljo-v5-${id}-bord-${bytes.sha256.slice(0, 12)}`,
    sha256: bytes.sha256, size: bytes.size, contentType: 'image/png', width: bytes.width, height: bytes.height,
    binding: { sceneCanvas: { width: BAND.width, height: BAND.height } },
    provenance: { recipeId: `miljo-v5-${id}`, recipeVersion },
    placements, contour,
  };
}
/** Bakgrundens V3-manifest (kind background). */
export function backgroundManifest({ id, recipeVersion, bytes }) {
  return {
    schemaVersion: 1, standard: { id: 'scoutgaming-media-v3', revision: 1 }, kind: 'background',
    assetVersion: `miljo-v5-${id}-bakgrund-${bytes.sha256.slice(0, 12)}`,
    sha256: bytes.sha256, size: bytes.size, contentType: bytes.contentType ?? 'image/png', width: bytes.width, height: bytes.height,
    binding: { sceneCanvas: { width: BAND.width, height: BAND.height } },
    provenance: { recipeId: `miljo-v5-${id}`, recipeVersion },
    ...(bytes.video ? { video: bytes.video } : {}),
  };
}
/** Manifestet som V3 läser det i dag: utan konturen. */
export const strictV3 = manifest => { const { contour, ...rest } = manifest; return rest; };
