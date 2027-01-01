// Listan över sidor mot filerna och rätterna.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { scoutHarRatt, vyerFor } from '@scout/grund-konton/regler';
import { SIDOR } from '../sidor.ts';

const APP = join(import.meta.dirname, '../app');

/** Varje page.* med sin adress. En mapp inom parentes syns inte i adressen. */
const sidfiler = readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((fil) => /(?:^|[\\/])page\.[jt]sx?$/.test(fil))
  .map((fil) => {
    const led = dirname(fil).split(/[\\/]/).filter((del) => del !== '.' && !/^\(.*\)$/.test(del));
    return { vag: `/${led.join('/')}`, kod: readFileSync(join(APP, fil), 'utf8') };
  });

test('varje sida har en rad, och varje rad har en sida', () => {
  assert.equal(SIDOR.length, 10);
  assert.deepEqual(sidfiler.map(({ vag }) => vag).sort(), SIDOR.map(({ vag }) => vag).sort());
});

test('varje sida är skyddad och säger sin egen adress', () => {
  assert.ok(sidfiler.length > 0);
  for (const { vag, kod } of sidfiler) {
    assert.equal(/^export default skyddadSida(?:<[^(]*>)?\(\s*'([^']*)'/m.exec(kod)?.[1], vag, vag);
  }
});

test('steg 2 till 5 har regeln för 3D, och bara steg 2 till 4, tagningsplanen och tagningen har frågor i adressen', () => {
  const egna = SIDOR.filter(({ sok, tredimension }) => sok.length > 0 || tredimension);
  assert.deepEqual(egna.map(({ vag, sok, tredimension }) => ({ vag, sok, tredimension })), [
    { vag: '/2-docka', sok: ['dealer', 'fil'], tredimension: true },
    { vag: '/3-rorelser', sok: ['dealer'], tredimension: true },
    { vag: '/4-gra-studio', sok: ['dealer', 'bakgrund', 'bord', 'sko', 'slask'], tredimension: true },
    { vag: '/5-lagg-ut', sok: [], tredimension: true },
    { vag: '/3-rorelser/tagningsplan', sok: ['dealer'], tredimension: false },
    { vag: '/3-rorelser/tagning', sok: ['dealer', 'jobb', 'tagning'], tredimension: false },
  ]);
});

test('första sidan, Dina scener och Dina dealrar visar scenernas bilder, och ingen annan sida utan 3D läser var filerna ligger', () => {
  assert.deepEqual(SIDOR.filter(({ bilder }) => bilder).map(({ vag }) => vag), ['/', '/bibliotek/scener', '/bibliotek/dealrar']);
  // Adressen till lagrets bilder kommer bara ur lasFiler. En ny sida som läser den utan fältet hade fått sina bilder stoppade.
  const laser = sidfiler.filter(({ kod }) => /\blasFiler\(/.test(kod)).map(({ vag }) => vag);
  assert.deepEqual(laser.sort(), SIDOR.filter(({ bilder, tredimension }) => bilder || tredimension).map(({ vag }) => vag).sort());
});

test('bara en Scoutroll med vyn utvecklare når studion', () => {
  for (const { vag, skydd } of SIDOR) {
    assert.deepEqual(skydd, { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, vag);
    const nar = (['admin', 'chief', 'developer', 'operator', 'player'] as const).filter((roll) => scoutHarRatt(roll, skydd.vy, skydd.ratt));
    assert.deepEqual(nar, ['admin', 'developer'], vag);
    // Rätten finns inte i chefens vy, så den som har båda vyerna behöver just utvecklarens.
    assert.ok(vyerFor('admin').every((vy) => scoutHarRatt('admin', vy, skydd.ratt) === (vy === 'utvecklare')), vag);
  }
});
