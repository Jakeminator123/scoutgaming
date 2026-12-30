import assert from 'node:assert/strict';
import { test } from 'node:test';
import { perValuta, veckan } from '../veckan.ts';

const rad = (valuta: string, rundor: number, insats: number, ater: number) => ({ valuta, rundor, insats, ater, netto: insats - ater });

test('veckan är exakt sju dygn bakåt från nu', () => {
  const nu = new Date('2030-01-08T12:34:56.789Z');
  const { fran, till } = veckan(nu);
  assert.deepEqual([fran.toISOString(), till.toISOString()], ['2030-01-01T12:34:56.789Z', '2030-01-08T12:34:56.789Z']);
  // Också över en omställning av klockan är det dygn, inte kalenderdagar.
  assert.equal(till.getTime() - fran.getTime(), 7 * 24 * 60 * 60 * 1000);
});

test('summan är i hela ören, en rad per valuta, och två valutor läggs aldrig ihop', () => {
  assert.deepEqual(perValuta([]), []);
  const dagar = [rad('SEK', 2, 10_001, 5_000), rad('EUR', 1, 700, 900), rad('SEK', 3, 1, 20_000)].map((en, nr) => ({ ...en, spelId: `spel-${nr}` }));
  assert.deepEqual(perValuta(dagar), [rad('EUR', 1, 700, 900), rad('SEK', 5, 10_002, 25_000)]);
});

test('ett tal som inte är hela ören, eller en summa som inte ryms, stoppar i stället för att avrundas', () => {
  assert.throws(() => perValuta([rad('SEK', 1, 0.5, 0)]), RangeError);
  assert.throws(() => perValuta([rad('SEK', 1, Number.NaN, 0)]), RangeError);
  assert.throws(() => perValuta([rad('SEK', 1, Number.MAX_SAFE_INTEGER, 0), rad('SEK', 1, 1, 0)]), RangeError);
});
