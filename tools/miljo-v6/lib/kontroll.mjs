// Kontrollbilden och inpassningens mått. Geometrin är spelets egen (compositor/geometry.js stageGeometry, tableRect,
// backgroundRect; compositor.js contourOnDealer, contourRow, splitBodyAlpha): dealerplanet och bordet ur placeringen,
// konturen lagd på dealerplanet, kroppen ovanför konturens rad bakom bordet och armar/händer under den framför.
// Nyckeln är compositorns lagrade nyckel med dealerns standardvärden (dealer-compositing.mjs: tröskel 0,23, mjukhet 0,15).
import { backgroundRect, stageGeometry, tableRect } from '../../../packages/presentation/compositor/geometry.js';
import { contourOnDealer, contourRow, splitBodyAlpha } from '../../../packages/presentation/compositor/compositor.js';
import { DEFAULT_DEALER_COMPOSITING } from '../../../packages/presentation/contracts/dealer-compositing.mjs';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const r2 = v => Math.round(v * 100) / 100;
/** Grönnyckel som compositorns keyed()/solid() med spill begränsat: RGB 0–255 in, [r, g, b, alfa] 0–1 ut. */
export function nyckla(r, g, b, { threshold = DEFAULT_DEALER_COMPOSITING.threshold, softness = DEFAULT_DEALER_COMPOSITING.softness } = {}) {
  const R = r / 255, G = g / 255, B = b / 255, dominance = (G - Math.max(R, B)) / Math.max(G, .001);
  const keyed = smooth(threshold, threshold + softness, dominance) * smooth(.18, .32, G);
  const alpha = Math.min(1, Math.max(0, (1 - keyed - .04) / .92));
  return [R, Math.min(G, Math.max(R, B) + .02), B, alpha];
}
/** Medelfärg (0–255) över px med nyckelalfa > 0,9 i en rektangel av dealerplanet. */
function medelfarg(img, [x0, y0, x1, y1]) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * img.width + x) * 4, k = nyckla(img.data[i], img.data[i + 1], img.data[i + 2]);
    if (k[3] > .9) { r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++; }
  }
  return n ? [r / n, g / n, b / n].map(Math.round) : null;
}
/** Astrids hår (hjässan) och plagg (kavajen på vänster sida om blusen) i VILA, för bakgrundens kontrastmått. */
export function dealerFarger(vila) {
  return { harfarg: medelfarg(vila, [470, 170, 610, 240]), kladfarg: medelfarg(vila, [290, 470, 470, 680]) };
}

/** Scenens plan för en placering: dealerplanet och bordet i bandets px (dator 1920 × 1080, mobil 1080 × 1920). */
export function planer(placement, layout, tableSize) {
  const scene = { layout, stage: { [layout]: placement[layout].dealer }, tablePlacement: placement[layout].table };
  const geometry = stageGeometry(scene);
  const dealer = [geometry.x, geometry.y, 1080 * geometry.s, 1920 * geometry.s];
  const table = tableRect(scene, tableSize, geometry);
  return { band: geometry.band, s: geometry.s, dealer, table };
}
/** Bakgrundens rektangel i bandet (en 4:3-bild visar sitt nedre 16:9-band utan huvudrum, som spelet). */
export function bakgrundRekt(layout, size) {
  return backgroundRect({ layout }, size, layout === 'mobile' ? [1080, 1920] : [1920, 1080], null);
}

/** Konturens rad (bandets px) i dealerns mittkolumn och kroppens nederkant (planets rad 737) där. glapp > 0: rummet syns mellan. */
export function glapp({ contour, placement, layout, tableSize, rail = 737 }) {
  const p = planer(placement, layout, tableSize), [, dy, , dh] = p.dealer;
  const points = contourOnDealer(contour, p.table, p.dealer);
  const relingPx = dy + contourRow(points, .5) * dh, kroppPx = dy + rail / 1920 * dh;
  return { relingPx, kroppPx, glappPx: relingPx - kroppPx, planer: p, punkter: points };
}

