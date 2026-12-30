// Flyttade ur games: handens 21 punkter, avståndet till kortet i skon, och ärmens kurva förbi bordets kant.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { CARD, liveShoeCard } from '../figur/bordet.ts';
import { fingerkedjor, fingrar, hand, handpunkter, kontrolleraHand } from '../figur/hand.ts';
import { skostod, tillSkon } from '../figur/handmatt.ts';
import { LEDER } from '../figur/rigg.ts';
import { sargkurva } from '../figur/sarg.ts';

test('en hand har 21 punkter, med en mätspets efter fingrets tre leder', () => {
  assert.equal(hand.handled, 0);
  assert.equal(handpunkter, 21);
  assert.deepEqual(fingerkedjor.flat(), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.deepEqual(hand.styrleder, [1, 2, 3]);
  assert.deepEqual(fingrar, [['Thumb', 1], ['Index', 5], ['Middle', 9], ['Ring', 13], ['Pinky', 17]]);
  for (const sida of ['Left', 'Right']) {
    for (const [namn] of fingrar) {
      const finger = `${sida}Hand${namn}`;
      for (const n of hand.styrleder) assert.ok(LEDER.includes(finger + n));
      assert.ok(!LEDER.includes(finger + hand.spets));
    }
  }
});

test('ett spår med flyttad handled, för få punkter eller tal som saknas underkänns', () => {
  const p = Array.from({ length: 21 }, (_, i) => [i, 0, 0]);
  const arm = { w: [0, 0, 0], p };
  kontrolleraHand(arm, 'prov');
  assert.throws(() => kontrolleraHand({ ...arm, w: [0, 0.001, 0] }, 'vänster'), /vänster.*handledslägen/);
  assert.throws(() => kontrolleraHand({ ...arm, p: p.slice(1) }, 'höger'), /21 handpunkter/);
  p[20]![2] = NaN;
  assert.throws(() => kontrolleraHand(arm, 'prov'), /21 handpunkter/);
});

test('ett finger i kortets plan kan ändå ligga utanför kortet', () => {
  const kort = liveShoeCard();
  const mitt = new Vector3(...kort.centre);
  assert.ok(tillSkon(mitt) < 1e-10);
  const horn = mitt.clone()
    .addScaledVector(new Vector3(...kort.long), CARD.height / 2 + 0.003)
    .addScaledVector(new Vector3(...kort.short), CARD.width / 2 + 0.004);
  assert.ok(Math.abs(tillSkon(horn) - 0.005) < 1e-9);
  assert.ok(Math.abs(tillSkon(mitt.addScaledVector(new Vector3(...kort.out), -0.002)) - 0.002) < 1e-9);
});

test('stödet vid skon tonas bort på väg därifrån och är av när kortet är vänt eller ligger plant', () => {
  const { centre, out } = liveShoeCard();
  const normal = out.map((v) => -v);
  const p = Array.from({ length: 21 }, () => [...centre] as number[]);
  assert.equal(skostod(centre, normal, p), 1);
  assert.equal(skostod(centre, out, p), 0);
  assert.equal(skostod(centre, [0, 1, 0], p), 0);
  assert.equal(skostod(centre, normal, []), 0);
  const vid = (mm: number) => skostod([centre[0] + mm / 1000, centre[1], centre[2]], normal, p);
  assert.ok(vid(10) > vid(20) && vid(20) > vid(30) && vid(30) > 0);
  assert.equal(vid(46), 0);
  p[12] = p[16] = [0, 0, 0];
  assert.equal(skostod(centre, normal, p), 0);
});

test('ärmen börjar röra sig före bordets kant, på rätt sida, och två lyft intill varandra läggs inte ihop', () => {
  const urval = Array.from({ length: 25 }, (_, i): [number, number] => [0, i === 12 || i === 13 ? -0.6 : 0]);
  const kurva = sargkurva(urval, 30);
  assert.deepEqual(kurva[0], [0, 0]);
  assert.deepEqual(kurva.at(-1), [0, 0]);
  assert.equal(kurva[12]![1], -0.6);
  assert.equal(kurva[13]![1], -0.6);
  assert.ok(kurva[9]![1] < 0 && kurva[9]![1] === kurva[16]![1]);
  assert.ok(kurva.every(([h, v], i) => h === 0 && v >= -0.6 && (!i || Math.abs(v - kurva[i - 1]![1]) < 0.16)));
  assert.equal(urval[9]![1], 0);
});
