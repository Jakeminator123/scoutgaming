// Server-side klippassning: decode a clip and its dealer's base loop with ffmpeg (on PATH in the engine image)
// and measure the clip's placement with the browser-safe maths in contracts/clip-fit-measure.mjs. Frames are
// read at quarter resolution for cut detection (streamed, never held whole) and at full resolution only for
// the few frames that are measured: each measurement point's still frames (stillWindow), measured as they
// arrive and reduced to one median fit with the dead zone (fitFromMeasures). The result is a saved fit plus the
// plain facts behind it; persistence is the caller's (Admin's classify write with CAS). Nothing here approves a picture.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measureFrame, frameDiff, detectCuts, segmentsOf, leadOf, stillWindow, fitFromMeasures, clipFitFromSegments, FIT_MEASURE_WINDOW, IDENTITY_FIT } from '../contracts/clip-fit-measure.mjs';
import { clipFitEligible } from '../contracts/clip-fit-status.mjs';

// totalMs bounds one whole measurement (clip, base loop and every sibling read) so a request never outlives its caller.
// maxMeasuredFrames bounds the measurement points of one clip; each point reads at most FIT_MEASURE_WINDOW frames.
export const CLIP_FIT_MEASURE_LIMITS = Object.freeze({ maxFrames: 28_800, maxMeasuredFrames: 16, timeoutMs: 180_000, totalMs: 150_000, probeTimeoutMs: 20_000, maxStderr: 16 * 1024 });
const fail = (code, statusCode = 422) => { throw Object.assign(Error(code), { code, statusCode }); };
const cancelled = () => Object.assign(Error('clip_fit_cancelled'), { code: 'clip_fit_cancelled', statusCode: 408 });
const timedOut = () => Object.assign(Error('clip_fit_timeout'), { code: 'clip_fit_timeout', statusCode: 422 });
/** The abort reason when it carries a code of its own (the overall deadline), otherwise a cancellation. */
const abortError = signal => signal?.reason?.code === 'clip_fit_timeout' ? signal.reason : cancelled();

/** Run a decoder and hand its stdout to `sink` in frame-sized pieces. Rejects on exit code, timeout or abort. */
function decode(bin, args, { frameBytes, onFrame, signal, timeoutMs = CLIP_FIT_MEASURE_LIMITS.timeoutMs, maxFrames = CLIP_FIT_MEASURE_LIMITS.maxFrames }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let pending = Buffer.alloc(0), frames = 0, stderr = '', done = false;
    const finish = error => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); if (error) { child.kill(); reject(error); } else resolve(frames); };
    const abort = () => finish(abortError(signal));
    const timer = setTimeout(() => finish(timedOut()), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    child.stderr.on('data', chunk => { if (stderr.length < CLIP_FIT_MEASURE_LIMITS.maxStderr) stderr += chunk.toString('utf8'); });
    child.stdout.on('data', chunk => {
      if (done) return;
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let offset = 0;
      while (pending.length - offset >= frameBytes) {
        if (++frames > maxFrames) return finish(Object.assign(Error('clip_fit_frame_limit'), { code: 'clip_fit_frame_limit', statusCode: 422 }));
        try { onFrame(pending.subarray(offset, offset + frameBytes), frames - 1); } catch (error) { return finish(error); }
        offset += frameBytes;
      }
      pending = offset ? Buffer.from(pending.subarray(offset)) : pending;
    });
    child.on('error', error => finish(Object.assign(Error('clip_fit_decoder_unavailable'), { code: 'clip_fit_decoder_unavailable', statusCode: 503, cause: error })));
    child.on('close', code => {
      if (done) return;
      if (code !== 0) return finish(Object.assign(Error('clip_fit_decode_failed'), { code: 'clip_fit_decode_failed', statusCode: 422, detail: stderr.slice(0, 400) }));
      if (pending.length) return finish(Object.assign(Error('clip_fit_decode_truncated'), { code: 'clip_fit_decode_truncated', statusCode: 422 }));
      finish();
    });
  });
}
function collect(bin, args, { signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '', stderr = '', done = false;
    const finish = (error, value) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); if (error) { child.kill(); reject(error); } else resolve(value); };
    const abort = () => finish(abortError(signal));
    const timer = setTimeout(() => finish(timedOut()), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', chunk => { if (out.length < 65536) out += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { if (stderr.length < CLIP_FIT_MEASURE_LIMITS.maxStderr) stderr += chunk.toString('utf8'); });
    child.on('error', error => finish(Object.assign(Error('clip_fit_decoder_unavailable'), { code: 'clip_fit_decoder_unavailable', statusCode: 503, cause: error })));
    child.on('close', code => code === 0 ? finish(null, out) : finish(Object.assign(Error('clip_fit_probe_failed'), { code: 'clip_fit_probe_failed', statusCode: 422, detail: `exit ${code}: ${stderr.slice(0, 400)}` })));
  });
}

