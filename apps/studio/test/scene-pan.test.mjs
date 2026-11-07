import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { validateBackground } from '../lib/coordinates/validate.mjs';
import { activePan, panTransform, panTravel, scenePanShift } from '../scene/pan.mjs';
import { backgroundLayout, sceneDims } from '../scene/geometry.mjs';
import { backgroundRect, sceneShift } from '../../../packages/presentation/compositor/geometry.js';
import { normalizeBackgroundPan } from '../../../packages/presentation/contracts/background-pan.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const read = id => JSON.parse(readFileSync(join(app, 'test', 'fixtures', 'studio-root', 'coordinates', 'backgrounds', `${id}.json`), 'utf8'));
const close = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-6, `${message}: ${a} != ${b}`);

test('bakgrundsfilens pan har exakt spelets form och valideras med spelets normalisering', () => {
  const doc = read('palma-photo-front-v1');
  assert.deepEqual(doc.pan, { enabled: true, rangeDesktop: 0.055, rangeMobile: 0.72, recenterMs: 6000, zoom: 1.14 });
  assert.deepEqual(normalizeBackgroundPan(doc.pan), doc.pan, 'en exporterad profil kan bära fältet oförändrat');
  assert.doesNotThrow(() => validateBackground(doc));
  const { pan, ...without } = doc; void pan;
  assert.doesNotThrow(() => validateBackground(without), 'utan pan står bakgrunden still som förut');
  for (const bad of [{ ...doc.pan, speed: 1 }, { ...doc.pan, rangeDesktop: .3 }, { ...doc.pan, recenterMs: 200 }, { ...doc.pan, zoom: 2 }, null])
    assert.throws(() => validateBackground({ ...doc, pan: bad }), /pan:/, JSON.stringify(bad));
  const room = read('palma-react-room-v1');
  assert.throws(() => validateBackground({ ...room, pan: doc.pan }), /pan gäller bara renderer image/);
  assert.equal(activePan(doc), doc.pan);
  assert.equal(activePan({ ...doc, pan: { ...doc.pan, enabled: false } }), null);
  assert.equal(activePan(without), null);
  assert.equal(activePan({ ...room, pan: doc.pan }), null);
});

test('förhandsvisningen ritar bilden där spelet ritar den: zoom kring scenens mitt och blicken som förskjutning', () => {
  const doc = read('palma-photo-front-v1'), frame = doc.frame;
  assert.equal(panTransform(frame, 'desktop', null), null);
  assert.equal(panTransform(frame, 'desktop', { ...doc.pan, enabled: false }), null);
  for (const layout of ['desktop', 'mobile']) {
    const dims = sceneDims(layout), base = backgroundLayout(frame, layout);
    for (const look of [{ lookX: 0, lookY: 0 }, { lookX: 1, lookY: 0 }, { lookX: -1, lookY: .5 }, { lookX: .25, lookY: -1 }]) {
      const t = panTransform(frame, layout, doc.pan, look), game = backgroundRect({ layout, backgroundFit: 'cover' }, frame, dims, { pan: doc.pan, ...look });
      // Ramens hörn genom transformen och bakgrundens viewBox (ram → base) hamnar på spelets rektangel.
      const toStage = ([fx, fy]) => [base[0] + (t.x + fx * t.scale) * base[2] / frame.width, base[1] + (t.y + fy * t.scale) * base[3] / frame.height];
      const [x0, y0] = toStage([0, 0]), [x1, y1] = toStage([frame.width, frame.height]), where = `${layout} ${JSON.stringify(look)}`;
      close(x0, game[0], where); close(y0, game[1], where); close(x1 - x0, game[2], where); close(y1 - y0, game[3], where);
      close(t.scale, 1.14, where);
    }
  }
  // Palma Lounges cameraTravel: 5,5 % av bredden på dator, 72 % i mobil, 5,5 % av höjden.
  close(panTravel(frame, 'desktop', doc.pan).x, 105.6, 'dator'); close(panTravel(frame, 'mobile', doc.pan).x, 777.6, 'mobil');
  close(panTravel(frame, 'desktop', doc.pan).y, 59.4, 'höjd');
  assert.equal(panTransform(frame, 'desktop', doc.pan).transform, panTransform(frame, 'desktop', doc.pan, { lookX: 0, lookY: 0 }).transform, 'utan blick: mitten, som i export');
});

