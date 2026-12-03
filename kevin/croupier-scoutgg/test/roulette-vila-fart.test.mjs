import test from 'node:test';
import assert from 'node:assert/strict';
import { farTill } from '../public/roulette/js/vila.mjs';

// A beta tester 11 Nov: "her mouth moves about 40 ms behind the voice". The mouth follows the body frame shown and the
// voice follows the clock; the idle clip that starts late caught up only to 40 ms (a dead band of ±40 ms) and stayed there.
test('a clip behind the table chain catches up all the way to the voice, gently', () => {
  assert.equal(farTill(0), 1);
  assert.equal(farTill(0.008), 1, 'within a quarter of a frame: as it is');
  assert.equal(farTill(-0.009), 1);
  assert.equal(farTill(0.04), 1.06, '40 ms behind: no longer left there');
  assert.equal(farTill(0.02), 1.03);
  assert.equal(farTill(0.015), 1.02);
  assert.equal(farTill(-0.02), 0.97);
  assert.equal(farTill(0.2), 1.06, 'never faster than 6 % (not visible)');
  assert.equal(farTill(-0.2), 0.94);
});
