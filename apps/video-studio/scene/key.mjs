// Grönnyckeln för stillbilder i webbläsaren: samma matte som DealerLayers shader (solid(), femtapsfiltret
// och spillet), så att ett utsnitt ur katalogen ser ut som dealern i scenen. Ren funktion över RGBA-pixlar.
const smooth = (from, to, x) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };

/** Hur solid en pixel är (0–1) med värdena 0–1 och dealerns nyckel. */
export function keyAlpha(r, g, b, chroma) {
  const k = smooth(chroma.threshold, chroma.threshold + chroma.softness, (g - Math.max(r, b)) / Math.max(g, .001)) * smooth(.18, .32, g);
  return Math.min(1, Math.max(0, (1 - k - .04) / .92));
}

/**
 * Nycklar `data` (RGBA, 0–255) på plats. `origin` och `scale` säger var bilden ligger i dealerplanet, så att
 * propCut (andelar av planet) skär bort skon också i ett utsnitt: planX = (origin.x + x / scale) / plane.width.
 */
export function keyPixels(data, width, height, chroma, { origin = { x: 0, y: 0 }, scale = 1, plane = { width, height } } = {}) {
  const solid = new Float32Array(width * height);
  for (let i = 0, p = 0; i < solid.length; i += 1, p += 4) solid[i] = keyAlpha(data[p] / 255, data[p + 1] / 255, data[p + 2] / 255, chroma);
  const at = (x, y) => solid[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  const cut = chroma.propCut;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 4;
      let a = .4 * at(x, y) + .15 * (at(x + 1, y) + at(x - 1, y) + at(x, y + 1) + at(x, y - 1));
      if (cut && (origin.x + x / scale) / plane.width > cut.x && (origin.y + y / scale) / plane.height > cut.y) a = 0;
      const r = data[p] / 255, g = data[p + 1] / 255, b = data[p + 2] / 255, edge = 1 - smooth(.75, 1, a);
      const spill = (Math.max(r, b) + .02) * (1 - edge) + (r + b) * .5 * edge;
      data[p] = r * .96 * 255; data[p + 1] = Math.min(g, spill) * .94 * 255; data[p + 2] = b * .91 * 255; data[p + 3] = a * 255;
    }
  }
  return data;
}
