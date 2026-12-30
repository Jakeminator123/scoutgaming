// Slumpade rundor mot facit: 3 000 rundor per frö. Kör filens del av fröna, se facitdel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { facitdel } from './facit.ts';
import { korSlumprundor } from './slumprundor.ts';

for (const { fro, utfall } of facitdel('slumprundor', import.meta.url)) {
  test(`slumpade rundor, frö ${fro}`, () => {
    const { gront: _, ...facit } = utfall;
    assert.deepEqual(korSlumprundor(fro, 3000, { granska: false }), facit);
  });
}
