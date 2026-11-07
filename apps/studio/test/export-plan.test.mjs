// Videoexportens rena delar (lib/export/plan.mjs): rutplan, ljudplan, ljudgraf och ffmpeg-argument.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTimeline } from '../lib/clipmap/timeline.mjs';
import { AUDIO_RATE, EXPORT_CRF, audioFilterGraph, audioPlan, exportPaths, ffmpegArgs, framePlan, frameTimeMs, insideRelative, num, parseTimeArg } from '../lib/export/plan.mjs';

const fixtures = fileURLToPath(new URL('./fixtures/studio-root/', import.meta.url));
const coordinate = (kind, id) => JSON.parse(readFileSync(join(fixtures, 'coordinates', kind, `${id}.json`), 'utf8'));
const palmaScene = coordinate('scenes', 'palma-man-boden'), palmaDealer = coordinate('dealers', 'palma-man');

test('tider: sekunder eller rutor, aldrig något annat', () => {
  assert.deepEqual(parseTimeArg('12.5'), { seconds: 12.5 });
  assert.deepEqual(parseTimeArg('3s'), { seconds: 3 });
  assert.deepEqual(parseTimeArg(2), { seconds: 2 });
  assert.deepEqual(parseTimeArg('300f'), { frame: 300 });
  assert.equal(parseTimeArg(''), null);
  assert.equal(parseTimeArg(undefined), null);
  for (const bad of ['-1', 'abc', '1e3', '../1', '12,5', -2, Number.NaN]) assert.throws(() => parseTimeArg(bad), /tid|Tiden/i, String(bad));
});

test('rutplanen: hela scenen, delintervall och halv upplösning', () => {
  const full = framePlan({ totalFrames: 797, width: 1920, height: 1080 });
  assert.equal(full.frames, 797); assert.equal(full.fromFrame, 0); assert.equal(full.toFrame, 797); assert.equal(full.partial, false);
  assert.deepEqual([full.outWidth, full.outHeight], [1920, 1080]);
  assert.equal(full.durationMs, 797 * 1000 / 24);

  const part = framePlan({ totalFrames: 797, width: 1920, height: 1080, from: '1', to: '84f', half: true });
  assert.deepEqual([part.fromFrame, part.toFrame, part.frames, part.partial], [24, 84, 60, true]);
  assert.deepEqual([part.outWidth, part.outHeight], [960, 540]);
  assert.equal(part.fromMs, 1000);

  const mobile = framePlan({ totalFrames: 10, width: 1080, height: 1920, half: true });
  assert.deepEqual([mobile.outWidth, mobile.outHeight], [540, 960]);
  const odd = framePlan({ totalFrames: 10, width: 1366, height: 770, half: true });
  assert.ok(odd.outWidth % 2 === 0 && odd.outHeight % 2 === 0, 'jämna sidor för yuv420p');

  assert.equal(framePlan({ totalFrames: 797, width: 1920, height: 1080, to: 999 }).toFrame, 797, 'slutet kapas till scenen');
  assert.throws(() => framePlan({ totalFrames: 797, width: 1920, height: 1080, from: '800f' }), /tomt/);
  assert.throws(() => framePlan({ totalFrames: 797, width: 1920, height: 1080, from: 5, to: 5 }), /tomt/);
  assert.throws(() => framePlan({ totalFrames: 0, width: 1920, height: 1080 }), /inga rutor/);
  assert.throws(() => framePlan({ totalFrames: 10, fps: 30, width: 1920, height: 1080 }), /24 fps/);
});

test('ruta f visas vid f · 1000 / 24 ms, samma rutnät som tidslinjens clipAt', () => {
  assert.equal(frameTimeMs(0), 0);
  assert.equal(frameTimeMs(24), 1000);
  assert.equal(frameTimeMs(1), 1000 / 24);
  for (const frame of [0, 1, 23, 24, 599, 796]) assert.equal(Math.floor(frameTimeMs(frame) * 24 / 1000 + 1e-6), frame);
});

