// Senaste arbetet på studions första sida: vilka scener som visas, ordningen, dagen de sparades och vart Fortsätt leder.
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
const post = (nr: number, undanlagd = false, sparad = '2027-01-01T12:00:00Z'): Scenpost => ({
  id: id(nr), namn: `Provscen ${nr}`, utkast: { dealer: 'docka', bakgrund: 'gron', bord: 'vinrod', sko: 'klar', slask: 'klar' },
  revision: nr + 1, lage: 'utkast', undanlagd, sparad: new Date(sparad), last: null,
});
const LAGRET = '/lokala-filer/publikt';
const visade = (poster: readonly Scenpost[]): string[] => senasteArbetet(poster, utbud, null).map((kort) => kort.id);

test('de tre första visas i dörrens ordning, och en undanlagd scen tar ingen plats', () => {
  assert.equal(ANTAL_SENASTE, 3);
  assert.deepEqual(visade([post(5), post(2, true), post(4), post(1), post(3)]), [id(5), id(4), id(1)]);
  assert.deepEqual(visade([post(2), post(1)]), [id(2), id(1)]);
});

test('sidan sorterar inte om det som dörren har ordnat, och varje kort bär sin egen tid', () => {
  // Tiderna går emot ordningen med flit: då syns en egen sortering, vilket håll den än har.
  const tider = ['2026-12-30T12:00:00.000Z', '2027-01-01T12:00:00.000Z', '2026-12-31T12:00:00.000Z'];
  const korten = senasteArbetet(tider.map((tid, nr) => post(nr + 1, false, tid)), utbud, null);
  assert.deepEqual(korten.map((kort) => [kort.id, kort.sparad.toISOString()]), tider.map((tid, nr) => [id(nr + 1), tid]));
});

test('kortet har scenens bild, med adressen i lagret, när scenen är som den lades ut', () => {
  const bild = `scener/${id(1)}/${'a'.repeat(64)}.jpg`;
  const last = { slag: 'docka', dealer: null, bord: 'Bord', bakgrund: 'Grön', bild } as const;
  const korten = senasteArbetet([{ ...post(1), lage: 'utlagd', last }, { ...post(2), lage: 'andrad', last }], utbud, LAGRET);
  assert.deepEqual(korten.map((kort) => kort.bild), [`${LAGRET}/${bild}`, null]);
});

test('kortet säger i dag, i går eller datumet, efter dagen i Sverige', () => {
  const orden = (sparad: string, nu: string): string => studio.senaste.sparad(new Date(sparad), new Date(nu));
  // Halv ett på natten i Sverige är det fortfarande i går i UTC.
  const natt = '2026-12-31T23:30:00Z';
  assert.equal(orden('2026-12-31T23:05:00Z', natt), 'Sparad i dag.');
  assert.equal(orden('2026-12-31T22:55:00Z', natt), 'Sparad i går.');
  assert.equal(orden('2026-12-30T22:55:00Z', natt), 'Sparad den 30 december 2026.');
  // Databasens klocka går en minut före, över midnatt.
  assert.equal(orden('2026-12-31T23:00:30Z', '2026-12-31T22:59:30Z'), 'Sparad i dag.');
  // Dygnet då klockan ställs om har 25 timmar.
  assert.equal(orden('2026-10-24T22:10:00Z', '2026-10-26T22:50:00Z'), 'Sparad i går.');
});

test('utan scener, och när alla är undanlagda, finns inga kort', () => {
  assert.deepEqual(visade([]), []);
  assert.deepEqual(visade([post(1, true), post(2, true)]), []);
});

test('Fortsätt öppnar scenen i steg 4 med sin sparning, och namnet står aldrig i adressen', () => {
  const [kort] = senasteArbetet([post(7)], utbud, null);
  const lank = new URL(kort!.lank, 'https://studion.example');
  assert.equal(lank.pathname, '/studio/4-gra-studio');
  assert.deepEqual(lasPekaren(lank.searchParams), { id: id(7), revision: 8 });
  assert.equal(lank.searchParams.get('bord'), 'vinrod');
  assert.doesNotMatch(decodeURIComponent(lank.href), /Provscen/);
});
