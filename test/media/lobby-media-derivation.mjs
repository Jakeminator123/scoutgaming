import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, rm, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deriveLobbyMediaFiles, createLobbyMediaDeriver, lobbyCropFor, lobbyKeyParameters, lobbyFilterGraph, LOBBY_MEDIA_DERIVE_LIMITS } from '../../packages/presentation/server/lobby-media-derivation.mjs';
import { SOURCE_W, SOURCE_H, measureFrame } from '../../packages/presentation/contracts/clip-fit-measure.mjs';
import { syntheticDealer, emptyGreen } from '../fixtures/synthetic-dealer.mjs';

// Real encoding through ffmpeg (on PATH in CI and in the engine image). The base loop is the synthetic 1080×1920
// dealer on green (head, neck, dark torso, green rail); the lobby files must show him opaque on white.
const ffmpegAvailable = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true }); return true; } catch { return false; } })();
const skip = !ffmpegAvailable && 'ffmpeg missing';
const ppm = rgb => Buffer.concat([Buffer.from(`P6\n${SOURCE_W} ${SOURCE_H}\n255\n`), rgb]);
async function encode(dir, name, frames) {
  for (const [index, rgb] of frames.entries()) await writeFile(join(dir, `${name}-${index}.ppm`), ppm(rgb));
  const video = join(dir, `${name}.mp4`);
  execFileSync('ffmpeg', ['-v', 'error', '-framerate', '24', '-start_number', '0', '-i', join(dir, `${name}-%d.ppm`), '-frames:v', String(frames.length), '-c:v', 'libx264', '-threads', '2', '-pix_fmt', 'yuv420p', video], { windowsHide: true, timeout: 60000 });
  return video;
}
const probe = path => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height', '-of', 'json', path], { windowsHide: true }).toString('utf8')).streams;
const rgbOf = (path, side) => { const out = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true, maxBuffer: side * side * 3 + 1024 }); assert.equal(out.length, side * side * 3); return out; };
const pixel = (rgb, side, x, y) => { const p = (Math.round(y) * side + Math.round(x)) * 3; return [rgb[p], rgb[p + 1], rgb[p + 2]]; };
const idle = compositing => ({ label: 'base', dealerId: 'test', eventId: 'idle.ready', kind: 'idle', role: 'standard', situation: '', notes: '', playback: 'loop', ...(compositing ? { compositing } : {}) });

test('the key parameters are the product key, clamped, and an alpha take has no green to replace', () => {
  assert.deepEqual(lobbyKeyParameters(undefined), { threshold: 0.23, softness: 0.15, despill: 0 }, 'the product default (dealer-compositing)');
  assert.deepEqual(lobbyKeyParameters({ mode: 'green-screen', threshold: 0.4, softness: 0.25, despill: 0.5 }), { threshold: 0.4, softness: 0.25, despill: 0.5 });
  assert.deepEqual(lobbyKeyParameters({ mode: 'green-screen', threshold: 1, softness: 0.001, despill: 1 }), { threshold: 1, softness: 0.02, despill: 1 }, 'softness never collapses to a hard edge');
  assert.throws(() => lobbyKeyParameters({ mode: 'alpha' }), error => error.code === 'lobby_media_not_applicable' && error.statusCode === 422);
  const graph = lobbyFilterGraph({ crop: { x: 204, y: 26, size: 670 }, side: 540 });
  assert.match(graph, /^crop=670:670:204:26,scale=540:540/); assert.match(graph, /format=yuv420p$/); assert.doesNotMatch(graph, /chromakey/);
});

test('the lobby square sits on the head and shoulders, falls back without a crown and stays inside the picture', () => {
  // 1080 × 0.62 = 669.6: rounded to the even 670 (H.264 needs even sides; the crop then scales to 720 and 540).
  assert.deepEqual(lobbyCropFor({ width: 1080, height: 1920, crown: 120, neckX: 540 }), { x: 206, y: 26, size: 670 });
  assert.deepEqual(lobbyCropFor({ width: 1080, height: 1920 }), { x: 206, y: 116, size: 670 }, 'no measure: centred, 6 % from the top');
  assert.deepEqual(lobbyCropFor({ width: 1080, height: 1920, crown: 30, neckX: 20 }), { x: 0, y: 0, size: 670 });
  assert.deepEqual(lobbyCropFor({ width: 1080, height: 1920, crown: 1900, neckX: 1070 }), { x: 410, y: 1250, size: 670 });
  const odd = lobbyCropFor({ width: 1081, height: 1921, crown: 1900, neckX: 1080 });
  assert.ok(odd.x % 2 === 0 && odd.y % 2 === 0 && odd.size % 2 === 0 && odd.x + odd.size <= 1081 && odd.y + odd.size <= 1921, JSON.stringify(odd));
});

