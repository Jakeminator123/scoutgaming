// SV2-879 (Antonio, Betsson 18 Nov: the throw felt unnatural, the wheel unrealistic once the camera zooms in): the short
// path. One throw clip (the one with a real throwing motion along the track), a longer hand-to-ball hand-off with a fade-in
// and a motion-blur trail, a close-up further out, and a rotor turn towards the drawn number without a surge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const katalog = JSON.parse(readFileSync(new URL('../public/roulette/katalog.json', import.meta.url), 'utf8'));
const spel = readFileSync(new URL('../public/roulette/js/spel.mjs', import.meta.url), 'utf8');

test('Astrid throws with the clip that shows a real throw (s36303); the reaching clip (s36301) is out', () => {
  assert.deepEqual(katalog.dealers.astrid2.kast, ['/media/dealers/astrid2/roulette/kast/kast_v14_s36303.json']);
});

test('the hand-off: at least 380 ms, a fade-in and a trail; the close-up further out (fov 34, dist 1.5, elev 52)', () => {
  assert.match(spel, /const INKAST_MS = Q\.has\("inkastMs"\) \? \+Q\.get\("inkastMs"\) : Math\.max\(380,/);
  assert.match(spel, /const TONA_IN_MS = 110;/);
  assert.match(spel, /bollTon\(t, sl\);\r?\n\s*sladd\(t, sl\);/);
  assert.match(spel, /const NARA = \{ fov: 34, cx: MOBIL \? UTSNITT_CX : 960, cy: 640, dist: 1\.5, elev: 52 \};/);
});

test('window 2: the ball shows 80 ms before the release in the hand, and starts in the hand\'s shade (dimmer, less gloss)', () => {
  assert.match(spel, /const FORE_MS = 80, LJUS_MS = 300;/);
  assert.match(spel, /else if \(t < sl\) \{ boll\.visible = true; boll\.position\.copy\(handVid\(R, t\)\); \}/);
  assert.match(spel, /m\.clearcoat = BAS\.cc \* lerp\(0\.25, 1, l\)/);
  assert.match(spel, /multiplyScalar\(lerp\(0\.82, 1, l\)\)/);
});

test('the rotor turn: monotonic from 0 to 1, smooth, and at most 1.34x the average speed (smoothstep peaks at 1.5x)', () => {
  const src = /const trapets = [\s\S]*?return top \* \(u - r \/ 2\); \};/.exec(spel)?.[0];
  assert.ok(src, 'trapets() is in spel.mjs');
  const trapets = new Function(`${src}; return trapets;`)();
  assert.equal(trapets(0), 0); assert.equal(trapets(1), 1);
  let peak = 0, prev = 0;
  for (let i = 1; i <= 1000; i++) {
    const u = i / 1000, v = trapets(u);
    assert.ok(v >= prev - 1e-12, `monotonic at ${u}`);
    peak = Math.max(peak, (v - prev) * 1000); prev = v;
  }
  assert.ok(peak <= 1.34, `peak speed ${peak.toFixed(3)}x`);
  assert.ok(Math.abs(trapets(0.5) - 0.5) < 1e-9, 'symmetric');
});
