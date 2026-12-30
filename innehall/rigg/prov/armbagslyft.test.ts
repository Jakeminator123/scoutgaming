// Flyttade ur games: vänster armbåges lyft vid skon, och höjden på det dealern står på.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { dealerlage, fotstod, hojArmbage, lyftkurva } from '../figur/armbagslyft.ts';
import { liveShoeCard } from '../figur/bordet.ts';

test('lyftet vrider armbågen runt linjen från axel till handled och stannar där armen tar slut', () => {
  for (const sida of [-1, 1]) {
    const riktning = new Vector3(sida, 0, 0);
    const axel = new Vector3(0, 0, 1);
    hojArmbage(riktning, axel, 0.15, 4);
    assert.ok(Math.abs(0.15 * riktning.y - 0.04) < 1e-10);
    assert.ok(Math.abs(riktning.length() - 1) < 1e-10);
    assert.equal(riktning.dot(axel), 0);
    assert.equal(Math.sign(riktning.x), sida);
    hojArmbage(riktning, axel, 0.15, 100);
    assert.ok(Math.abs(riktning.y - 1) < 1e-10);
  }
  const still = new Vector3(1, 0, 0);
  hojArmbage(still, new Vector3(0, 1, 0), 0.15, 4);
  hojArmbage(still, new Vector3(0, 0, 1), 0, 4);
  assert.deepEqual(still.toArray(), [1, 0, 0]);
});

test('kontakt med skon ger en mjuk ramp som är densamma i annan bildtakt, baklänges och mellan två rutor', () => {
  const skon = liveShoeCard().centre;
  const ruta = (n: number) => ({ L: { p: Array.from({ length: 21 }, (_, i) => (i === 8 && n >= 7 && n <= 9 ? [...skon] : [2, 2, 2])) } });
  const ramp = lyftkurva(Array.from({ length: 17 }, (_, i) => ruta(i)), 30);
  const snabb = lyftkurva(Array.from({ length: 33 }, (_, i) => ruta(i / 2)), 60);
  assert.deepEqual(snabb.filter((_, i) => !(i % 2)), ramp);
  assert.deepEqual(ramp, ramp.toReversed());
  assert.equal(ramp[0], 0);
  assert.deepEqual(ramp.slice(7, 10), [4, 4, 4]);
  assert.ok(ramp.every((v, i) => !i || Math.abs(ramp[i - 1]! - v) < 0.86));
  assert.equal(dealerlage(ramp, 3.5, 8).vansterLyftCm, 2);
  assert.throws(() => dealerlage(ramp, ramp.length, 8));
  assert.throws(() => lyftkurva([], 0));
  assert.deepEqual([150, 158, 160, 166, 169.5, 173, 180, 190, null].map(fotstod), [15, 10.3, 9.1, 5.6, 3.5, 0, 0, 0, 0]);
  assert.ok(Math.abs(fotstod(172.9) - fotstod(173)) < 0.2);
});
