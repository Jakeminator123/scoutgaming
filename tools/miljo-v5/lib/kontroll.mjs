// Kontrollbilden och inpassningens mått för miljö v5, på råa RGBA-buffertar ({data, width, height}). Splitten följer
// spelets compositor: konturen läggs på dealerplanet med contourOnDealer och raden per kolumn läses med contourRow,
// kroppen ovanför ritas före bordet och armar/händer under efter.
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Grönnyckel som compositorns lagrade nyckel (dominans med mörkt golv), med spill bortdraget. RGBA 0–255 in, ut. */
export function keyPixel(r, g, b, { threshold = .14, softness = .16 } = {}) {
  const R = r / 255, G = g / 255, B = b / 255, dominance = (G - Math.max(R, B)) / Math.max(G, .001);
  const keyed = smooth(threshold, threshold + softness, dominance) * smooth(.18, .32, G);
  const alpha = Math.min(1, Math.max(0, (1 - keyed - .04) / .92));
  const g2 = Math.min(G, Math.max(R, B) + .02 * alpha);
  return [R, g2, B, alpha];
}
/** Kroppens alfa i splitten, som compositor.js splitBodyAlpha: kropp och händer täcker tillsammans exakt a, så ingen
 * rand av rummet syns genom armarna vid konturen. */
export function splitBodyAlpha(alpha, hands, handsAlpha = alpha * hands) { const rest = 1 - handsAlpha; return rest < 1 / 256 ? 0 : Math.min(1, alpha * (1 - hands) / rest); }
/** Bilinjär läsning av en RGBA-bild i px (kanten håller). */
function sample(img, x, y) {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(x))), y0 = Math.max(0, Math.min(img.height - 1, Math.floor(y)));
  const x1 = Math.min(img.width - 1, x0 + 1), y1 = Math.min(img.height - 1, y0 + 1), fx = Math.min(1, Math.max(0, x - x0)), fy = Math.min(1, Math.max(0, y - y0));
  const out = [0, 0, 0, 0];
  for (const [xx, yy, w] of [[x0, y0, (1 - fx) * (1 - fy)], [x1, y0, fx * (1 - fy)], [x0, y1, (1 - fx) * fy], [x1, y1, fx * fy]]) { const i = (yy * img.width + xx) * 4; for (let c = 0; c < 4; c++) out[c] += img.data[i + c] * w; }
  return out;
}
/** src (rak alfa 0–1, färg 0–1) över dst-pixeln i. */
function over(dst, i, r, g, b, a) {
  if (a <= 0) return;
  dst[i] = Math.round(r * 255 * a + dst[i] * (1 - a)); dst[i + 1] = Math.round(g * 255 * a + dst[i + 1] * (1 - a)); dst[i + 2] = Math.round(b * 255 * a + dst[i + 2] * (1 - a)); dst[i + 3] = 255;
}
/** Bild över bakgrunden på rektangeln [x, y, w, h] (ramens px), bilinjärt skalad. */
export function drawImage(dst, img, [x, y, w, h]) {
  // Bara px vars mitt ligger i rektangeln, som när en fyrhörning rastreras.
  for (let py = Math.max(0, Math.ceil(y - .5)); py < Math.min(dst.height, Math.ceil(y + h - .5)); py++) for (let px = Math.max(0, Math.ceil(x - .5)); px < Math.min(dst.width, Math.ceil(x + w - .5)); px++) {
    const s = sample(img, (px + .5 - x) / w * img.width - .5, (py + .5 - y) / h * img.height - .5);
    over(dst.data, (py * dst.width + px) * 4, s[0] / 255, s[1] / 255, s[2] / 255, s[3] / 255);
  }
}
/**
 * Dealerns ena del över dst: 'body' (planets rader ovanför konturens rad) eller 'hands' (under), med mjuk övergång över
 * ±0,002 av planets höjd som compositorns smoothstep. rowOf(u) ger konturens rad i planets uv.
 */
export function drawDealer(dst, vila, rect, rowOf, part) {
  const [x, y, w, h] = rect;
  // Bara px vars mitt ligger i rektangeln, som när en fyrhörning rastreras.
  for (let py = Math.max(0, Math.ceil(y - .5)); py < Math.min(dst.height, Math.ceil(y + h - .5)); py++) for (let px = Math.max(0, Math.ceil(x - .5)); px < Math.min(dst.width, Math.ceil(x + w - .5)); px++) {
    const u = (px + .5 - x) / w, v = (py + .5 - y) / h, row = rowOf(u), hands = smooth(row - .002, row + .002, v);
    if (part === 'hands' ? hands <= 0 : hands >= 1) continue;
    const s = sample(vila, u * vila.width - .5, v * vila.height - .5), [r, g, b, a] = keyPixel(s[0], s[1], s[2]);
    over(dst.data, (py * dst.width + px) * 4, r, g, b, part === 'hands' ? a * hands : splitBodyAlpha(a, hands));
  }
}
/** Nyckelns alfa per px i dealerplanets egen upplösning. */
export function alphaOf(vila) {
  const out = new Float32Array(vila.width * vila.height);
  for (let i = 0; i < out.length; i++) out[i] = keyPixel(vila.data[i * 4], vila.data[i * 4 + 1], vila.data[i * 4 + 2])[3];
  return out;
}
/**
 * Dealerns mått i VILA-planet: fingertopparnas nedersta rad (händerna mellan kolumnerna hands[0]–hands[1] under relingens
 * rad), huvudets ram (översta raden till halsens smalaste rad) och kroppens ram ovanför relingen.
 */
export function measureVila(vila, { railRow = 737, hands = [250, 800], minPixels = 4 } = {}) {
  const alpha = alphaOf(vila), W = vila.width, count = (y, x0 = 0, x1 = W) => { let n = 0; for (let x = x0; x < x1; x++) if (alpha[y * W + x] > .5) n++; return n; };
  let fingertip = railRow; for (let y = railRow; y < Math.min(vila.height, railRow + 400); y++) if (count(y, ...hands) >= minPixels) fingertip = y;
  let top = 0; while (top < railRow && count(top) < minPixels) top++;
  let neck = top + 100, narrowest = Infinity;
  for (let y = top + 100; y < Math.min(railRow, top + 340); y++) { const n = count(y, 300, 780); if (n < narrowest) { narrowest = n; neck = y; } }
  const box = (y0, y1) => { let x0 = W, x1 = 0; for (let y = y0; y <= y1; y++) for (let x = 0; x < W; x++) if (alpha[y * W + x] > .5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); } return [x0, y0, x1, y1]; };
  return { fingertipRow: fingertip, headTop: top, neckRow: neck, head: box(top, neck), body: box(top, railRow - 1), alpha };
}
