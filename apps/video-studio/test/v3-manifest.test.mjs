// V3 manifests from the studio's own measurement, validated by the product contract.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateMediaStandardV3 } from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import { readTools } from '../lib/runway/tools.mjs';
import { buildManifestV3, checkManifestV3 } from '../lib/v3/manifest.mjs';
import { factsFromProbe, measureFile, sniffContentType } from '../lib/v3/measure.mjs';

const TOOLS = readTools(fileURLToPath(new URL('../studio.local.json', import.meta.url)));
const HAS_TOOLS = Boolean(TOOLS.ffmpeg && TOOLS.ffprobe);
const image = { sha256: 'c'.repeat(64), size: 5000, contentType: 'image/png', width: 1920, height: 1080 };
const clip = { sha256: 'd'.repeat(64), size: 90000, contentType: 'video/mp4', width: 1080, height: 1920, video: { fps: 24, frames: 48, durationMs: 2000, hasAudio: false } };
const provenance = { recipeId: 'dealer-clip-v2v', recipeVersion: 1, sourceSha256: 'e'.repeat(64) };

test('image and video manifests validate with the scene canvas and provenance', () => {
  const background = buildManifestV3({ kind: 'background', measured: image, assetVersion: 'background-image-cccccccccccc', provenance: { ...provenance, recipeId: 'background-image' } });
  assert.deepEqual(validateMediaStandardV3(background), background);
  assert.deepEqual(background.binding, { sceneCanvas: { width: 1920, height: 1080 } });
  assert.equal('video' in background, false);
  assert.equal(checkManifestV3(background, image).status, 'passed');
  const video = buildManifestV3({ kind: 'dealer-video', measured: clip, assetVersion: 'dealer-clip-v2v-dddddddddddd', provenance });
  assert.deepEqual(video.video, clip.video);
  assert.deepEqual(video.provenance, provenance);
  const checked = checkManifestV3(video, clip, { requireSilent: true });
  assert.equal(checked.checks.find(row => row.id === 'silent').status, 'passed');
  assert.equal(checked.checks.find(row => row.id === 'v3.fps').status, 'passed');
  assert.equal(checked.status, 'unverified'); // dealerVersion/calibration are not bound by a Runway result
});

test('a manifest that disagrees with the measurement fails; invalid input throws', () => {
  const manifest = buildManifestV3({ kind: 'background', measured: image, assetVersion: 'x-1' });
  assert.equal(checkManifestV3(manifest, { ...image, width: 1919 }).status, 'failed');
  const loud = buildManifestV3({ kind: 'dealer-video', measured: { ...clip, video: { ...clip.video, hasAudio: true } }, assetVersion: 'x-2' });
  assert.equal(checkManifestV3(loud, { ...clip, video: { ...clip.video, hasAudio: true } }, { requireSilent: true }).status, 'failed');
  assert.throws(() => buildManifestV3({ kind: 'poster', measured: image, assetVersion: 'x' }), /Okänd V3-typ/);
  assert.throws(() => buildManifestV3({ kind: 'dealer-video', measured: { ...clip, video: null }, assetVersion: 'x-3' }), /V3/);
  assert.throws(() => buildManifestV3({ kind: 'background', measured: image, assetVersion: '../x' }), /assetVersion/);
});

test('content type comes from the bytes and timing from the CFR plan', () => {
  assert.equal(sniffContentType(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')), 'image/png');
  assert.equal(sniffContentType(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom0000')])), 'video/mp4');
  assert.equal(sniffContentType(Buffer.from('RIFF0000WAVEfmt ')), 'audio/wav');
  assert.equal(sniffContentType(Buffer.from('not media at all')), null);
  const facts = factsFromProbe({ streams: [{ codec_type: 'video', width: 1080, height: 1920, avg_frame_rate: '24/1', nb_read_packets: '120' }, { codec_type: 'audio' }], format: { duration: '5.0' } }, 'video/mp4');
  assert.deepEqual(facts.video, { fps: 24, frames: 120, durationMs: 5000, hasAudio: true });
});

test('measureFile on real files (needs ffmpeg/ffprobe)', { skip: !HAS_TOOLS && 'ffmpeg/ffprobe saknas i studio.local.json' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'video-studio-v3-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const mp4 = join(dir, 'clip.mp4'), pngFile = join(dir, 'still.png');
  execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=108x192:r=24:d=2', '-pix_fmt', 'yuv420p', mp4]);
  execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x36:d=1', '-frames:v', '1', pngFile]);
  const video = await measureFile(mp4, TOOLS);
  assert.equal(video.measured.contentType, 'video/mp4');
  assert.deepEqual([video.measured.width, video.measured.height], [108, 192]);
  assert.deepEqual(video.measured.video, { fps: 24, frames: 48, durationMs: 2000, hasAudio: false });
  const manifest = buildManifestV3({ kind: 'dealer-video', measured: video.measured, assetVersion: 'prov-1', provenance });
  assert.equal(checkManifestV3(manifest, video.measured, { requireSilent: true }).checks.every(row => row.status !== 'failed'), true);
  const still = await measureFile(pngFile, TOOLS);
  assert.deepEqual([still.measured.contentType, still.measured.width, still.measured.height], ['image/png', 64, 36]);
  assert.equal('video' in still.measured, false);
});
