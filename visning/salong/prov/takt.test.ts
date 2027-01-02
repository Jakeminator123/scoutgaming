import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skapaTakt } from '../rum/takt.ts';

const kor = (takt: ReturnType<typeof skapaTakt>, sekunder: number, bilder: number): number => {
  let byten = 0;
  for (let i = 0; i < bilder; i++) if (takt.bild(sekunder)) byten++;
  return byten;
};

test('en snabb maskin behåller full skärpa', () => {
  const takt = skapaTakt(2);
  assert.equal(kor(takt, 1 / 60, 1000), 0);
  assert.equal(takt.tathet, 2);
  assert.equal(takt.trott, false);
});

test('skärpan är aldrig högre än skärmens', () => {
  assert.equal(skapaTakt(1).tathet, 1);
  assert.equal(skapaTakt(1.75).tathet, 1.5);
  assert.equal(skapaTakt(3).tathet, 2);
});

test('en lite för långsam maskin går ned ett steg i taget och går aldrig tillbaka till det den inte klarade', () => {
  const takt = skapaTakt(2);
  assert.equal(kor(takt, 1 / 30, 40), 2);
  const nere = takt.tathet;
  assert.ok(nere < 2);
  kor(takt, 1 / 120, 3000);
  assert.ok(takt.tathet < 1.5, 'steget som var för tungt prövas inte igen');
});

test('en maskin som ritar på processorn blir trött och slutar rita hela tiden', () => {
  const takt = skapaTakt(2);
  kor(takt, 0.3, 100);
  assert.equal(takt.tathet, 0.6);
  assert.equal(takt.trott, true);
});

test('en flik i bakgrunden räknas inte som en långsam maskin', () => {
  const takt = skapaTakt(2);
  kor(takt, 1 / 60, 50);
  takt.bild(40);
  assert.equal(kor(takt, 1 / 60, 50), 0);
  assert.equal(takt.tathet, 2);
});
