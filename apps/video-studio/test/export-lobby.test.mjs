// Lobbymedia (capability v47) med motorns egen härledning: grundloop, nyckel, utsnittsmatematiken
// och, när ffmpeg finns, de skrivna filerna (JPEG 720², tyst MP4 540² ≤ 4 s, lobbymedia.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOBBY_MEDIA_FILES, LOBBY_MEDIA_PLANE, baseLoopOf, lobbyCompositing, lobbyCropFor, readLobbyMedia, writeLobbyMedia } from '../lib/export/lobby.mjs';
import { readTools } from '../lib/runway/tools.mjs';
import { SOURCE_H, SOURCE_W } from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { syntheticDealer } from '../../../test/fixtures/synthetic-dealer.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const palma = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'studio-root', 'coordinates', 'dealers', 'palma-man.json'), 'utf8'));
const even = value => 2 * Math.round(value / 2);

test('produktens plan: stillbild 720, loop 540, högst 4 s', () => {
  assert.deepEqual(LOBBY_MEDIA_PLANE, { still: 720, loop: 540, loopMaxMs: 4000 });
  assert.deepEqual(LOBBY_MEDIA_FILES, { still: 'lobbybild.png', loop: 'lobbyloop.mp4', record: 'lobbymedia.json' });
});

test('grundloopen är dealerns idle.ready/-klipp, och nyckeln är dealerfilens som produktens compositing', () => {
  assert.equal(baseLoopOf(palma).path, 'dealers/palma-man/clips/palma-man_idle.mp4');
  const two = { id: 'x', clips: [{ slot: 'idle.ready/', path: 'a.mp4', confirmed: false }, { slot: 'deal.dealer/dealer-up', path: 'b.mp4' }, { slot: 'idle.ready/', path: 'c.mp4', confirmed: true }] };
  assert.equal(baseLoopOf(two).path, 'c.mp4', 'ett bekräftat klipp går före');
  const roles = { id: 'x', clips: [{ slot: 'idle.ready/', path: 'v.mp4', role: 'variant', confirmed: true }, { slot: 'idle.ready/', path: 's.mp4', role: 'standard', confirmed: false }] };
  assert.equal(baseLoopOf(roles).path, 's.mp4', 'standardklippet går före en fackvariant (vilobeteende)');
  assert.equal(baseLoopOf({ id: 'x', clips: [roles.clips[0]] }).path, 'v.mp4', 'bara varianter: den första');
  assert.throws(() => baseLoopOf({ id: 'x', clips: [{ slot: 'deal.dealer/dealer-up', path: 'b.mp4' }] }), error => error.code === 'lobby_media_no_base');
  assert.deepEqual(lobbyCompositing(palma), { mode: 'green-screen', threshold: 0.23, softness: 0.15, despill: 0 });
  assert.deepEqual(lobbyCompositing({ chroma: { threshold: 0.3, softness: 0.2, despill: 0.4 } }), { mode: 'green-screen', threshold: 0.3, softness: 0.2, despill: 0.4 });
});

test('utsnittsmatematiken: 62 % av kortsidan kring halsen, hjässan 14 % ned, jämna tal, inne i bilden', () => {
  // palma-man: motorns mätning av första rutan i palma-man_idle.mp4 gav hjässa 166 och hals x 541,5.
  const crop = lobbyCropFor({ width: 1080, height: 1920, crown: 166, neckX: 541.5 });
  const size = even(1080 * 0.62);
  assert.equal(size, 670);
  assert.deepEqual(crop, { x: even(541.5 - size / 2), y: even(166 - 0.14 * size), size });
  assert.deepEqual(crop, { x: 206, y: 72, size: 670 });
  assert.ok(crop.y < palma.body.crownY && crop.y + crop.size > palma.body.crownY, 'dealerfilens hjässa ligger i rutan');
  assert.deepEqual(lobbyCropFor({ width: 1080, height: 1920 }), { x: 206, y: 116, size: 670 }, 'utan mätning: mitten, 6 % från toppen');
  const edge = lobbyCropFor({ width: 1080, height: 1920, crown: 1900, neckX: 1079 });
  assert.ok(edge.x + edge.size <= 1080 && edge.y + edge.size <= 1920 && edge.x % 2 === 0 && edge.y % 2 === 0);
  // Skalan till planet: 670 → 720 och 540.
  assert.equal(LOBBY_MEDIA_PLANE.still / crop.size > 1, true);
  assert.equal(LOBBY_MEDIA_PLANE.loop / crop.size < 1, true);
});

