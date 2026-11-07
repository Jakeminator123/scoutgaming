// Mätning och bildsteg på webben, där ffmpeg och ffprobe saknas. Server only, inget nätverk.
//
// - Bilder: sharp (samma version som Studio, som redan kör den i samma Vercel-projekt) läser mått och
//   avkodar PNG, JPEG och WebP. Passning, maskning och kortmålsbilder görs på råa pixlar med samma regler
//   som ffmpeg-stegen i tools.mjs: cover + centrumbeskärning, colorkey med hörnfärgen och drawbox.
// - Video och ljud: mediabunny (samma version som webbläsarmätningen) läser behållaren i minnet. Antal
//   rutor är antal paket, som ffprobe -count_packets; bildtakten är paket per sekund.
// Mätningen märks measuredBy 'sharp' (bild) eller 'mediabunny' (video, ljud). Ingen bildruta avkodas för
// video; checkMediaStandardV3 jämför manifestet med exakt den här mätningen, som lokalt med ffprobe.
import { EXTENSION, sha256Bytes, sniffContentType } from '../v3/measure.mjs';

const HEX = /^#[0-9A-Fa-f]{6}$/;
const MAX_PIXELS = 40_000_000;
const loadSharp = async () => (await import('sharp')).default;
const loadMediabunny = () => import('mediabunny');
const toolError = message => Object.assign(new Error(message), { code: 'tool_failed' });
const int = value => (Number.isSafeInteger(value) && value > 0 ? value : null);

/** Mått för en bild (utan att avkoda pixlarna). */
async function imageSize(bytes) {
  const sharp = await loadSharp();
  let meta;
  try { meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata(); } catch { throw toolError('Bilden kunde inte läsas.'); }
  return { width: int(meta.width), height: int(meta.height) };
}

/** Längd, ljud och (för video) mått, bildtakt och antal rutor ur behållaren. */
async function containerFacts(bytes, video) {
  const { Input, BufferSource, ALL_FORMATS } = await loadMediabunny();
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  try {
    const seconds = await input.computeDuration();
    const audio = await input.getPrimaryAudioTrack();
    const facts = { width: null, height: null, seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null, hasAudio: Boolean(audio) };
    if (!video) return facts;
    const track = await input.getPrimaryVideoTrack();
    if (!track) return { ...facts, video: null };
    const stats = await track.computePacketStats();
    const frames = int(stats.packetCount);
    const fps = Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > 0 ? Math.round(stats.averagePacketRate * 1000) / 1000 : null;
    return {
      ...facts, width: int(track.displayWidth), height: int(track.displayHeight),
      video: fps && frames ? { fps, frames, durationMs: Math.round((frames * 1000 / fps) * 1000) / 1000, hasAudio: facts.hasAudio } : null,
    };
  } catch (error) {
    if (error?.code === 'tool_failed') throw error;
    throw toolError('Filen kunde inte läsas som video eller ljud.');
  } finally { input.dispose?.(); }
}

/** Samma form som factsFromProbe (lib/v3/measure.mjs): {width, height, seconds, hasAudio, video?}. */
export async function probeBytes(bytes, contentType = sniffContentType(bytes)) {
  const family = typeof contentType === 'string' ? contentType.split('/')[0] : null;
  if (family === 'image') return { ...(await imageSize(bytes)), seconds: null, hasAudio: false };
  if (family === 'video') return containerFacts(bytes, true);
  if (family === 'audio') return containerFacts(bytes, false);
  throw toolError('Okänd filtyp.');
}

/** Allt V3 behöver, ur byten själva (som measureFile lokalt). */
export async function measureBytes(bytes) {
  const contentType = sniffContentType(bytes);
  if (!contentType || !EXTENSION[contentType]) throw toolError('Okänd filtyp.');
  const facts = await probeBytes(bytes, contentType);
  const measured = { sha256: sha256Bytes(bytes), size: bytes.length, contentType, width: facts.width, height: facts.height };
  if (contentType.startsWith('video/')) measured.video = facts.video ?? null;
  return { measured, facts, measuredBy: contentType.startsWith('image/') ? 'sharp' : 'mediabunny' };
}

async function rgba(bytes) {
  const sharp = await loadSharp();
  try { return await sharp(bytes, { limitInputPixels: MAX_PIXELS }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); }
  catch { throw toolError('Bilden kunde inte avkodas.'); }
}
async function png(data, width, height, channels) {
  const sharp = await loadSharp();
  return sharp(data, { raw: { width, height, channels } }).png().toBuffer();
}

