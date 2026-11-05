// Exporten i webbläsaren (lib/export/web.mjs): planen, rutmärket, layouten, rutkön och rutslingan
// med fejkade bilder, tidsstämplarna, ljudets lägen, lagrets sökvägar och manifestet. WebCodecs och
// flikfångsten finns inte i node; de provas i Chrome (README §7).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AUDIO_RATE, MAX_WEB_FRAMES, STAMP_BITS, STAMP_BLOCKS, STAMP_HEIGHT, audioLength, audioSchedule, captureLayout, createFrameQueue, createObjectUrls,
  exportMediaPaths, frameRegions, readStamp, runFrameLoop, stampPattern, takeStamped, videoBitrate, webCoordinateRows, webExportPlan, webManifest, webMediaRows,
} from '../lib/export/web.mjs';
import { MANIFEST_SCHEMA, audioPlan, framePlan } from '../lib/export/plan.mjs';
import { uploadTarget } from '../lib/media/uploads.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const coordinate = (kind, id) => JSON.parse(readFileSync(join(root, 'coordinates', kind, `${id}.json`), 'utf8'));
const palmaScene = coordinate('scenes', 'palma-man-boden'), palmaDealer = coordinate('dealers', 'palma-man');

test('planen: samma tidslinje, rutor och tal som lokalt; 2 s är 48 rutor', () => {
  const full = webExportPlan({ scene: palmaScene, dealer: palmaDealer });
  assert.equal(full.view, 'desktop'); assert.equal(full.ownView, true);
  assert.deepEqual([full.width, full.height], [1920, 1080]);
  assert.equal(full.plan.frames, 797);
  assert.deepEqual(full.audio.map(row => [row.path, row.startFrame, row.endFrame]), [['dealers/palma-man/speech/palma-man_win-sv-1.mp4', 599, 677]]);
  assert.deepEqual(full.plan, framePlan({ totalFrames: 797, fps: 24, width: 1920, height: 1080 }));

  for (const to of [2, '2', '2s', '48f']) {
    const short = webExportPlan({ scene: palmaScene, dealer: palmaDealer, to });
    assert.equal(short.plan.frames, 48, `to=${to}`);
    assert.equal(short.plan.durationMs, 2000);
    assert.deepEqual(short.audio, [], 'före talet: inget ljud');
  }
  const speech = webExportPlan({ scene: palmaScene, dealer: palmaDealer, from: '590f', to: '690f' });
  assert.equal(speech.plan.frames, 100);
  assert.deepEqual(speech.audio, audioPlan(speech.timeline, { fromFrame: 590, toFrame: 690, hasAudio: item => item.hasAudio !== false }));
  assert.equal(speech.audio[0].delayMs, 9 * 1000 / 24);

  const mobile = webExportPlan({ scene: palmaScene, dealer: palmaDealer, view: 'mobile', half: true, to: '24f' });
  assert.deepEqual([mobile.view, mobile.ownView, mobile.width, mobile.height, mobile.plan.outWidth, mobile.plan.outHeight], ['mobile', false, 1080, 1920, 540, 960]);
  assert.throws(() => webExportPlan({ scene: palmaScene, dealer: null }), /ingen tidslinje/);
  assert.throws(() => webExportPlan({ scene: palmaScene, dealer: palmaDealer, from: '800f' }), /Intervallet är tomt/);
  assert.equal(videoBitrate(1920, 1080, 24), Math.round(1920 * 1080 * 24 * 0.25));
});

test('rutmärket: varje ruta läses tillbaka, grannar skiljer två block, och brus eller halvbilder ger null', () => {
  assert.equal(STAMP_BLOCKS, 34);
  const levels = pattern => Array.from(pattern, bit => (bit ? 230 : 18));
  for (const index of [0, 1, 2, 47, 48, 255, 797, 1000, 4095, 40000, MAX_WEB_FRAMES]) assert.equal(readStamp(levels(stampPattern(index))), index);
  for (let index = 0; index < 3000; index++) {
    const a = stampPattern(index), b = stampPattern(index + 1);
    assert.equal(a.reduce((sum, bit, i) => sum + (bit !== b[i] ? 1 : 0), 0), 2, `ruta ${index} → ${index + 1}`);
    assert.equal(readStamp(levels(a)), index);
  }
  const good = levels(stampPattern(123));
  assert.equal(readStamp(new Array(STAMP_BLOCKS).fill(0)), null, 'svart remsa (inget märke än)');
  assert.equal(readStamp(new Array(STAMP_BLOCKS).fill(128)), null, 'grå bild');
  assert.equal(readStamp(good.map((v, i) => (i === 7 ? 128 : v))), null, 'ett block mitt emellan');
  assert.equal(readStamp(good.map((v, i) => (i === 2 + STAMP_BITS + 3 ? good[2 + 3] : v))), null, 'bit och invers lika');
  assert.equal(readStamp(good.slice(1)), null, 'fel antal block');
  assert.throws(() => stampPattern(MAX_WEB_FRAMES + 1), /ryms inte/);
});

