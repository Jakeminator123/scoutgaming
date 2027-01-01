// Studion ska gå att bygga utan en enda inställning, och aldrig skriva ut ett värde.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { app, type Miljo, pool, publikAdress, ruttapp, saknade } from '../miljo.ts';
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

test('utan inställningar går rutterna att läsa in, och de nekar allt', async () => {
  // Precis så läser bygget dem.
  const { POST } = await import('../app/api/filer/tillstand/route.ts');
  const { POST: klar } = await import('../app/api/filer/[tillstand]/klar/route.ts');
  const { GET, HEAD } = await import('../app/api/fil/[id]/route.ts');
  const id = '00000000-0000-4000-8000-000000000001';
  const huvuden = (adress: string) => ({ origin: adress, 'content-type': 'application/json', cookie: '__Host-scout=a' });
  for (const adress of [PUBLIK, 'http://localhost:4450']) {
    const post = (vag: string) => new Request(`${adress}/studio/api/${vag}`, { method: 'POST', headers: huvuden(adress), body: '{}' });
    const svaren = await Promise.all([
      POST(post('filer/tillstand'), { params: Promise.resolve({}) }),
      klar(post(`filer/${id}/klar`), { params: Promise.resolve({ tillstand: id }) }),
      ...[GET, HEAD].map((rutt) => rutt(new Request(`${adress}/studio/api/fil/${id}`), { params: Promise.resolve({ id }) })),
    ]);
    assert.deepEqual(svaren.map(({ status }) => status), [403, 403, 403, 403]);
  }
  assert.throws(() => pool(), /: PUBLIK_ADRESS, STUDIO_DATABAS_URL$/);
});

test('rutterna får sidornas app när adressen finns, och poolen är en per process', async () => {
  process.env.PUBLIK_ADRESS = PUBLIK;
  try {
    assert.equal(ruttapp(), app());
    assert.throws(() => pool(), /: STUDIO_DATABAS_URL$/);
    process.env.STUDIO_DATABAS_URL = databasadress('studio');
    const poolen = pool();
    assert.equal(pool(), poolen);
    await poolen.end();
  } finally {
    tomMiljo();
  }
});

test('studion läser bara sina två inställningar, de sex valfria i filer.ts, lagrets tre, grinden och bildernas', () => {
  const kod = ['miljo.ts', 'sida.ts', 'proxy.ts', 'varden.ts', 'next.config.ts'].map((fil) => readFileSync(join(import.meta.dirname, '..', fil), 'utf8')).join('\n');
  const namn = new Set([...kod.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map(([ett]) => ett));
  assert.deepEqual([...namn].sort(), ['NODE_ENV', 'PUBLIK_ADRESS', 'STUDIO_DATABAS_URL']);
  const filer = readFileSync(join(import.meta.dirname, '../filer.ts'), 'utf8');
  assert.deepEqual([...new Set(filer.match(/\b[A-Z]{5,}\b/g))].sort(), ['BORDSFIL', 'DOCKFILER', 'DOCKSPAR', 'FILMFILER', 'FILVARD', 'RUMSBILDER']);
  const las = (fil: string): string => readFileSync(join(import.meta.dirname, '..', fil), 'utf8');
  // Webbens adress avgör om molnet får väljas. Lagret läser aldrig miljön själv.
  const { lasta = '' } = /const \{(?<lasta>[^}]*)\} = miljo;/.exec(las('lagerval.ts'))!.groups!;
  assert.deepEqual(lasta.trim().split(/,\s*/).sort(), ['FILLAGER', 'FILLAGER_NYCKEL', 'PUBLIK_ADRESS', 'STUDIO_PRIVAT_NYCKEL']);
  for (const fil of ['lagerval.ts', 'lager.ts']) assert.doesNotMatch(las(fil), /process\.env[.[]|\bmiljo(?:\[|\.[A-Z])/, fil);
  assert.deepEqual([...new Set(las('lagg-ut/bildlager.ts').match(/\b(?:FILLAGER|STUDIO)\w*/g))].sort(), ['FILLAGER', 'FILLAGER_NYCKEL', 'STUDIO_PUBLIK_NYCKEL']);
  assert.deepEqual([...new Set(las('grind.ts').match(/\b[A-Z]+_[A-Z]+\b/g))], ['PERSONFILER_OPPNA']);
});
