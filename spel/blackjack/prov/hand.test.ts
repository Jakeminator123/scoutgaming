// Handens summa i kontraktet. Den gamla kärnans svar vaktas dessutom av facit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arBlackjack, handsumma } from '../kontrakt/hand.ts';
import type { Kort, Valor } from '../kontrakt/lage.ts';

const hand = (text: string): Kort[] => text.split(' ').filter(Boolean).map((r) => ({ r: r as Valor, s: '♠' }));

test('summan är hård, mjuk eller har flera ess', () => {
  for (const [text, total, soft] of [
    ['', 0, false],
    ['2 3 4 5 6', 20, false], ['7 8 9', 24, false], ['10 J Q', 30, false],
    ['A 6', 17, true], ['A 6 4', 21, true], ['A 6 5', 12, false],
    ['A A', 12, true], ['A A 9', 21, true], ['A A K', 12, false], ['A A A A', 14, true], ['A A 9 K', 21, false],
  ] as const) assert.deepEqual(handsumma(hand(text)), { total, soft }, text);
});

test('blackjack är bara ett ess och en tia på två kort', () => {
  for (const text of ['A 10', 'J A', 'A Q', 'K A']) assert.equal(arBlackjack(hand(text)), true, text);
  for (const text of ['', 'A', 'A A', 'A 9', '10 K', '7 7 7', 'A 5 5', 'A K Q']) assert.equal(arBlackjack(hand(text)), false, text);
});