test('layouten: 1:1 när fönstret rymmer scenen, annars exakta proportioner på jämna bildpunkter', () => {
  // dpr 1.25, 1600×1000 CSS-px: 1920×1080 + märket ryms under stegraden.
  const one = captureLayout({ width: 1920, height: 1080, viewportWidth: 1600, viewportHeight: 1000, dpr: 1.25, top: 56 });
  assert.equal(one.upscaled, false); assert.equal(one.scale, 1);
  assert.deepEqual([one.physical.width, one.physical.height, one.physical.stamp], [1920, 1080, STAMP_HEIGHT]);
  assert.deepEqual([one.css.width, one.css.height], [1536, 864]);
  assert.equal(one.displayScale, 0.8);
  for (const value of [one.physical.left, one.physical.top]) { assert.ok(Number.isInteger(value) && value % 2 === 0, `${value} jämn`); }
  assert.ok(one.physical.top >= 56 * 1.25 && one.physical.top + 1080 + STAMP_HEIGHT <= 1000 * 1.25);

  // 1080p-skärm, dpr 1: höjden räcker inte, scenen förminskas med exakt 16:9.
  const small = captureLayout({ width: 1920, height: 1080, viewportWidth: 1920, viewportHeight: 940, dpr: 1, top: 56 });
  assert.equal(small.upscaled, true);
  assert.equal(small.physical.width * 1080, small.physical.height * 1920, 'exakt 16:9');
  assert.ok(small.physical.height + STAMP_HEIGHT <= 940 - 56 - 16 && small.physical.width % 2 === 0 && small.physical.height % 2 === 0);
  assert.equal(small.scale, small.physical.width / 1920);

  const mobile = captureLayout({ width: 1080, height: 1920, viewportWidth: 1536, viewportHeight: 760, dpr: 1.25, top: 56 });
  assert.equal(mobile.physical.width * 1920, mobile.physical.height * 1080);
  assert.ok(mobile.upscaled && mobile.physical.height <= (760 - 56 - 16) * 1.25 - STAMP_HEIGHT);
  assert.throws(() => captureLayout({ width: 1920, height: 1080, viewportWidth: 400, viewportHeight: 300, dpr: 1, top: 56 }), /för litet/);
});

test('rektanglarna i en fångad bild: exakta vid 1:1, proportionella när fångsten är skalad, fel form nekas', () => {
  const layout = captureLayout({ width: 1920, height: 1080, viewportWidth: 1600, viewportHeight: 1000, dpr: 1.25, top: 56 });
  const exact = frameRegions({ frameWidth: 1920, frameHeight: 1080 + STAMP_HEIGHT, layout });
  assert.equal(exact.exact, true);
  assert.deepEqual(exact.scene, { x: 0, y: 0, width: 1920, height: 1080 });
  assert.deepEqual(exact.stamp, { x: 0, y: 1080 + STAMP_HEIGHT / 4, width: 1920, height: STAMP_HEIGHT / 2 });
  const scaled = frameRegions({ frameWidth: 960, frameHeight: (1080 + STAMP_HEIGHT) / 2, layout });
  assert.equal(scaled.exact, false);
  assert.deepEqual(scaled.scene, { x: 0, y: 0, width: 960, height: 540 });
  assert.throws(() => frameRegions({ frameWidth: 2560, frameHeight: 1440, layout }), /fel proportioner/);
});

/** Fejkad flik: varje märke som visas ger först en gammal bild, en omärkt bild och sedan rätt bild. */
function fakeTab({ width = 1920, height = 1080 + STAMP_HEIGHT } = {}) {
  const frames = [];
  let current = null;
  const frame = stamp => { const f = { stamp, displayWidth: width, displayHeight: height, closed: false, close() { this.closed = true; } }; frames.push(f); return f; };
  return {
    frames,
    attach(queue) {
      return async index => {
        const previous = current; current = index;
        await Promise.resolve();
        if (previous !== null) queue.push(frame(previous));
        queue.push(frame(null));
        setTimeout(() => queue.push(frame(index)), 0);
      };
    },
  };
}

