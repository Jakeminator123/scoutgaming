// eCOGRA (BE-008, ON-042): the roulette help states the wheel's cycle, and it must match the server's round timing.
// A round opens, takes bets for BETTING ms, the ball is thrown LEAD ms before the close, and the next round opens
// SNURR ms after the throw (roulette-rounds.mjs framat: ny(..., r.kastAt + snurr)), so one cycle is
// BETTING - LEAD + SNURR. The help said 35 s while the code gives 39 s (review 20 Nov 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BETTING, LEAD, SNURR } from '../server/roulette-rounds.mjs';
import { TEXTER } from '../public/roulette/js/text.mjs';

test('the roulette help states the cycle the server runs', () => {
  const cycle = (BETTING - LEAD + SNURR) / 1000;
  assert.equal(cycle, 39);
  assert.match(TEXTER.en.rulesNote, new RegExp(`spins every ${cycle} seconds`));
});
