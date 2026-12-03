// SV2-770: the round result lists every bet (main, Perfect Pairs, 21+3), the lines add up to the net, and a finished
// hand's total reads as one number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { betResults } from '../public/win-feedback.js';
import { totalLabel } from '../public/game-events.js';

const card = r => ({ r, s: '♥' });

test('the result lists main, Perfect Pairs and 21+3 per box, adding up to the net (Oleh 9 Nov: $25 + $5 + $5 read "Box 5 · Lose · −$25" for −$35)', () => {
  const receipt = { net: -35, hands: [{ box: 4, stake: 25, result: 0, insured: 0, cards: [card('10'), card('9')],
    sideResults: { pp: { stake: 5, returned: 0, profit: -5 }, tp: { stake: 5, returned: 0, profit: -5 } } }] };
  const lines = betResults(receipt);
  assert.deepEqual(lines.map(l => [l.box, l.bet, l.outcome, l.net]), [[4, 'main', 'lose', -25], [4, 'pp', 'lose', -5], [4, 'tp', 'lose', -5]]);
  assert.equal(lines.reduce((n, l) => n + l.net, 0), receipt.net);
  assert.equal(lines[0].withSide, true);
});

test('a push beside a losing side bet still reads as a push, and the side bet shows the loss (local run: "Push · stake back" for −$10)', () => {
  const receipt = { net: -10, hands: [{ box: 4, stake: 25, result: 25, insured: 0, cards: [card('10'), card('8')],
    sideResults: { pp: { stake: 5, returned: 0, profit: -5 }, tp: { stake: 5, returned: 0, profit: -5 } } }] };
  assert.deepEqual(betResults(receipt).map(l => [l.bet, l.outcome, l.net]), [['main', 'push', 0], ['pp', 'lose', -5], ['tp', 'lose', -5]]);
});

test('a winning side bet uses the server profit; a box without side bets keeps its single line; split hands add no side lines', () => {
  const receipt = { hands: [
    { box: 2, stake: 10, result: 20, insured: 0, cards: [card('8'), card('K')], splitFrom: 2, sideResults: { tp: { stake: 5, returned: 50, profit: 45 } } },
    { box: 2, stake: 10, result: 0, insured: 0, cards: [card('8'), card('5'), card('K')], splitFrom: 2, pp: 0, tp: 0 },
    { box: 5, stake: 25, result: 50, insured: 0, cards: [card('K'), card('Q')] },
  ] };
  assert.deepEqual(betResults(receipt).map(l => [l.box, l.bet, l.outcome, l.net, l.withSide ?? null]),
    [[2, 'main', 'push', 0, true], [2, 'tp', 'win', 45, null], [5, 'main', 'win', 25, false]]);
});

test('a finished hand shows its final total, a hand in play still shows both values', () => {
  assert.equal(totalLabel([card('A'), card('3'), card('5')]), '9/19');
  assert.equal(totalLabel([card('A'), card('3'), card('5')], true), '19');
  assert.equal(totalLabel([card('A'), card('5')], true), '16');
  assert.equal(totalLabel([card('K'), card('9'), card('5')], true), '24');
});
