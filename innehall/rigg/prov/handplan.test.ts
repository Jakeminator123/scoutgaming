// Flyttade ur games: när en handpose gäller, och vilka fingrar den flyttar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import type { Handankare } from '../figur/handankare.ts';
import { forScen, loadFigure, poseOfFrame } from '../figur/index.ts';
import { fingerlage, handplan } from '../figur/handplan.ts';
import { PERSON, provperson, provposer } from './gor-facit.ts';

const p = Array.from({ length: 21 }, () => new Vector3());
const arm = { p: p.map((v) => v.toArray()) };
const kort = { c: [0, 0, 0], n: [0, 1, 0], l: [0, 0, 1] };
const bild = { R: arm, L: arm, card: kort };
const flytt = { Thumb: [2, 0, 0], Index: [0, 4, 0], Middle: [0, 0, 6] } as const;
const mal: Record<string, Handankare> = {
  A1: { ram: 'filt', justeringMm: { Left: flytt } },
  A2M: { ram: 'kort', justeringMm: { Left: flytt, Right: flytt } },
  A3P4C1: { ram: 'kort', justeringMm: { Right: flytt } },
};

test('filten, kortet och handbytet har var sitt mål, och en delad ruta räknas en gång', () => {
  const tider = [{ namn: 'A1', ruta: 0 }, { namn: 'A2M', ruta: 15 }, { namn: 'A2M', ruta: 15 }, { namn: 'A3P4C1', ruta: 32 }, { namn: 'A2M', ruta: 55 }];
  const las = (n: number) => (n === 32 ? { ...bild, card: { ...kort, l: [1, 0, 0] } } : bild);
  const hand = handplan(tider, 30, las, mal);
  assert.equal(fingerlage(p, 'Right', hand(0)), p);
  assert.equal(fingerlage(p, 'Left', hand(0))[12]!.y, 0.006);
  for (const n of [55, 15, 55]) {
    for (const sida of ['Right', 'Left'] as const) {
      const ny = fingerlage(p, sida, hand(n));
      assert.deepEqual([4, 8, 12].map((i) => ny[i]!.toArray()), [[0.002, 0, 0], [0, 0, 0.004], [0, 0.006, 0]]);
      for (const i of [0, 1, 5, 9, 13, 16, 20]) assert.equal(ny[i], p[i]);
    }
  }
  assert.equal(fingerlage(p, 'Left', hand(32)), p);
  assert.deepEqual(fingerlage(p, 'Right', hand(32))[4]!.toArray(), [0, 0, -0.002]);
  assert.deepEqual(fingerlage(p, 'Right', hand(34.5))[4]!.toArray(), [0, 0, -0.001]);
  assert.equal(hand(37), undefined);
  assert.ok(p.every((v) => v.lengthSq() === 0));
  const dubbel = handplan(tider.map((t) => ({ ...t, ruta: t.ruta * 2 })), 60, (n) => las(n / 2), mal);
  assert.equal(dubbel(69)?.vikt, hand(34.5)?.vikt);
  assert.throws(() => handplan([...tider, { namn: 'A1', ruta: 15 }], 30, las, mal), /Motstridiga/);
});

test('utan kort, med en bunt eller med fel riktning på kortet gissas inget mål', () => {
  for (const card of [null, { ...kort, stack: 2 }, { ...kort, l: kort.n }]) {
    assert.equal(handplan([{ namn: 'A2M', ruta: 2 }], 30, () => ({ ...bild, card }), mal)(2), undefined);
  }
  const hand = handplan([{ namn: 'A2M', ruta: 4 }, { namn: 'A3P4C1', ruta: 6 }], 30, () => bild, mal);
  assert.equal(hand(5), undefined);
  assert.equal(hand(6)?.vikt, 1);
});

test('en handpose flyttar bara sin egen hands fingrar, och inget blir kvar i nästa ruta', async () => {
  const figur = await loadFigure(forScen(provperson()), PERSON);
  const { ruta, hoft, lage } = provposer().find(({ namn }) => namn === 'kortet i luften')!;
  const hand = handplan([{ namn: 'A1', ruta: 0 }], 30, () => ruta, mal);
  const stall = (med: boolean) => {
    figur.pose({ ...poseOfFrame(ruta, hoft), ...lage, ...(med ? { handlage: hand(0)! } : {}) });
    figur.root.updateMatrixWorld(true);
    const spetsar = (sida: string) => ['Thumb', 'Index', 'Middle'].map((f) => figur.root.getObjectByName(`${sida}Hand${f}3`)!.localToWorld(new Vector3(0.01, 0.01, 0.01)).toArray());
    return { hoger: spetsar('Right'), vanster: spetsar('Left'), handleder: structuredClone(figur.measure().wristTargets) };
  };
  const fore = stall(false);
  const efter = stall(true);
  assert.deepEqual(efter.handleder, fore.handleder);
  assert.deepEqual(efter.hoger, fore.hoger);
  for (const [i, spets] of fore.vanster.entries()) {
    assert.ok(new Vector3(...spets).distanceTo(new Vector3(...efter.vanster[i]!)) > 0.0001, `finger ${i} står still`);
  }
  assert.deepEqual(stall(false), fore);
});
