// Priset på en tagning och summan. Ett fel här visar ett belopp som inte stämmer, eller 0 för något som ingen vet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prisFor, summera, type Belopp, type Sekundpris } from '../tagningspris.ts';

const PRIS: Sekundpris = { krediterPerTioSekunder: 282, centPerKredit: 1, valuta: 'USD', last: '2026-11-01' };
const usd = (minsta: number): Belopp => ({ minsta, valuta: 'USD' });

test('en tom lista har ingen summa, och den är inte 0', () => assert.equal(summera([]), null));

test('en rad utan pris gör summan okänd, var den än står', () => {
  for (const rader of [[null], [null, usd(5)], [usd(5), null], [usd(5), null, usd(7)]]) assert.equal(summera(rader), null);
  assert.equal(prisFor(8, null), null);
  assert.deepEqual(summera([usd(5), usd(7)]), usd(12));
});

test('varje rad avrundas uppåt för sig, och summan är de avrundade raderna', () => {
  assert.deepEqual(prisFor(10, PRIS), { krediter: 282, minsta: 282, valuta: 'USD' });
  // 6 sekunder är 169,2 krediter och betalas som 170.
  assert.deepEqual(prisFor(6, { ...PRIS, centPerKredit: 2 }), { krediter: 170, minsta: 340, valuta: 'USD' });
  const rader = Array.from({ length: 40 }, () => prisFor(6, PRIS));
  assert.deepEqual(summera(rader), usd(40 * 170));
  assert.notEqual(prisFor(40 * 6, PRIS)!.minsta, 40 * 170);
});

test('två valutor läggs aldrig ihop', () => {
  assert.equal(summera([usd(5), { minsta: 5, valuta: 'EUR' }]), null);
  assert.equal(summera([usd(5), usd(5), { minsta: 0, valuta: 'EUR' }]), null);
});

test('ett tal som inte är helt, är under 0 eller är för stort ger inget pris', () => {
  for (const sekunder of [-1, 2.5, Number.NaN, Infinity]) assert.equal(prisFor(sekunder, PRIS), null, String(sekunder));
  for (const fel of [{ krediterPerTioSekunder: 28.2 }, { krediterPerTioSekunder: -282 }, { centPerKredit: 0.5 }, { centPerKredit: Number.NaN }]) {
    assert.equal(prisFor(8, { ...PRIS, ...fel }), null, JSON.stringify(fel));
  }
  assert.equal(prisFor(Number.MAX_SAFE_INTEGER, PRIS), null);
  for (const minsta of [1.5, -3, Number.NaN]) assert.equal(summera([usd(4), usd(minsta)]), null, String(minsta));
  assert.equal(summera([usd(Number.MAX_SAFE_INTEGER), usd(1)]), null);
});