test('rutslingan med fejkade bilder: 48 rutor för 2 s, rätt ordning, tidsstämpel ruta/24 och gamla bilder stängda', async () => {
  const { plan } = webExportPlan({ scene: palmaScene, dealer: palmaDealer, to: 2 });
  const layout = captureLayout({ width: 1920, height: 1080, viewportWidth: 1600, viewportHeight: 1000, dpr: 1.25, top: 56 });
  const tab = fakeTab();
  const queue = createFrameQueue({ stampOf: f => f.stamp, release: f => f.close() });
  const times = [], added = [];
  const result = await runFrameLoop({
    plan,
    setTime: async ms => { times.push(ms); },
    showStamp: tab.attach(queue),
    takeFrame: index => queue.take(index, 1000),
    addFrame: async (frame, at) => {
      const regions = frameRegions({ frameWidth: frame.displayWidth, frameHeight: frame.displayHeight, layout });
      added.push({ stamp: frame.stamp, ...at, scene: regions.scene }); frame.close();
    },
  });
  assert.equal(result.frames, 48);
  assert.equal(added.length, 48);
  assert.deepEqual(added.map(row => row.stamp), Array.from({ length: 48 }, (_, i) => i), 'exakt rätt märke för varje ruta');
  assert.deepEqual(times, Array.from({ length: 48 }, (_, i) => i * 1000 / 24), 'klockan stegas ruta för ruta');
  for (const [i, row] of added.entries()) {
    assert.equal(row.timestamp, i / 24); assert.equal(row.duration, 1 / 24); assert.equal(row.frame, i);
    assert.deepEqual(row.scene, { x: 0, y: 0, width: 1920, height: 1080 });
  }
  assert.ok(tab.frames.every(f => f.closed), 'varje bild stängs, även gamla och omärkta');
  assert.equal(queue.stats.unstamped, 48);
  assert.equal(queue.stats.stale, 47);
});

test('rutslingan: delintervall räknar tidsstämplar från exportens början; avbrott och tyst flik ger fel', async () => {
  const { plan } = webExportPlan({ scene: palmaScene, dealer: palmaDealer, from: '590f', to: '600f' });
  const tab = fakeTab(), queue = createFrameQueue({ stampOf: f => f.stamp });
  const times = [], stamps = [];
  await runFrameLoop({ plan, setTime: async ms => { times.push(ms); }, showStamp: tab.attach(queue), takeFrame: i => queue.take(i, 1000), addFrame: async (f, at) => { stamps.push([f.stamp, at.timestamp, at.frame]); } });
  assert.deepEqual(times, Array.from({ length: 10 }, (_, i) => (590 + i) * 1000 / 24));
  assert.deepEqual(stamps, Array.from({ length: 10 }, (_, i) => [i, i / 24, 590 + i]));

  const silent = createFrameQueue({ stampOf: f => f.stamp });
  await assert.rejects(runFrameLoop({ plan, setTime: async () => {}, showStamp: () => {}, takeFrame: i => silent.take(i, 20), addFrame: async () => {} }), error => error.code === 'web_export_frame_timeout');

  const abort = new AbortController();
  const stopped = createFrameQueue({ stampOf: f => f.stamp });
  let count = 0;
  await assert.rejects(runFrameLoop({
    plan, signal: abort.signal, setTime: async () => {}, showStamp: i => { stopped.push({ stamp: i, close() {} }); },
    takeFrame: i => stopped.take(i, 1000), addFrame: async () => { if (++count === 3) abort.abort(new Error('avbruten')); },
  }), /avbruten/);
  assert.equal(count, 3);

  const ended = createFrameQueue({ stampOf: f => f.stamp });
  const waiting = ended.take(0, 5000);
  ended.fail(new Error('Delningen av fliken stoppades.'));
  await assert.rejects(waiting, /stoppades/);
  await assert.rejects(ended.take(1), /stoppades/);
});

