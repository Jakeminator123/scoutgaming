// Varje rutt mot sin rad, och kontots två rutter utan databas: vad de tar emot och vad de svarar när inget är inställt.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { Ruttrad } from '../sidor.ts';
import { databasadress, tomMiljo } from './miljohjalp.ts';

tomMiljo();
const { POST: loggaIn } = await import('../app/api/konto/logga-in/route.ts');
const { POST: loggaUt } = await import('../app/api/konto/logga-ut/route.ts');

const APP = join(import.meta.dirname, '../app');
const filer = readdirSync(APP, { recursive: true, encoding: 'utf8' });
const mappar = (namn: RegExp) => filer.filter((fil) => namn.test(fil)).map(dirname).sort();
const RUTTER = mappar(/(?:^|[\\/])route\.[jt]sx?$/);

test('varje rutt har sin egen rad med samma väg, metod och skydd som koden', async () => {
  assert.ok(RUTTER.length >= 3);
  assert.deepEqual(mappar(/(?:^|[\\/])rutt\.ts$/), RUTTER);
  for (const mapp of RUTTER) {
    const { RUTT } = (await import(pathToFileURL(join(APP, mapp, 'rutt.ts')).href)) as { RUTT: Ruttrad };
    const led = mapp.split(/[\\/]/).filter((del) => !/^\(.*\)$/.test(del));
    assert.equal(RUTT.vag, `/${led.join('/')}`);
    assert.ok(existsSync(join(APP, mapp, 'route.ts')), `${mapp}: rutten heter route.ts`);
    const kod = readFileSync(join(APP, mapp, 'route.ts'), 'utf8');
    const metoder = [...kod.matchAll(/^export const ([A-Z]+) = (oppen|skyddad)(?:<[^(]*>)?\(\s*app\(\),\s*\{([^}]*)\}/gm)];
    assert.deepEqual(metoder.map(([, metod]) => metod), [RUTT.metod], RUTT.vag);
    const [, , skydd, krav = ''] = metoder[0]!;
    const ur = (namn: string) => new RegExp(`\\b${namn}: '([^']*)'`).exec(krav)?.[1];
    const iKoden = skydd === 'oppen' ? 'oppen' : { yta: ur('yta'), ...(ur('yta') === 'scout' ? { vy: ur('vy'), ratt: ur('ratt') } : {}) };
    assert.deepEqual(RUTT.skydd, iKoden, RUTT.vag);
  }
});

const NAMN = 'prov@exempel.invalid';
const LOSENORD = ['bara', 'ett', 'prov', 'i', 'minnet'].join('-');
const EGEN = 'http://localhost:3000';
const RATT = { in: { namn: NAMN, losenord: LOSENORD }, ut: { yta: 'scout' } } as const;
const JSONTYP = { 'Content-Type': 'application/json' };

const skicka = (vad: 'in' | 'ut', kropp: unknown = RATT[vad], huvuden: Record<string, string> = {}, sok = '') =>
  (vad === 'in' ? loggaIn : loggaUt)(
    new Request(`${EGEN}/api/konto/logga-${vad}${sok}`, {
      method: 'POST', headers: { origin: EGEN, ...JSONTYP, ...huvuden }, body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp),
    }),
    { params: Promise.resolve({}) },
  );
const tyst = (t: TestContext) => t.mock.method(console, 'error', () => {});

/** Ett nej bär bara koden och begärans nummer, och rör ingen kaka. */
async function nej(svar: Response, status: number, kod: string, vad: string): Promise<void> {
  const kropp = (await svar.json()) as Record<string, unknown>;
  assert.deepEqual([svar.status, kropp.kod], [status, kod], vad);
  assert.deepEqual(Object.keys(kropp), ['kod', 'begaran'], vad);
  assert.equal(svar.headers.get('set-cookie'), null, vad);
  assert.match(svar.headers.get('cache-control') ?? '', /no-store/);
}

test('rutterna tar exakt sina fält', async (t) => {
  tyst(t);
  const { in: rattIn, ut: rattUt } = RATT;
  const fel: ['in' | 'ut', unknown][] = [
    ['in', {}], ['in', { namn: NAMN }], ['in', { losenord: LOSENORD }], ['in', { ...rattIn, yta: 'scout' }], ['in', { ...rattIn, till: '/chef' }],
    ['in', { namn: [NAMN], losenord: LOSENORD }], ['in', { namn: NAMN, losenord: 1 }], ['in', { namn: NAMN, losenord: null }],
    ['in', { namn: '', losenord: LOSENORD }], ['in', { namn: NAMN, losenord: '' }],
    ['ut', {}], ['ut', { ...rattUt, kontoId: 'x' }], ['ut', { yta: 'admin' }], ['ut', { yta: 'toString' }], ['ut', { yta: ['scout'] }], ['ut', { yta: null }],
  ];
  for (const [vad, kropp] of fel) await nej(await skicka(vad, kropp), 422, 'ogiltigt', `${vad} ${Object.keys(kropp as object).join()}`);
  for (const vad of ['in', 'ut'] as const) {
    for (const kropp of ['', '{', '[]', 'null', '"text"']) await nej(await skicka(vad, kropp), 400, 'felformad', `${vad} ${kropp}`);
    await nej(await skicka(vad, JSON.stringify({ ...RATT[vad], fyllnad: 'x'.repeat(5000) })), 413, 'for_stor', vad);
  }
});

test('ett anrop från en annan sajt, ett vanligt formulär eller en okänd sökfråga når aldrig databasen', async (t) => {
  tyst(t);
  for (const vad of ['in', 'ut'] as const) {
    await nej(await skicka(vad, RATT[vad], { origin: 'https://ond.exempel.invalid' }), 403, 'nekad', vad);
    await nej(await skicka(vad, RATT[vad], { 'sec-fetch-site': 'cross-site' }), 403, 'nekad', vad);
    await nej(await skicka(vad, RATT[vad], { host: 'ond.exempel.invalid' }), 403, 'nekad', vad);
    await nej(await skicka(vad, 'namn=x&losenord=y', { 'Content-Type': 'application/x-www-form-urlencoded' }), 415, 'fel_typ', vad);
    await nej(await skicka(vad, RATT[vad], {}, '?till=/chef'), 400, 'felformad', vad);
  }
});

test('utan inställningar svarar båda 503 med bara en kod, och varken svaret eller loggen har ett värde', async (t) => {
  const logg = tyst(t);
  const vard = 'db.exempel.invalid';
  const lagen = [{}, { PUBLIK_ADRESS: 'https://prov.exempel.invalid' }, { WEBB_DATABAS_URL: databasadress('webb') }];
  try {
    for (const lage of lagen) {
      tomMiljo();
      Object.assign(process.env, lage);
      for (const vad of ['in', 'ut'] as const) {
        const svar = await skicka(vad);
        const text = await svar.clone().text();
        for (const ord of ['PUBLIK_ADRESS', 'WEBB_DATABAS_URL', 'nställning', vard, 'prov.exempel.invalid', NAMN, LOSENORD]) assert.ok(!text.includes(ord), ord);
        await nej(svar, 503, 'lagring', vad);
      }
    }
  } finally {
    tomMiljo();
  }
  const rader = JSON.stringify(logg.mock.calls.map(({ arguments: rad }) => rad));
  assert.match(rader, /WEBB_DATABAS_URL/);
  for (const ord of [vard, NAMN, LOSENORD]) assert.ok(!rader.includes(ord), ord);
});
