import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Besked, Klippkort, Klippuppgift, Kortkrav } from '../format.ts';
import { hogstMs, passar } from '../kontroll.ts';
import { BYTET, klippuppgift } from './hjalp.ts';

const FILM = klippuppgift();
const RORELSE = klippuppgift({ slag: 'rorelse', kamera: null });
const KRAV: Kortkrav = {
  handling: 'ge-kort', mal: { plats: 1, hand: 1, kort: 1 }, fran: SKON, till: SKON, versioner: { fran: `version-${SKON}`, till: `version-${SKON}` },
  bordsform: 'provform', kamera: 'kamera-1', hogstMs: 1000,
};

test('ett klipp som är gjort för kortet passar', () => {
  assert.deepEqual(passar(FILM, KRAV), []);
  assert.deepEqual(passar(RORELSE, { ...KRAV, kamera: null }), []);
  // Fältens ordning i målet spelar ingen roll.
  assert.deepEqual(passar({ ...FILM, mal: { kort: 1, hand: 1, plats: 1 } }, KRAV), []);
});

test('varje fel har sitt eget besked', () => {
  const fall: readonly (readonly [Besked, Partial<Klippuppgift>])[] = [
    ['fel_handling', { handling: 'vinka' }],
    ['fel_mal', { mal: { plats: 2, hand: 1, kort: 1 } }],
    ['fel_mal', { mal: {} }],
    ['fel_ankare', { fran: { namn: VILAN, version: `version-${VILAN}` } }],
    ['fel_ankare', { till: { namn: BYTET, version: `version-${BYTET}` } }],
    ['fel_ankarversion', { fran: { namn: SKON, version: 'en annan' } }],
    ['fel_ankarversion', { till: { namn: SKON, version: 'en annan' } }],
    ['for_langt', { rutor: 26 }],
    ['fel_bordsform', { bordsform: 'en annan' }],
    ['fel_kamera', { kamera: 'kamera-2' }],
    ['sparrad', { rattighet: 'blocked' }],
  ];
  for (const [besked, andrat] of fall) assert.deepEqual(passar({ ...FILM, ...andrat }, KRAV), [besked], JSON.stringify(andrat));
  assert.deepEqual(passar({ ...FILM, handling: 'vinka', rutor: 99, rattighet: 'blocked' }, KRAV), ['fel_handling', 'for_langt', 'sparrad']);
  assert.deepEqual(passar({ ...FILM, rattighet: 'unclear' }, KRAV), []);
});

test('dockans rörelse får kortets handling, men aldrig ett annat mål', () => {
  const krav = { ...KRAV, kamera: null };
  assert.deepEqual(passar({ ...RORELSE, handling: 'vinka' }, krav), []);
  assert.deepEqual(passar({ ...RORELSE, mal: { kort: 1 } }, krav), ['fel_mal']);
});

test('ett klipp på exakt gränsen ryms, och en ruta till gör det inte', () => {
  // 25 bilder i sekunden: 1000 ms är precis 25 rutor. Med 24 bilder ryms 24.
  assert.deepEqual(passar({ ...FILM, rutor: 25 }, KRAV), []);
  assert.deepEqual(passar({ ...FILM, rutor: 24, bilderPerSekund: 24 }, KRAV), []);
  assert.deepEqual(passar({ ...FILM, rutor: 25, bilderPerSekund: 24 }, KRAV), ['for_langt']);
});

test('ett krav som kortet inte ställer prövas inte', () => {
  const annat = { ...FILM, rutor: 9999, kamera: 'kamera-2', fran: { namn: SKON, version: 'en annan' } };
  assert.deepEqual(passar(annat, { ...KRAV, versioner: null, kamera: null, hogstMs: null }), []);
});

test('bordet väntar på ett kort till skon eller handbytet, och på det som sker före korten', () => {
  const tider = { ledMs: 4000, kortMs: 2000 };
  const tiden = (handling: string, till: string): number | null => hogstMs({ handling, mal: {}, fran: SKON, till } satisfies Klippkort, tider);
  assert.deepEqual([SKON, BYTET, VILAN].map((till) => tiden('ge-kort', till)), [2000, 2000, null]);
  assert.deepEqual(['till-skon', 'vand-kort', 'dela', 'vila'].map((handling) => tiden(handling, SKON)), [4000, 4000, 4000, null]);
});