test('en tappad bild: märket ritas om tills rätt bild kommer, annars fel efter hela tiden', async () => {
  const queue = createFrameQueue({ stampOf: f => f.stamp });
  const refreshed = [];
  // Fliken tappar bilden av ruta 5; först omritningen av märket ger en ny bild.
  const frame = await takeStamped(queue, 5, { stepMs: 10, timeoutMs: 1000, refresh: index => { refreshed.push(index); queue.push({ stamp: null }); queue.push({ stamp: index }); } });
  assert.deepEqual([frame.stamp, refreshed], [5, [5]]);
  let clock = 0;
  const never = createFrameQueue({ stampOf: f => f.stamp });
  await assert.rejects(takeStamped(never, 7, { stepMs: 5, timeoutMs: 20, now: () => clock, refresh: () => { clock += 10; } }),
    error => error.code === 'web_export_frame_timeout' && /ruta 8 inom/.test(error.message));
  const failed = createFrameQueue({ stampOf: f => f.stamp });
  failed.fail(new Error('Delningen av fliken stoppades.'));
  await assert.rejects(takeStamped(failed, 0, { refresh: () => assert.fail('ingen omritning efter fel') }), /stoppades/);
});

test('ljudet: exakt videons längd i 48 kHz och samma lägen som adelay/atrim lokalt, loop modulo klippets längd', () => {
  const { plan, audio } = webExportPlan({ scene: palmaScene, dealer: palmaDealer, from: '590f', to: '690f' });
  assert.equal(AUDIO_RATE, 48000);
  assert.equal(audioLength(plan), 100 / 24 * 48000);
  assert.deepEqual(audioSchedule(audio, () => 3.25), [{ path: 'dealers/palma-man/speech/palma-man_win-sv-1.mp4', when: 9 / 24, offset: 0, duration: 78 / 24, loop: false }]);
  const looped = [{ path: 'x.mp4', delayMs: 0, offsetSec: 7.5, durationSec: 2, loop: true }, { path: 'y.mp4', delayMs: 500, offsetSec: 1, durationSec: 1, loop: false }];
  assert.deepEqual(audioSchedule(looped, path => (path === 'x.mp4' ? 3 : 4)), [
    { path: 'x.mp4', when: 0, offset: 1.5, duration: 2, loop: true },
    { path: 'y.mp4', when: 0.5, offset: 1, duration: 1, loop: false },
  ]);
});

test('lagrets sökvägar: exports/<scen>/<ÅÅÅÅMMDD-HHMMSS>.mp4 och .json, som uppladdningen tar emot', () => {
  const now = new Date(2026, 10, 5, 14, 30, 12);
  const paths = exportMediaPaths('palma-man-boden', { view: 'desktop', ownView: true, now });
  assert.deepEqual(paths, {
    stem: '20261105-143012', mp4: 'exports/palma-man-boden/20261105-143012.mp4', json: 'exports/palma-man-boden/20261105-143012.json',
    download: { mp4: 'palma-man-boden-20261105-143012.mp4', json: 'palma-man-boden-20261105-143012.json' },
  });
  assert.equal(exportMediaPaths('palma-man-boden', { view: 'mobile', ownView: false, now }).mp4, 'exports/palma-man-boden/20261105-143012-mobil.mp4');
  assert.equal(exportMediaPaths('mobil-scen', { view: 'mobile', ownView: true, now }).mp4, 'exports/mobil-scen/20261105-143012.mp4', 'scenens egen mobilvy: inget suffix (som lokalt)');
  const sha256 = 'a'.repeat(64);
  assert.equal(uploadTarget({ path: paths.mp4, sha256, size: 4_000_000, contentType: 'video/mp4' }).key, `croupier/skapa/media/${sha256}.mp4`);
  assert.equal(uploadTarget({ path: paths.json, sha256, size: 20_000, contentType: 'application/json' }).key, `croupier/skapa/media/${sha256}.json`);
  assert.throws(() => uploadTarget({ path: paths.mp4, sha256, size: 201 * 1024 * 1024, contentType: 'video/mp4' }), /större än 200 MB/);
  assert.throws(() => exportMediaPaths('../x', { now }), /Ogiltigt scen-id/);
});

test('objektadresserna: ett nytt manifest efter sparningen återkallar bara det gamla manifestet, aldrig videons källa', () => {
  let next = 0;
  const revoked = [];
  const urls = createObjectUrls({ create: blob => `blob:${blob.kind}-${next++}`, revoke: url => revoked.push(url) });
  // Exporten: videon och manifestet.
  const result = { url: urls.set('video', { kind: 'mp4' }), jsonUrl: urls.set('json', { kind: 'json' }) };
  assert.deepEqual(result, { url: 'blob:mp4-0', jsonUrl: 'blob:json-1' });
  // Spara i lagret: samma video, nytt manifest med storage (som save() i panelen).
  const saved = { ...result, jsonUrl: urls.set('json', { kind: 'json' }) };
  assert.equal(saved.url, 'blob:mp4-0', 'videons src är kvar');
  assert.equal(urls.get('video'), saved.url);
  assert.deepEqual(revoked, ['blob:json-1'], 'bara det gamla manifestet återkallas');
  // Ny export eller lämnad sida: allt återkallas.
  urls.clear();
  assert.deepEqual(revoked.sort(), ['blob:json-1', 'blob:json-2', 'blob:mp4-0']);
  assert.equal(urls.get('video'), null);
});