test('palma-man-boden: 797 rutor och talet "win" på ruta 599–677', () => {
  const timeline = buildTimeline(palmaScene, palmaDealer);
  assert.equal(timeline.durationFrames, 797);
  const segments = audioPlan(timeline, { fromFrame: 0, toFrame: 797 });
  assert.equal(segments.length, 1);
  const [win] = segments;
  assert.equal(win.path, 'dealers/palma-man/speech/palma-man_win-sv-1.mp4');
  assert.deepEqual([win.startFrame, win.endFrame], [599, 677]);
  assert.equal(win.delayMs, 599 * 1000 / 24);
  assert.equal(win.offsetSec, 0);
  assert.equal(win.durationSec, 78 / 24);
  assert.equal(win.loop, false);

  // Delintervall som börjar mitt i talet: ingen fördröjning, ljudet börjar 11 rutor in.
  const mid = audioPlan(timeline, { fromFrame: 610, toFrame: 640 });
  assert.equal(mid.length, 1);
  assert.equal(mid[0].delayMs, 0); assert.equal(mid[0].offsetSec, 11 / 24); assert.equal(mid[0].durationSec, 30 / 24);
  assert.deepEqual(audioPlan(timeline, { fromFrame: 0, toFrame: 599 }), [], 'före talet: inget ljud');
});

test('ljudplanen: flera tal-klipp, loopar och bara steg med ljud', () => {
  const items = [
    { index: 0, slot: 'idle.ready/', path: 'a/idle.mp4', sha256: 'x', startFrame: 0, endFrame: 48, frames: 39, itemFrames: 48, hasAudio: false },
    { index: 1, slot: 'speak.other/win', path: 'a/win.mp4', sha256: 'y', startFrame: 48, endFrame: 126, frames: 78, itemFrames: 78, hasAudio: true },
    { index: 2, slot: 'speak.goodluck/goodluck', path: 'a/gl.mp4', sha256: 'z', startFrame: 126, endFrame: 360, frames: 117, itemFrames: 234, hasAudio: true },
    { index: 3, slot: 'speak.other/lose', path: 'a/lose.mp4', sha256: 'w', startFrame: 360, endFrame: 400, frames: 40, itemFrames: 40, hasAudio: null },
  ];
  const plan = audioPlan({ items, durationFrames: 400 }, { fromFrame: 24, toFrame: 400 });
  assert.deepEqual(plan.map(row => row.path), ['a/win.mp4', 'a/gl.mp4'], 'hasAudio null räknas inte som ljud utan kontroll');
  assert.equal(plan[0].delayMs, 1000); assert.equal(plan[1].loop, true);
  const probed = audioPlan({ items, durationFrames: 400 }, { fromFrame: 0, toFrame: 400, hasAudio: item => item.hasAudio !== false });
  assert.deepEqual(probed.map(row => row.path), ['a/win.mp4', 'a/gl.mp4', 'a/lose.mp4']);
});

test('ljudgrafen: adelay i hela samplingar, amix utan normalisering, exakt videons längd', () => {
  assert.equal(audioFilterGraph([], { durationSec: 1 }), null);
  const one = audioFilterGraph([{ delayMs: 599 * 1000 / 24, offsetSec: 0, durationSec: 78 / 24 }], { durationSec: 797 / 24 });
  assert.equal(one, `[1:a]atrim=start=0:duration=3.25,asetpts=PTS-STARTPTS,aresample=${AUDIO_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,`
    + `adelay=delays=1198000S:all=1[s0];[s0]apad=whole_dur=33.208333,atrim=duration=33.208333[a]`);
  const two = audioFilterGraph([{ delayMs: 0, offsetSec: 0.5, durationSec: 1 }, { delayMs: 1500, offsetSec: 0, durationSec: 2 }], { durationSec: 4, firstInput: 1 });
  assert.match(two, /^\[1:a\]atrim=start=0\.5:duration=1,/);
  assert.match(two, /\[2:a\]atrim=start=0:duration=2,.*adelay=delays=72000S:all=1\[s1\]/);
  assert.match(two, /\[s0\]\[s1\]amix=inputs=2:normalize=0:dropout_transition=0,apad=whole_dur=4,atrim=duration=4\[a\]$/);
  const mono = audioFilterGraph([{ delayMs: 0, offsetSec: 0, durationSec: 1, channels: 1 }], { durationSec: 1 });
  assert.match(mono, /aresample=48000,pan=stereo\|c0=c0\|c1=c0,aformat=sample_fmts=fltp:channel_layouts=stereo,/, 'mono får full nivå i båda kanalerna');
  assert.throws(() => audioFilterGraph([{ delayMs: 0, offsetSec: 0, durationSec: 1 }], { durationSec: 0 }), /längd/);
  assert.equal(num(1 / 3), '0.333333'); assert.equal(num(2), '2'); assert.equal(num(1e-9), '0');
});