// The real PhotoBackground, compiled like Next does and rendered on the server: the scene's images take no pointer
// (studio.css), so the drag needs an element of its own inside the group that listens. Without it a drag never pans.
const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
function photoBackground() {
  const file = fileURLToPath(new URL('../scene/PhotoBackground.tsx', import.meta.url));
  const { code } = require('next/dist/build/swc').transformSync(readFileSync(file, 'utf8'), { filename: file,
    jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } });
  const module = { exports: {} }, local = createRequire(file);
  vm.runInThisContext(`(function (require, module, exports) {${code}\n})`, { filename: file })(local, module, module.exports);
  return module.exports.PhotoBackground;
}

test('fotot tar inga pekare, så panoreringen har en egen yta under bilden och klickytorna i gruppen som lyssnar', () => {
  const css = readFileSync(join(app, 'scene', 'studio.css'), 'utf8');
  assert.match(css, /\.vs-scene-svg image\s*\{\s*pointer-events:\s*none/, 'orsaken: bilderna i scenen tar inga pekare');
  assert.doesNotMatch(css, /(?:^|[,}\s])(?:rect|\[data-pan-surface\])[^{}]*\{[^}]*pointer-events:\s*none/, 'ytan stängs inte av');
  const PhotoBackground = photoBackground(), doc = read('palma-photo-front-v1');
  const render = props => renderToStaticMarkup(React.createElement('svg', null, React.createElement(PhotoBackground, {
    background: doc, src: '/x.webp', event: null, interactive: { lampOn: true, musicOn: false, projectorOn: false, chairSwings: [], neon: 0, curtainsOpen: false },
    timeMs: 0, clockDegrees: 0, onInteract: () => {}, layout: 'desktop', ...props })));
  const live = render({ mode: 'live' });
  const group = /<g data-layer="background"[^>]*><g transform="([^"]*)">([\s\S]*)<\/g><\/g><\/svg>$/.exec(live);
  assert.ok(group, 'lyssnarens grupp omsluter den panorerade bilden');
  const surface = /<rect width="1672" height="941" fill="none" pointer-events="all" data-pan-surface=""><\/rect>/.exec(group[2]);
  assert.ok(surface, 'en yta som tar pekare täcker hela bakgrundsramen');
  assert.ok(surface.index < group[2].indexOf('<image'), 'under fotot och därmed under klickytorna');
  assert.equal(group[1], panTransform(doc.frame, 'desktop', doc.pan).transform, 'vilan är zoomen i mitten');
  const fixed = render({ mode: 'fixed' });
  assert.doesNotMatch(fixed, /data-pan-surface/, 'fast tid och export dras inte');
  assert.ok(fixed.includes(`<g transform="${panTransform(doc.frame, 'desktop', doc.pan).transform}">`), 'och står i mitten');
  const { pan, ...still } = doc; void pan;
  assert.doesNotMatch(renderToStaticMarkup(React.createElement('svg', null, React.createElement(PhotoBackground, { background: still, src: '/x.webp', event: null,
    interactive: { lampOn: true, musicOn: false, projectorOn: false, chairSwings: [], neon: 0, curtainsOpen: false }, timeMs: 0, clockDegrees: 0, mode: 'live' }))), /data-pan-surface|<g transform="[^"]+"/, 'utan pan som förut');
});

test('bordsplanet följer bakgrunden med panoreringens djup, som i spelet (sceneShift), och står still i export', () => {
  const doc = read('palma-photo-front-v1'), frame = doc.frame;
  for (const layout of ['desktop', 'mobile']) for (const depth of [undefined, .6, 0]) {
    const pan = depth === undefined ? doc.pan : { ...doc.pan, depth };
    for (const look of [{ lookX: 1, lookY: 0 }, { lookX: -.5, lookY: .5 }]) {
      const shift = scenePanShift(frame, layout, pan, look), game = sceneShift({ layout, backgroundFit: 'cover' }, frame, sceneDims(layout), { pan, ...look });
      assert.deepEqual(shift, game, `${layout} djup ${depth}`);
      const t = panTransform(frame, layout, pan, look), centre = panTransform(frame, layout, pan), base = backgroundLayout(frame, layout);
      // Bakgrundens förflyttning i scenpixlar gånger djupet (utan djup: lika långt).
      close(shift[0], (t.x - centre.x) * base[2] / frame.width * (depth ?? 1), `${layout} x`);
    }
  }
  assert.deepEqual(scenePanShift(frame, 'desktop', doc.pan), [0, 0], 'utan blick: på sin plats, som i export');
  assert.deepEqual(scenePanShift(frame, 'desktop', null, { lookX: 1, lookY: 0 }), [0, 0]);
});
