// Raden man drar i sidled: var den stannar när man släpper.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRAGET, stoppet } from '../delar/dragning.ts';

const STOPP = [0, 760, 1520];

test('ett kort drag räcker till nästa bild åt hållet man drog, och ett tryck flyttar inget', () => {
  assert.equal(stoppet(STOPP, 40, 40), 760);
  assert.equal(stoppet(STOPP, 700, -60), 0);
  assert.equal(stoppet(STOPP, 1000, 240), 1520);
  assert.equal(stoppet(STOPP, 764, DRAGET - 1), 760);
  assert.equal(stoppet(STOPP, 756, 1 - DRAGET), 760);
});

test('raden går aldrig förbi den första eller den sista bilden', () => {
  assert.equal(stoppet(STOPP, 1600, 80), 1520);
  assert.equal(stoppet(STOPP, -30, -30), 0);
  assert.equal(stoppet([], 0, 50), 0);
});
