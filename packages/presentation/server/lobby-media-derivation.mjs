// Lobbymedia: the engine derives a dealer's lobby still and silent lobby loop from the dealer's base loop (a
// 1080×1920 green-screen take) with ffmpeg on PATH. The square is placed with the clip-fit measure of the first
// frame (contracts/clip-fit-measure.mjs). The still is cut out with transparency (RGBA PNG); the loop, which no
// browser plays with alpha everywhere, has the dealer over the lobby's white sheet with a hard edge, and the lobby
// keys that white (client/lobby/components/dealer-key-filter.tsx). Saving the files as materials and binding them
// to the dealer is the caller's; nothing here approves a picture.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keyAlpha, measureFrame } from '../contracts/clip-fit-measure.mjs';
import { effectiveDealerCompositing } from '../contracts/dealer-compositing.mjs';
import { LOBBY_MEDIA_PLANE } from '../contracts/lobby-media.mjs';

// totalMs bounds one whole derivation (copy, probe, measure, still and loop) so a request never outlives its caller.
// The byte ceilings match Admin's store (dealer-lobby-media-api.mjs): still and loop travel base64 in one request under Vercel's 4.5 MB.
export const LOBBY_MEDIA_DERIVE_LIMITS = Object.freeze({ timeoutMs: 120_000, totalMs: 110_000, probeTimeoutMs: 20_000, maxStderr: 16 * 1024, maxStillBytes: 1_000_000, maxLoopBytes: 2_000_000 });
const coded = (code, statusCode, extra) => Object.assign(Error(code), { code, statusCode, ...extra });
const fail = (code, statusCode = 422, extra) => { throw coded(code, statusCode, extra); };
const cancelled = () => coded('lobby_media_cancelled', 408);
const timedOut = () => coded('lobby_media_timeout', 422);
/** The abort reason when it carries a code of its own (the overall deadline), otherwise a cancellation. */
const abortError = signal => signal?.reason?.code === 'lobby_media_timeout' ? signal.reason : cancelled();
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const even = value => 2 * Math.round(value / 2);

/** Run ffmpeg/ffprobe and collect stdout (at most `maxBytes`). Rejects on exit code, timeout or abort. */
function run(bin, args, { signal, timeoutMs = LOBBY_MEDIA_DERIVE_LIMITS.timeoutMs, maxBytes = 65536, failCode = 'lobby_media_decode_failed' }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const chunks = []; let size = 0, stderr = '', done = false;
    const finish = (error, value) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); if (error) { child.kill(); reject(error); } else resolve(value); };
    const abort = () => finish(abortError(signal));
    const timer = setTimeout(() => finish(timedOut()), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', chunk => { size += chunk.length; if (size > maxBytes) return finish(coded(failCode, 422, { detail: 'output larger than expected' })); chunks.push(chunk); });
    child.stderr.on('data', chunk => { if (stderr.length < LOBBY_MEDIA_DERIVE_LIMITS.maxStderr) stderr += chunk.toString('utf8'); });
    child.on('error', error => finish(coded('lobby_media_decoder_unavailable', 503, { cause: error })));
    child.on('close', code => code === 0 ? finish(null, Buffer.concat(chunks)) : finish(coded(failCode, 422, { detail: `exit ${code}: ${stderr}`.slice(0, 400) })));
  });
}
const rational = text => { const rate = /^(\d+)\/(\d+)$/.exec(text ?? ''); return rate && Number(rate[2]) ? Number(rate[1]) / Number(rate[2]) : NaN; };
/** Every stream of a file (frames counted when `count`) and the container duration. */
async function probe(path, { ffprobe, signal, count = false }) {
  const text = await run(ffprobe, ['-v', 'error', ...(count ? ['-count_frames'] : []), '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames:format=duration', '-of', 'json', path],
    { signal, timeoutMs: LOBBY_MEDIA_DERIVE_LIMITS.probeTimeoutMs, failCode: 'lobby_media_probe_failed' });
  let parsed; try { parsed = JSON.parse(text.toString('utf8')); } catch { fail('lobby_media_probe_failed'); }
  const streams = Array.isArray(parsed?.streams) ? parsed.streams : [], video = streams.find(row => row.codec_type === 'video');
  const width = Number(video?.width), height = Number(video?.height);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 16 || height < 16 || width > 8192 || height > 8192) fail('lobby_media_probe_failed');
  return { width, height, fps: rational(video.r_frame_rate), frames: Number(video.nb_read_frames), codec: video.codec_name, durationS: Number(parsed.format?.duration), hasAudio: streams.some(row => row.codec_type === 'audio') };
}

