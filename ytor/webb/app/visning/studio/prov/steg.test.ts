import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scenUrAdress } from '../../scen.ts';
import { STEG, stegadress } from '../steg.ts';

test('de fem stegen ligger i ordning i sina två avdelningar', () => {
  assert.deepEqual(
    STEG.map(({ id, nr, avdelning }) => `${nr} ${avdelning} ${id}`),
    [
      '1 skapa-dealer 1-input',
      '2 skapa-dealer 2-docka',
      '3 studion 3-rorelser',
      '4 studion 4-gra-studio',
      '5 studion 5-lagg-ut',
    ],
  );
});

test('scenen följer med i adressen till nästa steg', () => {
  const val = { bakgrund: 'studio', bord: 'vinrott' } as const;
  const adress = new URL(stegadress('5-lagg-ut', val), 'http://localhost');
  assert.equal(adress.pathname, '/visning/studio/5-lagg-ut');
  assert.deepEqual(scenUrAdress(adress.searchParams), val);
});
