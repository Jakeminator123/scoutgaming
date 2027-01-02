// Driftradens ord för varje utfall, utan anrop.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bokkontroll } from '@scout/grund-planbok/bokkontroll';
import { driftraden } from '../driften.ts';

const NU = Date.parse('2027-01-02T13:20:00Z');
const MINUT = 60_000;
const SPELET = ['bra', 'Spelet svarar', 'Kontrollerat 14.20'];
const TYST = ['fel', 'Spelet svarar inte', 'Kontrollerat 14.20'];
const raden = (bokforingen: Bokkontroll | null, svarar = true) =>
  driftraden({ svarar, bokforingen, nu: NU }).map(({ lage, ord, kontrollerat }) => [lage, ord, kontrollerat]);
const kontroll = (avvikelser: number, vid = NU - 30 * MINUT, misslyckad: number | null = null): Bokkontroll => ({ senast: { vid, avvikelser }, misslyckad });

test('bokföringen har ett eget ord för varje utfall, med tiden då den kontrollerades', () => {
  for (const [svar, lage, ord, tid] of [
    [kontroll(0), 'bra', 'Bokföringen stämmer', 'Kontrollerat 13.50'],
    [kontroll(1), 'fel', 'Bokföringen stämmer inte: 1 avvikelse', 'Kontrollerat 13.50'],
    [kontroll(3), 'fel', 'Bokföringen stämmer inte: 3 avvikelser', 'Kontrollerat 13.50'],
    [{ senast: null, misslyckad: null }, 'oklart', 'Bokföringen är inte kontrollerad än', null],
    [{ senast: null, misslyckad: NU - MINUT }, 'oklart', 'Bokföringen gick inte att kontrollera', 'Kontrollerat 14.19'],
    [null, 'oklart', 'Det går inte att se om bokföringen stämmer', null],
  ] as const) assert.deepEqual(raden(svar), [SPELET, [lage, ord, tid]]);
});

test('ett läsfel gömmer aldrig en avvikelse, och ett äldre svar som stämde räknas inte längre', () => {
  assert.deepEqual(raden(kontroll(2, NU - 30 * MINUT, NU - MINUT))[1], ['fel', 'Bokföringen stämmer inte: 2 avvikelser', 'Kontrollerat 13.50']);
  assert.deepEqual(raden(kontroll(0, NU - 30 * MINUT, NU - MINUT))[1], ['oklart', 'Bokföringen gick inte att kontrollera', 'Kontrollerat 14.19']);
});

test('en kontroll från en annan dag, räknat i svensk tid, har datumet', () => {
  assert.equal(raden(kontroll(0, Date.parse('2027-01-01T23:05:00Z')))[1]![2], 'Kontrollerat 00.05');
  assert.equal(raden(kontroll(0, Date.parse('2027-01-01T22:55:00Z')))[1]![2], 'Kontrollerat 1 januari 23.55');
});

test('svarar spelet inte alls står bara det, men en bokföring som gick att läsa visas ändå', () => {
  assert.deepEqual(raden(null, false), [TYST]);
  assert.deepEqual(raden(kontroll(1), false), [TYST, ['fel', 'Bokföringen stämmer inte: 1 avvikelse', 'Kontrollerat 13.50']]);
});