test('ffmpeg-argumenten: image2pipe, H.264 yuv420p BT.709, 24 fps, CRF 18, +faststart, ljud bara med tal', () => {
  const plan = framePlan({ totalFrames: 797, width: 1920, height: 1080 });
  const silent = ffmpegArgs({ plan, output: 'ut.mp4' });
  const at = (args, flag) => args[args.indexOf(flag) + 1];
  assert.equal(at(silent, '-f'), 'image2pipe');
  assert.equal(at(silent, '-framerate'), '24');
  assert.equal(at(silent, '-i'), 'pipe:0');
  assert.equal(at(silent, '-c:v'), 'png', 'indata är PNG');
  assert.equal(silent[silent.lastIndexOf('-c:v') + 1], 'libx264');
  assert.equal(at(silent, '-pix_fmt'), 'yuv420p');
  assert.equal(at(silent, '-crf'), String(EXPORT_CRF));
  assert.equal(at(silent, '-r'), '24');
  assert.equal(at(silent, '-movflags'), '+faststart');
  assert.equal(at(silent, '-colorspace'), 'bt709');
  assert.ok(silent.includes('-an'), 'utan tal: ingen ljudström');
  assert.ok(!silent.includes('[a]'));
  assert.match(at(silent, '-filter_complex'), /^\[0:v\]scale=1920:1080:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1\[v\]$/);
  assert.equal(silent.at(-1), 'ut.mp4');

  const half = framePlan({ totalFrames: 24, width: 1920, height: 1080, half: true });
  assert.match(at(ffmpegArgs({ plan: half, output: 'h.mp4', inputCodec: 'jpeg' }), '-filter_complex'), /scale=960:540/);
  assert.equal(at(ffmpegArgs({ plan: half, output: 'h.mp4', inputCodec: 'jpeg' }), '-c:v'), 'mjpeg');

  const audio = [{ file: 'C:/m/win.mp4', path: 'd/win.mp4', delayMs: 1000, offsetSec: 0, durationSec: 1, loop: false }, { file: 'C:/m/gl.mp4', path: 'd/gl.mp4', delayMs: 0, offsetSec: 0, durationSec: 2, loop: true }];
  const voiced = ffmpegArgs({ plan, output: 'ut.mp4', audio });
  assert.deepEqual(voiced.slice(voiced.indexOf('pipe:0') + 1, voiced.indexOf('-filter_complex')), ['-i', 'C:/m/win.mp4', '-stream_loop', '-1', '-i', 'C:/m/gl.mp4']);
  assert.match(at(voiced, '-filter_complex'), /\[v\];\[1:a\]atrim/);
  assert.deepEqual(voiced.filter(arg => arg === '-map').length, 2);
  assert.ok(voiced.includes('[a]'));
  assert.equal(at(voiced, '-c:a'), 'aac'); assert.equal(at(voiced, '-ar'), '48000');
  assert.ok(!voiced.includes('-an'));
});

test('sökvägar: workspace/exports/<datum>/<scen>-<HHMMSS>.mp4, nytt namn vid krock, aldrig utanför', () => {
  const now = new Date(2026, 10, 5, 9, 4, 7);
  const paths = exportPaths('/admin-app', 'palma-man-boden', now);
  assert.equal(paths.relative, '2026-11-05/palma-man-boden-090407');
  assert.equal(insideRelative('/admin-app', paths.mp4), 'workspace/exports/2026-11-05/palma-man-boden-090407.mp4');
  assert.equal(insideRelative('/admin-app', paths.json), 'workspace/exports/2026-11-05/palma-man-boden-090407.json');
  const taken = new Set([paths.mp4]);
  assert.equal(exportPaths('/admin-app', 'palma-man-boden', now, { exists: file => taken.has(file) }).name, 'palma-man-boden-090407-2');
  assert.equal(exportPaths('/admin-app', 'palma-man-boden', now, { view: 'mobile' }).name, 'palma-man-boden-mobil-090407');
  for (const bad of ['../x', 'A', '', 'a/b', 'a\\b']) assert.throws(() => exportPaths('/admin-app', bad, now), /scen-id/);
  assert.equal(insideRelative('/admin-app', '/other/file'), null);
  assert.equal(insideRelative('/admin-app', '/admin-app'), null);
});
