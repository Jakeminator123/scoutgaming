// Flyttade ur games: handens 21 punkter, avståndet till kortet i skon, och ärmens kurva förbi bordets kant.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { CARD, liveShoeCard } from '../figur/bordet.ts';
import { fingerkedjor, fingertoppar, fingrar, hand, handpunkter, kontrolleraHand } from '../figur/hand.ts';
import { ankarmal, naraSkon, skostod, spretning, tillSkon, vansterkort } from '../figur/handmatt.ts';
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

test('tre fingrar kan flyttas längs kortets sidor, och knogarna och spåret är orörda', () => {
  const { centre, short, long, out } = liveShoeCard();
  const mitt = new Vector3(...centre);
  const p = Array.from({ length: handpunkter }, () => mitt.clone());
  const mal = { Thumb: [2, 0, 0], Index: [0, -4, 0], Middle: [0, 0, 6] } as const;
  assert.equal(ankarmal(p, 0, mal), p);
  const ny = ankarmal(p, 0.5, mal);
  for (const [i, axel] of [short, long, out].entries()) {
    const [knoge, , , spets] = fingerkedjor[i]!;
    assert.equal(ny[knoge!], p[knoge!]);
    const vantad = mitt.clone().addScaledVector(new Vector3(...axel), [0.001, -0.002, 0.003][i]!);
    assert.ok(ny[spets!]!.distanceTo(vantad) < 1e-10);
  }
  assert.ok(p.every((v) => v.equals(mitt)));
  for (const i of [0, ...fingerkedjor[3]!, ...fingerkedjor[4]!]) assert.equal(p[i], ny[i]);
});

test('vid skon styr nästa kort vänster hand när det aktiva kortet ligger långt bort', () => {
  const { centre } = liveShoeCard();
  const p = Array.from({ length: handpunkter }, () => [...centre] as number[]);
  const annat = { c: [0, 0, 0], n: [0, 1, 0] };
  const kort = vansterkort(annat, p);
  assert.notEqual(kort, annat);
  assert.equal(skostod(kort.c, kort.n, p), 1);
  assert.equal(naraSkon(p), 1);
  const bunt = { ...annat, stack: 4 };
  assert.equal(vansterkort(bunt, p), bunt);
  p[fingertoppar[0]!] = [...annat.c];
  assert.equal(vansterkort(annat, p), annat);
  assert.equal(naraSkon(p.map(() => [0, 0, 0])), 0);
  assert.equal(naraSkon([]), 0);
});

test('ett finger som ligger i grannens hud vrids precis fritt, åt rätt håll och högst 16 grader', () => {
  const upp = new Vector3(0, 1, 0);
  /** Vridningen när fingrets hud ligger `x` meter från grannens. Grannens knoge sitter på sidan `sida`. */
  const vrid = (x: number, sida: 1 | -1, stod = 1) => {
    const form = new BufferGeometry();
    form.setAttribute('position', new Float32BufferAttribute([x, 0, 0.05, 0, 0, 0.05], 3));
    form.setAttribute('skinIndex', new Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0], 4));
    form.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4));
    const hud = new SkinnedMesh(form);
    const ben = new Bone();
    hud.add(ben);
    hud.bind(new Skeleton([ben]));
    return spretning(hud, [0], [1], new Vector3(), new Vector3(0, 0, 0.05), new Vector3(0.02 * sida, 0, 0), upp, stod);
  };
  assert.equal(vrid(0.002, -1), 0);
  assert.equal(vrid(-0.005, -1, 0), 0);
  for (const sida of [-1, 1] as const) {
    const vinkel = vrid(0.005 * sida, sida);
    const efter = new Vector3(0.005 * sida, 0, 0.05).applyAxisAngle(upp, vinkel);
    assert.ok(Math.abs(efter.x + 0.0009 * sida) < 1e-7, `huden ligger ${efter.x * 1000} mm från grannen`);
  }
  const mest = (16 * Math.PI) / 180;
  assert.ok(Math.abs(vrid(-0.05, -1) - mest) < 1e-9);
  assert.ok(Math.abs(vrid(-0.05, -1, 0.5) - mest / 2) < 1e-9);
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