/** Skala till täckning och centrumbeskär till exakt width×height (fitImage i tools.mjs). PNG. */
export async function fitImageBytes(bytes, { width, height }) {
  const sharp = await loadSharp();
  try { return await sharp(bytes, { limitInputPixels: MAX_PIXELS }).resize(width, height, { fit: 'cover', position: 'centre' }).png().toBuffer(); }
  catch { throw toolError('Bilden kunde inte passas.'); }
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hexOf = rgb => `#${rgb.map(n => Math.round(n).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

/**
 * Nyckla en enfärgad bakgrund till alfa (maskImage i tools.mjs, ffmpeg colorkey). Nyckeln är hörnens färg
 * när alla fyra stämmer och ligger nära den begärda; annars den begärda. Ger PNG med alfa och samma
 * redovisning som lokalt.
 */
export async function maskImageBytes(bytes, { color = '#FF00FF', similarity = 0.24, blend = 0.08 } = {}) {
  if (!HEX.test(color)) throw Object.assign(new Error('Ogiltig maskfärg.'), { code: 'mask_color' });
  const { data, info } = await rgba(bytes);
  const { width, height } = info;
  const at = (x, y) => { const i = (y * width + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)];
  const mean = [0, 1, 2].map(i => corners.reduce((sum, rgb) => sum + rgb[i], 0) / corners.length);
  const flat = corners.every(rgb => distance(rgb, mean) < 40);
  const near = distance(mean, rgbOf(color)) < 140;
  const key = flat && near ? hexOf(mean) : color.toUpperCase();
  const [kr, kg, kb] = rgbOf(key);
  // vf_colorkey: diff = sqrt((dr²+dg²+db²) / (255²·3)); alfa = clip((diff − similarity) / blend, 0, 1) · 255.
  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - kr, dg = data[i + 1] - kg, db = data[i + 2] - kb;
    const diff = Math.sqrt((dr * dr + dg * dg + db * db) / (255 * 255 * 3));
    data[i + 3] = blend > 0.0001 ? Math.round(Math.min(1, Math.max(0, (diff - similarity) / blend)) * 255) : diff > similarity ? 255 : 0;
  }
  return { bytes: await png(data, width, height, 4), result: { key, requested: color.toUpperCase(), sampled: flat && near, corners: corners.map(hexOf), similarity, blend } };
}

// drawbox: en ram med tjockleken t innanför rutan, eller hela rutan (fill). Klipps mot bilden.
function drawBox(data, width, height, { x, y, w, h, color, thickness }) {
  const [r, g, b] = rgbOf(color);
  for (let py = Math.max(0, y); py < Math.min(height, y + h); py += 1) {
    for (let px = Math.max(0, x); px < Math.min(width, x + w); px += 1) {
      const edge = px - x < thickness || x + w - 1 - px < thickness || py - y < thickness || y + h - 1 - py < thickness;
      if (!edge) continue;
      const i = (py * width + px) * 3;
      data[i] = r; data[i + 1] = g; data[i + 2] = b;
    }
  }
}

/**
 * Kortmålsbild (drawGuide i tools.mjs): rutorna (normaliserade cx/cy/w och h eller aspect) ritas på källbilden,
 * eller på en enfärgad duk när källa saknas. Med duk och källa läggs källan, skalad till duken, över dukens färg
 * först. Ger PNG utan alfa (rgb24).
 */
export async function drawGuideBytes({ source = null, size, canvas = null, boxes }) {
  const sharp = await loadSharp();
  const { width, height } = size;
  let base;
  try {
    if (source && canvas) {
      const layer = await sharp(source, { limitInputPixels: MAX_PIXELS }).resize(width, height, { fit: 'fill' }).png().toBuffer();
      base = sharp({ create: { width, height, channels: 3, background: canvas.color } }).composite([{ input: layer, left: 0, top: 0 }]);
    } else if (source) {
      base = sharp(source, { limitInputPixels: MAX_PIXELS });
    } else {
      base = sharp({ create: { width, height, channels: 3, background: canvas.color } });
    }
    // composite() verkställs först i en egen pipeline: platta till, sedan råa RGB-pixlar.
    const flat = await sharp(await base.png().toBuffer()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (flat.info.width !== width || flat.info.height !== height || flat.info.channels !== 3) throw toolError('Kortmålsbilden fick fel mått.');
    const data = flat.data;
    for (const box of boxes) {
      const w = Math.max(2, Math.round(box.w * width));
      const h = Math.max(2, Math.round(box.h ? box.h * height : w * box.aspect));
      const x = Math.round(box.cx * width - w / 2), y = Math.round(box.cy * height - h / 2);
      if (box.fill) drawBox(data, width, height, { x, y, w, h, color: box.fill, thickness: Infinity });
      if (box.stroke) drawBox(data, width, height, { x, y, w, h, color: box.stroke, thickness: box.thickness ?? 2 });
    }
    return await png(data, width, height, 3);
  } catch (error) {
    if (error?.code === 'tool_failed') throw error;
    throw toolError('Kortmålsbilden kunde inte ritas.');
  }
}
