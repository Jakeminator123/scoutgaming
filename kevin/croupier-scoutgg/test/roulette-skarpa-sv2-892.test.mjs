// SV2-892 (Antonio, Betsson 18 Nov: "far from realistic once the ball is released and the camera zooms in"), the remaining
// part after SV2-879's camera: depth of field and motion blur in the close-up. The follow shot ("folj") is drawn through
// js/skarpa.mjs (RenderPass -> Bokeh focused on the ball -> a short trail on what moves fast -> OutputPass); every other
// shot, the phone and the "lag" quality level draw straight to the canvas as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { skarpaParam, FORVAL } from '../public/roulette/js/skarpa-param.mjs';

const spel = readFileSync(new URL('../public/roulette/js/spel.mjs', import.meta.url), 'utf8');
const skarpa = readFileSync(new URL('../public/roulette/js/skarpa.mjs', import.meta.url), 'utf8');

test('the pass values ramp in with the dolly: nothing at the cut from S3, full aperture in the close-up, focus on the ball', () => {
  const cut = skarpaParam({ u: 0, fart: 3, fokus: 1.6 });
  assert.equal(cut.aperture, 0); assert.equal(cut.damp, 0); assert.equal(cut.focus, 1.6);
  const full = skarpaParam({ u: 1, fart: 3, fokus: 1.4 });
  assert.equal(full.aperture, FORVAL.blandare); assert.equal(full.maxblur, FORVAL.maxblur); assert.equal(full.focus, 1.4);
  let prev = -1;
  for (let i = 0; i <= 20; i++) { const a = skarpaParam({ u: i / 20, fart: 3 }).aperture; assert.ok(a >= prev, `monotonic at ${i / 20}`); prev = a; }
  assert.equal(skarpaParam({ fokus: 0 }).focus, 0.05, 'never a focus plane at the camera itself');
});

test('the trail follows the ball: none on a resting ball (the drawn number is read sharp), full on the track, none on the first frame', () => {
  assert.equal(skarpaParam({ u: 1, fart: 0 }).damp, 0);
  assert.equal(skarpaParam({ u: 1, fart: 0.3 }).damp, 0);
  assert.ok(Math.abs(skarpaParam({ u: 1, fart: 0.9 }).damp - FORVAL.efterbild / 2) < 1e-9, 'half way at 0.9 m/s');
  assert.equal(skarpaParam({ u: 1, fart: 1.5 }).damp, FORVAL.efterbild);
  assert.equal(skarpaParam({ u: 1, fart: 4 }).damp, FORVAL.efterbild, 'capped');
  assert.equal(skarpaParam({ u: 1, fart: 4, forsta: true }).damp, 0, 'an empty history is not blended in (no dark frame at the cut)');
  assert.ok(FORVAL.efterbild < 0.5, 'a short trail: gone within two frames');
});

test('the chain: RenderPass, Bokeh with the room photo kept out of the depth pass, Afterimage, OutputPass; HalfFloat target', () => {
  const order = ['new RenderPass(scene, cam)', 'new SkarpPass(scene, cam', 'new AfterimagePass(0)', 'new OutputPass()'].map((s) => skarpa.indexOf(s));
  assert.ok(order.every((i) => i >= 0), 'all four passes');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'in that order');
  assert.match(skarpa, /class SkarpPass extends BokehPass \{[\s\S]*?this\.scene\.background = null;[\s\S]*?super\.render\([\s\S]*?this\.scene\.background = bak;/);
  assert.match(skarpa, /new THREE\.WebGLRenderTarget\(bredd, hojd, \{ type: THREE\.HalfFloatType, samples: 4 \}\)/);
  assert.match(skarpa, /const fokus = cam\.position\.distanceTo\(boll\.getWorldPosition\(tmp\)\);/, 'focus = distance camera -> ball');
  assert.match(skarpa, /if \(!on \|\| lag\) return false;/, 'off = tell the caller to draw as before');
});

test('spel.mjs: only the follow shot goes through the chain; S1/S3, the phone, ?dof=0 and the "lag" level draw as before', () => {
  assert.match(spel, /import \{ skapaSkarpa \} from "\.\/skarpa\.mjs";/);
  assert.match(spel, /const skarpa = skapaSkarpa\(H, \{ pa: !MOBIL && Q\.get\("dof"\) !== "0",/);
  assert.match(spel, /if \(!\(b\.namn === "folj" && skarpa\.rita\(\{ u: b\.u, fart: b\.fart \}\)\)\) \{ skarpa\.slut\(\); renderer\.render\(scene, cam\); \}/);
  assert.match(spel, /return \{ id: "S3", namn: "folj", k: ut, u, fart: bollFart \};/, 'the shot carries the dolly position and the ball speed');
  assert.match(spel, /bollFart = pa \? fart : 0;/, 'the speed the trail already computes');
  assert.match(spel, /function satKvalitet\(niva\) \{\r?\n\s*skarpa\.kvalitet\(niva\);/);
  assert.match(spel, /\{ id: "S3", namn: "folj", u: 1, fart: 2, k: \{ \.\.\.NARA, az: UPPHAMT - 180, mal: P205 \} \}\]\) \{ satt\(-1\); rita\(b\); \}\r?\nskarpa\.slut\(\);/, 'the chain compiles in the warm-up');
  assert.match(spel, /const NARA = \{ fov: 34, cx: MOBIL \? UTSNITT_CX : 960, cy: 640, dist: 1\.5, elev: 52 \};/, 'SV2-879 camera untouched');
});
