// Local ffmpeg steps around Runway: fit to an exact plane, key a flat background to
// alpha, and draw card-target guides. Paths to the binaries come from the gitignored
// studio.local.json (tools.ffmpeg / tools.ffprobe). Server only, no network.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { runTool } from '../v3/measure.mjs';

export function readTools(localConfigFile) {
  try {
    const tools = JSON.parse(readFileSync(localConfigFile, 'utf8'))?.tools ?? {};
    const pick = value => (typeof value === 'string' && value && existsSync(value) ? value : null);
    return Object.freeze({ ffmpeg: pick(tools.ffmpeg), ffprobe: pick(tools.ffprobe) });
  } catch { return Object.freeze({ ffmpeg: null, ffprobe: null }); }
}

const need = (bin, name) => { if (!bin) throw Object.assign(new Error(`${name} saknas i studio.local.json (tools.${name}).`), { code: `${name}_missing` }); return bin; };
const ffHex = color => `0x${color.replace('#', '').toUpperCase()}`;
const HEX = /^#[0-9A-Fa-f]{6}$/;

function rawFrame(ffmpeg, args) {
  return new Promise((done, failed) => {
    execFile(ffmpeg, args, { encoding: 'buffer', timeout: 60_000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (error) failed(Object.assign(new Error(String(stderr || error.message).slice(-600)), { code: 'tool_failed' })); else done(stdout);
    });
  });
}

/** Scale to cover and centre-crop to exactly width×height (Dealer Factory resize_image). */
export async function fitImage(ffmpeg, source, target, { width, height }) {
  await runTool(need(ffmpeg, 'ffmpeg'), ['-v', 'error', '-y', '-i', source, '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`, '-frames:v', '1', target]);
}

/** The four corner pixels as [r, g, b] triplets. */
export async function cornerColors(ffmpeg, source) {
  const graph = '[0:v]format=rgb24,split=4[a][b][c][d];[a]crop=1:1:0:0[p];[b]crop=1:1:iw-1:0[q];[c]crop=1:1:0:ih-1[r];[d]crop=1:1:iw-1:ih-1[s];[p][q][r][s]hstack=inputs=4';
  const bytes = await rawFrame(need(ffmpeg, 'ffmpeg'), ['-v', 'error', '-i', source, '-filter_complex', graph, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  if (bytes.length < 12) throw Object.assign(new Error('Hörnen kunde inte läsas.'), { code: 'tool_failed' });
  return [0, 1, 2, 3].map(i => [bytes[i * 3], bytes[i * 3 + 1], bytes[i * 3 + 2]]);
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hexOf = rgb => `#${rgb.map(n => Math.round(n).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

/**
 * Key a flat, single-colour background to alpha (PNG). The key is the corners' colour
 * when all four agree and lie near the requested colour; otherwise the requested one.
 */
export async function maskImage(ffmpeg, source, target, { color = '#FF00FF', similarity = 0.24, blend = 0.08 } = {}) {
  if (!HEX.test(color)) throw Object.assign(new Error('Ogiltig maskfärg.'), { code: 'mask_color' });
  const corners = await cornerColors(ffmpeg, source);
  const mean = [0, 1, 2].map(i => corners.reduce((sum, rgb) => sum + rgb[i], 0) / corners.length);
  const flat = corners.every(rgb => distance(rgb, mean) < 40);
  const near = distance(mean, rgbOf(color)) < 140;
  const key = flat && near ? hexOf(mean) : color.toUpperCase();
  await runTool(need(ffmpeg, 'ffmpeg'), ['-v', 'error', '-y', '-i', source, '-vf', `format=rgba,colorkey=${ffHex(key)}:${similarity}:${blend}`, '-frames:v', '1', '-pix_fmt', 'rgba', target]);
  return { key, requested: color.toUpperCase(), sampled: flat && near, corners: corners.map(hexOf), similarity, blend };
}

/**
 * Draw card boxes (normalized cx/cy/w and h or aspect) on the source image, or on a
 * flat canvas when there is no source. With a canvas colour and a source, the source
 * is laid over that colour first (transparent table graphics become key-coloured).
 */
export async function drawGuide(ffmpeg, { source = null, size, canvas = null, boxes }, target) {
  const { width, height } = size;
  const draw = boxes.flatMap(box => {
    const w = Math.max(2, Math.round(box.w * width));
    const h = Math.max(2, Math.round(box.h ? box.h * height : w * box.aspect));
    const x = Math.round(box.cx * width - w / 2), y = Math.round(box.cy * height - h / 2);
    const out = [];
    if (box.fill) out.push(`drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${ffHex(box.fill)}@1:t=fill`);
    if (box.stroke) out.push(`drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${ffHex(box.stroke)}@1:t=${box.thickness ?? 2}`);
    return out;
  }).join(',');
  const args = ['-v', 'error', '-y'];
  if (source && canvas) {
    args.push('-i', source, '-f', 'lavfi', '-i', `color=c=${ffHex(canvas.color)}:s=${width}x${height}:d=1,format=rgb24`,
      '-filter_complex', `[0:v]scale=${width}:${height}[fg];[1:v][fg]overlay=0:0:shortest=1,format=rgb24${draw ? `,${draw}` : ''}`);
  } else if (source) {
    args.push('-i', source, '-vf', `format=rgb24${draw ? `,${draw}` : ''}`);
  } else {
    args.push('-f', 'lavfi', '-i', `color=c=${ffHex(canvas.color)}:s=${width}x${height}:d=1,format=rgb24`, '-vf', `format=rgb24${draw ? `,${draw}` : ''}`);
  }
  args.push('-frames:v', '1', target);
  await runTool(need(ffmpeg, 'ffmpeg'), args);
}
