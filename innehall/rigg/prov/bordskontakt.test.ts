// Flyttade ur games: fingrarnas grepp, när en hand räknas som vilande, och ärmen mot bordets kant.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { LIVE, liveShoeCard } from '../figur/bordet.ts';
import { bordskontakt, vilovikt } from '../figur/bordskontakt.ts';
import type { FigurePose } from '../figur/figure-model.ts';
import { fingergrepp } from '../figur/fingergrepp.ts';

test('en vilande hand följer spårets riktningar men söker inte spårets fingertoppar', () => {
  const punkter = [new Vector3(), new Vector3(0.01, 0, 0), new Vector3(0.02, -0.002, 0), new Vector3(0.03, -0.007, 0)];
  const ben = [0.009, 0.008, 0.006];
  const grepp = (flytt: number, vila: number) =>
    fingergrepp(new Vector3(), punkter.map((p) => p.clone().addScalar(flytt)), 0, ben, 1, vila);
  const fri = grepp(0, 1);
  const flyttad = grepp(0.02, 1);
  for (const [i, langd] of ben.entries()) {
    assert.ok(Math.abs(fri[i]!.length() - langd) < 1e-10);
    assert.ok(fri[i]!.distanceTo(flyttad[i]!) < 1e-10);
  }
  assert.ok(grepp(0.02, 0)[0]!.distanceTo(fri[0]!) > 1e-4);
});

test('en mycket kort ytterled i spåret vänder inte fingrets ytterled', () => {
  const ben = [0.03, 0.024, 0.019];
  const [a, b, c] = [new Vector3(), new Vector3(0.03, 0, 0), new Vector3(0.054, 0, 0)];
  for (const z of [-0.003, 0, 0.003]) {
    const topp = c.clone().add(new Vector3(0, 0, z));
    const [, mitten, ytterst] = fingergrepp(a, [a, b, c, topp], 0, ben, 1, 0, 0.019);
    assert.ok(Math.abs(ytterst!.length() - 0.019) < 1e-9);
    assert.ok(mitten!.angleTo(ytterst!) < 0.1);
  }
});

test('vilan avgörs per hand och tonas bort vid kort, bunt, sko och utanför filten', () => {
  const punkter = Array.from({ length: 21 }, (_, i): [number, number, number] => [0, i ? 0.0095 : 0.019, -1.3]);
  const p = { hands: [{ points: punkter }, null] } as unknown as FigurePose;
  assert.equal(vilovikt(p, 0), 1);
  assert.equal(vilovikt(p, 1), 0);
  punkter[8]![1] = 0.015;
  assert.ok(vilovikt(p, 0) > 0 && vilovikt(p, 0) < 1);
  punkter[8]![1] = 0.0095;
  p.card = { c: [0.01, 0.05, -1.3], n: [0, 1, 0], l: [0, 0, 1] };
  assert.equal(vilovikt(p, 0), 0);
  p.card.c = liveShoeCard().centre;
  assert.equal(vilovikt(p, 0), 1);
  p.card.stack = 3;
  assert.equal(vilovikt(p, 0), 0);
  p.card = null;
  punkter[4] = [...liveShoeCard().centre];
  punkter[4][1] = 0.0095;
  assert.equal(vilovikt(p, 0), 0);
  punkter[4] = [0, 0.0095, LIVE.felt.edgeZ - 0.01];
  assert.equal(vilovikt(p, 0), 0);
});

test('bordets kant flyttar ärmen utan att röra handen eller ändra armens längder', () => {
  const [upper, fore, hand] = [new Bone(), new Bone(), new Bone()];
  upper.name = 'RightArm';
  fore.name = 'RightForeArm';
  hand.name = 'RightHand';
  const z = LIVE.felt.edgeZ - LIVE.rail.width / 2;
  upper.position.set(0, 0.35, z - 0.13);
  fore.position.set(-0.16, -0.25, 0.13);
  hand.position.set(0.16, -0.05, 0.13);
  upper.add(fore);
  fore.add(hand);
  const form = new BufferGeometry();
  form.setAttribute('position', new Float32BufferAttribute([-0.16, 0.017, z], 3));
  form.setAttribute('skinIndex', new Uint16BufferAttribute([1, 0, 0, 0], 4));
  form.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0], 4));
  const hud = new SkinnedMesh(form);
  hud.add(upper);
  hud.updateMatrixWorld(true);
  hud.bind(new Skeleton([upper, fore, hand]));
  const fore0 = { hand: hand.matrixWorld.clone(), under: fore.position.length(), ytterst: hand.position.length() };
  const punkt = () => hud.getVertexPosition(0, new Vector3());
  assert.ok(punkt().y < LIVE.rail.above);
  bordskontakt(hud, { upper, fore, hand }, null)(0);
  hud.updateMatrixWorld(true);
  const q = punkt();
  const t = (q.z - z) / (LIVE.rail.width / 2);
  assert.ok(q.y > LIVE.rail.above * Math.sqrt(Math.max(0, 1 - t * t)));
  assert.ok(hand.matrixWorld.elements.every((v, i) => Math.abs(v - fore0.hand.elements[i]!) < 1e-10));
  assert.equal(fore.position.length(), fore0.under);
  assert.equal(hand.position.length(), fore0.ytterst);
});
