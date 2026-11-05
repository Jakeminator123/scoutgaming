// Videoexportens rena delar: rutplan, ffmpeg-argument, ljudplan, sökvägar och manifest. Ingen DOM,
// ingen klocka utom den som skickas in och inga fs-anrop, så att allt går att pröva utan webbläsare.
//
//   framePlan({ totalFrames, fps, from, to, half, width, height }) → vilka rutor som renderas
//   audioPlan(timeline, { fromFrame, toFrame, fps })               → tal-klipp i rätt läge
//   audioFilterGraph(segments, { durationSec, firstInput })        → adelay + amix
//   ffmpegArgs({ ... })                                            → H.264, yuv420p, 24 fps, CRF 18, +faststart
//   exportPaths(root, sceneId, now)                                → workspace/exports/<ÅÅÅÅ-MM-DD>/<scen>-<HHMMSS>.mp4
//   buildManifest({ ... })                                         → JSON bredvid MP4-filen
import { isAbsolute, join, relative, resolve } from 'node:path';

export const EXPORT_FPS = 24;
export const EXPORT_CRF = 18;
export const EXPORT_PRESET = 'medium';
export const AUDIO_RATE = 48000;
export const VIEWS = Object.freeze(['desktop', 'mobile']);
export const VIEW_SIZE = Object.freeze({ desktop: Object.freeze([1920, 1080]), mobile: Object.freeze([1080, 1920]) });
export const MANIFEST_SCHEMA = 'scoutgaming-video-studio-export/1';
const ID = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

const fail = (message, code = 'export_invalid') => { throw Object.assign(new Error(message), { code, statusCode: 400 }); };
const even = value => Math.max(2, 2 * Math.round(value / 2));
/** Tal i ffmpeg-filter: högst sex decimaler, aldrig exponentform. */
export const num = value => {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? '0' : rounded.toFixed(6).replace(/\.?0+$/, '');
};

/** "12.5" eller 12.5 → sekunder, "300f" → ruta 300. Tomt → null. */
export function parseTimeArg(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) fail('Tiden ska vara ett tal ≥ 0 (sekunder).');
    return { seconds: value };
  }
  const text = String(value).trim();
  const frame = /^(\d+)f$/i.exec(text);
  if (frame) return { frame: Number(frame[1]) };
  if (!/^\d+(?:\.\d+)?s?$/.test(text)) fail(`Ogiltig tid ${JSON.stringify(text)}: ange sekunder (12.5) eller rutor (300f).`);
  return { seconds: Number(text.replace(/s$/, '')) };
}
const toFrame = (time, fps) => (time === null ? null : time.frame ?? Math.round(time.seconds * fps));

/**
 * Rutorna som renderas: [fromFrame, toFrame) på scenens tidslinje. Ruta f visas vid f · 1000 / fps ms.
 * `half` halverar utdata (jämna sidor, för H.264 och 4:2:0).
 */
export function framePlan({ totalFrames, fps = EXPORT_FPS, from = null, to = null, half = false, width, height }) {
  if (!Number.isSafeInteger(totalFrames) || totalFrames < 1) fail('Scenen har inga rutor att exportera.', 'export_empty');
  if (fps !== EXPORT_FPS) fail(`Exporten räknar ${EXPORT_FPS} fps.`);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 16 || height < 16) fail('Ogiltiga mått.');
  const fromFrame = toFrame(parseTimeArg(from), fps) ?? 0;
  const endFrame = toFrame(parseTimeArg(to), fps) ?? totalFrames;
  const toFrameClamped = Math.min(totalFrames, endFrame);
  if (fromFrame >= toFrameClamped) fail(`Intervallet är tomt (ruta ${fromFrame}–${toFrameClamped} av ${totalFrames}).`, 'export_range');
  const outWidth = half ? even(width / 2) : width, outHeight = half ? even(height / 2) : height;
  return Object.freeze({
    fps, totalFrames, fromFrame, toFrame: toFrameClamped, frames: toFrameClamped - fromFrame,
    width, height, outWidth, outHeight, half: Boolean(half),
    fromMs: fromFrame * 1000 / fps, toMs: toFrameClamped * 1000 / fps, durationMs: (toFrameClamped - fromFrame) * 1000 / fps,
    partial: fromFrame > 0 || toFrameClamped < totalFrames,
  });
}
/** Tiden i ms för en ruta på tidslinjen (ingen avrundning, samma rutnät som clipAt). */
export const frameTimeMs = (frame, fps = EXPORT_FPS) => frame * 1000 / fps;

