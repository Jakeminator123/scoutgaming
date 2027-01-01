// Varje rutt mot sin rad, och kontots fem rutter utan databas: vad de tar emot och vad de svarar när inget är inställt.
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
const { POST: registrera } = await import('../app/api/konto/registrera/route.ts');
const { POST: nyttLosenord } = await import('../app/api/konto/nytt-losenord/route.ts');
const { POST: valjLosenord } = await import('../app/api/konto/valj-losenord/route.ts');

const APP = join(import.meta.dirname, '../app');
const filer = readdirSync(APP, { recursive: true, encoding: 'utf8' });
const mappar = (namn: RegExp) => filer.filter((fil) => namn.test(fil)).map(dirname).sort();
const RUTTER = mappar(/(?:^|[\\/])route\.[jt]sx?$/);

test('varje rutt har sin egen rad med samma väg, metod och skydd som koden', async () => {
  assert.ok(RUTTER.length >= 4);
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
const KOD = 'k'.repeat(43);
const EGEN = 'http://localhost:3000';
const UPPGIFTER = { namn: NAMN, losenord: LOSENORD } as const;
const RATT = { in: UPPGIFTER, ut: { yta: 'scout' }, ny: UPPGIFTER, lank: { namn: NAMN }, val: { nyckel: KOD, losenord: LOSENORD } } as const;
const JSONTYP = { 'Content-Type': 'application/json' };

type Vad = keyof typeof RATT;
const KONTORUTTER = {
  in: ['logga-in', loggaIn], ut: ['logga-ut', loggaUt], ny: ['registrera', registrera],
  lank: ['nytt-losenord', nyttLosenord], val: ['valj-losenord', valjLosenord],
} as const;
const ALLA = Object.keys(KONTORUTTER) as Vad[];

const skicka = (vad: Vad, kropp: unknown = RATT[vad], huvuden: Record<string, string> = {}, sok = '') =>
  KONTORUTTER[vad][1](
    new Request(`${EGEN}/api/konto/${KONTORUTTER[vad][0]}${sok}`, {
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
  const fel: [Vad, unknown][] = [
    ['in', {}], ['in', { namn: NAMN }], ['in', { losenord: LOSENORD }], ['in', { ...rattIn, yta: 'scout' }], ['in', { ...rattIn, till: '/chef' }],
    ['in', { namn: [NAMN], losenord: LOSENORD }], ['in', { namn: NAMN, losenord: 1 }], ['in', { namn: NAMN, losenord: null }],
    ['in', { namn: '', losenord: LOSENORD }], ['in', { namn: NAMN, losenord: '' }],
    ['ut', {}], ['ut', { ...rattUt, kontoId: 'x' }], ['ut', { yta: 'admin' }], ['ut', { yta: 'toString' }], ['ut', { yta: ['scout'] }], ['ut', { yta: null }],
    ['ny', {}], ['ny', { namn: NAMN }], ['ny', { losenord: LOSENORD }], ['ny', { namn: NAMN, losenord: 1 }], ['ny', { namn: [NAMN], losenord: LOSENORD }],
    ['lank', {}], ['lank', { namn: null }], ['lank', { namn: [NAMN] }], ['lank', { epost: NAMN }],
    ['val', {}], ['val', { nyckel: KOD }], ['val', { losenord: LOSENORD }], ['val', { nyckel: [KOD], losenord: LOSENORD }], ['val', { nyckel: KOD, losenord: 1 }],
    ['val', { nyckel: KOD, losenord: 'kort' }],
  ];
  // Vem det gäller, vart länken går och upprepningen kan aldrig komma ur kroppen.
  for (const falt of ['kontoId', 'yta', 'till', 'epost', 'lankvag', 'upprepat']) fel.push(['lank', { ...RATT.lank, [falt]: 'x' }], ['val', { ...RATT.val, [falt]: 'x' }]);
  // Pengarna, bolaget, språket och upprepningen kan aldrig komma ur kroppen.
  const extra = { saldo: 1, startkredit: 1, valuta: 'EUR', bolagId: 'x', bolag: 'x', spelarId: 'x', sprak: 'en', upprepat: LOSENORD, yta: 'scout', till: '/lobby' };
  for (const [falt, varde] of Object.entries(extra)) fel.push(['ny', { ...RATT.ny, [falt]: varde }]);
  for (const [vad, kropp] of fel) await nej(await skicka(vad, kropp), 422, 'ogiltigt', `${vad} ${Object.keys(kropp as object).join()}`);
  for (const vad of ALLA) {
    for (const kropp of ['', '{', '[]', 'null', '"text"']) await nej(await skicka(vad, kropp), 400, 'felformad', `${vad} ${kropp}`);
    await nej(await skicka(vad, JSON.stringify({ ...RATT[vad], fyllnad: 'x'.repeat(5000) })), 413, 'for_stor', vad);
  }
});

test('ett anrop från en annan sajt, ett vanligt formulär eller en okänd sökfråga når aldrig databasen', async (t) => {
  tyst(t);
  for (const vad of ALLA) {
    await nej(await skicka(vad, RATT[vad], { origin: 'https://ond.exempel.invalid' }), 403, 'nekad', vad);
    await nej(await skicka(vad, RATT[vad], { 'sec-fetch-site': 'cross-site' }), 403, 'nekad', vad);
    await nej(await skicka(vad, RATT[vad], { host: 'ond.exempel.invalid' }), 403, 'nekad', vad);
    await nej(await skicka(vad, 'namn=x&losenord=y', { 'Content-Type': 'application/x-www-form-urlencoded' }), 415, 'fel_typ', vad);
    await nej(await skicka(vad, RATT[vad], {}, '?till=/chef'), 400, 'felformad', vad);
  }
  // Registreringen tar bolaget ur adressen, en gång. Bara den: de andra känner inte till frågan.
  const dubbla = ['?bolag=a-bolaget&bolag=b-bolaget', '?bolag=a-bolaget&bolag=a-bolaget', '?bolag=a-bolaget&bolag=', '?bolag=&bolag='];
  for (const sok of [...dubbla, '?bolag=a-bolaget&startkredit=1', '?bolagId=x', '?sprak=en']) {
    await nej(await skicka('ny', RATT.ny, {}, sok), 400, 'felformad', sok);
  }
  for (const vad of ['in', 'ut', 'lank', 'val'] as const) await nej(await skicka(vad, RATT[vad], {}, '?bolag=a-bolaget'), 400, 'felformad', vad);
});

test('koden ur länken tas bara ur kroppen, och en kod med fel form är samma nej som en använd', async (t) => {
  const logg = tyst(t);
  for (const vad of ['lank', 'val'] as const) await nej(await skicka(vad, RATT[vad], {}, `?t=${KOD}`), 400, 'felformad', vad);
  for (const nyckel of ['', 'x', `${KOD}k`, `${KOD} `, `${'k'.repeat(42)}/`]) await nej(await skicka('val', { nyckel, losenord: LOSENORD }), 404, 'saknas', nyckel);
  assert.ok(!JSON.stringify(logg.mock.calls.map(({ arguments: rad }) => rad)).includes(KOD));
});

test('ett bolag som inte går att läsa ur adressen nekas före databasen, och blir aldrig Scout', async (t) => {
  const logg = tyst(t);
  // Inget är inställt. Hade rutten valt Scout, eller frågat efter bolaget, hade svaret varit 503 som i provet nedan.
  for (const sok of ['?bolag=', '?bolag', '?bolag=Fel%20Form', '?bolag=..%2Fscout', '?bolag=lobby', '?bolag=%20']) {
    await nej(await skicka('ny', RATT.ny, {}, sok), 404, 'saknas', sok);
  }
  assert.equal(logg.mock.callCount(), 0);
  await nej(await skicka('ny', RATT.ny), 503, 'lagring', 'utan bolag gäller Scout, och då frågas databasen');
});

test('utan inställningar svarar alla 503 med bara en kod, och varken svaret eller loggen har ett värde', async (t) => {
  const logg = tyst(t);
  // Svaret på en begäran väntar ut sin fasta tid, också när det är ett nej. Provet låter den gå direkt.
  const vantan = t.mock.method(globalThis, 'setTimeout', ((gor: () => void) => setImmediate(gor)) as unknown as typeof setTimeout);
  const vard = 'db.exempel.invalid';
  const lagen = [{}, { PUBLIK_ADRESS: 'https://prov.exempel.invalid' }, { WEBB_DATABAS_URL: databasadress('webb') }];
  try {
    for (const lage of lagen) {
      tomMiljo();
      Object.assign(process.env, lage);
      for (const [vad, sok] of [...ALLA.map((en) => [en, ''] as const), ['ny', '?bolag=provbolaget'] as const]) {
        const svar = await skicka(vad, RATT[vad], {}, sok);
        const text = await svar.clone().text();
        for (const ord of ['PUBLIK_ADRESS', 'WEBB_DATABAS_URL', 'nställning', vard, 'prov.exempel.invalid', 'provbolaget', NAMN, LOSENORD, KOD]) assert.ok(!text.includes(ord), ord);
        await nej(svar, 503, 'lagring', vad);
      }
    }
  } finally {
    tomMiljo();
  }
  const rader = JSON.stringify(logg.mock.calls.map(({ arguments: rad }) => rad));
  assert.match(rader, /WEBB_DATABAS_URL/);
  assert.equal(vantan.mock.calls.filter(({ arguments: [, tid] }) => tid === 1500).length, lagen.length);
  for (const ord of [vard, 'provbolaget', NAMN, LOSENORD, KOD]) assert.ok(!rader.includes(ord), ord);
});
