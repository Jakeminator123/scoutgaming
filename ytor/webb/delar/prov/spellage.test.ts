import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spel } from '@scout/grund-publicering';
import { lobbylank } from '../lobbylank.ts';
import { type Lagesord, spellage } from '../spellage.ts';

test('varje läge har ett ord, och bara live är öppet', () => {
  const lagen: readonly [Spel['lage'], Spel['pausadAv'], Lagesord][] = [
    ['live', null, 'oppet'],
    ['paused', 'operator', 'pausat'],
    ['paused', null, 'pausat'],
    ['paused', 'scout', 'pausat_av_scout'],
    ['paused', 'erasure', 'pausat_radering'],
    ['draft', null, 'inte_oppnat'],
    ['removed', null, 'inte_oppnat'],
  ];
  for (const [lage, pausadAv, ord] of lagen) assert.equal(spellage({ lage, pausadAv }), ord, `${lage} ${pausadAv}`);
});

const PROVBOLAGET = { slug: 'provbolaget', hus: false };

test('Scout delar den gemensamma lobbyn, inte en egen som är tom', () => {
  assert.equal(lobbylank({ slug: 'scout', hus: true }, 'https://prov.example'), 'https://prov.example/lobby');
});

test('lobbylänken är hela adressen, och null när bolaget inte kan ha en lobby', () => {
  assert.equal(lobbylank(PROVBOLAGET, 'https://prov.example'), 'https://prov.example/provbolaget');
  assert.equal(lobbylank(PROVBOLAGET, 'http://localhost:4440'), 'http://localhost:4440/provbolaget');
  for (const slug of ['', 'chef', 'studio', 'Provbolaget', '../chef', '/annan.example', 'prov?bord=x']) {
    assert.equal(lobbylank({ slug, hus: false }, 'https://prov.example'), null, slug);
  }
  assert.equal(lobbylank(PROVBOLAGET, 'ingen adress'), null);
});
