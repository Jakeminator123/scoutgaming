import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBackground } from '../lib/coordinates/validate.mjs';
import { activePan, panTransform, panTravel } from '../scene/pan.mjs';
import { backgroundLayout, sceneDims } from '../scene/geometry.mjs';
import { backgroundRect } from '../../../packages/presentation/compositor/geometry.js';
import { normalizeBackgroundPan } from '../../../packages/presentation/contracts/background-pan.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const read = id => JSON.parse(readFileSync(join(app, 'coordinates', 'backgrounds', `${id}.json`), 'utf8'));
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
