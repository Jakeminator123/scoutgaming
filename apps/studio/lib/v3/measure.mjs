// The studio's own measurement of a media file: bytes, hash, magic-byte type and
// ffprobe facts. checkMediaStandardV3 compares a manifest with exactly these facts,
// never with values copied from a manifest or from Runway. Server only.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

export const EXTENSION = Object.freeze({
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
});

/** Content type from the first bytes; null when unknown. */
export function sniffContentType(bytes) {
  if (!bytes || bytes.length < 12) return null;
  const b = Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, Math.min(bytes.length, 64));
  if (b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE') return 'audio/wav';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return 'video/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  if (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}

export const sha256Bytes = bytes => createHash('sha256').update(bytes).digest('hex');

export function sha256File(file) {
  return new Promise((done, failed) => {
    const hash = createHash('sha256');
    createReadStream(file).on('error', failed).on('data', chunk => hash.update(chunk)).on('end', () => done(hash.digest('hex')));
  });
}

export function runTool(bin, args, { timeoutMs = 120_000, maxBuffer = 16 * 1024 * 1024 } = {}) {
  return new Promise((done, failed) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer, windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) { failed(Object.assign(new Error(`${String(stderr || error.message).slice(-600)}`), { code: 'tool_failed' })); return; }
      done({ stdout, stderr });
    });
  });
}

const rate = value => {
  if (typeof value !== 'string' || !/^\d+\/\d+$/.test(value)) return null;
  const [n, d] = value.split('/').map(Number);
  return n > 0 && d > 0 ? Math.round((n / d) * 1e6) / 1e6 : null;
};
const int = value => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

/** Raw ffprobe JSON with counted packets (exact frame count for CFR video). */
export async function ffprobeJson(file, { ffprobe }) {
  if (!ffprobe) throw Object.assign(new Error('ffprobe saknas i studio.local.json (tools.ffprobe).'), { code: 'ffprobe_missing' });
  const { stdout } = await runTool(ffprobe, ['-v', 'error', '-hide_banner', '-count_packets', '-show_streams', '-show_format', '-of', 'json', file]);
  return JSON.parse(stdout);
}

/** Size, timing and audio facts from ffprobe JSON. Video timing follows the measured CFR plan. */
export function factsFromProbe(json, contentType) {
  const streams = Array.isArray(json?.streams) ? json.streams : [];
  const visual = streams.find(row => row.codec_type === 'video');
  const facts = { width: int(visual?.width), height: int(visual?.height) };
  const seconds = Number(json?.format?.duration);
  facts.seconds = Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  facts.hasAudio = streams.some(row => row.codec_type === 'audio');
  if (contentType?.startsWith('video/') && visual) {
    const fps = rate(visual.avg_frame_rate) ?? rate(visual.r_frame_rate);
    const frames = int(visual.nb_read_packets) ?? int(visual.nb_frames);
    facts.video = fps && frames ? { fps, frames, durationMs: Math.round((frames * 1000 / fps) * 1000) / 1000, hasAudio: facts.hasAudio } : null;
  }
  return facts;
}

/** Everything V3 needs, from the file itself. */
export async function measureFile(file, { ffprobe }) {
  const info = await stat(file);
  const head = await new Promise((done, failed) => {
    const chunks = [];
    createReadStream(file, { start: 0, end: 63 }).on('error', failed).on('data', c => chunks.push(c)).on('end', () => done(Buffer.concat(chunks)));
  });
  const contentType = sniffContentType(head);
  const facts = factsFromProbe(await ffprobeJson(file, { ffprobe }), contentType);
  const measured = { sha256: await sha256File(file), size: info.size, contentType, width: facts.width, height: facts.height };
  if (contentType?.startsWith('video/')) measured.video = facts.video;
  return { measured, facts };
}