/** Width, height and the container's frame rate of the first video stream. */
export async function probeVideo(path, { ffprobe = 'ffprobe', signal } = {}) {
  const text = await collect(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,nb_frames', '-of', 'json', path], { signal, timeoutMs: CLIP_FIT_MEASURE_LIMITS.probeTimeoutMs });
  let stream; try { stream = JSON.parse(text).streams?.[0]; } catch { fail('clip_fit_probe_failed'); }
  const width = Number(stream?.width), height = Number(stream?.height);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 16 || height < 16 || width > 8192 || height > 8192) fail('clip_fit_probe_failed');
  const rate = /^(\d+)\/(\d+)$/.exec(stream.r_frame_rate ?? '');
  const fps = rate && Number(rate[2]) ? Number(rate[1]) / Number(rate[2]) : null;
  const frames = Number.isSafeInteger(Number(stream.nb_frames)) ? Number(stream.nb_frames) : null;
  return { width, height, fps, frames };
}

const lowSize = ({ width, height }) => ({ width: Math.max(16, Math.round(width / 4)), height: Math.max(16, Math.round(height / 4)) });
/** Every frame at quarter resolution, streamed: the per-frame difference to the previous frame plus the first and last frames. */
async function lowPass(path, plane, { ffmpeg, signal, expectedFrames }) {
  const low = lowSize(plane), frameBytes = low.width * low.height * 3, diffs = [];
  let previous = null, first = null;
  // Passthrough keeps one output frame per input frame, so indices match the select=eq(n,…) reads and the server timing.
  const frames = await decode(ffmpeg, ['-loglevel', 'error', '-i', path, '-vf', `scale=${low.width}:${low.height}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { frameBytes, signal, maxFrames: expectedFrames + 1, onFrame(frame, index) {
      const copy = Buffer.from(frame);
      if (index === 0) first = copy;
      diffs.push(previous ? frameDiff(previous, copy, low.width, low.height, 2) : 0);
      previous = copy;
    } });
  return { frames, diffs, first, last: previous, low };
}
async function firstLowFrame(path, plane, { ffmpeg, signal }) {
  const low = lowSize(plane), frameBytes = low.width * low.height * 3;
  let first = null;
  await decode(ffmpeg, ['-loglevel', 'error', '-i', path, '-frames:v', '1', '-vf', `scale=${low.width}:${low.height}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { frameBytes, signal, maxFrames: 1, onFrame(frame) { first = Buffer.from(frame); } });
  if (!first) fail('clip_fit_decode_failed');
  return { first, low };
}
/** Selected frames at quarter resolution in one pass (segment boundaries for matching against siblings). */
async function lowFramesAt(path, plane, indices, { ffmpeg, signal }) {
  const low = lowSize(plane), frameBytes = low.width * low.height * 3, wanted = [...new Set(indices)].sort((a, b) => a - b), result = new Map();
  if (!wanted.length) return result;
  await decode(ffmpeg, ['-loglevel', 'error', '-i', path, '-vf', `select=${wanted.map(index => `eq(n\\,${index})`).join('+')},scale=${low.width}:${low.height}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { frameBytes, signal, maxFrames: wanted.length, onFrame(frame, position) { result.set(wanted[position], Buffer.from(frame)); } });
  if (result.size !== wanted.length) fail('clip_fit_decode_truncated');
  return result;
}
/** The body measures of the selected full-resolution frames in one decoding pass (ffmpeg select, frames passed
 * through unchanged). Each frame is measured as it arrives and never held. */
async function measuredFrames(path, plane, indices, { ffmpeg, signal }) {
  const wanted = [...new Set(indices)].sort((a, b) => a - b).slice(0, CLIP_FIT_MEASURE_LIMITS.maxMeasuredFrames * FIT_MEASURE_WINDOW);
  const result = new Map();
  if (!wanted.length) return result;
  const frameBytes = plane.width * plane.height * 3;
  await decode(ffmpeg, ['-loglevel', 'error', '-i', path, '-vf', `select=${wanted.map(index => `eq(n\\,${index})`).join('+')}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { frameBytes, signal, maxFrames: wanted.length, onFrame(frame, position) { result.set(wanted[position], measureFrame(frame, plane.width, plane.height)); } });
  if (result.size !== wanted.length) fail('clip_fit_decode_truncated');
  return result;
}
/** How a point was read, for its segment's source: the frames behind the median and a fit dropped as noise. */
const pointNote = (window, point) => `${point.frames > 1 ? ` · median av ${point.frames} rutor ${Math.min(...window)}–${Math.max(...window)}` : ''}${point.settled ? ' · inom mätbruset, som basloopen' : ''}`;

/** The pose at each end of a clip for measurement: rest and silent gestures start and end in VILA; actions declare theirs. */
export function measurementPoses(metadata) {
  if (metadata.kind === 'action') return { start: metadata.startPose ?? null, end: metadata.endPose ?? null };
  return { start: 'VILA', end: 'VILA' };
}

const SAME_FRAME = 1.2;
/**
 * A REDO segment has no frame of its own to measure (the dealer sits at the shoe). The block's frame comes from a
 * sibling clip that ends in VILA (pos1-v, pos1-iv, redo_till_vila…): the sibling's last segment is measured at its
 * VILA end (the median over its still frames, with the dead zone), and lends that fit to every REDO segment of
 * this clip that starts or ends on the same frame as that segment (the factory shares REDO keyframes between takes). `sibling.path` may be a string or an async function
 * that produces the file on demand; siblings are read until every REDO segment has a donor.
 */
async function borrowFromSiblings(clipPath, segments, low, plane, reference, siblings, { ffmpeg, ffprobe, signal, log }) {
  const boundaries = await lowFramesAt(clipPath, plane, segments.flatMap(row => [row.from, row.to]), { ffmpeg, signal });
  const same = (a, b) => frameDiff(a, b, low.width, low.height, 2) < SAME_FRAME;
  const donors = new Map();
  for (const sibling of siblings) {
    if (donors.size === segments.length) break;
    if (!sibling?.timing || sibling.metadata?.endPose !== 'VILA') continue;
    let path;
    try { path = typeof sibling.path === 'function' ? await sibling.path() : sibling.path; } catch { continue; }
    try {
      const info = await probeVideo(path, { ffprobe, signal });
      if (info.width !== plane.width || info.height !== plane.height) continue;
      const pass = await lowPass(path, plane, { ffmpeg, signal, expectedFrames: sibling.timing.frameCount });
      if (pass.frames !== sibling.timing.frameCount) continue;
      const cuts = detectCuts(pass.diffs), [from, to] = segmentsOf(pass.frames, cuts).at(-1);
      const edges = await lowFramesAt(path, plane, [from, to], { ffmpeg, signal });
      const matching = segments.filter(row => !donors.has(row) && [edges.get(from), edges.get(to)].some(edge => same(edge, boundaries.get(row.from)) || same(edge, boundaries.get(row.to))));
      if (!matching.length) continue;
      const window = stillWindow(pass.diffs, to, [from, to]), measures = await measuredFrames(path, plane, window, { ffmpeg, signal });
      const point = fitFromMeasures(reference, window.map(index => measures.get(index)));
      if (!point) continue;
      const label = sibling.label ?? sibling.metadata.label;
      for (const row of matching) donors.set(row, { fit: point.fit, ...(point.settled ? { noise: point.measured } : {}), ratios: point.ratios, source: `REDO: ärvs från ${label} ruta ${to}${pointNote(window, point)}`, sibling: { label, frame: to } });
      log(`REDO: ärver från ${label} ruta ${to}`);
    } catch (error) { if (error?.code === 'clip_fit_cancelled' || error?.code === 'clip_fit_timeout' || signal?.aborted) throw error; }
  }
  return donors;
}

/**
 * Measure one clip file against the base loop file. `clip.metadata` is the saved classification, `clip.timing`
 * the server's media timing ({fps, frameCount}) and `frame` the dealer's frame (contracts: dealerFitFrame).
 * `siblings` are the dealer's REDO→VILA clips that may lend a REDO segment its frame (see borrowFromSiblings).
 * Returns {sourceFit, plane, lead, cuts, asBase, segments, reference, warnings}; throws coded errors.
 */
export async function measureClipFitFiles({ clipPath, referencePath, clip, frame = IDENTITY_FIT, siblings = [], ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', signal, log = () => {} }) {
  const metadata = clip?.metadata, timing = clip?.timing;
  if (!clipFitEligible(metadata)) fail('clip_fit_not_applicable');
  if (!timing || !Number.isFinite(timing.fps) || timing.fps <= 0 || !Number.isSafeInteger(timing.frameCount) || timing.frameCount < 1 || timing.frameCount > CLIP_FIT_MEASURE_LIMITS.maxFrames) fail('clip_fit_timing_required');
  const [clipInfo, referenceInfo] = await Promise.all([probeVideo(clipPath, { ffprobe, signal }), probeVideo(referencePath, { ffprobe, signal })]);
  if (clipInfo.width !== referenceInfo.width || clipInfo.height !== referenceInfo.height) fail('clip_fit_plane_mismatch');
  const plane = { width: clipInfo.width, height: clipInfo.height, fps: timing.fps };
  const isReference = clip.isReference === true;
  // The base loop's first frame is the reference every measure is read against.
  const reference = (await measuredFrames(referencePath, plane, [0], { ffmpeg, signal })).get(0);
  if (!reference.ok) fail('clip_fit_reference_unmeasurable');
  const low = await lowPass(clipPath, plane, { ffmpeg, signal, expectedFrames: timing.frameCount });
  if (low.frames !== timing.frameCount) fail('clip_fit_frame_mismatch');
  const baseLow = isReference ? low.first : (await firstLowFrame(referencePath, plane, { ffmpeg, signal })).first;
  const poses = measurementPoses(metadata), warnings = [];
  // A silent gesture made on the base loop, or a rest clip that starts on the base loop's own frame, is drawn exactly like the base loop.
  const sameStart = frameDiff(low.first, baseLow, low.low.width, low.low.height, 2) < 1.2;
  const asBase = isReference || (metadata.kind !== 'action' && poses.start === 'VILA' && poses.end === 'VILA' && sameStart);
  const cuts = asBase ? [] : detectCuts(low.diffs), segments = segmentsOf(low.frames, cuts), lead = asBase ? 0 : leadOf(segments, poses.start);
  const measureAt = segments.map(([from, to], j) => {
    const last = j === segments.length - 1;
    return j === 0 && poses.start === 'VILA' ? from : last && poses.end === 'VILA' ? to : j > 0 && (!last || segments.length > 2) ? from : null;
  });
  // The block's first frame after a skipped keyframe continues the keyframe's pose: measured only when no sibling lends its frame.
  const afterLead = lead > 0 ? segments.findIndex(([from]) => from === lead) : -1;
  const wanted = [...new Set([...measureAt.filter(index => index !== null), ...(afterLead >= 0 && measureAt[afterLead] === null ? [lead] : [])])];
  const capped = wanted.length > CLIP_FIT_MEASURE_LIMITS.maxMeasuredFrames;
  if (capped) warnings.push(`fler än ${CLIP_FIT_MEASURE_LIMITS.maxMeasuredFrames} mätrutor: bara de första mäts, övriga segment ärver inom klippet`);
  // Each measured point is read on the still frames next to it in its own segment, measured in one decoding pass.
  const windows = new Map(asBase ? [] : wanted.slice(0, CLIP_FIT_MEASURE_LIMITS.maxMeasuredFrames)
    .map(at => [at, stillWindow(low.diffs, at, segments.find(([from, to]) => at >= from && at <= to))]));
  const measures = asBase ? new Map() : await measuredFrames(clipPath, plane, [...windows.values()].flat(), { ffmpeg, signal });
  if (!asBase && metadata.kind === 'action' && (!poses.start || !poses.end)) warnings.push('poskedjan är inte angiven: bara klippets rutor i VILA kan mätas');
  const measurePoint = (at, note = '') => {
    const window = windows.get(at), frames = window.map(index => measures.get(index)), point = fitFromMeasures(reference, frames);
    const shown = frames.find(m => m?.ok && m.headWidth > 0);
    if (!point) { warnings.push(shown ? `ruta ${at}: kroppsmåtten gav ingen skala` : `ruta ${at}: dealern hittades inte i bild`); return { fit: null, source: `VILA ruta ${at} omätbar` }; }
    return { fit: point.fit, ...(point.settled ? { noise: point.measured } : {}), ratios: point.ratios, source: `VILA ruta ${at}${note}${pointNote(window, point)}`,
      measured: { rail: shown.rail, crown: shown.crown, headWidth: shown.headWidth, headHeight: shown.headHeight, neckX: shown.neckX, neckY: shown.neckY, cut: shown.cut } };
  };
  const rows = segments.map(([from, to], j) => {
    const at = measureAt[j];
    if (asBase) return { from, to, fit: null, source: isReference ? 'referens' : metadata.kind === 'speech' ? 'tyst gest på basloopen: som basloopen' : 'samma ruta som basloopen: som basloopen' };
    if (at !== null && !windows.has(at)) return { from, to, fit: null, source: 'omätt: över mätrutegränsen' };
    if (at === null) return { from, to, fit: null, source: 'REDO' };
    return { from, to, ...measurePoint(at) };
  });
  // REDO segments (no VILA frame of their own, outside a skipped keyframe lead) take the block's frame from a sibling.
  const redo = rows.filter(row => !asBase && !row.fit && row.source === 'REDO' && !(lead > 0 && row.from < lead));
  const borrowed = [];
  if (redo.length && siblings.length) {
    const donors = await borrowFromSiblings(clipPath, redo, low.low, plane, reference, siblings, { ffmpeg, ffprobe, signal, log });
    for (const row of redo) {
      const donor = donors.get(row);
      if (!donor) continue;
      row.fit = { ...donor.fit }; row.ratios = donor.ratios; row.source = donor.source; row.inherited = true; if (donor.noise) row.noise = donor.noise;
      borrowed.push({ from: row.from, to: row.to, ...donor.sibling });
    }
  }
  // Without a donor, the segment right after the keyframe is measured on its own first frame (the pose continues there).
  const fallback = afterLead >= 0 ? rows[afterLead] : null;
  if (fallback && !fallback.fit && fallback.source === 'REDO' && windows.has(lead)) Object.assign(fallback, measurePoint(lead, ' (blockets första ruta efter nyckelrutan)'));
  if (redo.some(row => !row.fit && row.source === 'REDO')) warnings.push('REDO-rutor utan syskonklipp som delar deras ruta i VILA; de ärver inom klippet eller lämnas oförändrade');
  const built = clipFitFromSegments({ plane, frames: low.frames, lead, cuts, segments: rows, frame, asBase });
  log(`${metadata.label ?? clipPath}: ${low.frames} rutor, klippningar ${cuts.join(',') || '–'}, lead ${lead}${asBase ? ', som basloopen' : ''}`);
  return { sourceFit: built.sourceFit, plane, lead, cuts, asBase, ...(borrowed.length ? { borrowed } : {}), segments: built.segments.map((row, index) => ({ ...row, ...(rows[index].measured ? { measured: rows[index].measured } : {}) })),
    frame: built.frame, reference: { rail: reference.rail, crown: reference.crown, headWidth: reference.headWidth, headHeight: reference.headHeight, neckX: reference.neckX, neckY: reference.neckY, cut: reference.cut, hands: reference.hands },
    warnings: [...warnings, ...built.warnings] };
}

/**
 * The engine's measurer over private Blob media. `privateMediaFile(record, inspect, options)` is the store's
 * withVerifiedPrivateMediaFile: the callback receives the verified open descriptor and copies its bytes to a
 * private temporary file this module owns, so ffmpeg never opens the shared cache path. One measurement at a time.
 */
export function createClipFitMeasurer({ privateMediaFile, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', tempRoot = tmpdir(), totalMs = CLIP_FIT_MEASURE_LIMITS.totalMs } = {}) {
  if (typeof privateMediaFile !== 'function') throw new TypeError('privateMediaFile required');
  if (!Number.isSafeInteger(totalMs) || totalMs < 1) throw new TypeError('totalMs must be a positive integer');
  let busy = false;
  const source = record => ({ provider: 'vercel-blob', pathname: record.pathname, sha256: record.sha256, size: record.size, contentType: record.contentType });
  async function copyOut(record, target, signal) {
    await privateMediaFile(source(record), async handle => {
      await pipeline(handle.createReadStream({ autoClose: false, start: 0 }), createWriteStream(target, { flags: 'wx' }), { signal });
    }, { signal });
  }
  const timingOf = row => ({ fps: row.mediaTiming.video.fps, frameCount: row.mediaTiming.video.frameCount });
  return Object.freeze({
    get busy() { return busy; },
    /** `siblings`: the dealer's VILA-ending records (with mediaTiming) in preference order; each is fetched only when needed. */
    async measure({ record, reference, frame, isReference = false, siblings = [], signal: callerSignal } = {}) {
      if (busy) fail('studio_clip_fit_busy', 503);
      busy = true;
      // One deadline for the whole measurement, and the caller's own abort, end every decoder and copy.
      const deadline = new AbortController(), timer = setTimeout(() => deadline.abort(timedOut()), totalMs);
      const relay = () => deadline.abort(cancelled());
      callerSignal?.addEventListener('abort', relay, { once: true });
      const signal = deadline.signal;
      let dir;
      try {
        if (callerSignal?.aborted) throw cancelled();
        dir = await mkdtemp(join(tempRoot, 'croupier-clip-fit-'));
        const clipPath = join(dir, 'clip.mp4'), referencePath = isReference ? clipPath : join(dir, 'reference.mp4');
        await copyOut(record, clipPath, signal);
        if (!isReference) await copyOut(reference, referencePath, signal);
        const lazy = siblings.filter(row => row?.mediaTiming?.video && row.id !== record.id).map((row, index) => ({ label: row.classification.label, metadata: row.classification, timing: timingOf(row),
          path: async () => { const target = join(dir, `sibling-${index}.mp4`); await copyOut(row, target, signal); return target; } }));
        return await measureClipFitFiles({ clipPath, referencePath, frame, siblings: lazy, ffmpeg, ffprobe, signal,
          clip: { metadata: record.classification, timing: timingOf(record), isReference } });
      } catch (error) {
        // A copy aborted by the deadline surfaces as the stream's AbortError; name the cause.
        if (signal.aborted && error?.code !== 'clip_fit_timeout' && error?.code !== 'clip_fit_cancelled') throw abortError(signal);
        throw error;
      } finally {
        clearTimeout(timer); callerSignal?.removeEventListener('abort', relay);
        busy = false;
        if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },
  });
}