const tools = readTools(join(root, 'studio.local.json'));
const onPath = name => { try { execFileSync(name, ['-version'], { stdio: 'ignore', windowsHide: true }); return name; } catch { return null; } };
const ffmpeg = tools.ffmpeg ?? onPath('ffmpeg'), ffprobe = tools.ffprobe ?? onPath('ffprobe');
const skip = !(ffmpeg && ffprobe) && 'ffmpeg/ffprobe saknas (studio.local.json tools eller PATH)';

test('lobbymedia skrivs i produktens format ur en syntetisk grundloop', { skip, timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'video-studio-lobby-'));
  try {
    const frames = join(dir, 'frames'), media = join(dir, 'workspace', 'media', 'dealers', 'syntet', 'clips');
    await mkdir(frames, { recursive: true }); await mkdir(media, { recursive: true });
    const ppm = rgb => Buffer.concat([Buffer.from(`P6\n${SOURCE_W} ${SOURCE_H}\n255\n`), rgb]);
    for (let i = 0; i < 6; i++) await writeFile(join(frames, `f-${i}.ppm`), ppm(syntheticDealer()));
    const clip = join(media, 'syntet_idle.mp4');
    execFileSync(ffmpeg, ['-v', 'error', '-framerate', '24', '-start_number', '0', '-i', join(frames, 'f-%d.ppm'), '-frames:v', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip], { windowsHide: true, timeout: 60_000 });
    const dealer = { id: 'syntet', chroma: { threshold: 0.23, softness: 0.15 }, clips: [{ slot: 'idle.ready/', path: 'dealers/syntet/clips/syntet_idle.mp4', sha256: '0'.repeat(64) }] };
    const { record, files } = await writeLobbyMedia({ root: dir, dealer, tools: { ffmpeg, ffprobe } });
    assert.equal(record.capability, 47); assert.equal(record.role, 'portrait'); assert.equal(record.dealerId, 'syntet');
    assert.equal(record.source.path, 'dealers/syntet/clips/syntet_idle.mp4'); assert.match(record.source.sha256, /^[a-f0-9]{64}$/);
    assert.equal(record.source.matches, false, 'en ändrad grundloop syns mot dealerfilens sha256');
    assert.equal(record.measure.ok, true); assert.equal(record.crop.size, 670);
    assert.deepEqual([record.still.width, record.still.height, record.still.contentType], [720, 720, 'image/png']);
    assert.deepEqual([record.loop.width, record.loop.height, record.loop.contentType, record.loop.video.hasAudio], [540, 540, 'video/mp4', false]);
    assert.ok(record.loop.video.durationMs <= 4000 && record.loop.video.frames === 6);
    const still = await readFile(files.still);
    assert.deepEqual([...still.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const probe = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height', '-of', 'json', files.loop], { windowsHide: true }).toString('utf8')).streams;
    assert.deepEqual(probe.map(row => [row.codec_type, row.codec_name, row.width, row.height]), [['video', 'h264', 540, 540]], 'en H.264-ström, inget ljud');
    assert.deepEqual(await readLobbyMedia(dir, 'syntet'), JSON.parse(await readFile(files.record, 'utf8')));
    assert.equal(await readLobbyMedia(dir, '../x'), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
