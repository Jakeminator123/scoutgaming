// Delade händer mot facit: 50 000 slumpade rundor per frö. Kör filens del av fröna, se facitdel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { korDelningar } from './delning.ts';
import { facitdel } from './facit.ts';

for (const { fro, utfall } of facitdel('delning', import.meta.url)) {
  test(`delade händer, frö ${fro}`, () => {
    const { rader, brott } = korDelningar(fro, 50000);
    assert.deepEqual(brott, []);
    assert.deepEqual(rader, utfall.rader);
  });
}
