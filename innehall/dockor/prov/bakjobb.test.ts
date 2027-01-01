// Uppgiften och målet för jobbet som räknar ut rörelserna.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bakmal, type Bakjobb, FLEST_VALDA, lasBakjobb } from '../bakjobb.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const [DEALER, A, B] = [nyttId(701), nyttId(801), nyttId(802)];
const JOBB: Bakjobb = { dealer: DEALER, version: 2, rorelser: [A, B] };

test('en hel uppgift läses som den är, allt annat blir null, och målet är dockans version', () => {
  assert.deepEqual(lasBakjobb(JOBB), JOBB);
  assert.deepEqual(lasBakjobb({ ...JOBB, rorelser: [] })?.rorelser, [], 'hela listan');
  const manga = (antal: number): string[] => Array.from({ length: antal }, (_, nr) => nyttId(nr + 1));
  assert.equal(lasBakjobb({ ...JOBB, rorelser: manga(FLEST_VALDA) })?.rorelser.length, FLEST_VALDA);
  const { rorelser: _, ...utanRorelser } = JOBB;
  const fel: Record<string, unknown> = {
    inget: null, lista: [JOBB], 'ett fält saknas': utanRorelser, 'ett fält för mycket': { ...JOBB, namn: 'Provperson A' }, 'fel dealer': { ...JOBB, dealer: 'dealer-1' },
    'version 0': { ...JOBB, version: 0 }, 'version som text': { ...JOBB, version: '2' }, 'för stor version': { ...JOBB, version: 2 ** 31 },
    'en dubblett': { ...JOBB, rorelser: [A, A] }, 'fel ordning': { ...JOBB, rorelser: [B, A] }, 'ett id i versaler': { ...JOBB, rorelser: [A.replace('0000-4', 'AAAA-4')] },
    'ett hål': { ...JOBB, rorelser: Array(1) }, 'för många': { ...JOBB, rorelser: manga(FLEST_VALDA + 1) }, 'ingen lista': { ...JOBB, rorelser: A },
  };
  for (const [vad, payload] of Object.entries(fel)) assert.equal(lasBakjobb(payload), null, vad);
  assert.equal(bakmal(JOBB), `dealer/${DEALER}/version/2`);
});
