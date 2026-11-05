import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, rm, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measureClipFitFiles, createClipFitMeasurer, probeVideo, measurementPoses, CLIP_FIT_MEASURE_LIMITS } from '../../packages/presentation/server/clip-fit-measurement.mjs';
import { SOURCE_W, SOURCE_H } from '../../packages/presentation/contracts/clip-fit-measure.mjs';
import { validateDealerSourceFit } from '../../packages/presentation/contracts/dealer-source-fit.mjs';
import { syntheticDealer } from '../fixtures/synthetic-dealer.mjs';

// Real decoding through ffmpeg (on PATH in CI and in the engine image). Synthetic 1080×1920 frames: the base loop
// at scale 1, a deal take that starts on the rest keyframe and hard-cuts to a block where the dealer is 25 % smaller
// and shifted (a frame difference above the cut threshold, as in the factory's keyframe cuts).
const ffmpegAvailable = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true }); return true; } catch { return false; } })();
const BLOCK = { s: 0.75, rail: 700, shiftX: 120 };
// Halfway between the block and rest: a -v take moves back to VILA without a hard cut.
const RETURNING = { s: 0.875, rail: 760, shiftX: 60 };
const ppm = rgb => Buffer.concat([Buffer.from(`P6\n${SOURCE_W} ${SOURCE_H}\n255\n`), rgb]);
async function encode(dir, name, frames) {
  // Each frame is its own image; the numbered sequence becomes a 24 fps H.264 clip in order.
  for (const [index, rgb] of frames.entries()) await writeFile(join(dir, `${name}-${index}.ppm`), ppm(rgb));
  const video = join(dir, `${name}.mp4`);
  execFileSync('ffmpeg', ['-v', 'error', '-framerate', '24', '-start_number', '0', '-i', join(dir, `${name}-%d.ppm`), '-frames:v', String(frames.length), '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', '-g', '4', video], { windowsHide: true, timeout: 60000 });
  return video;
}
const sha = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const action = (label, poses) => ({ label, dealerId: 'test', eventId: 'deal.player.left', kind: 'action', role: 'standard', situation: 'box0', notes: '', playback: 'once', ...poses });

