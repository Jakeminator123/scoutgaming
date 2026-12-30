// Flyttade ur games: ett grepp med dockans egna fingrar, och det som alla dockor har gemensamt.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { fingergrepp } from '../figur/fingergrepp.ts';
import { GEMENSAM_MIMIK, LAPPSYNK, LEDER, PERSONEXTRA, PERSONFORMER } from '../figur/rigg.ts';

test('greppet kommer närmare fingertoppens mål med samma längder på fingrets delar', () => {
  const knoge = new Vector3(0.009, 0.001, 0);
  const p = [new Vector3(), new Vector3(0, 0, 0.039), new Vector3(0, -0.013, 0.061), new Vector3(0, -0.031, 0.074)];
  const langder = [0.035, 0.026, 0.022];
  const utanGrepp = langder.map((l, i) => p[i + 1]!.clone().sub(p[i]!).setLength(l));
  const anpassad = fingergrepp(knoge, p, 0, langder, 1);
  const fel = (delar: Vector3[]) => delar.reduce((summa, d) => summa.add(d), knoge.clone()).distanceTo(p[3]!);
  assert.ok(fel(anpassad) < fel(utanGrepp));
  for (const [i, d] of anpassad.entries()) assert.ok(Math.abs(d.length() - langder[i]!) < 1e-10);
});

test('alla dockor har samma leder och ansiktsformer, och läpparna använder bara dem', () => {
  assert.equal(LEDER.length, 45);
  assert.equal(GEMENSAM_MIMIK.length, 51);
  assert.equal(PERSONEXTRA.length, 6);
  assert.equal(new Set(PERSONFORMER).size, 57);
  assert.ok(LAPPSYNK.every((form) => PERSONFORMER.includes(form)));
});
