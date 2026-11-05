// Mätningar för auto-valen. Allt avkodas med ctx.tools.ffmpeg/ffprobe till råa pixlar (inga npm-beroenden), så att
// samma kod går på Jakobs dator och i en Linux-worker med ffmpeg. Måtten är desamma som i de handgjorda omgångarna:
//   - nyckeln: dealernyckelns formel (tröskel 0,23, mjukhet 0,15) som material/38-nordisk-stol/skript/chairs_final.py
//   - kontrast: WCAG-luminanskvot (som 36-nordisk-bakgrund: "kontrastkvot 1,54 mot håret och 1,77 mot skjortan" för B5)
//   - loopar: rörelse = största medel-|ruta n − ruta 0| och söm = medel-|sista − första| (39-nordisk-miljo/skript/finish.mjs)
import { statSync } from 'node:fs';
import { run, r2, r3, sha256File } from './util.mjs';

/** Bild (png/jpg) eller en videoruta → RGBA i önskad storlek. */
export async function decode(ctx, file, { width, height, frame = null } = {}) {
  const vf = [];
  if (frame !== null) vf.push(`select=eq(n\\,${frame})`);
  if (width && height) vf.push(`scale=${width}:${height}:flags=area`);
  const args = ['-hide_banner', '-loglevel', 'error', '-i', file, ...(vf.length ? ['-vf', vf.join(',')] : []), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'];
  const { stdout } = await run(ctx.tools.ffmpeg, args, { binary: true, maxBuffer: 512 << 20 });
  let w = width, h = height;
  if (!w || !h) { const info = await probe(ctx, file); w = info.width; h = info.height; }
  if (stdout.length !== w * h * 4) throw new Error(`${file}: väntade ${w}x${h} RGBA, fick ${stdout.length} byte`);
  return image(stdout, w, h);
}
export function image(data, w, h) {
  return {
    w, h, data,
    at(x, y) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return null; const i = (y * w + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; },
  };
}

export async function probe(ctx, file) {
  const { stdout } = await run(ctx.tools.ffprobe, ['-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', file]);
  const p = JSON.parse(stdout);
  const v = p.streams.find(s => s.codec_type === 'video');
  if (!v) throw new Error(`${file}: inget videospår/bild`);
  const [num, den] = String(v.avg_frame_rate ?? v.r_frame_rate ?? '0/1').split('/').map(Number);
  const fps = den ? num / den : null;
  return {
    width: v.width, height: v.height, codec: v.codec_name, pixFmt: v.pix_fmt, fps, frames: Number(v.nb_read_packets ?? v.nb_frames ?? 0) || null,
    durationMs: Number(p.format?.duration ?? 0) * 1000 || null, audioStreams: p.streams.filter(s => s.codec_type === 'audio').length,
    bytes: statSync(file).size, sha256: sha256File(file),
  };
}

// ---- färg ------------------------------------------------------------------------------------------------
const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminans = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const kontrastkvot = (a, b) => { const la = luminans(a), lb = luminans(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
export function lab([r, g, b]) {
  const R = lin(r), G = lin(g), B = lin(b);
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
/** CIE76 ΔE i Lab: 2 ≈ knappt synligt, 10 tydligt, 25+ helt olika färger. */
export const deltaE = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** Medelfärg i en rektangel [x0, y0, x1, y1] (bildpixlar), valfritt bara pixlar med alfa > minAlpha. */
export function medel(img, [x0, y0, x1, y1], { minAlpha = 0, step = 2 } = {}) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y += step) for (let x = Math.max(0, x0); x < Math.min(img.w, x1); x += step) {
    const p = img.at(x, y); if (p[3] <= minAlpha) continue; r += p[0]; g += p[1]; b += p[2]; n++;
  }
  return n ? [r / n, g / n, b / n] : null;
}
/** Kanttäthet: medel-|gradient| i luma (0–255) i en rektangel. Tomt golv och lugn vägg ger låga värden. */
export function kanttathet(img, [x0, y0, x1, y1]) {
  const L = (x, y) => { const p = img.at(x, y); return 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]; };
  let s = 0, n = 0;
  for (let y = Math.max(1, y0); y < Math.min(img.h - 1, y1); y++) for (let x = Math.max(1, x0); x < Math.min(img.w - 1, x1); x++) {
    s += Math.abs(L(x + 1, y) - L(x - 1, y)) + Math.abs(L(x, y + 1) - L(x, y - 1)); n++;
  }
  return n ? s / n / 2 : 0;
}

// ---- grönnyckel (dealern och stolen) ------------------------------------------------------------------------
const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** Alfa 0–1 med dealernyckelns formel (tröskel 0,23, mjukhet 0,15), som chairs_final.py key() och studions DealerLayer. */
export function nyckelAlfa([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const k = ss(0.23, 0.38, (g - Math.max(r, b)) / Math.max(g, 0.001)) * ss(0.012, 0.065, g);
  return Math.min(1, Math.max(0, (1 - k - 0.04) / 0.92));
}
/** Siluett (alfa > 0,5) som bitmask för en grönskärmsbild, valfritt bara ovanför maxY. */
export function siluett(img, { maxY = img.h } = {}) {
  const m = new Uint8Array(img.w * img.h);
  for (let y = 0; y < Math.min(img.h, maxY); y++) for (let x = 0; x < img.w; x++) { const i = (y * img.w + x) * 4; m[y * img.w + x] = nyckelAlfa([img.data[i], img.data[i + 1], img.data[i + 2]]) > 0.5 ? 1 : 0; }
  return m;
}
export function iou(a, b) { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { i += a[k] & b[k]; u += a[k] | b[k]; } return u ? i / u : 1; }
/** Andel av en rektangel där masken skiljer sig (siluettändring, som vila-matning.md). */
export function maskDiff(a, b, w, [x0, y0, x1, y1]) {
  let d = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = y * w + x; d += a[k] ^ b[k]; n++; }
  return n ? d / n : 0;
}
/** Alfakanalens mask (alfa > 128) och dess omskrivande rektangel, för frilagda PNG (stol). */
export function alfaMask(img) {
  const m = new Uint8Array(img.w * img.h); let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] > 128) { m[y * img.w + x] = 1; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { m, box: x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1] };
}

