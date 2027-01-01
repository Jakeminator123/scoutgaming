// De nyaste scenerna på studions första sida: vilka som visas, ordningen, orden och vart Fortsätt leder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Scenpost } from '@scout/innehall-scener/format';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { lasPekaren } from '../scenadress.ts';
import { ANTAL_SENASTE, senasteArbetet } from '../senaste.ts';
import { studio } from '../texter/studio.ts';
import type { Utbud } from '../utbud.ts';

const utbud: Utbud = {
  dealers: [{ id: 'docka' }, { id: 'film' }],
  filmdealrar: [],
  bakgrunder: [{ id: 'gron', namn: 'Grön', visning: { slag: 'farg', farg: '#00b140' }, huvud: true }],
  bord: BORDEN,
  skor: SKOR,
  slaskar: SLASKAR,
};
const id = (nr: number): string => `00000000-0000-4000-8000-00000000000${nr}`;
const post = (nr: number, undanlagd = false): Scenpost => ({
  id: id(nr), namn: `Provscen ${nr}`, utkast: { dealer: 'docka', bakgrund: 'gron', bord: 'vinrod', sko: 'klar', slask: 'klar' },
  revision: nr + 1, lage: 'utkast', undanlagd, sparad: new Date('2027-01-01T12:00:00Z'), last: null,
});
const visade = (poster: readonly Scenpost[]): string[] => senasteArbetet(poster, utbud).map((kort) => kort.id);

test('de tre första visas i dörrens ordning, och en undanlagd scen tar ingen plats', () => {
  assert.equal(ANTAL_SENASTE, 3);
  assert.deepEqual(visade([post(5), post(2, true), post(4), post(1), post(3)]), [id(5), id(4), id(1)]);
  assert.deepEqual(visade([post(2), post(1)]), [id(2), id(1)]);
});

test('orden lovar inte det senast sparade, för ordningen är när scenen skapades', () => {
  for (const ord of Object.values(studio.senaste)) assert.doesNotMatch(ord, /senast|sparade/i);
  assert.match(studio.senaste.rad, /skapade/);
});

test('utan scener, och när alla är undanlagda, finns inga kort', () => {
  assert.deepEqual(visade([]), []);
  assert.deepEqual(visade([post(1, true), post(2, true)]), []);
});

test('Fortsätt öppnar scenen i steg 4 med sin sparning, och namnet står aldrig i adressen', () => {
  const [kort] = senasteArbetet([post(7)], utbud);
  const lank = new URL(kort!.lank, 'https://studion.example');
  assert.equal(lank.pathname, '/studio/4-gra-studio');
  assert.deepEqual(lasPekaren(lank.searchParams), { id: id(7), revision: 8 });
  assert.equal(lank.searchParams.get('bord'), 'vinrod');
  assert.doesNotMatch(decodeURIComponent(lank.href), /Provscen/);
});