/**
 * Tal-klippen som hörs i intervallet: varje tidslinjesteg med ljud läggs i sitt läge (delay från
 * intervallets början) och kapas till steget. `hasAudio(item)` avgör (förval: klippets hasAudio === true).
 */
export function audioPlan(timeline, { fromFrame = 0, toFrame, fps = EXPORT_FPS, hasAudio = item => item.hasAudio === true } = {}) {
  const items = Array.isArray(timeline?.items) ? timeline.items : [];
  const end = toFrame ?? timeline?.durationFrames ?? 0;
  const segments = [];
  for (const item of items) {
    if (!hasAudio(item)) continue;
    const start = Math.max(item.startFrame, fromFrame), stop = Math.min(item.endFrame, end);
    if (stop <= start) continue;
    segments.push({
      path: item.path, sha256: item.sha256 ?? null, slot: item.slot, itemIndex: item.index,
      startFrame: start, endFrame: stop,
      delayMs: (start - fromFrame) * 1000 / fps,
      offsetSec: (start - item.startFrame) / fps,
      durationSec: (stop - start) / fps,
      loop: item.itemFrames > item.frames,
    });
  }
  return segments;
}

/**
 * Ljudgrafen för ffmpeg: varje segment trimmas, samplas om till 48 kHz stereo, förskjuts med adelay
 * (i hela samplingar) och blandas med amix utan normalisering; resultatet fylls ut och kapas till
 * exakt videons längd. `firstInput` är ffmpeg-indexet för första ljudfilen. Utan segment: null.
 */
export function audioFilterGraph(segments, { durationSec, firstInput = 1 } = {}) {
  if (!segments?.length) return null;
  if (!(durationSec > 0)) fail('Ljudet behöver videons längd.');
  const chains = segments.map((segment, index) => {
    const delay = Math.round(segment.delayMs * AUDIO_RATE / 1000);
    // Mono läggs i båda kanalerna med full nivå (aformats egen uppmixning sänker mono 3 dB).
    const stereo = segment.channels === 1 ? 'pan=stereo|c0=c0|c1=c0,' : '';
    return `[${firstInput + index}:a]atrim=start=${num(segment.offsetSec)}:duration=${num(segment.durationSec)},asetpts=PTS-STARTPTS,`
      + `aresample=${AUDIO_RATE},${stereo}aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=delays=${delay}S:all=1[s${index}]`;
  });
  const total = num(durationSec);
  const mix = segments.length === 1 ? '[s0]'
    : `${segments.map((_, index) => `[s${index}]`).join('')}amix=inputs=${segments.length}:normalize=0:dropout_transition=0,`;
  const tail = `apad=whole_dur=${total},atrim=duration=${total}[a]`;
  return `${chains.join(';')};${segments.length === 1 ? `[s0]${tail}` : `${mix}${tail}`}`;
}

