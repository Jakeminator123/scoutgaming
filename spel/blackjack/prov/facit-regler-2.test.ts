// Regelkärnan mot facit: samma frö ger samma kort, pengar och utfall i varje steg. Kör filens del av fröna, se facitdel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { facitdel, karna } from './facit.ts';

for (const { fro, utfall } of facitdel('regler', import.meta.url)) {
  test(`regelkärnan, frö ${fro}`, () => assert.deepEqual(karna(fro), utfall));
}
