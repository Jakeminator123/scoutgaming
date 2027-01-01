// Rörelseprovets rader i schemat. Att de går att baka och spela prövas i mottagningen.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RORELSEPROVET } from '@scout/innehall-dockor/format';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { PROVETS_RADER, rorelseId } from './provets-rorelser.ts';

test('varje rörelse i provet har precis en rad i schemat, och börjar där den förra slutar', () => {
  const blev = PROVETS_RADER.map(({ handling, mal: { plats = null, hand = null, kort = null }, fran, till }) =>
    ({ handling, plats, hand, kort, fran: fran.namn, till: till.namn }));
  assert.deepEqual(blev, RORELSEPROVET);
  for (const rad of PROVETS_RADER) {
    const { handling, mal: { plats, hand, kort }, fran, till } = rad;
    const lika = FORSTA_RADERNA.filter((en) => en.handling === handling && en.mal.plats === plats && en.mal.hand === hand && en.mal.kort === kort
      && en.fran.namn === fran.namn && en.till.namn === till.namn);
    assert.deepEqual(lika, [rad]);
  }
  // Också ankarets version, annars hoppar dockan i skarven. Den sista slutar där den första börjar, så att provet går runt.
  for (const [nr, { till }] of PROVETS_RADER.entries()) assert.deepEqual(till, PROVETS_RADER[(nr + 1) % PROVETS_RADER.length]!.fran);
  assert.equal(new Set(PROVETS_RADER.map(rorelseId)).size, PROVETS_RADER.length);
});
