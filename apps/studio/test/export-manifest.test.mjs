// Exportens JSON-manifest: scen och vy, git, koordinatfiler med sha256 för JSON-texten, media med
// sha256, rutor, längd och ffmpeg-argument (lib/export/plan.mjs buildManifest, render.mjs readSceneBundle).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST_SCHEMA, buildManifest, ffmpegArgs, framePlan } from '../lib/export/plan.mjs';
import { readSceneBundle, viewSize } from '../lib/export/render.mjs';

// Scenen och dess delar ligger som fixtur (test/fixtures/studio-root); readSceneBundle tar roten som argument.
const root = fileURLToPath(new URL('./fixtures/studio-root/', import.meta.url));
const sha = text => createHash('sha256').update(text).digest('hex');

test('koordinatfilerna i manifestet har sha256 för exakt JSON-texten', async () => {
  const { scene, docs, coordinates } = await readSceneBundle(root, 'palma-man-boden');
  assert.equal(scene.id, 'palma-man-boden');
  assert.deepEqual(coordinates.map(row => `${row.kind}:${row.id}`),
    ['scene:palma-man-boden', 'background:palma-photo-front-v1', 'table:olive-blackjack-v1', 'chair:lounge-chair-v1', 'dealer:palma-man']);
  for (const row of coordinates) {
    const text = readFileSync(join(root, ...row.file.split('/')), 'utf8');
    assert.equal(row.sha256, sha(text), row.file);
    assert.equal(row.bytes, Buffer.byteLength(text));
    assert.match(row.file, /^coordinates\/(scenes|backgrounds|tables|chairs|dealers)\/[a-z0-9-]+\.json$/);
  }
  assert.equal(docs.dealer.id, 'palma-man');
  await assert.rejects(readSceneBundle(root, '../scenes/x'), /Ogiltigt id/);
});

test('vyns mått: scenens export för scenens egen vy, annars vyns standard', async () => {
  const { scene } = await readSceneBundle(root, 'palma-man-boden');
  assert.deepEqual(viewSize(scene, 'desktop'), [1920, 1080]);
  assert.deepEqual(viewSize(scene, 'mobile'), [1080, 1920]);
  assert.deepEqual(viewSize({ view: 'mobile', export: { width: 720, height: 1280 } }, 'mobile'), [720, 1280]);
});

test('manifestet bär allt som gav filen och överlever JSON', () => {
  const plan = framePlan({ totalFrames: 797, width: 1920, height: 1080, from: '24f', to: '72f', half: true });
  const args = ffmpegArgs({ plan, output: 'workspace/exports/2026-11-05/x.mp4' });
  const manifest = buildManifest({
    scene: { id: 'palma-man-boden', label: 'Palma-mannen i boden' }, view: 'desktop', plan,
    git: { head: 'e2fe94eb6faa7de0f4059a0f812e8b3c970cf029', branch: 'jakob/claude-video-studio-1105', coordinatesDirty: false },
    coordinates: [{ kind: 'scene', id: 'palma-man-boden', file: 'coordinates/scenes/palma-man-boden.json', sha256: 'a'.repeat(64), bytes: 10 }],
    media: { files: [{ path: 'dealers/palma-man/clips/palma-man_idle.mp4', declaredSha256: 'b'.repeat(64), sha256: 'b'.repeat(64), size: 1, requested: true, status: 'ok' }], index: null },
    ffmpeg: { args }, output: { mp4: '2026-11-05/x.mp4', size: 123, sha256: 'c'.repeat(64) },
    probe: { video: { codec: 'h264', pixFmt: 'yuv420p', width: 960, height: 540, fps: 24, frames: 48 }, audio: null },
    timeline: { durationFrames: 797, durationMs: 797000 / 24, items: [{ index: 0, slot: 'idle.ready/', path: 'p', startFrame: 0, endFrame: 120, hasAudio: false, extra: 'utelämnas' }], warnings: [] },
    audio: [{ path: 'd/win.mp4', sha256: 'd'.repeat(64), slot: 'speak.other/win', startFrame: 599, endFrame: 677, delayMs: 1, offsetSec: 0, durationSec: 3.25, file: 'C:/hemlig/sökväg.mp4' }],
    createdAt: '2026-11-05T01:00:00.000Z',
  });
  const back = JSON.parse(JSON.stringify(manifest));
  assert.equal(back.schema, MANIFEST_SCHEMA);
  assert.deepEqual(back.scene, { id: 'palma-man-boden', label: 'Palma-mannen i boden' });
  assert.equal(back.view, 'desktop');
  assert.equal(back.git.head, 'e2fe94eb6faa7de0f4059a0f812e8b3c970cf029');
  assert.deepEqual(back.frames, { fps: 24, count: 48, from: 24, to: 72, total: 797, partial: true, durationMs: 2000, width: 960, height: 540, renderWidth: 1920, renderHeight: 1080, half: true });
  assert.equal(back.coordinates[0].sha256, 'a'.repeat(64));
  assert.equal(back.media.files[0].status, 'ok');
  assert.deepEqual(back.ffmpeg.args, args);
  assert.equal(back.timeline.items[0].extra, undefined, 'bara tidslinjens nyckelfält');
  assert.equal(back.audio[0].file, undefined, 'absoluta sökvägar följer inte med ljudet');
  assert.equal(back.audio[0].delayMs, 1);
  assert.deepEqual(back.warnings, []);
});