test('a clip is measured against the base loop: keyframe lead, hard cut, block scale and the dealer frame', { skip: !ffmpegAvailable && 'ffmpeg missing' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clip-fit-'));
  try {
    const rest = syntheticDealer(), small = syntheticDealer(BLOCK);
    const basePath = await encode(dir, 'base', [rest, rest, rest, rest]);
    const dealPath = await encode(dir, 'deal', [rest, small, small, small, small, small, small, small]);
    assert.deepEqual((({ width, height, fps }) => ({ width, height, fps }))(await probeVideo(dealPath)), { width: SOURCE_W, height: SOURCE_H, fps: 24 });
    const frame = { s: 0.9696, tx: 15.2, ty: 9.5 };
    const result = await measureClipFitFiles({ clipPath: dealPath, referencePath: basePath, frame,
      clip: { metadata: action('deal-iv', { startPose: 'VILA', endPose: 'VILA' }), timing: { fps: 24, frameCount: 8 } } });
    assert.deepEqual(result.cuts, [1]); assert.equal(result.lead, 1); assert.equal(result.asBase, false);
    assert.deepEqual(validateDealerSourceFit(result.sourceFit), result.sourceFit);
    assert.equal(result.sourceFit.fits.length, 2);
    const block = result.segments[1];
    assert.match(block.source, /VILA ruta 7/);
    assert.ok(Math.abs(block.fit.s - 1 / BLOCK.s) < 0.04, `block scale ${block.fit.s}`);
    assert.ok(Math.abs(block.fit.s * BLOCK.rail + block.fit.ty - result.reference.rail) < 3, 'the block rail lands on the reference rail');
    assert.ok(Math.abs(block.fit.s * (540 + BLOCK.shiftX) + block.fit.tx - result.reference.neckX) < 4, 'the block neck lands on the reference neck');
    assert.deepEqual(result.sourceFit.fits[1], [block.frameFit.s, block.frameFit.tx, block.frameFit.ty], 'saved in the dealer frame');
    assert.ok(Math.abs(block.frameFit.s - frame.s * block.fit.s) < 1e-3);
    assert.ok(Math.abs(result.segments[0].fit.s - 1) < 0.03, 'the keyframe is the rest frame itself');
    // The base loop measured against itself is the frame; its own first frame is the reference.
    const base = await measureClipFitFiles({ clipPath: basePath, referencePath: basePath, frame, clip: { metadata: action('base', {}), timing: { fps: 24, frameCount: 4 }, isReference: true } });
    assert.equal(base.asBase, true); assert.deepEqual(base.sourceFit.fits, [[0.9696, 15.2, 9.5]]); assert.deepEqual(base.warnings, []);
    // Frame count must match the server timing; another plane cannot be fitted.
    await assert.rejects(measureClipFitFiles({ clipPath: dealPath, referencePath: basePath, clip: { metadata: action('x', {}), timing: { fps: 24, frameCount: 9 } } }), error => error.code === 'clip_fit_frame_mismatch');
    await assert.rejects(measureClipFitFiles({ clipPath: dealPath, referencePath: basePath, clip: { metadata: { ...action('x', {}), eventId: 'transition.scene', situation: 'enter' }, timing: { fps: 24, frameCount: 8 } } }), error => error.code === 'clip_fit_not_applicable');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a REDO→REDO take borrows the block frame from the sibling whose VILA-ending segment shares its REDO frame', { skip: !ffmpegAvailable && 'ffmpeg missing' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clip-fit-'));
  try {
    const rest = syntheticDealer(), small = syntheticDealer(BLOCK), mid = syntheticDealer(RETURNING), other = syntheticDealer({ s: 0.9, rail: 780, shiftX: 250 });
    const basePath = await encode(dir, 'base', [rest, rest, rest, rest]);
    const redoPath = await encode(dir, 'pos1', [small, small, small, small]);
    const siblingPath = await encode(dir, 'pos1-v', [small, small, small, mid, rest]);
    const strangerPath = await encode(dir, 'pos9-v', [other, mid, rest]);
    const timing = frameCount => ({ fps: 24, frameCount });
    const measured = await measureClipFitFiles({ clipPath: redoPath, referencePath: basePath, clip: { metadata: action('pos1', { startPose: 'REDO', endPose: 'REDO' }), timing: timing(4) },
      siblings: [{ label: 'pos9-v', metadata: action('pos9-v', { startPose: 'REDO', endPose: 'VILA' }), timing: timing(3), path: strangerPath },
        { label: 'pos1-v', metadata: action('pos1-v', { startPose: 'REDO', endPose: 'VILA' }), timing: timing(5), path: async () => siblingPath }] });
    assert.deepEqual(measured.borrowed, [{ from: 0, to: 3, label: 'pos1-v', frame: 4 }], 'the stranger starts in another frame; the matching sibling lends its VILA end');
    assert.match(measured.segments[0].source, /ärvs från pos1-v ruta 4/);
    assert.doesNotMatch(measured.segments[0].source, /median/, 'the sibling moves into VILA up to its last frame: only that frame is still');
    assert.ok(Math.abs(measured.segments[0].fit.s - 1) < 0.03, 'the sibling\'s VILA end is the rest frame, so the REDO take reads as the rest frame');
    assert.deepEqual(measured.warnings, []);
    // A keyframe-led -i take: the REDO segment after the cut shares its first frame with the -iv sibling's last segment.
    const iPath = await encode(dir, 'pos1-i', [rest, small, small, small, small]);
    const ivPath = await encode(dir, 'pos1-iv', [rest, small, small, small, small, mid, rest]);
    const led = await measureClipFitFiles({ clipPath: iPath, referencePath: basePath, clip: { metadata: action('pos1-i', { startPose: 'VILA', endPose: 'REDO' }), timing: timing(5) },
      siblings: [{ label: 'pos1-iv', metadata: action('pos1-iv', { startPose: 'VILA', endPose: 'VILA' }), timing: timing(7), path: ivPath }] });
    assert.deepEqual(led.cuts, [1]); assert.equal(led.lead, 1);
    assert.deepEqual(led.borrowed, [{ from: 1, to: 4, label: 'pos1-iv', frame: 6 }]); assert.deepEqual(led.warnings, []);
    const alone = await measureClipFitFiles({ clipPath: redoPath, referencePath: basePath, clip: { metadata: action('pos1', { startPose: 'REDO', endPose: 'REDO' }), timing: timing(4) }, siblings: [{ label: 'pos9-v', metadata: action('pos9-v', { startPose: 'REDO', endPose: 'VILA' }), timing: timing(3), path: strangerPath }] });
    assert.deepEqual(alone.sourceFit.fits, [[1, 0, 0]]); assert.match(alone.warnings.join(' '), /utan syskonklipp/); assert.match(alone.warnings.join(' '), /kunde inte mätas/);
    // Without any sibling, the segment right after the keyframe is measured on its own first frame, where the pose continues.
    const ownFirst = await measureClipFitFiles({ clipPath: iPath, referencePath: basePath, clip: { metadata: action('pos1-i', { startPose: 'VILA', endPose: 'REDO' }), timing: timing(5) } });
    assert.equal(ownFirst.lead, 1); assert.match(ownFirst.segments[1].source, /VILA ruta 1 \(blockets första ruta efter nyckelrutan\)/);
    assert.ok(Math.abs(ownFirst.segments[1].fit.s - 1 / BLOCK.s) < 0.04, `own block scale ${ownFirst.segments[1].fit.s}`); assert.deepEqual(ownFirst.warnings, []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a point is the median over its still frames; a take within the noise of the base loop is saved in the base loop\'s frame', { skip: !ffmpegAvailable && 'ffmpeg missing' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clip-fit-'));
  try {
    const rest = syntheticDealer(), nudged = syntheticDealer({ shiftX: 3 }), small = syntheticDealer(BLOCK);
    const basePath = await encode(dir, 'base', [rest, rest, rest, rest]);
    const frame = { s: 0.9696, tx: 15.2, ty: 9.5 }, timing = frameCount => ({ fps: 24, frameCount });
    // Framed 3 px to the side and otherwise still: measured on its first five frames, inside the dead zone.
    const nudgedPath = await encode(dir, 'nudged', Array(7).fill(nudged));
    const near = await measureClipFitFiles({ clipPath: nudgedPath, referencePath: basePath, frame, clip: { metadata: action('pos1-iv', { startPose: 'VILA', endPose: 'VILA' }), timing: timing(7) } });
    assert.match(near.segments[0].source, /^VILA ruta 0 · median av 5 rutor 0–4 · inom mätbruset, som basloopen$/);
    assert.deepEqual(near.segments[0].fit, { s: 1, tx: 0, ty: 0 }); assert.ok(Math.abs(near.segments[0].noise.tx + 3) <= 1 && Math.abs(near.segments[0].noise.s - 1) < 0.01, JSON.stringify(near.segments[0].noise));
    assert.deepEqual(near.sourceFit.fits, [[0.9696, 15.2, 9.5]], 'saved as the base loop\'s own frame'); assert.deepEqual(near.warnings, []);
    // A real reframing (25 % smaller) keeps its median fit.
    const smallPath = await encode(dir, 'small', Array(7).fill(small));
    const far = await measureClipFitFiles({ clipPath: smallPath, referencePath: basePath, frame, clip: { metadata: action('pos2-iv', { startPose: 'VILA', endPose: 'VILA' }), timing: timing(7) } });
    assert.match(far.segments[0].source, /^VILA ruta 0 · median av 5 rutor 0–4$/); assert.equal(far.segments[0].noise, undefined);
    assert.ok(Math.abs(far.segments[0].fit.s - 1 / BLOCK.s) < 0.04, `scale ${far.segments[0].fit.s}`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the engine measurer copies verified bytes to its own private files, fetches siblings only on demand and measures one clip at a time', { skip: !ffmpegAvailable && 'ffmpeg missing' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clip-fit-'));
  try {
    const rest = syntheticDealer(), small = syntheticDealer(BLOCK), mid = syntheticDealer(RETURNING);
    const files = { base: await encode(dir, 'base', [rest, rest, rest, rest]), clip: await encode(dir, 'clip', [rest, small, small, small]), sibling: await encode(dir, 'sibling', [small, mid, rest]) };
    const records = {};
    for (const [key, path] of Object.entries(files)) {
      const bytes = await readFile(path), id = `10000000-0000-4000-8000-00000000000${Object.keys(records).length + 1}`;
      records[key] = { id, sha256: await sha(path), size: bytes.length, contentType: 'video/mp4', pathname: `croupier/media/dealers/test/review/uploads/${id}/${await sha(path)}.mp4`,
        mediaTiming: { video: { fps: 24, frameCount: key === 'sibling' ? 3 : 4 } }, classification: key === 'base' ? { ...action('base', {}), eventId: 'idle.ready', kind: 'idle', situation: '' } : action(key, key === 'sibling' ? { startPose: 'REDO', endPose: 'VILA' } : { startPose: 'VILA', endPose: 'VILA' }) };
    }
    const opened = [];
    const privateMediaFile = async (record, inspect) => {
      const path = Object.entries(records).find(([, row]) => row.sha256 === record.sha256)?.[0];
      opened.push(path); const handle = await open(files[path], 'r');
      try { return await inspect(handle); } finally { await handle.close(); }
    };
    const measurer = createClipFitMeasurer({ privateMediaFile, tempRoot: dir });
    const first = measurer.measure({ record: records.clip, reference: records.base, frame: { s: 1, tx: 0, ty: 0 }, siblings: [records.sibling] });
    await assert.rejects(measurer.measure({ record: records.clip, reference: records.base }), error => error.code === 'studio_clip_fit_busy' && error.statusCode === 503);
    const result = await first;
    assert.equal(measurer.busy, false);
    assert.deepEqual(result.cuts, [1]); assert.equal(result.lead, 1); assert.equal(result.sourceFit.fits.length, 2);
    assert.deepEqual(opened, ['clip', 'base'], 'a clip with its own VILA frames never fetches a sibling');
    assert.ok(result.segments[1].fit.s > 1.2, 'measured from the clip\'s own VILA end');
    const siblingRun = await measurer.measure({ record: { ...records.clip, classification: action('clip', { startPose: 'REDO', endPose: 'REDO' }) }, reference: records.base, frame: { s: 1, tx: 0, ty: 0 }, siblings: [records.sibling] });
    assert.deepEqual(opened.slice(2), ['clip', 'base', 'sibling'], 'the sibling is fetched when a REDO segment needs it');
    assert.ok(siblingRun.borrowed);
    // The whole measurement has one deadline; the caller's abort ends it too. Both free the lock.
    const slow = createClipFitMeasurer({ privateMediaFile, tempRoot: dir, totalMs: 1 });
    await assert.rejects(slow.measure({ record: records.clip, reference: records.base }), error => error.code === 'clip_fit_timeout' && error.statusCode === 422);
    assert.equal(slow.busy, false);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(measurer.measure({ record: records.clip, reference: records.base, signal: controller.signal }), error => error.code === 'clip_fit_cancelled' && error.statusCode === 408);
    assert.equal(measurer.busy, false);
    assert.equal(CLIP_FIT_MEASURE_LIMITS.maxMeasuredFrames, 16);
    assert.deepEqual(measurementPoses({ kind: 'idle' }), { start: 'VILA', end: 'VILA' });
    assert.deepEqual(measurementPoses({ kind: 'action', startPose: 'REDO' }), { start: 'REDO', end: null });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
