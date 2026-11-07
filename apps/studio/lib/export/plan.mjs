// Videoexportens rena delar: rutplan, ffmpeg-argument, ljudplan, sökvägar och manifest. Ingen DOM,
// ingen klocka utom den som skickas in och inga fs-anrop, så att allt går att pröva utan webbläsare.
// Rutplanen, ljudplanen, måtten och manifestet ligger i plan-shared.mjs (webbläsarsäker, samma kod
// som exporten i webbläsaren använder) och exporteras vidare härifrån.
//
//   framePlan({ totalFrames, fps, from, to, half, width, height }) → vilka rutor som renderas
//   audioPlan(timeline, { fromFrame, toFrame, fps })               → tal-klipp i rätt läge
//   audioFilterGraph(segments, { durationSec, firstInput })        → adelay + amix
//   ffmpegArgs({ ... })                                            → H.264, yuv420p, 24 fps, CRF 18, +faststart
//   exportPaths(root, sceneId, now)                                → workspace/exports/<ÅÅÅÅ-MM-DD>/<scen>-<HHMMSS>.mp4
//   buildManifest({ ... })                                         → JSON bredvid MP4-filen
import { isAbsolute, join, relative, resolve } from 'node:path';
import { AUDIO_RATE, clockStamp, dateFolder } from './plan-shared.mjs';

export {
  AUDIO_RATE, EXPORT_FPS, MANIFEST_SCHEMA, VIEWS, VIEW_SIZE,
  audioPlan, buildManifest, clockStamp, dateFolder, framePlan, frameTimeMs, parseTimeArg, viewSize,
} from './plan-shared.mjs';
export const EXPORT_CRF = 18;
export const EXPORT_PRESET = 'medium';
const ID = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;

const fail = (message, code = 'export_invalid') => { throw Object.assign(new Error(message), { code, statusCode: 400 }); };
/** Tal i ffmpeg-filter: högst sex decimaler, aldrig exponentform. */
export const num = value => {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? '0' : rounded.toFixed(6).replace(/\.?0+$/, '');
};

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