function sample(img, x, y) {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(x))), y0 = Math.max(0, Math.min(img.height - 1, Math.floor(y)));
  const x1 = Math.min(img.width - 1, x0 + 1), y1 = Math.min(img.height - 1, y0 + 1);
  const fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0)), out = [0, 0, 0, 0];
  for (const [xx, yy, w] of [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]]) {
    const i = (yy * img.width + xx) * 4; for (let c = 0; c < 4; c++) out[c] += img.data[i + c] * w;
  }
  return out;
}
function over(dst, i, r, g, b, a) {
  if (a <= 0) return;
  dst[i] = Math.round(r * 255 * a + dst[i] * (1 - a)); dst[i + 1] = Math.round(g * 255 * a + dst[i + 1] * (1 - a));
  dst[i + 2] = Math.round(b * 255 * a + dst[i + 2] * (1 - a)); dst[i + 3] = 255;
}
// Bara px vars mitt ligger i rektangeln, som när en fyrhörning rastreras.
function pixels(dst, [x, y, w, h], fn) {
  for (let py = Math.max(0, Math.ceil(y - .5)); py < Math.min(dst.height, Math.ceil(y + h - .5)); py++)
    for (let px = Math.max(0, Math.ceil(x - .5)); px < Math.min(dst.width, Math.ceil(x + w - .5)); px++) fn(px, py, (px + .5 - x) / w, (py + .5 - y) / h);
}
export function ritaBild(dst, img, rect) {
  pixels(dst, rect, (px, py, u, v) => {
    const s = sample(img, u * img.width - .5, v * img.height - .5);
    over(dst.data, (py * dst.width + px) * 4, s[0] / 255, s[1] / 255, s[2] / 255, s[3] / 255);
  });
}
/** Dealerns kropp ('body', ovanför konturens rad) eller armar och händer ('hands', under), mjuk övergång ±0,002 som shadern. */
export function ritaDealer(dst, vila, rect, points, part) {
  pixels(dst, rect, (px, py, u, v) => {
    const row = contourRow(points, u), hands = smooth(row - .002, row + .002, v);
    if (part === 'hands' ? hands <= 0 : hands >= 1) return;
    const s = sample(vila, u * vila.width - .5, v * vila.height - .5), [r, g, b, a] = nyckla(s[0], s[1], s[2]);
    over(dst.data, (py * dst.width + px) * 4, r, g, b, part === 'hands' ? a * hands : splitBodyAlpha(a, hands));
  });
}
/**
 * Kontrollbilden: bakgrund → kropp → bord → händer, i bandets storlek. Måtten: glappet i mittkolumnen mot konturen och mot
 * bordsbildens egen alfa, och var händerna (planets px under konturen med nyckelalfa > 0,5) hamnar: på bordet, på filten
 * (filt = {width, mask} i bordsbildens px) och fingertopparnas (de nedersta 12 radernas) andel på filten.
 */
export function komponera({ bakgrund, vila, bord, contour, placement, layout = 'desktop', filt = null, rail = 737 }) {
  const g = glapp({ contour, placement, layout, tableSize: bord, rail }), p = g.planer;
  const dst = { width: p.band[0], height: p.band[1], data: Buffer.alloc(p.band[0] * p.band[1] * 4) };
  ritaBild(dst, bakgrund, bakgrundRekt(layout, bakgrund));
  ritaDealer(dst, vila, p.dealer, g.punkter, 'body');
  ritaBild(dst, bord, p.table);
  ritaDealer(dst, vila, p.dealer, g.punkter, 'hands');
  const [tx, ty, tw, th] = p.table, [dx, dy, dw, dh] = p.dealer;
  // Bordets egen alfa i mittkolumnen (inte den förenklade konturen).
  const col = Math.round((dx + dw / 2 - tx) / tw * bord.width - .5);
  let top = -1; for (let y = 0; y < bord.height; y++) if (bord.data[(y * bord.width + col) * 4 + 3] >= 128) { top = y; break; }
  const alfaPx = ty + top / bord.height * th;
  const hander = [];
  for (let y = 0; y < vila.height; y += 2) for (let x = 0; x < vila.width; x += 2) {
    const u = (x + .5) / vila.width, v = (y + .5) / vila.height;
    if (v <= contourRow(g.punkter, u) + .002) continue;
    const i = (y * vila.width + x) * 4;
    if (nyckla(vila.data[i], vila.data[i + 1], vila.data[i + 2])[3] <= .5) continue;
    hander.push([x, y, dx + u * dw, dy + v * dh]);
  }
  const iBord = ([, , sx, sy]) => { const bx = Math.floor((sx - tx) / tw * bord.width), by = Math.floor((sy - ty) / th * bord.height);
    return bx >= 0 && by >= 0 && bx < bord.width && by < bord.height ? [bx, by] : null; };
  const paBord = h => { const b = iBord(h); return Boolean(b) && bord.data[(b[1] * bord.width + b[0]) * 4 + 3] >= 128; };
  const paFilt = h => { const b = iBord(h); return Boolean(b && filt) && filt.mask[b[1] * filt.width + b[0]] === 1; };
  // Fingertopparna: de nedersta 12 planraderna med handpixlar mellan kolumnerna 250 och 800 (skon står till höger om 800).
  const mittHander = hander.filter(h => h[0] >= 250 && h[0] <= 800), nedersta = Math.max(...mittHander.map(h => h[1]));
  const topp = mittHander.filter(h => h[1] > nedersta - 12);
  return { bild: dst, matt: { layout, glappKonturPx: r2(g.glappPx), glappAlfaPx: r2(alfaPx - g.kroppPx), relingKonturPx: r2(g.relingPx),
    relingAlfaPx: r2(alfaPx), kroppPx: r2(g.kroppPx), dealerplan: p.dealer.map(r2), bord: p.table.map(r2), handpixlar: hander.length,
    andelPaBord: r2(hander.filter(paBord).length / hander.length),
    ...(filt ? { andelPaFilt: r2(hander.filter(paFilt).length / hander.length), fingertoppRad: nedersta,
      fingertopparPaFilt: r2(topp.filter(paFilt).length / Math.max(1, topp.length)) } : {}) } };
}