/**
 * The square around the head and shoulders in source pixels: 62 % of the short side, centred on the neck, the
 * crown 14 % below the top edge. Even numbers so a 4:2:0 source crops on whole chroma samples.
 */
export function lobbyCropFor({ width, height, crown, neckX }) {
  const size = even(Math.min(width, height) * 0.62);
  const centre = Number.isFinite(neckX) ? neckX : width / 2;
  const top = Number.isFinite(crown) ? crown - 0.14 * size : height * 0.06;
  // Clamping to an even edge below width-size keeps the square inside the picture for odd planes too.
  const maxX = width - size - ((width - size) % 2), maxY = height - size - ((height - size) % 2);
  return { x: clamp(even(centre - size / 2), 0, maxX), y: clamp(even(top), 0, maxY), size };
}

/**
 * The key parameters for one compositing setting. The product's own key (clip-fit-measure keyAlpha, the
 * compositor) is a green-dominance band, not a chroma distance; the lobby files use that same band so a dealer
 * looks the same in the lobby as at the table. Softness never collapses to a hard edge (the band divides by it).
 */
export function lobbyKeyParameters(compositing) {
  const key = effectiveDealerCompositing(compositing);
  if (key.mode !== 'green-screen') fail('lobby_media_not_applicable');
  return { threshold: clamp(key.threshold, 0, 1), softness: clamp(key.softness, 0.02, 1), despill: clamp(key.despill, 0, 1) };
}

const num = value => String(Math.round(value * 1e6) / 1e6);
/**
 * The dealer's own colours stop below the lobby's white key (dealer-key-filter.tsx keys a pixel only when every
 * channel is at least .955, 243.5 of 255): a soft knee from 224 tops out at 239.5, so a white shirt or a
 * highlight in a lobby file is never cut out, and only the sheet itself (255) is. Below 224 nothing changes.
 */
export const LOBBY_WHITE_KNEE = Object.freeze({ from: 224, ratio: 0.5 });
const knee = value => `if(lte(${value},${LOBBY_WHITE_KNEE.from}),${value},${LOBBY_WHITE_KNEE.from}+(${value}-${LOBBY_WHITE_KNEE.from})*${LOBBY_WHITE_KNEE.ratio})`;
/**
 * The ffmpeg filter graph for one input: crop, scale, the product key with the table's matte refinement, and either
 * the dealer over the lobby's white sheet (`background: 'white'`, the loop) or with real transparency
 * (`background: 'alpha'`, the still, RGBA). The table's compositor (compositor/compositor.js) is the reference, so
 * a dealer looks the same in the lobby as at the table:
 *
 * - the key: keyAlpha's dominance band (a function of G and max(R, B), which lut2 tabulates once per graph; geq
 *   with the same maths is ~100× slower), clipped to `solid` like Keylight;
 * - the soft matte: `solid` averaged over the compositor's 5-tap cross at 1.5 px (.4 centre, .15 per arm, the
 *   arms bilinear between 1 and 2 px), so hair blends instead of stair-stepping;
 * - the choke: a pixel within 3 px of the screen (green excess above .1) keeps 70 % of its opacity;
 * - the spill: the stored despill on keyed pixels, then G at most max(R, B) + .02 inside the dealer and at most
 *   (R + B) / 2 where the matte is see-through, so no green or yellow-green fringe survives in hair.
 *
 * Not carried over: the compositor's hue shift of surviving green toward the skin tone and its 6 px inward colour
 * pick at the rim; the clamp above already removes the green, and both need per-pixel geq.
 * ffmpeg's chromakey is not used: it measures distance in the UV plane, where every neutral colour (black suit,
 * white shirt) sits about .38 from pure green. extractplanes emits r, g, b in that order whatever the list says.
 */
