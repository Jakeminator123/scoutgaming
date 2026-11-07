// Borden i v6 har bord A:s geometri byte för byte: Runway målar om bord A (ställt på en enfärgad platta) och resultatet
// registreras tillbaka på bord A:s 2048 × 928 och får exakt bord A:s alfa (J3, table-standard.mjs). Då gäller J3-konturen
// (tableContourFor), bord A:s placering och landningarna oförändrade. Rena funktioner på RGBA-bilder {data, width, height}.
export const PLATTA = Object.freeze([190, 190, 190]);
export const BORD = Object.freeze({ width: 2048, height: 928 });

/** Var bord A står i en platta av ett visst format: höjden fylls, bredden centreras. [x, y, w, h] i plattans px. */
export function bordIPlatta(width, height) {
  const s = height / BORD.height, w = BORD.width * s;
  return [(width - w) / 2, 0, w, height];
}

/** Bordets silhuett i en genererad platta: px som avviker från plattans färg (summa |Δ| > grans). */
export function silhuett(img, { farg = PLATTA, grans = 60 } = {}) {
  const mask = new Uint8Array(img.width * img.height);
  for (let i = 0; i < mask.length; i++) {
    const d = Math.abs(img.data[i * 4] - farg[0]) + Math.abs(img.data[i * 4 + 1] - farg[1]) + Math.abs(img.data[i * 4 + 2] - farg[2]);
    mask[i] = d > grans ? 1 : 0;
  }
  return { width: img.width, height: img.height, mask };
}
/** Bord A:s alfa >= 128 som mask. */
export function alfaMask(img, grans = 128) {
  const mask = new Uint8Array(img.width * img.height);
  for (let i = 0; i < mask.length; i++) mask[i] = img.data[i * 4 + 3] >= grans ? 1 : 0;
  return { width: img.width, height: img.height, mask };
}
const at = (m, x, y) => (x < 0 || y < 0 || x >= m.width || y >= m.height ? 0 : m.mask[Math.floor(y) * m.width + Math.floor(x)]);

/**
 * Den affina passning (skala sx, sy och förskjutning tx, ty: plattans px = bordets px · s + t) som ger störst IoU mellan
 * bord A:s alfa och plattans silhuett. Grovt på var steg:e px, sedan finare runt det bästa. start = bordIPlatta().
 */
export function registrera(alfa, sil, start, { steg = 4 } = {}) {
  const [x0, y0, w0, h0] = start;
  const base = { sx: w0 / alfa.width, sy: h0 / alfa.height, tx: x0, ty: y0 };
  const iou = ({ sx, sy, tx, ty }, step) => {
    let i = 0, u = 0;
    for (let y = 0; y < alfa.height; y += step) for (let x = 0; x < alfa.width; x += step) {
      const a = alfa.mask[y * alfa.width + x], b = at(sil, x * sx + tx, y * sy + ty);
      i += a & b; u += a | b;
    }
    return u ? i / u : 0;
  };
  let best = { ...base, iou: iou(base, steg) };
  const sok = (ds, dt, step) => {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [k, d] of [['sx', ds], ['sy', ds], ['tx', dt], ['ty', dt]]) for (const sign of [-1, 1]) {
        const c = { ...best, [k]: best[k] + sign * d }, v = iou(c, step);
        if (v > best.iou + 1e-6) { best = { ...c, iou: v }; improved = true; }
      }
    }
  };
  sok(.004 * base.sx, 4, steg); sok(.001 * base.sx, 1, 2); sok(.00025 * base.sx, .25, 1);
  return best;
}
function sample(img, x, y) {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(x))), y0 = Math.max(0, Math.min(img.height - 1, Math.floor(y)));
  const x1 = Math.min(img.width - 1, x0 + 1), y1 = Math.min(img.height - 1, y0 + 1);
  const fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0)), out = [0, 0, 0];
  for (const [xx, yy, w] of [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]]) {
    const i = (yy * img.width + xx) * 4; for (let c = 0; c < 3; c++) out[c] += img.data[i + c] * w;
  }
  return out;
}
/**
 * Bordsbilden: plattans px genom passningen (bilinjärt; plattan är större än bordet, så nedskalningen sker med
 * genomsnitt över fotavtrycket), bord A:s alfa byte för byte. Kantpx där alfan är bord men plattan bakgrund fylls
 * inifrån (grannarnas bordsfärg), högst `fyll` varv. Det som ändå saknas (bord A:s glesa, nästan genomskinliga fläckar långt
 * från bordet) får bord A:s egen färg. Returnerar bilden, hur många px som fylldes och hur många av dem som är täckande (alfa >= 128).
 */
