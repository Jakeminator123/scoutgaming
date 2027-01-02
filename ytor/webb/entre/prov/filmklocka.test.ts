import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILMDELAR, FILMSLUT } from '@scout/visning-salong/filmdelar';
import { skapaFilmklocka } from '../filmklocka.ts';

test('filmen går av sig själv till slutet och säger till när en ny del börjar', () => {
  const klocka = skapaFilmklocka();
  const sagt: string[] = [];
  klocka.prenumerera(() => sagt.push(`${klocka.las().del} ${klocka.las().lage}`));
  for (let i = 0; i < 400; i++) klocka.steg(0.05);
  assert.deepEqual(sagt, ['1 gar', '2 gar', '3 gar', '4 gar', '5 gar', '5 slut']);
  assert.equal(klocka.tid(), FILMSLUT);
  assert.deepEqual(klocka.andelar(), FILMDELAR.map(() => 1));
});

test('en del i taget fylls i tidslinjen', () => {
  const klocka = skapaFilmklocka();
  klocka.hoppa(2);
  klocka.steg((FILMDELAR[3]!.start - FILMDELAR[2]!.start) / 2);
  assert.deepEqual(klocka.andelar().map((andel) => Math.round(andel * 100)), [100, 100, 50, 0, 0, 0]);
});

test('paus, vidare och från början', () => {
  const klocka = skapaFilmklocka();
  klocka.steg(1);
  klocka.vaxla();
  klocka.steg(5);
  assert.deepEqual([klocka.tid(), klocka.las().lage], [1, 'star']);
  klocka.vaxla();
  klocka.steg(1);
  assert.equal(klocka.tid(), 2);
  klocka.slut();
  assert.deepEqual(klocka.las(), { del: 5, lage: 'slut' });
  klocka.steg(1);
  klocka.vaxla();
  assert.deepEqual([klocka.tid(), klocka.las()], [0, { del: 0, lage: 'gar' }]);
  // Ett tryck på en del går vidare därifrån, också när filmen var pausad eller slut.
  klocka.vaxla();
  klocka.hoppa(4);
  assert.deepEqual(klocka.las(), { del: 4, lage: 'gar' });
});
