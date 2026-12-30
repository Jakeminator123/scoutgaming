// Studion ska gå att bygga utan en enda inställning, och aldrig skriva ut ett värde.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { app, type Miljo, publikAdress, saknade } from '../miljo.ts';
import { databasadress, PUBLIK, tomMiljo } from './miljohjalp.ts';

tomMiljo();

test('bara rollen studio duger, och ett trasigt värde räknas som saknat', () => {
  assert.deepEqual(saknade({}), ['PUBLIK_ADRESS', 'STUDIO_DATABAS_URL']);
  assert.deepEqual(saknade({ PUBLIK_ADRESS: PUBLIK, STUDIO_DATABAS_URL: databasadress('studio') }), []);
  for (const varde of ['webb', 'migrator', 'spelserver', 'dealerworker'].map((roll) => databasadress(roll)).concat(databasadress('studio', 'disable'), 'inte-en-adress', '')) {
    assert.deepEqual(saknade({ PUBLIK_ADRESS: PUBLIK, STUDIO_DATABAS_URL: varde }), ['STUDIO_DATABAS_URL']);
  }
});

test('utan webbens adress stannar studion, och gissar aldrig på sin egen', () => {
  assert.equal(publikAdress({ PUBLIK_ADRESS: PUBLIK }), PUBLIK);
  assert.equal(publikAdress({ PUBLIK_ADRESS: 'http://localhost:4550' }), 'http://localhost:4550');
  const hemligt = 'hemligt.exempel.invalid';
  const trasiga: Miljo[] = [undefined, '', hemligt, `http://${hemligt}`, `https://${hemligt}/`, `https://${hemligt}/studio`].map((PUBLIK_ADRESS) => ({
    PUBLIK_ADRESS,
    VERCEL_PROJECT_PRODUCTION_URL: 'studion.exempel.invalid',
  }));
  for (const miljo of trasiga) {
    assert.throws(() => publikAdress(miljo), (fel: Error) => fel.message.endsWith(': PUBLIK_ADRESS') && !String(fel.stack).includes(hemligt));
  }
});

test('appen är en per process, har webbens adress och godtas av grund/konton med studions sidor', () => {
  assert.throws(() => app(), /PUBLIK_ADRESS/);
  process.env.PUBLIK_ADRESS = PUBLIK;
  try {
    assert.equal(app(), app());
    assert.equal(app().ursprung, PUBLIK);
  } finally {
    tomMiljo();
  }
});

test('studion läser bara sina två inställningar, och de tre valfria i filer.ts', () => {
  const kod = ['miljo.ts', 'sida.ts', 'proxy.ts', 'next.config.ts'].map((fil) => readFileSync(join(import.meta.dirname, '..', fil), 'utf8')).join('\n');
  const namn = new Set([...kod.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map(([ett]) => ett));
  assert.deepEqual([...namn].sort(), ['NODE_ENV', 'PUBLIK_ADRESS', 'STUDIO_DATABAS_URL']);
  const filer = readFileSync(join(import.meta.dirname, '../filer.ts'), 'utf8');
  assert.deepEqual([...new Set(filer.match(/\b[A-Z]{5,}\b/g))].sort(), ['BORDSFIL', 'FILVARD', 'RUMSBILDER']);
});
