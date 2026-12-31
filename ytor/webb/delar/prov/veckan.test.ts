import assert from 'node:assert/strict';
import { test } from 'node:test';
import { perioder, perValuta, veckan } from '../veckan.ts';

const rad = (valuta: string, rundor: number, insats: number, ater: number) => ({ valuta, rundor, insats, ater, netto: insats - ater });

test('veckan är sju hela UTC-dygn till och med i dag, och perioden före slutar vid samma klockslag', () => {
  const text = ({ fran, till }: { fran: Date; till: Date }) => [fran.toISOString(), till.toISOString()];
  const nu = new Date('2030-01-08T12:34:56.789Z');
  assert.deepEqual(text(veckan(nu)), ['2030-01-02T00:00:00.000Z', '2030-01-08T12:34:56.789Z']);
  assert.deepEqual(text(perioder(nu, 7).fore), ['2029-12-26T00:00:00.000Z', '2030-01-01T12:34:56.789Z']);
  assert.deepEqual(text(perioder(nu, 30).nu), ['2029-12-10T00:00:00.000Z', '2030-01-08T12:34:56.789Z']);
  // Vid midnatt börjar en ny dag. Också över en omställning av klockan är det dygn i UTC, inte svenska kalenderdagar.
  assert.deepEqual(text(veckan(new Date('2030-04-02T00:00:00Z'))), ['2030-03-27T00:00:00.000Z', '2030-04-02T00:00:00.000Z']);
  assert.deepEqual(text(veckan(new Date('2030-04-01T23:59:59.999Z'))), ['2030-03-26T00:00:00.000Z', '2030-04-01T23:59:59.999Z']);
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