// ---- video ------------------------------------------------------------------------------------------------
/** Gråskaleserie (bredd 160) för rörelse och söm. Samma mått som 39-nordisk-miljo/skript/finish.mjs. */
export async function rorelse(ctx, mp4, { crop = null } = {}) {
  const info = await probe(ctx, mp4);
  const w = 160, h = Math.max(2, Math.round(160 * (crop ? crop[3] : info.height) / (crop ? crop[2] : info.width) / 2) * 2);
  const vf = [...(crop ? [`crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]}`] : []), `scale=${w}:${h}`, 'format=gray'].join(',');
  const { stdout: raw } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', mp4, '-vf', vf, '-f', 'rawvideo', '-'], { binary: true, maxBuffer: 1 << 30 });
  const n = Math.floor(raw.length / (w * h)), frame = i => raw.subarray(i * w * h, (i + 1) * w * h);
  const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  const first = frame(0); let motion = 0, at = 0;
  for (let i = 1; i < n; i++) { const d = diff(frame(i), first); if (d > motion) { motion = d; at = i; } }
  return { ...info, frames: n, motion: r2(motion), motionFrame: at, seam: r2(diff(frame(n - 1), first)) };
}

/** Dealerplansklipp (1080×1920 på grönt): siluett-IoU första/sista ruta mot VILA-bilden, golvdrift och rörelse i regioner. */
export async function dealerklipp(ctx, mp4, vilaPng, { regions = {} } = {}) {
  const W = 270, H = 480, info = await probe(ctx, mp4);
  const vila = siluett(await decode(ctx, vilaPng, { width: W, height: H }));
  const { stdout: raw } = await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', mp4, '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { binary: true, maxBuffer: 1 << 30 });
  const n = Math.floor(raw.length / (W * H * 4));
  const masks = Array.from({ length: n }, (_, i) => siluett(image(raw.subarray(i * W * H * 4, (i + 1) * W * H * 4), W, H)));
  const floorY = Math.round(1450 / 1920 * H);
  const floor = m => { let s = 0, c = 0; for (let y = floorY; y < H; y++) for (let x = 0; x < W; x++) { s += m[y * W + x]; c++; } return s / c; };
  const scale = ([x0, y0, x1, y1]) => [Math.round(x0 / 1080 * W), Math.round(y0 / 1920 * H), Math.round(x1 / 1080 * W), Math.round(y1 / 1920 * H)];
  const region = {};
  for (const [name, rect] of Object.entries(regions)) { const r = scale(rect); region[name] = r3(Math.max(...masks.map(m => maskDiff(m, masks[0], W, r))) * 100); }
  return {
    ...info, frames: n,
    iouForstaVila: r3(iou(masks[0], vila)), iouSistaVila: r3(iou(masks[n - 1], vila)),
    golvMaxPct: r3(Math.max(...masks.map(floor)) * 100),
    siluettAndringPct: region,
  };
}