test('a base loop becomes a white-backed lobby still and a silent square loop', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lobby-media-'));
  try {
    const rest = syntheticDealer(), basePath = await encode(dir, 'base', Array(6).fill(rest));
    const result = await deriveLobbyMediaFiles({ basePath, metadata: idle() });
    assert.deepEqual(result.warnings, []); assert.equal(result.measure.ok, true);
    const { crop } = result;
    assert.equal(crop.size, 670);
    assert.ok(result.measure.crown > crop.y && result.measure.crown < crop.y + crop.size, 'the head is inside the square');
    assert.equal(result.still.contentType, 'image/jpeg'); assert.deepEqual([...result.still.bytes.subarray(0, 2)], [0xff, 0xd8]);
    const stillPath = join(dir, 'still.jpg'), loopPath = join(dir, 'loop.mp4');
    await writeFile(stillPath, result.still.bytes); await writeFile(loopPath, result.loop.bytes);
    assert.deepEqual(probe(stillPath).map(({ width, height }) => [width, height]), [[720, 720]]);
    const streams = probe(loopPath);
    assert.deepEqual(streams.map(row => [row.codec_type, row.codec_name, row.width, row.height]), [['video', 'h264', 540, 540]], 'one H.264 stream, no audio');
    const { video } = result.loop;
    assert.equal(video.hasAudio, false); assert.equal(video.fps, 24);
    assert.ok(video.frames >= 1 && video.frames <= 96, `frames ${video.frames}`);
    assert.equal(video.durationMs, video.frames / video.fps * 1000);
    assert.ok(result.still.bytes.length <= LOBBY_MEDIA_DERIVE_LIMITS.maxStillBytes && result.loop.bytes.length <= LOBBY_MEDIA_DERIVE_LIMITS.maxLoopBytes);
    // The green is white, and the dealer stays opaque: his dark suit is not lightened by the key.
    const still = rgbOf(stillPath, 720), measured = measureFrame(rest), at = (x, y) => pixel(still, 720, (x - crop.x) * 720 / crop.size, (y - crop.y) * 720 / crop.size);
    for (const [x, y] of [[2, 2], [717, 2], [2, 717], [717, 717]]) assert.ok(pixel(still, 720, x, y).every(value => value > 230), `corner ${x},${y}: ${pixel(still, 720, x, y)}`);
    const neck = at(measured.neckX, measured.neckY);
    assert.ok(neck[1] <= Math.max(neck[0], neck[2]), `the neck is not green: ${neck}`);
    assert.ok(at(measured.neckX, measured.neckY + 200).every(value => value < 70), `the torso stays dark: ${at(measured.neckX, measured.neckY + 200)}`);
    const loopFrame = rgbOf(loopPath, 540);
    assert.ok(pixel(loopFrame, 540, 3, 3).every(value => value > 230), `loop corner ${pixel(loopFrame, 540, 3, 3)}`);
    // Without a measurable dealer the square falls back to the centre; an alpha take is not derived.
    const emptyPath = await encode(dir, 'empty', [emptyGreen(), emptyGreen()]);
    const empty = await deriveLobbyMediaFiles({ basePath: emptyPath, metadata: idle(), dir });
    assert.deepEqual(empty.warnings, ['lobby_media_crop_fallback']); assert.deepEqual(empty.crop, { x: 206, y: 116, size: 670 }); assert.equal(empty.measure.ok, false);
    await assert.rejects(deriveLobbyMediaFiles({ basePath, metadata: idle({ mode: 'alpha' }) }), error => error.code === 'lobby_media_not_applicable');
    await assert.rejects(deriveLobbyMediaFiles({ basePath: join(dir, 'missing.mp4'), metadata: idle() }), error => error.code === 'lobby_media_probe_failed' && error.detail.length <= 400);
    await assert.rejects(deriveLobbyMediaFiles({ basePath, metadata: idle(), ffprobe: join(dir, 'no-such-ffprobe') }), error => error.code === 'lobby_media_decoder_unavailable' && error.statusCode === 503);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the engine deriver copies verified bytes to its own file and derives one base loop at a time', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lobby-media-'));
  try {
    const basePath = await encode(dir, 'base', Array(6).fill(syntheticDealer()));
    const record = { pathname: 'croupier/media/dealers/test/base.mp4', sha256: 'a'.repeat(64), size: 1, contentType: 'video/mp4', classification: idle() };
    const opened = [];
    const privateMediaFile = async (source, inspect) => {
      opened.push(source.pathname); const handle = await open(basePath, 'r');
      try { return await inspect(handle); } finally { await handle.close(); }
    };
    const deriver = createLobbyMediaDeriver({ privateMediaFile, tempRoot: dir });
    const first = deriver.derive({ record });
    assert.equal(deriver.busy, true);
    await assert.rejects(deriver.derive({ record }), error => error.code === 'lobby_media_busy' && error.statusCode === 503);
    const result = await first;
    assert.equal(deriver.busy, false); assert.deepEqual(opened, [record.pathname]);
    assert.equal(result.loop.width, 540); assert.equal(result.still.width, 720);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(deriver.derive({ record, signal: controller.signal }), error => error.code === 'lobby_media_cancelled' && error.statusCode === 408);
    assert.equal(deriver.busy, false);
    const slow = createLobbyMediaDeriver({ privateMediaFile, tempRoot: dir, totalMs: 1 });
    await assert.rejects(slow.derive({ record }), error => error.code === 'lobby_media_timeout' && error.statusCode === 422);
    assert.equal(slow.busy, false);
    assert.throws(() => createLobbyMediaDeriver({}), TypeError);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
