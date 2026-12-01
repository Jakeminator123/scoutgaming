// SV2-879/891 on the staging line (2077, 1 Dec): only the hand-off from the filmed hand to the rendered ball is taken from
// demo-stable (776e07c45 + a30a8d79e): the glide, the fade-in, the motion-blur trail, the ball in her fingers before the
// release and its light (window 2). Emil's newer roulette camera (TOPP/HEL, straight cut) stays: window 1's close-up values
// (fov 34, dist 1.5, elev 52, push-in 0.97) are NOT taken.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const katalog = JSON.parse(readFileSync(new URL('../public/roulette/katalog.json', import.meta.url), 'utf8'));
const spel = readFileSync(new URL('../public/roulette/js/spel.mjs', import.meta.url), 'utf8');

test('SV2-893: Astrid throws with the clip that shows a real throw (s36303); the reaching clip (s36301) is out', () => {
  assert.deepEqual(katalog.dealers.astrid2.kast, ['/media/dealers/astrid2/roulette/kast/kast_v14_s36303.json']);
});

test('the hand-off: at least 380 ms, a fade-in and a trail', () => {
  assert.match(spel, /const INKAST_MS = Q\.has\("inkastMs"\) \? \+Q\.get\("inkastMs"\) : Math\.max\(380,/);
  assert.match(spel, /const TONA_IN_MS = 110;/);
  assert.match(spel, /const u = \(t - sl\) \/ INKAST_MS;/);
  assert.match(spel, /bollTon\(t, sl\);\r?\n\s*sladd\(t, sl\);/);
  assert.match(spel, /const SLADD = \[8, 16, 24, 32\]/);
});

test('window 2: the ball shows 80 ms before the release in the hand, and starts in the hand\'s shade (dimmer, less gloss)', () => {
  assert.match(spel, /const FORE_MS = 80, LJUS_MS = 300;/);
  assert.match(spel, /else if \(t < sl\) \{ boll\.visible = true; boll\.position\.copy\(handVid\(R, t\)\); \}/);
  assert.match(spel, /m\.clearcoat = BAS\.cc \* lerp\(0\.25, 1, l\)/);
  assert.match(spel, /multiplyScalar\(lerp\(0\.82, 1, l\)\)/);
});

test('Emil\'s camera stays: window 1\'s close-up values are not on the staging line', () => {
  assert.doesNotMatch(spel, /const NARA = \{ fov: 34,/);
  assert.doesNotMatch(spel, /lerp\(1, 0\.97,/);
});
