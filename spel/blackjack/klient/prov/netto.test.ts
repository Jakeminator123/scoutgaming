import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { rundansNetto } from '../netto.ts';
import { platsutfall } from '../regler.ts';
import { avgjortLage, nyHand, RUNDA } from './lage.ts';

/** En avgjord runda där servern säger att insats drogs och ater kom tillbaka. */
const avgjord = (insats: number, ater: number, roundId = RUNDA): Bordslage =>
  avgjortLage([nyHand(3, { result: 5_000 })], { mina: [3], me: { lastSettlement: { roundId, insats, ater } } });
const nettot = (lage: Bordslage, nu = 5_000) => { const svar = rundansNetto(lage, nu); return svar && [svar.netto, svar.utfall]; };

test('nettot är det som kom tillbaka minus det som drogs', () => {
  assert.deepEqual(rundansNetto(avgjord(2_500, 5_000), 5_000), { roundId: RUNDA, insats: 2_500, ater: 5_000, netto: 2_500, utfall: 'vinst' });
  assert.deepEqual(nettot(avgjord(2_500, 2_500)), [0, 'lika']);
  assert.deepEqual(nettot(avgjord(2_500, 0)), [-2_500, 'forlust']);
});

test('en vunnen hand med en större förlorad sidoinsats är en förlust', () => {
  const lage = avgjord(2_500 + 10_000, 5_000);
  assert.equal(platsutfall(lage, 5_000)[0]!.utfall, 'vinst', 'handen vann');
  assert.deepEqual(nettot(lage), [-7_500, 'forlust']);
});

test('en förlorad hand med en större vunnen sidoinsats är en vinst', () => {
  assert.deepEqual(nettot(avgjord(3_000, 13_000)), [10_000, 'vinst']);
});

test('fel runda, för tidigt eller ett belopp som inte är hela ören ger null och aldrig 0', () => {
  assert.equal(nettot(avgjord(2_500, 5_000, 'runda-0')), null, 'förra rundans resultat');
  assert.equal(nettot(avgjord(2_500, 5_000), 4_999), null, 'dealerns kort delas än');
  assert.equal(nettot({ ...avgjord(2_500, 5_000), phase: 'round' }), null);
  assert.equal(nettot(avgjortLage([nyHand(3, { result: 5_000 })], { mina: [3] })), null, 'servern har inte sagt något');
  const trasiga = [12.5, -500, Number.NaN, Number.MAX_SAFE_INTEGER + 1, undefined as unknown as number, '500' as unknown as number];
  for (const belopp of trasiga) {
    assert.equal(nettot(avgjord(belopp, 5_000)), null, `insats ${belopp}`);
    assert.equal(nettot(avgjord(2_500, belopp)), null, `ater ${belopp}`);
  }
});
