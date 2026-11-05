import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { coverRect, loopFrameAt, loopFrameCount, loopPeriodMs, loopSeekSeconds } from '../scene/loop.mjs';
import { validateBackground, validateBackgroundLoop, validateCoordinate } from '../lib/coordinates/validate.mjs';
import { frameTimeMs } from '../lib/export/plan.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const readJson = path => JSON.parse(readFileSync(`${app}/${path}`, 'utf8'));
const LOOP = Object.freeze({ path: 'generated/background/a.mp4', sha256: 'a'.repeat(64), width: 1280, height: 720, fps: 24, frames: 121, durationMs: 5041.667, hasAudio: false });
const background = loop => ({ schemaVersion: 1, kind: 'background', id: 'bg-loop', renderer: 'image', media: { path: 'generated/background/a.png', sha256: 'b'.repeat(64) }, frame: { width: 1920, height: 1080 }, anchors: {}, events: [], loop });

test('loopens ruta: floor((t mod durationMs) · fps / 1000)', () => {
  assert.equal(loopFrameAt(LOOP, 0), 0);
  assert.equal(loopFrameAt(LOOP, 41.6), 0);
  assert.equal(loopFrameAt(LOOP, 41.67), 1);
  assert.equal(loopFrameAt(LOOP, 2500), 60);
  assert.equal(loopFrameAt(LOOP, 5000), 120);
  assert.equal(loopFrameAt(LOOP, 5041.6), 120);
  // Andra varvet börjar om.
  assert.equal(loopFrameAt(LOOP, 5041.667 + 2500), 60);
  assert.equal(loopFrameAt(LOOP, 3 * 5041.667 + 1000), 24);
});

test('gränsfall: exakt durationMs ger ruta 0, negativ eller ogiltig tid ger 0', () => {
  assert.equal(loopFrameAt(LOOP, LOOP.durationMs), 0);
  assert.equal(loopFrameAt(LOOP, 2 * LOOP.durationMs), 0);
  assert.equal(loopFrameAt({ fps: 24, durationMs: 5000 }, 5000), 0); // utan frames: durationMs som period
  assert.equal(loopFrameAt({ fps: 24, durationMs: 5000 }, 4999.9), 119);
  for (const t of [-1, -41.7, -5041.667, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]) assert.equal(loopFrameAt(LOOP, t), 0, String(t));
  assert.equal(loopFrameAt({ ...LOOP, fps: 0 }, 1000), 0);
  assert.equal(loopFrameAt({ ...LOOP, durationMs: 0, frames: undefined }, 1000), 0);
});

test('exportens rutor n · 1000 / fps hamnar på ruta n mod frames, utan dubblerad sista ruta i sömmen', () => {
  for (let n = 0; n < 121 * 3; n++) assert.equal(loopFrameAt(LOOP, frameTimeMs(n, 24)), n % 121, `ruta ${n}`);
  assert.equal(loopPeriodMs(LOOP), 121 * 1000 / 24);
  assert.equal(loopPeriodMs({ fps: 24, frames: 100, durationMs: 5000 }), 5000); // frames stämmer inte: durationMs gäller
  assert.equal(loopFrameCount({ fps: 24, durationMs: 5041.667 }), 121);
  // Rutan blir aldrig större än frames − 1.
  for (let t = 0; t < 10100; t += 7.3) assert.ok(loopFrameAt(LOOP, t) <= 120);
});

test('seektiden är mitten av rutan och aldrig förbi videons slut', () => {
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);
  near(loopSeekSeconds(0, 24), .5 / 24);
  near(loopSeekSeconds(60, 24, 121 / 24), 60.5 / 24);
  near(loopSeekSeconds(120, 24, 121 / 24), 120.5 / 24);
  near(loopSeekSeconds(200, 24, 121 / 24), 120.5 / 24);
  near(loopSeekSeconds(-3, 24), .5 / 24);
});

test('cover: loopen täcker ramen som bilden', () => {
  assert.deepEqual(coverRect(1280, 720, 1920, 1080), [0, 0, 1920, 1080]);
  assert.deepEqual(coverRect(1000, 1000, 1920, 1080), [0, -420, 1920, 1920]);
  assert.deepEqual(coverRect(0, 0, 1920, 1080), [0, 0, 1920, 1080]);
});

test('validatorn godkänner loop-fältet och bakgrunderna i Git', () => {
  assert.doesNotThrow(() => validateBackground(background({ ...LOOP })));
  assert.doesNotThrow(() => validateBackground(background(null)));
  assert.doesNotThrow(() => validateBackground(background(undefined)));
  for (const id of ['rw-bg-loop-a5877b3573-v1', 'rw-bg-loop-e77777300b-v1']) {
    const doc = readJson(`coordinates/backgrounds/${id}.json`);
    assert.doesNotThrow(() => validateCoordinate('background', doc), id);
    assert.equal(doc.loop.hasAudio, false);
    assert.equal(loopFrameAt(doc.loop, doc.loop.durationMs), 0);
  }
  assert.equal(readJson('coordinates/scenes/vera-lounge.json').background, 'rw-bg-loop-a5877b3573-v1');
});

test('validatorn underkänner loop med saknade fält eller ljud', () => {
  for (const key of ['path', 'sha256', 'width', 'height', 'fps', 'frames', 'durationMs', 'hasAudio']) {
    const loop = { ...LOOP }; delete loop[key];
    assert.throws(() => validateBackground(background(loop)), /loop/, `utan ${key}`);
  }
  assert.throws(() => validateBackgroundLoop({ ...LOOP, hasAudio: true }), /hasAudio/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, hasAudio: 'false' }), /hasAudio/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, path: 'generated/background/a.png' }), /mp4/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, path: '../a.mp4' }), /sökväg/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, sha256: 'x' }), /sha256/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, fps: 0 }), /fps/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, frames: 12.5 }), /frames/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, durationMs: -1 }), /durationMs/);
  assert.throws(() => validateBackgroundLoop({ ...LOOP, frames: 240 }), /stämmer inte/);
  assert.throws(() => validateBackground(background('loop.mp4')), /objekt/);
  assert.throws(() => validateBackground({ ...background({ ...LOOP }), renderer: 'three' }), /model|loop/);
});
