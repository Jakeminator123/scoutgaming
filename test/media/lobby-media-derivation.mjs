import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, rm, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deriveLobbyMediaFiles, createLobbyMediaDeriver, lobbyCropFor, lobbyKeyParameters, lobbyFilterGraph, screenColour, LOBBY_WHITE_KNEE, LOBBY_MEDIA_DERIVE_LIMITS } from '../../packages/presentation/server/lobby-media-derivation.mjs';
import { SOURCE_W, SOURCE_H, measureFrame } from '../../packages/presentation/contracts/clip-fit-measure.mjs';
import { syntheticDealer, emptyGreen } from '../fixtures/synthetic-dealer.mjs';

// Real encoding through ffmpeg (on PATH in CI and in the engine image). The base loop is the synthetic 1080×1920
// dealer on green (head, neck, dark torso, green rail); the lobby still shows him opaque on transparency, the loop on white.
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
const frameOf = (path, side, format, n) => { const out = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', format, '-'], { windowsHide: true, maxBuffer: side * side * n + 1024 }); assert.equal(out.length, side * side * n); return out; };
const rgbOf = (path, side) => frameOf(path, side, 'rgb24', 3), rgbaOf = (path, side) => frameOf(path, side, 'rgba', 4);
const pixel = (rgb, side, x, y, n = 3) => { const p = (Math.round(y) * side + Math.round(x)) * n; return [...rgb.subarray(p, p + n)]; };
const idle = compositing => ({ label: 'base', dealerId: 'test', eventId: 'idle.ready', kind: 'idle', role: 'standard', situation: '', notes: '', playback: 'loop', ...(compositing ? { compositing } : {}) });

test('the key parameters are the product key, clamped, and an alpha take has no green to replace', () => {
  assert.deepEqual(lobbyKeyParameters(undefined), { threshold: 0.23, softness: 0.15, despill: 0 }, 'the product default (dealer-compositing)');
  assert.deepEqual(lobbyKeyParameters({ mode: 'green-screen', threshold: 0.4, softness: 0.25, despill: 0.5 }), { threshold: 0.4, softness: 0.25, despill: 0.5 });
  assert.deepEqual(lobbyKeyParameters({ mode: 'green-screen', threshold: 1, softness: 0.001, despill: 1 }), { threshold: 1, softness: 0.02, despill: 1 }, 'softness never collapses to a hard edge');
  assert.throws(() => lobbyKeyParameters({ mode: 'alpha' }), error => error.code === 'lobby_media_not_applicable' && error.statusCode === 422);
  const graph = lobbyFilterGraph({ crop: { x: 204, y: 26, size: 670 }, side: 540 });
  assert.match(graph, /^crop=670:670:204:26,scale=540:540/); assert.match(graph, /format=yuv420p$/); assert.doesNotMatch(graph, /chromakey/);
  // The table compositor's 5-tap cross (.4 centre, .15 per arm at 1.5 px) and 3 px choke, at full output resolution.
  assert.match(graph, /convolution=0m='0 0 3 0 0 0 0 3 0 0 3 3 16 3 3 0 0 3 0 0 0 0 3 0 0':0rdiv=0.025/); assert.match(graph, /dilation,dilation,dilation/);
  const alpha = lobbyFilterGraph({ crop: { x: 204, y: 26, size: 670 }, side: 720, background: 'alpha', screen: [40, 190, 60] });
  assert.match(alpha, /scale=720:720/); assert.match(alpha, /mergeplanes=0x00102030:gbrap,format=rgba$/); assert.match(alpha, /\*190\)/, 'the screen colour is un-mixed');
  assert.throws(() => lobbyFilterGraph({ crop: { x: 0, y: 0, size: 10 }, side: 10, background: 'black' }), TypeError);
  assert.throws(() => lobbyFilterGraph({ crop: { x: 0, y: 0, size: 10 }, side: 10, screen: [1, 2] }), TypeError);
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

test('the screen colour is the median of the pixels the key clears, and absent without a screen', () => {
  assert.deepEqual(screenColour(syntheticDealer(), SOURCE_W, SOURCE_H), [40, 190, 60]);
  const grey = new Uint8Array(SOURCE_W * SOURCE_H * 3).fill(128);
  assert.equal(screenColour(grey, SOURCE_W, SOURCE_H), null);
});

/** The synthetic dealer with orange spikes of hair around the head, each soft-edged over the screen like filmed
 * hair, and a white shirt patch on the torso. */
function hairyDealer() {
  const rgb = syntheticDealer(), screen = [40, 190, 60], hair = [255, 120, 0];
  for (let y = 60; y < 360; y++) for (let x = 330; x < 750; x++) {
    const dx = (x - 540) / 100, dy = (y - 235) / 115, r = Math.hypot(dx, dy), angle = Math.atan2(dy, dx);
    if (r < 0.95 || y > 300) continue;
    // Twelve spikes; coverage falls off across a spike's width and towards its tip, so the edge is see-through.
    const across = Math.abs(Math.sin(angle * 6)), reach = 1.35 - 0.3 * across;
    const cover = Math.max(0, Math.min(1, (reach - r) / 0.12)) * Math.max(0, Math.min(1, (0.8 - across) / 0.3));
    if (!cover) continue;
    const p = (y * SOURCE_W + x) * 3;
    for (let c = 0; c < 3; c++) rgb[p + c] = Math.round(cover * hair[c] + (1 - cover) * screen[c]);
  }
  for (let y = 600; y < 700; y++) for (let x = 360; x < 440; x++) { const p = (y * SOURCE_W + x) * 3; rgb[p] = rgb[p + 1] = rgb[p + 2] = 252; }
  return rgb;
}

test('hair keeps a soft, un-mixed edge with no green, and the white loop never reaches the lobby key', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lobby-media-'));
  try {
    const basePath = await encode(dir, 'hair', Array(4).fill(hairyDealer()));
    const result = await deriveLobbyMediaFiles({ basePath, metadata: idle() });
    const stillPath = join(dir, 'still.png'), loopPath = join(dir, 'loop.mp4');
    await writeFile(stillPath, result.still.bytes); await writeFile(loopPath, result.loop.bytes);
    const still = rgbaOf(stillPath, 720), loop = rgbOf(loopPath, 540), { crop } = result;
    const toStill = (x, y) => [(x - crop.x) * 720 / crop.size, (y - crop.y) * 720 / crop.size];
    let soft = 0, softRed = 0, visible = 0;
    for (let y = 0; y < 720; y++) for (let x = 0; x < 720; x++) {
      const [r, g, b, a] = pixel(still, 720, x, y, 4);
      if (!a) continue;
      visible++;
      assert.ok(g <= Math.max(r, b) + 6, `no green survives at ${x},${y}: ${[r, g, b, a]}`);
      if (a > 10 && a < 120) { soft++; softRed += r; }
    }
    assert.ok(visible > 1000);
    // The see-through hair edge keeps the hair's red: mixed with the screen's dark red it averages ≈ 67 here, un-mixed ≈ 130.
    assert.ok(soft > 1000, `the hair edge is soft (${soft} see-through pixels)`); assert.ok(softRed / soft > 110, `un-mixed edge red ${softRed / soft}`);
    const top = LOBBY_WHITE_KNEE.from + (255 - LOBBY_WHITE_KNEE.from) * LOBBY_WHITE_KNEE.ratio;
    const shirt = pixel(still, 720, ...toStill(400, 650), 4);
    assert.equal(shirt[3], 255); assert.ok(shirt.slice(0, 3).every(value => value <= top + 1), `the shirt stays below the key: ${shirt}`);
    const loopShirt = pixel(loop, 540, ...toStill(400, 650).map(value => value * 540 / 720));
    assert.ok(loopShirt.every(value => value <= 243), `the loop's shirt stays below the lobby key (243.5): ${loopShirt}`);
    // Over white the edge is hard, and the dealer's pixels in it are not green. (H.264's 4:2:0 chroma leaves a faint
    // tint in the sheet next to the edge; the lobby filter's one-pixel choke takes that.)
    for (let y = 0; y < 540; y++) for (let x = 0; x < 540; x++) {
      const [r, g, b] = pixel(loop, 540, x, y);
      if (Math.min(r, g, b) < 200) assert.ok(g <= Math.max(r, b) + 10, `no green in the loop at ${x},${y}: ${[r, g, b]}`);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a base loop becomes a transparent lobby still and a white-backed silent square loop', { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lobby-media-'));
  try {
    const rest = syntheticDealer(), basePath = await encode(dir, 'base', Array(6).fill(rest));
    const result = await deriveLobbyMediaFiles({ basePath, metadata: idle() });
    assert.deepEqual(result.warnings, []); assert.equal(result.measure.ok, true);
    const { crop } = result;
    assert.equal(crop.size, 670);
    assert.ok(result.measure.crown > crop.y && result.measure.crown < crop.y + crop.size, 'the head is inside the square');
    assert.equal(result.still.contentType, 'image/png'); assert.deepEqual([...result.still.bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const stillPath = join(dir, 'still.png'), loopPath = join(dir, 'loop.mp4');
    await writeFile(stillPath, result.still.bytes); await writeFile(loopPath, result.loop.bytes);
    assert.deepEqual(probe(stillPath).map(({ width, height }) => [width, height]), [[720, 720]]);
    const streams = probe(loopPath);
    assert.deepEqual(streams.map(row => [row.codec_type, row.codec_name, row.width, row.height]), [['video', 'h264', 540, 540]], 'one H.264 stream, no audio');
    const { video } = result.loop;
    assert.equal(video.hasAudio, false); assert.equal(video.fps, 24);
    assert.ok(video.frames >= 1 && video.frames <= 96, `frames ${video.frames}`);
    assert.equal(video.durationMs, video.frames / video.fps * 1000);
    assert.ok(result.still.bytes.length <= LOBBY_MEDIA_DERIVE_LIMITS.maxStillBytes && result.loop.bytes.length <= LOBBY_MEDIA_DERIVE_LIMITS.maxLoopBytes);
    // The green is transparent, and the dealer stays opaque: his dark suit is not lightened by the key.
    const still = rgbaOf(stillPath, 720), measured = measureFrame(rest), at = (x, y) => pixel(still, 720, (x - crop.x) * 720 / crop.size, (y - crop.y) * 720 / crop.size, 4);
    for (const [x, y] of [[2, 2], [717, 2], [2, 717], [717, 717]]) assert.equal(pixel(still, 720, x, y, 4)[3], 0, `corner ${x},${y} is clear`);
    const neck = at(measured.neckX, measured.neckY), torso = at(measured.neckX, measured.neckY + 200);
    assert.equal(neck[3], 255); assert.ok(neck[1] <= Math.max(neck[0], neck[2]), `the neck is not green: ${neck}`);
    assert.equal(torso[3], 255); assert.ok(torso.slice(0, 3).every(value => value < 70), `the torso stays dark: ${torso}`);
    const loopFrame = rgbOf(loopPath, 540);
    assert.ok(pixel(loopFrame, 540, 3, 3).every(value => value > 250), `loop corner is the white sheet: ${pixel(loopFrame, 540, 3, 3)}`);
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