export function lobbyFilterGraph({ crop, side, compositing, screen = null, background = 'white', pixelFormat = background === 'alpha' ? 'rgba' : 'yuv420p' }) {
  if (background !== 'white' && background !== 'alpha') throw new TypeError('background must be white or alpha');
  const { threshold, softness, despill } = lobbyKeyParameters(compositing);
  const target = even(side);
  // x = G, y = max(R, B), both 0–255: ld(2) is keyAlpha's green coverage k (dominance band × not-black).
  // Quoted expressions keep their commas and semicolons away from the graph parser.
  const keyed = `st(0,clip(((x-y)/max(x,0.255)-${num(threshold)})/${num(softness)},0,1));st(1,clip((x-45.9)/35.7,0,1));st(2,ld(0)*ld(0)*(3-2*ld(0))*ld(1)*ld(1)*(3-2*ld(1)))`;
  const solid = `${keyed};255*clip((0.96-ld(2))/0.92,0,1)`;
  const spill = `${keyed};x+(min(x,y)-x)*${num(despill)}*ld(2)`;
  // 5×5 cross: centre 16/40 = .4, each of the eight arm taps 3/40 (= .15 split over 1 and 2 px).
  const cross = '0 0 3 0 0 0 0 3 0 0 3 3 16 3 3 0 0 3 0 0 0 0 3 0 0';
  // edgeW = 1 − smoothstep(.75, 1, a): 1 where the dealer is see-through, 0 where solid.
  const edge = 'st(0,clip((y/255-0.75)/0.25,0,1));1-ld(0)*ld(0)*(3-2*ld(0))';
  // Un-mixing: a see-through hair pixel is C = a·F + (1 − a)·S over the screen colour S, so its own colour is
  // F = (C − (1 − a)·S) / a. Without it the screen's dark red and blue stay in the fringe as a brown rim (the
  // compositor's inward colour pick does the same job at the table). a is the unsoftened matte, floored at .25 so
  // noise in nearly clear pixels is not amplified.
  const unmix = value => `st(0,max(y/255,0.25));clip((x-(1-ld(0))*${num(value)})/ld(0),0,255)`;
  if (screen !== null && !(Array.isArray(screen) && screen.length === 3 && screen.every(value => Number.isFinite(value) && value >= 0 && value <= 255))) throw new TypeError('screen must be null or [r, g, b]');
  const [sr, sg, sb] = screen ?? [null, null, null];
  const unmixed = (plane, value, name) => value === null ? `[${plane}]null[${name}]` : `[${plane}][s${name}]lut2=c0='${unmix(value)}'[${name}]`;
  const shared = [
    `crop=${crop.size}:${crop.size}:${crop.x}:${crop.y},scale=${target}:${target}:flags=bicubic,setsar=1,format=gbrp,extractplanes=r+g+b[r][g][b]`,
    '[r]split[r0][r1]', '[g]split=3[g0][g1][g2]', '[b]split[b0][b1]',
    // The key and the 3 px screen test read the source as filmed.
    `[r0][b0]lut2=c0='max(x,y)',split[k0][k1]`,
    `[g0][k0]lut2=c0='${solid}',${sr === null ? 'null[s0]' : 'split=4[s0][sur][sug][sub]'}`,
    `[s0]convolution=0m='${cross}':0rdiv=0.025,split[soft][sf]`,
    `[g1][k1]lut2=c0='255*gt(x-y,25.5)',dilation,dilation,dilation[near]`,
    background === 'alpha' ? `[soft][near]lut2=c0='x*(1-0.3*y/255)',split=4[a1][a2][a3][a4]`
      // Over white the lobby keys the sheet back out, and a key on white cannot tell a see-through orange hair from
      // a pale one: a soft edge would stay as a pale halo. The white file's edge is therefore hard (smoothstep over
      // .35–.65 of the matte), with un-mixed colours on it, and the sheet around it is exactly 255.
      : `[soft][near]lut2=c0='st(0,clip((x*(1-0.3*y/255)/255-0.35)/0.3,0,1));255*ld(0)*ld(0)*(3-2*ld(0))',split=3[a1][a2][a3]`,
    // Colour: un-mixed from the screen, then the spill clean-up.
    unmixed('r1', sr, 'ur'), unmixed('g2', sg, 'ug'), unmixed('b1', sb, 'ub'),
    '[ur]split=3[ur0][ur1][R0]', '[ub]split=3[ub0][ub1][B0]',
    `[ur0][ub0]lut2=c0='max(x,y)',split=3[m0][m1][m2]`,
    `[ur1][ub1]lut2=c0='(x+y)/2'[h]`,
    `[ug][m0]lut2=c0='${spill}'[gs]`,
    // cap = mix(max(R, B) + 5.1, (R + B) / 2, edgeW) as max + 5.1 − (max + 5.1 − mean)·edgeW, in two-input steps.
    `[m1][h]lut2=c0='clip(x+5.1-y,0,255)'[d]`,
    // edgeW reads the softened matte before the choke, as the compositor does.
    `[d][sf]lut2=c0='x*(${edge})'[e]`,
    `[m2][e]lut2=c0='clip(x+5.1-y,0,255)'[cap]`,
    `[gs][cap]lut2=c0='min(x,y)'[G0]`,
  ];
  if (background === 'alpha') {
    // Colour where the matte is fully clear is zeroed: invisible, and the PNG compresses better.
    const own = `if(gt(y,0),${knee('x')},0)`;
    return [...shared, `[G0][a1]lut2=c0='${own}'[G]`, `[B0][a2]lut2=c0='${own}'[B]`, `[R0][a3]lut2=c0='${own}'[R]`,
      `[G][B][R][a4]mergeplanes=0x00102030:gbrap,format=${pixelFormat}`].join(';');
  }
  const overWhite = `${knee('x')}*y/255+255-y`;
  return [...shared, `[G0][a1]lut2=c0='${overWhite}'[G]`, `[B0][a2]lut2=c0='${overWhite}'[B]`, `[R0][a3]lut2=c0='${overWhite}'[R]`,
    `[G][B][R]mergeplanes=0x001020:gbrp,format=${pixelFormat}`].join(';');
}