/** ffmpeg: rutor som PNG (eller JPEG) på stdin, H.264 yuv420p BT.709, 24 fps, CRF 18, +faststart. */
export function ffmpegArgs({ plan, output, inputCodec = 'png', audio = [], crf = EXPORT_CRF, preset = EXPORT_PRESET }) {
  if (!plan || !output) fail('ffmpegArgs behöver plan och output.');
  const video = `[0:v]scale=${plan.outWidth}:${plan.outHeight}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1[v]`;
  const sound = audioFilterGraph(audio, { durationSec: plan.frames / plan.fps, firstInput: 1 });
  const inputs = audio.flatMap(segment => [...(segment.loop ? ['-stream_loop', '-1'] : []), '-i', segment.file ?? segment.path]);
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(plan.fps), '-c:v', inputCodec === 'jpeg' ? 'mjpeg' : 'png', '-i', 'pipe:0',
    ...inputs,
    '-filter_complex', sound ? `${video};${sound}` : video,
    '-map', '[v]', ...(sound ? ['-map', '[a]'] : []),
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p', '-r', String(plan.fps),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    ...(sound ? ['-c:a', 'aac', '-b:a', '192k', '-ar', String(AUDIO_RATE), '-ac', '2'] : ['-an']),
    '-movflags', '+faststart', output,
  ];
}

const pad = (n, width = 2) => String(n).padStart(width, '0');
export const dateFolder = now => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
export const clockStamp = now => `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

/** workspace/exports/<ÅÅÅÅ-MM-DD>/<scen>[-mobil]-<HHMMSS>.{mp4,json}; finns namnet redan läggs -2, -3 … till. */
export function exportPaths(root, sceneId, now = new Date(), { view = null, exists = () => false, exportsDir: base = null } = {}) {
  if (!ID.test(sceneId ?? '')) fail('Ogiltigt scen-id.');
  const exportsDir = base ? resolve(base) : join(resolve(root), 'workspace', 'exports');
  const dir = join(exportsDir, dateFolder(now));
  const stem = `${sceneId}${view === 'mobile' ? '-mobil' : ''}-${clockStamp(now)}`;
  let name = stem;
  for (let n = 2; exists(join(dir, `${name}.mp4`)) || exists(join(dir, `${name}.json`)); n++) name = `${stem}-${n}`;
  return Object.freeze({ exportsDir, dir, name, mp4: join(dir, `${name}.mp4`), json: join(dir, `${name}.json`), relative: `${dateFolder(now)}/${name}` });
}

/** Sökväg relativ till en bas med framåtsnedstreck, eller null om den ligger utanför. */
export function insideRelative(base, target) {
  const rel = relative(resolve(base), resolve(target));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  return rel.split(/[\\/]/).join('/');
}

/** Manifestet bredvid MP4-filen: exakt vilka koordinater, media och argument som gav filen. */
export function buildManifest({ scene, view, plan, git, coordinates, media, ffmpeg, output, probe = null, timing = null, timeline = null, audio = [], browser = null, warnings = [], createdAt }) {
  return {
    schema: MANIFEST_SCHEMA,
    createdAt,
    scene: { id: scene.id, label: scene.label ?? null },
    view,
    git,
    output: { mp4: output.mp4, size: output.size ?? null, sha256: output.sha256 ?? null },
    frames: {
      fps: plan.fps, count: plan.frames, from: plan.fromFrame, to: plan.toFrame, total: plan.totalFrames, partial: plan.partial,
      durationMs: plan.durationMs, width: plan.outWidth, height: plan.outHeight, renderWidth: plan.width, renderHeight: plan.height, half: plan.half,
    },
    timeline: timeline && { durationFrames: timeline.durationFrames, durationMs: timeline.durationMs, items: timeline.items.map(item => ({ index: item.index, slot: item.slot, path: item.path, startFrame: item.startFrame, endFrame: item.endFrame, hasAudio: item.hasAudio })), warnings: timeline.warnings },
    audio: audio.map(({ path, sha256, slot, startFrame, endFrame, delayMs, offsetSec, durationSec, channels = null }) => ({ path, sha256, slot, startFrame, endFrame, delayMs, offsetSec, durationSec, channels })),
    coordinates,
    media,
    ffmpeg,
    browser,
    timing,
    probe,
    warnings,
  };
}