export function overfor(platta, sil, bordA, fit, { fyll = 40 } = {}) {
  const { width, height } = bordA, out = { width, height, data: Buffer.alloc(width * height * 4) };
  const known = new Uint8Array(width * height);
  const fx = Math.max(1, Math.round(fit.sx)), fy = Math.max(1, Math.round(fit.sy));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, a = bordA.data[i * 4 + 3];
    out.data[i * 4 + 3] = a;
    if (a === 0) continue;
    // Medel över bordspixelns fotavtryck i plattan (fx × fy delsampel).
    let r = 0, g = 0, b = 0, n = 0, bg = 0;
    for (let j = 0; j < fy; j++) for (let k = 0; k < fx; k++) {
      const px = (x + (k + .5) / fx) * fit.sx + fit.tx - .5, py = (y + (j + .5) / fy) * fit.sy + fit.ty - .5;
      if (!at(sil, px + .5, py + .5)) { bg++; continue; }
      const s = sample(platta, px, py); r += s[0]; g += s[1]; b += s[2]; n++;
    }
    if (n && bg <= n) { out.data[i * 4] = Math.round(r / n); out.data[i * 4 + 1] = Math.round(g / n); out.data[i * 4 + 2] = Math.round(b / n); known[i] = 1; }
  }
  let fylld = 0;
  for (let varv = 0; varv < fyll; varv++) {
    const next = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x; if (known[i] || !bordA.data[i * 4 + 3]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        const j = yy * width + xx; if (!known[j]) continue;
        r += out.data[j * 4]; g += out.data[j * 4 + 1]; b += out.data[j * 4 + 2]; n++;
      }
      if (n) next.push([i, r / n, g / n, b / n]);
    }
    if (!next.length) break;
    for (const [i, r, g, b] of next) { out.data[i * 4] = Math.round(r); out.data[i * 4 + 1] = Math.round(g); out.data[i * 4 + 2] = Math.round(b); known[i] = 1; fylld++; }
  }
  let saknas = 0, saknasTackande = 0;
  for (let i = 0; i < known.length; i++) if (!known[i] && bordA.data[i * 4 + 3]) {
    saknas++; if (bordA.data[i * 4 + 3] >= 128) saknasTackande++;
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = bordA.data[i * 4 + c];
  }
  return { bild: out, fylldaPx: fylld, bordAFargPx: saknas, bordAFargTackandePx: saknasTackande };
}
/**
 * Filtmask i bord A:s px (samma geometri i alla v6-bord): bord A:s filt är gulgrön (nyans 48–110°), läderrelingen brunare
 * (35–45°). Fylls från fröet mitt på filten (4-grannar) och sluts radvis mellan första och sista filtpx (filten är konvex
 * per rad), så att trycket inte blir hål.
 */
export function filtMask(bordA, { fro = [1024, 420] } = {}) {
  const { width, height } = bordA, kandidat = new Uint8Array(width * height), mask = new Uint8Array(width * height);
  for (let i = 0; i < kandidat.length; i++) {
    const r = bordA.data[i * 4], g = bordA.data[i * 4 + 1], b = bordA.data[i * 4 + 2];
    if (bordA.data[i * 4 + 3] < 128) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!max || d / max < .2) continue;
    const h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    kandidat[i] = h >= 48 && h <= 110 ? 1 : 0;
  }
  const stack = [fro[1] * width + fro[0]];
  while (stack.length) {
    const i = stack.pop(); if (mask[i] || !kandidat[i]) continue;
    mask[i] = 1; const x = i % width, y = (i - x) / width;
    if (x > 0) stack.push(i - 1); if (x < width - 1) stack.push(i + 1); if (y > 0) stack.push(i - width); if (y < height - 1) stack.push(i + width);
  }
  for (let y = 0; y < height; y++) {
    let a = -1, b = -1; for (let x = 0; x < width; x++) if (mask[y * width + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) mask.fill(1, y * width + a, y * width + b + 1);
  }
  return { width, height, mask };
}