/**
 * The screen colour behind the dealer in one RGB frame: the per-channel median of the pixels the product key clears
 * completely (sampled every 7th pixel), or null when fewer than 500 are found (no screen to un-mix from).
 */
export function screenColour(rgb, width, height, compositing) {
  const { threshold, softness } = lobbyKeyParameters(compositing), channels = [[], [], []];
  for (let p = 0; p < width * height * 3; p += 21) {
    if (keyAlpha(rgb[p], rgb[p + 1], rgb[p + 2], threshold, softness) > 0) continue;
    channels[0].push(rgb[p]); channels[1].push(rgb[p + 1]); channels[2].push(rgb[p + 2]);
  }
  if (channels[0].length < 500) return null;
  return channels.map(values => values.sort((a, b) => a - b)[values.length >> 1]);
}

async function readLimited(path, max, code) {
  if ((await stat(path)).size > max) fail(code);
  return readFile(path);
}

/**
 * Derive the lobby still (720² RGBA PNG) and loop (540² silent H.264, ≤ 4 s) from a base loop file. `metadata` is the
 * base loop's classification. Temporary files go in `dir` (the caller's) or in a directory of its own that is
 * removed afterwards. Returns {still, loop, crop, measure, warnings}; throws coded errors.
 */
export async function deriveLobbyMediaFiles({ basePath, metadata, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', signal, dir } = {}) {
  let compositing;
  try { compositing = effectiveDealerCompositing(metadata?.compositing); } catch { fail('lobby_media_not_applicable'); }
  if (compositing.mode !== 'green-screen') fail('lobby_media_not_applicable');
  const own = !dir, work = dir ?? await mkdtemp(join(tmpdir(), 'croupier-lobby-media-'));
  try {
    const base = await probe(basePath, { ffprobe, signal });
    const frameBytes = base.width * base.height * 3;
    const first = await run(ffmpeg, ['-loglevel', 'error', '-i', basePath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { signal, maxBytes: frameBytes });
    if (first.length !== frameBytes) fail('lobby_media_decode_failed', 422, { detail: 'first frame truncated' });
    const measured = measureFrame(first, base.width, base.height), warnings = [];
    if (!measured.ok) warnings.push('lobby_media_crop_fallback');
    const crop = lobbyCropFor({ width: base.width, height: base.height, ...(measured.ok ? { crown: measured.crown, neckX: measured.neckX } : {}) });
    const screen = screenColour(first, base.width, base.height, compositing);
    const stillPath = join(work, 'lobby-still.png'), loopPath = join(work, 'lobby-loop.mp4');
    const { still: stillSide, loop: loopSide, loopMaxMs } = LOBBY_MEDIA_PLANE;
    // The still carries its matte (RGBA PNG, lossless): the lobby paints its room behind the dealer, so the hair edge
    // must be transparency, not white, and no JPEG 4:2:0 chroma block may sit on it.
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-i', basePath, '-frames:v', '1', '-vf', lobbyFilterGraph({ crop, side: stillSide, compositing, screen, background: 'alpha' }),
      '-c:v', 'png', '-pred', 'mixed', '-compression_level', '9', stillPath], { signal });
    const seconds = Number.isFinite(base.durationS) && base.durationS > 0 ? Math.min(loopMaxMs / 1000, base.durationS) : loopMaxMs / 1000;
    await run(ffmpeg, ['-y', '-loglevel', 'error', '-i', basePath, '-t', num(seconds), '-an', '-vf', lobbyFilterGraph({ crop, side: loopSide, compositing, screen }),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', loopPath], { signal });
    const stillBytes = await readLimited(stillPath, LOBBY_MEDIA_DERIVE_LIMITS.maxStillBytes, 'lobby_media_still_too_large');
    const loopBytes = await readLimited(loopPath, LOBBY_MEDIA_DERIVE_LIMITS.maxLoopBytes, 'lobby_media_loop_too_large');
    // The loop's timing is read back from the written file (counted frames), so the saved record matches the bytes.
    const loop = await probe(loopPath, { ffprobe, signal, count: true });
    if (loop.hasAudio || loop.width !== loopSide || loop.height !== loopSide || !(loop.fps > 0) || !Number.isSafeInteger(loop.frames) || loop.frames < 1) fail('lobby_media_probe_failed');
    return {
      still: { bytes: stillBytes, contentType: 'image/png', width: stillSide, height: stillSide },
      loop: { bytes: loopBytes, contentType: 'video/mp4', width: loopSide, height: loopSide, video: { fps: loop.fps, frames: loop.frames, durationMs: loop.frames / loop.fps * 1000, hasAudio: false } },
      crop, measure: { ok: measured.ok, crown: measured.crown ?? null, neckX: measured.ok ? measured.neckX : null }, warnings,
    };
  } finally {
    if (own) await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * The engine's deriver over private Blob media. `privateMediaFile(source, inspect, options)` is the store's
 * withVerifiedPrivateMediaFile: the callback copies the verified descriptor's bytes to a private temporary file
 * this module owns, so ffmpeg never opens the shared cache path. One derivation at a time (ffmpeg is CPU-bound).
 */
export function createLobbyMediaDeriver({ privateMediaFile, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', tempRoot = tmpdir(), totalMs = LOBBY_MEDIA_DERIVE_LIMITS.totalMs } = {}) {
  if (typeof privateMediaFile !== 'function') throw new TypeError('privateMediaFile required');
  if (!Number.isSafeInteger(totalMs) || totalMs < 1) throw new TypeError('totalMs must be a positive integer');
  let busy = false;
  const source = record => ({ provider: 'vercel-blob', pathname: record.pathname, sha256: record.sha256, size: record.size, contentType: record.contentType });
  return Object.freeze({
    get busy() { return busy; },
    async derive({ record, signal: callerSignal } = {}) {
      if (busy) fail('lobby_media_busy', 503);
      busy = true;
      // One deadline for the whole derivation, and the caller's own abort, end every ffmpeg run and the copy.
      const deadline = new AbortController(), timer = setTimeout(() => deadline.abort(timedOut()), totalMs);
      const relay = () => deadline.abort(cancelled());
      callerSignal?.addEventListener('abort', relay, { once: true });
      const signal = deadline.signal;
      let dir;
      try {
        if (callerSignal?.aborted) throw cancelled();
        dir = await mkdtemp(join(tempRoot, 'croupier-lobby-media-'));
        const basePath = join(dir, 'base.mp4');
        await privateMediaFile(source(record), async handle => {
          await pipeline(handle.createReadStream({ autoClose: false, start: 0 }), createWriteStream(basePath, { flags: 'wx' }), { signal });
        }, { signal });
        return await deriveLobbyMediaFiles({ basePath, metadata: record.classification, ffmpeg, ffprobe, signal, dir });
      } catch (error) {
        // A copy aborted by the deadline surfaces as the stream's AbortError; name the cause.
        if (signal.aborted && error?.code !== 'lobby_media_timeout' && error?.code !== 'lobby_media_cancelled') throw abortError(signal);
        throw error;
      } finally {
        clearTimeout(timer); callerSignal?.removeEventListener('abort', relay);
        busy = false;
        if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },
  });
}
