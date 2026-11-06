import test from 'node:test';
import assert from 'node:assert/strict';
import { keyAlpha, keyPixels } from '../scene/key.mjs';

const chroma = { threshold: .23, softness: .15 };
const image = (...pixels) => Uint8ClampedArray.from(pixels.flat());
const GREEN = [30, 220, 60, 255], SKIN = [214, 170, 140, 255], WINE = [110, 20, 40, 255];

test('grönt blir genomskinligt och hud och tyg står kvar', () => {
  assert.equal(keyAlpha(30 / 255, 220 / 255, 60 / 255, chroma), 0);
  assert.equal(keyAlpha(214 / 255, 170 / 255, 140 / 255, chroma), 1);
  assert.equal(keyAlpha(110 / 255, 20 / 255, 40 / 255, chroma), 1, 'mörkt tyg nycklas inte bort');
});

test('hela bilden nycklas med grannarna, och grönt spill tas bort i kanten', () => {
  const data = keyPixels(image(GREEN, GREEN, GREEN, SKIN, SKIN, SKIN), 6, 1, chroma);
  assert.equal(data[3], 0, 'långt från dealern är rutan tom');
  assert.equal(data[5 * 4 + 3], 255, 'mitt i dealern är rutan hel');
  const edge = 2 * 4;
  assert.ok(data[edge + 3] > 0 && data[edge + 3] < 255, 'kanten är halvgenomskinlig');
  assert.ok(data[edge + 1] < 150, 'kantens grönt är dämpat');
});

test('propCut skär bort skon i dealerplanet, också i ett utsnitt', () => {
  const cut = { ...chroma, propCut: { x: .4, y: .4 } };
  const whole = keyPixels(image(WINE, WINE, WINE, WINE), 2, 2, cut);
  assert.deepEqual([whole[3], whole[7], whole[11], whole[15]], [255, 255, 255, 0]);
  const part = keyPixels(image(WINE, WINE), 2, 1, cut, { origin: { x: 40, y: 80 }, scale: .1, plane: { width: 100, height: 100 } });
  assert.deepEqual([part[3], part[7]], [255, 0], 'utsnittets högra ruta ligger i planets skon');
});