test('manifestet: samma schema som lokalt, webbläsarens fångst och kodare i stället för ffmpeg', () => {
  const web = webExportPlan({ scene: palmaScene, dealer: palmaDealer, from: '590f', to: '690f' });
  const docs = { background: coordinate('backgrounds', 'palma-photo-front-v1'), table: coordinate('tables', 'olive-blackjack-v1'), chair: coordinate('chairs', 'lounge-chair-v1'), dealer: palmaDealer };
  const win = 'dealers/palma-man/speech/palma-man_win-sv-1.mp4';
  const winSha = palmaDealer.clips.find(clip => clip.path === win).sha256;
  const index = { schemaVersion: 1, generatedAt: '2026-11-05T12:00:00.000Z', files: { [win]: { sha256: winSha, status: 'ok', bytes: 100, measuredBy: 'ffprobe' }, [docs.table.media.path]: { sha256: 'b'.repeat(64), status: 'ok', bytes: 5 } } };
  const media = webMediaRows({ docs, timeline: web.timeline, plan: web.plan, index, requested: new Set([docs.table.media.path]), audio: web.audio });
  const row = path => media.find(item => item.path === path);
  assert.equal(row(win).status, 'ok'); assert.equal(row(win).usedBy, 'timeline');
  assert.equal(row(docs.table.media.path).status, 'sha-mismatch'); assert.equal(row(docs.table.media.path).requested, true);
  assert.ok(media.filter(item => item.status === 'missing').length > 0, 'filer som inte finns i indexet märks');

  const lists = { scene: [{ id: 'palma-man-boden', etag: `"sha256-${'c'.repeat(64)}"`, source: 'repo' }], background: [{ id: 'palma-photo-front-v1', etag: '"blob-etag"', source: 'store' }], table: [], chair: [], dealer: [] };
  const coordinates = webCoordinateRows(lists, palmaScene);
  assert.deepEqual(coordinates.slice(0, 2), [
    { kind: 'scene', id: 'palma-man-boden', source: 'repo', file: 'coordinates/scenes/palma-man-boden.json', etag: `"sha256-${'c'.repeat(64)}"`, sha256: 'c'.repeat(64) },
    { kind: 'background', id: 'palma-photo-front-v1', source: 'store', file: 'croupier/skapa/coordinates/backgrounds/palma-photo-front-v1.json', etag: '"blob-etag"', sha256: null },
  ]);
  const manifest = webManifest({
    scene: palmaScene, view: 'desktop', plan: web.plan, timeline: web.timeline, coordinates, media, indexGeneratedAt: index.generatedAt,
    output: { mp4: 'exports/palma-man-boden/20261105-143012.mp4', size: 1234, sha256: 'd'.repeat(64) }, audio: web.audio.map(segment => ({ ...segment, channels: 2 })),
    capture: { method: 'test' }, encoder: { api: 'WebCodecs' }, createdAt: '2026-11-05T13:30:12.000Z',
  });
  assert.equal(manifest.schema, MANIFEST_SCHEMA);
  assert.equal(manifest.exporter, 'browser'); assert.equal(manifest.ffmpeg, null); assert.equal(manifest.git, null);
  assert.deepEqual([manifest.frames.count, manifest.frames.from, manifest.frames.to, manifest.frames.fps], [100, 590, 690, 24]);
  assert.equal(manifest.audio[0].channels, 2); assert.equal(manifest.audio[0].delayMs, 9 * 1000 / 24);
  assert.deepEqual(manifest.media.index, { path: 'croupier/skapa/media/index.json', generatedAt: index.generatedAt });
  assert.deepEqual(manifest.output, { mp4: 'exports/palma-man-boden/20261105-143012.mp4', size: 1234, sha256: 'd'.repeat(64) });
  assert.deepEqual([manifest.capture, manifest.encoder, manifest.storage], [{ method: 'test' }, { api: 'WebCodecs' }, null]);
});
