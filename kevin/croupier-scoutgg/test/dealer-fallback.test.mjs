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
  assert.match(layer, /createDealerLayer2D\(\{ stage, still, land, cardAt, inFrames, keyHalf, replace: canvas, packed, cardOut \}\);\s*\}, 3000\)/);   // packed: CorridorKey's clips stay packed in 2D too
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

test('HEVC is picked only on Apple devices; elsewhere AV1 in hardware, else VP9, else H.264', () => {
  assert.match(format, /const allowed = name => \(name !== 'hevc' \|\| apple\) && \(name !== 'vp9' \|\| !apple\);/);
  assert.match(format, /\['vp9', 'video\/mp4; codecs="vp09\.00\.41\.08"'\],\s*\];/, 'VP9 is probed last, after AV1 and HEVC');
  assert.match(format, /if \(r\?\.supported && \(r\.powerEfficient \|\| \(name === 'vp9' && !mobile\)\)\) return name;/, 'VP9 in software on a computer, never on a phone');
  assert.match(format, /if \(kept && allowed\(kept\)\) return kept;/);
  assert.match(format, /PROBES\.filter\(\(\[name\]\) => allowed\(name\)\)/);
  assert.match(format, /setTimeout\(\(\) => ok\('h264'\), 2000\)/, 'Emil 26 Nov: asked at once, 2 s (the first answer took 0.65 s)');
  // ?format=hevc still forces it by hand (QA)
  assert.match(format, /if \(\['av1', 'hevc', 'vp9', 'h264', 'orig'\]\.includes\(asked\)\) return asked;/);
});

// Emil 27 Nov (4G, croupier-consult/natsim): the phone flashed her start pose at each seek; every layout holds the last
// picture while the clip on screen has no frame to give, the 2D layer too
test('a clip with no frame to give keeps the last picture on every layout, in the WebGL and the 2D layer', () => {
  assert.match(layer, /if \(on && \(on\.readyState < 2 \|\| on\.seeking\) && lastSource && lastSource !== 'still'\) \{ requestAnimationFrame\(draw\); return; \}/);
  assert.match(layer, /if \(on && \(on\.readyState < 2 \|\| on\.seeking\) && last && last !== 'still'\) \{ requestAnimationFrame\(draw\); return; \}/);
  assert.doesNotMatch(layer, /if \(desk && on && \(on\.readyState/);
});
