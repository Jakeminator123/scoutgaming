import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Filmklipp } from '../format.ts';
import { somUppgift } from '../uppgift.ts';
import { KLIPP } from './provklipp.ts';

test('varje fält i klippet följer med till uppgiften', () => {
  const klipp: Filmklipp = { ...KLIPP, riktning: 'in', till: { namn: 'A1', version: 'v2' }, rattighet: 'blocked' };
  assert.deepEqual(somUppgift(klipp), {
    slag: 'film', handling: 'ge-kort', mal: { plats: 4, hand: 1, kort: 1, riktning: 'in' }, fran: { namn: 'A2.3', version: 'v1' },
    till: { namn: 'A1', version: 'v2' }, rutor: 48, bilderPerSekund: 24, bordsform: 'halvcirkel', kamera: 'kamera-1', rattighet: 'blocked',
  });
});

test('ett tomt mål utelämnas, var för sig', () => {
  const mal = (andrat: Partial<Filmklipp>): object => somUppgift({ ...KLIPP, ...andrat }).mal;
  assert.deepEqual(mal({ plats: null, hand: null, kort: null }), {});
  assert.deepEqual(mal({ plats: null, hand: null }), { kort: 1 });
  assert.deepEqual(mal({ hand: null, kort: null, riktning: 'ut' }), { plats: 4, riktning: 'ut' });
});
