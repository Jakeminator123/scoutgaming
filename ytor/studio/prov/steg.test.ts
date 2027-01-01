import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import konfiguration from '../next.config.ts';
import { SIDOR } from '../sidor.ts';
import { avdelningar, BAS, STEG, studioadress } from '../steg.ts';

const STUDION = join(import.meta.dirname, '..');

test('de fem stegen ligger i ordning i sina två avdelningar', () => {
  const rader = ['1 skapa-dealer 1-input', '2 skapa-dealer 2-docka', '3 studion 3-rorelser', '4 studion 4-gra-studio', '5 studion 5-lagg-ut'];
  assert.deepEqual(STEG.map(({ id, nr, avdelning }) => `${nr} ${avdelning} ${id}`), rader);
  // Menyn visar varje steg en gång, i samma ordning.
  assert.deepEqual(avdelningar.flatMap(({ id, steg }) => steg.map((ett) => `${ett.nr} ${id} ${ett.id}`)), rader);
});

test('adressen i webben och sidan i studion är samma sak', () => {
  assert.deepEqual(
    SIDOR.map(({ vag }) => studioadress(vag)),
    [
      '/studio', '/studio/1-input', '/studio/2-docka', '/studio/3-rorelser', '/studio/4-gra-studio', '/studio/5-lagg-ut',
      '/studio/3-rorelser/tagningsplan', '/studio/bibliotek/scener', '/studio/3-rorelser/tagning', '/studio/bibliotek/dealrar',
    ],
  );
});

test('Next har samma bas, och bara steg.ts skriver den', () => {
  assert.equal(BAS, '/studio');
  assert.equal(konfiguration.basePath, BAS);
  const filer = readdirSync(STUDION, { recursive: true, encoding: 'utf8' })
    .filter((fil) => /\.tsx?$/.test(fil) && !/(?:^|[\\/])(?:node_modules|\.next|prov)[\\/]/.test(fil));
  assert.ok(filer.length > 5);
  // En sträng som börjar på /studio. I Link och redirect() hade den blivit /studio/studio.
  assert.deepEqual(filer.filter((fil) => /['"`]\/studio(?![\w-])/.test(readFileSync(join(STUDION, fil), 'utf8'))), ['steg.ts']);
});
