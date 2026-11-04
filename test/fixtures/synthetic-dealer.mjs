import { SOURCE_W, SOURCE_H } from '../../packages/presentation/contracts/clip-fit-measure.mjs';

/** A synthetic dealer on green: head (ellipse), neck, torso down to the rail, a bright green rail in the side columns. Scale s around (540 + shiftX, rail). */
export function syntheticDealer({ s = 1, rail = 820, shiftX = 0 } = {}) {
  const rgb = new Uint8Array(SOURCE_W * SOURCE_H * 3);
  for (let i = 0; i < SOURCE_W * SOURCE_H; i++) { rgb[i * 3] = 40; rgb[i * 3 + 1] = 190; rgb[i * 3 + 2] = 60; }
  const put = (x, y, r, g, b) => { if (x < 0 || y < 0 || x >= SOURCE_W || y >= SOURCE_H) return; const p = (y * SOURCE_W + x) * 3; rgb[p] = r; rgb[p + 1] = g; rgb[p + 2] = b; };
  for (let y = rail - 2; y <= rail + 2; y++) for (let x = 0; x < SOURCE_W; x++) put(x, y, 120, 250, 140);
  const cx = 540 + shiftX, Y = v => Math.round(rail - (820 - v) * s), X = v => Math.round(cx + (v - 540) * s);
  for (let y = Y(120); y < Y(350); y++) { const t = (y - Y(120)) / (Y(350) - Y(120)), half = 100 * s * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)); for (let x = Math.round(cx - half); x <= cx + half; x++) put(x, y, 200, 150, 120); }
  for (let y = Y(350); y < Y(400); y++) for (let x = X(480); x <= X(600); x++) put(x, y, 220, 200, 190);
  for (let y = Y(400); y < rail - 2; y++) for (let x = X(290); x <= X(790); x++) put(x, y, 25, 25, 30);
  return rgb;
}
/** An all-green frame: no dealer to measure. */
export function emptyGreen() {
  const rgb = new Uint8Array(SOURCE_W * SOURCE_H * 3);
  for (let i = 0; i < SOURCE_W * SOURCE_H; i++) { rgb[i * 3] = 40; rgb[i * 3 + 1] = 190; rgb[i * 3 + 2] = 60; }
  return rgb;
}
