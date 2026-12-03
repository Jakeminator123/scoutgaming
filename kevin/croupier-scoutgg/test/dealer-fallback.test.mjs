import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Emil 10 Nov: on a Windows laptop with AMD graphics Chrome's GPU crashed six times in a minute (the driver reset after
// AMD's video processor failed on HEVC), Chrome turned WebGL off, and the dealer vanished while the cards were dealt.
const layer = readFileSync(new URL('../public/dealer-layer.js', import.meta.url), 'utf8');
const format = readFileSync(new URL('../public/clip-format.js', import.meta.url), 'utf8');

test('the dealer layer comes back after a lost WebGL context, and is drawn in 2D where WebGL is missing or stays lost', () => {
  // the browser gives a context back only to a page that prevents the default on its loss
  assert.match(layer, /addEventListener\('webglcontextlost', e => \{\s*e\.preventDefault\(\);/);
  // on restore every program, texture and uniform is made again, with his skin and the room's grade kept
  assert.match(layer, /addEventListener\('webglcontextrestored', \(\) => \{[\s\S]*?setupGL\(\);/);
  assert.match(layer, /gl\.uniform2fv\(uSkin, skinNow\)/);
  // while it is lost nothing is drawn; after 3 s without it the 2D layer takes his place
  assert.match(layer, /if \(lost \|\| gl\.isContextLost\(\)\) \{ requestAnimationFrame\(draw\); return; \}/);
  assert.match(layer, /createDealerLayer2D\(\{ stage, still, land, cardAt, inFrames, keyHalf, replace: canvas \}\);\s*\}, 3000\)/);
  // no WebGL at all: straight to 2D, never null (null left an empty seat)
  assert.match(layer, /if \(!gl\) \{ canvas\.remove\(\); return createDealerLayer2D\(/);
  assert.doesNotMatch(layer, /if \(!gl\) return null;/);
  assert.match(layer, /export function createDealerLayer2D\(/);
});

test('the 2D layer keys him like the shader (the same matte curve) and keys out his landed prop card', async () => {
  // the shader's solid() for a few green-minus-max differences, against the 2D table built in the same file
  const solid = x => { const t = Math.min(1, Math.max(0, (x - .015) / .225)), s = t * t * (3 - 2 * t); return Math.min(1, Math.max(0, (1 - s - .04) / .92)); };
  assert.equal(Math.round(solid(-.5) * 255), 255, 'not green: solid');
  assert.equal(Math.round(solid(.5) * 255), 0, 'green screen: gone');
  assert.ok(solid(.1) > 0 && solid(.1) < 1, 'an edge stays soft');
  assert.match(layer, /ALPHA\[d \+ 255\] = Math\.round\(Math\.min\(1, Math\.max\(0, \(1 - s - \.04\) \/ \.92\)\) \* 255\)/);
  assert.match(layer, /if \(lo > 165 && hi - lo < 25\) p\[i \+ 3\] = 0;/);
});

test('HEVC is picked only on Apple devices; elsewhere AV1 in hardware, else H.264', () => {
  assert.match(format, /const allowed = name => name !== 'hevc' \|\| apple;/);
  assert.match(format, /if \(kept && allowed\(kept\)\) return kept;/);
  assert.match(format, /for \(const \[name, contentType\] of PROBES\) \{\s*if \(!allowed\(name\)\) continue;/);
  // ?format=hevc still forces it by hand (QA)
  assert.match(format, /if \(\['av1', 'hevc', 'h264', 'orig'\]\.includes\(asked\)\) return asked;/);
});

// Backport from staging 3ceb6088 (Emil 22 Nov; 057e/Support 24 Nov, iPhone Safari lags on John's link): a VideoFrame whose
// timestamp stands still while its clip's own time runs is not trusted, from then on the element itself is uploaded.
test('iPhone Safari: a VideoFrame with a frozen timestamp is dropped for the element itself', () => {
  assert.match(layer, /let vfSeen = null;/);
  assert.match(layer, /if \(!vfSeen \|\| vfSeen\.src !== v\.currentSrc \|\| vf\.timestamp !== vfSeen\.ts\) vfSeen = \{ src: v\.currentSrc, ts: vf\.timestamp, ct \};/);
  assert.match(layer, /else if \(!v\.paused && !v\.seeking && ct - vfSeen\.ct > 0\.25\) \{ useFrames = false; vf\.close\(\); vf = null; \}/);
  assert.ok(layer.indexOf('vfSeen = { src') < layer.indexOf('const mt = vf ? vf.timestamp'), 'checked before the frame time is read');
});
