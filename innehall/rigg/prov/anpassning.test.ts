// Flyttade ur games: golvet under dealern, armbågens fria vinkel och hur armen vrids.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { armvridning, bandvridning, bojaxel } from '../figur/armbage.ts';
import { LIVE } from '../figur/bordet.ts';
import { armbagsriktning, fotplan } from '../figur/individuell.ts';

const RAD = Math.PI / 180;

test('plattformen höjer bara en stående dealer och når aldrig bordets höjd', () => {
  const golv = -LIVE.floor.feltOverFloor;
  assert.equal(fotplan('staende-dealer'), golv);
  assert.equal(fotplan('staende-dealer', 15), golv + 0.15);
  for (const roll of ['sittande-dealer', 'sittande-spelare', 'neutral'] as const) assert.equal(fotplan(roll, 15), golv);
  for (const cm of [-1, NaN, Infinity, LIVE.floor.feltOverFloor * 100]) {
    assert.throws(() => fotplan('staende-dealer', cm), /Fotplattform/);
  }
});

test('armbågen håller sig på sin cirkel runt armen också när spårets arm är rak', () => {
  const axel = new Vector3(0, 0.3, 0);
  const handled = new Vector3(0, 0.1, 0.3);
  const langs = handled.clone().sub(axel).normalize();
  const mitt = axel.clone().lerp(handled, 0.5);
  for (const sida of [0, 1]) {
    const ut = new Vector3();
    armbagsriktning(ut, langs, mitt, 0.15, axel, handled, sida, null, 0.85, 0.24);
    assert.ok(Math.abs(ut.dot(langs)) < 1e-10);
    assert.ok(Math.abs(ut.length() - 1) < 1e-10);
    assert.ok((sida ? ut.x : -ut.x) > 0);
  }
});

test('en underarm som pekar lite utåt i grundläget vrider inte armbågens led runt överarmen', () => {
  for (const s of [-1, 1]) {
    const over = new Vector3(s * 0.36, -0.93, -0.01).normalize();
    const under = new Vector3(s * 0.51, -0.86, 0.08).normalize();
    const fram = over.clone().cross(new Vector3(0, 0, 1)).normalize();
    assert.ok(bojaxel(over, under, true).distanceTo(fram) < 1e-8);
    assert.ok(bojaxel(over, under, false).angleTo(fram) > Math.PI / 4);
    const bojd = new Vector3(s * 0.5, -0.48, 0.72).normalize();
    assert.ok(bojaxel(over, bojd, true).distanceTo(over.clone().cross(bojd).normalize()) < 1e-8);
    for (const v of [0, 45, 90, 110, 150, 180]) {
      const ut = bandvridning(s * v * RAD) / RAD;
      assert.ok(Math.abs(ut - s * Math.min(60, Math.max(0, v - 90))) < 1e-8);
    }
  }
});

test('en hand som vänds framåt får samma vridning efter ett hopp som när spåret spelas dit', () => {
  for (const s of [-1, 1]) {
    const hopp = armvridning(s * 154.5 * RAD, -s * 90 * RAD, s * 83.3 * RAD);
    const spelad = armvridning(-s * 205.5 * RAD, -s * 90 * RAD, s * 83.3 * RAD);
    assert.ok(Math.abs(hopp.rest - spelad.rest) < 1e-10);
    assert.ok(Math.abs(hopp.flytta - spelad.flytta) < 1e-10);
    assert.ok(Math.abs(hopp.rest + hopp.flytta + s * 205.5 * RAD) < 1e-10);
    assert.ok(Math.abs(hopp.rest + s * 135 * RAD) < 1e-10);
    assert.equal(Math.abs(armvridning(s * 110 * RAD, 0, -s * 10 * RAD).flytta), 0);
  }
});
