// Allt som prövas före databasen. Poolen i de nekade fallen kastar om någon hämtar den.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { transaktion, type Databaspool } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { fastKlocka, ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { lasOmAktor } from '../aktor.ts';
import { skapaApp } from '../app.ts';
import { provaBegaran, provaSidbegaran } from '../begaran.ts';
import { utfardaSession } from '../session.ts';
import { oppen, provaSida, skyddad } from '../skydd.ts';
import { felsvar, svar } from '../svar.ts';
import type { App, Begaranskrav, KontoFelKod, Rutt, Sida } from '../typer.ts';

const URSPRUNG = 'https://prov.exempel.invalid';
const VARD = 'prov.exempel.invalid';
const FRAMMANDE = 'https://annan.exempel.invalid';
/** Så ser ett anrop från den egna sidan ut bakom en proxy. */
const EGNA = {
  host: VARD, 'x-forwarded-host': VARD, 'x-forwarded-proto': 'https', origin: URSPRUNG, 'sec-fetch-site': 'same-origin', cookie: 'prov=1',
};
/** Så ser det ut när någon öppnar en länk från en annan sajt. */
const LANK = { host: VARD, cookie: 'prov=1', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };

const SIDOR: readonly Sida[] = [
  { vag: '/', sok: [] },
  { vag: '/chef', sok: [] },
  { vag: '/chef/spelare', sok: ['sida', 'text'] },
  { vag: '/valj-losenord', sok: ['t'] },
  { vag: '/spelbolag/nytt', sok: [] },
  { vag: '/spelbolag/[bolag]', sok: [] },
  { vag: '/spelbolag/[bolag]/spel/[spel]', sok: ['vy'] },
];

/** null tar bort huvudet. */
type Andring = Readonly<Record<string, string | null | undefined>>;
function med(grund: Record<string, string>, andring: Andring = {}): Headers {
  const huvuden = new Headers(grund);
  for (const [namn, varde] of Object.entries(andring)) {
    if (typeof varde === 'string') huvuden.set(namn, varde);
    else huvuden.delete(namn);
  }
  return huvuden;
}
const nej = (kod: KontoFelKod) => ({ name: 'KontoFel', kod });
const params = { params: Promise.resolve({}) };

const provapp = (pool: () => Promise<Databaspool>, val: { klocka?: () => Date; logg?: (rad: string) => void; annanVard?: true } = {}): App =>
  skapaApp({ ursprung: URSPRUNG, pool, mejl: null, lankvag: '/valj-losenord', sidor: SIDOR, klientadress: () => null, ...val });
/** En app vars databas aldrig får röras. */
function stangdApp(): { app: App; hamtad: () => number } {
  let antal = 0;
  const app = provapp(async () => {
    antal += 1;
    throw new Error('databasen hämtades');
  }, { logg: () => {} });
  return { app, hamtad: () => antal };
}

/** En riktig session för fixturens Scoutkonto, i en databas där provet kan ändra kontot. */
async function scout(t: TestContext) {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const { kaka } = await transaktion(webb, (tx) => utfardaSession(tx, { kontoId: ID.konton.scout, yta: 'scout', nu: NU }));
  const app = provapp(async () => webb, { klocka: fastKlocka().nu });
  return { app, admin: db.pool, kaka: kaka.split(';')[0] ?? '' };
}

test('varje rad i tabellen nekar var för sig, och ingen av dem når databasen', async () => {
  const { app, hamtad } = stangdApp();
  let kort = 0;
  const gor = async () => {
    kort += 1;
    return svar(200, { ok: true });
  };
  const rutt = (slag: 'las' | 'skriv'): Rutt =>
    skyddad(app, { slag, sok: ['sida'], yta: 'scout', vy: 'chef', ratt: 'konto.lasa' }, gor);
  const rader: readonly (readonly [string, 'las' | 'skriv', string, string, Andring, number, KontoFelKod])[] = [
    ['adressens ursprung', 'las', `${FRAMMANDE}/chef`, 'GET', {}, 403, 'nekad'],
    ['protokollet i adressen', 'las', `http://${VARD}/chef`, 'GET', {}, 403, 'nekad'],
    ['porten i adressen', 'las', `${URSPRUNG}:8443/chef`, 'GET', {}, 403, 'nekad'],
    ['host', 'las', '/chef', 'GET', { host: 'annan.exempel.invalid' }, 403, 'nekad'],
    ['x-forwarded-host', 'las', '/chef', 'GET', { 'x-forwarded-host': 'annan.exempel.invalid' }, 403, 'nekad'],
    ['två värdar', 'las', '/chef', 'GET', { 'x-forwarded-host': `${VARD}, annan.exempel.invalid` }, 403, 'nekad'],
    ['värd med port', 'las', '/chef', 'GET', { 'x-forwarded-host': `${VARD}:443` }, 403, 'nekad'],
    ['x-forwarded-proto', 'las', '/chef', 'GET', { 'x-forwarded-proto': 'http' }, 403, 'nekad'],
    ['next-action', 'skriv', '/chef', 'POST', { 'next-action': 'prov' }, 403, 'nekad'],
    ['tomt next-action', 'las', '/chef', 'GET', { 'next-action': '' }, 403, 'nekad'],
    ['procent i vägen', 'las', '/%63hef', 'GET', {}, 404, 'saknas'],
    ['kodat snedstreck', 'las', '/chef%2fspelare', 'GET', {}, 404, 'saknas'],
    ['dubbla snedstreck', 'las', '/chef//spelare', 'GET', {}, 404, 'saknas'],
    ['fragment', 'las', '/chef#x', 'GET', {}, 404, 'saknas'],
    ['läsning med POST', 'las', '/chef', 'POST', {}, 405, 'fel_metod'],
    ['läsning med OPTIONS', 'las', '/chef', 'OPTIONS', {}, 405, 'fel_metod'],
    ['skrivning med GET', 'skriv', '/chef', 'GET', {}, 405, 'fel_metod'],
    ['skrivning med HEAD', 'skriv', '/chef', 'HEAD', {}, 405, 'fel_metod'],
    ['främmande origin i en läsning', 'las', '/chef', 'GET', { origin: FRAMMANDE }, 403, 'nekad'],
    ['främmande origin i en skrivning', 'skriv', '/chef', 'POST', { origin: FRAMMANDE }, 403, 'nekad'],
    ['origin null', 'skriv', '/chef', 'POST', { origin: 'null' }, 403, 'nekad'],
    ['origin saknas i en skrivning', 'skriv', '/chef', 'DELETE', { origin: null }, 403, 'nekad'],
    ['cross-site i en läsning', 'las', '/chef', 'GET', { 'sec-fetch-site': 'cross-site' }, 403, 'nekad'],
    ['cross-site i en skrivning', 'skriv', '/chef', 'POST', { 'sec-fetch-site': 'cross-site' }, 403, 'nekad'],
    ['same-site i en skrivning', 'skriv', '/chef', 'POST', { 'sec-fetch-site': 'same-site' }, 403, 'nekad'],
    ['okänd sökfråga', 'las', '/chef?annat=1', 'GET', {}, 400, 'felformad'],
    ['samma sökfråga två gånger', 'las', '/chef?sida=1&sida=2', 'GET', {}, 400, 'felformad'],
    ['namnlös sökfråga', 'las', '/chef?=1', 'GET', {}, 400, 'felformad'],
  ];
  for (const [namn, slag, vag, metod, andring, status, kod] of rader) {
    const adress = vag.startsWith('/') ? URSPRUNG + vag : vag;
    const ut = await rutt(slag)(new Request(adress, { method: metod, headers: med(EGNA, andring) }), params);
    assert.equal(ut.status, status, namn);
    assert.equal(((await ut.json()) as { kod: string }).kod, kod, namn);
  }
  assert.deepEqual([kort, hamtad()], [0, 0]);
  // Samma anrop utan felet når databasen. Annars hade raderna ovan nekats av något annat.
  for (const [slag, metod] of [['las', 'GET'], ['las', 'HEAD'], ['skriv', 'POST'], ['skriv', 'PUT'], ['skriv', 'PATCH'], ['skriv', 'DELETE']] as const) {
    const fore = hamtad();
    const ut = await rutt(slag)(new Request(`${URSPRUNG}/chef?sida=1`, { method: metod, headers: med(EGNA) }), params);
    assert.deepEqual([ut.status, hamtad()], [503, fore + 1], `${slag} ${metod}`);
  }
});

test('en sökfråga går bara till rutten som har den, och bara från den egna sidan', () => {
  const krav: Begaranskrav = { ursprung: URSPRUNG, slag: 'las', sok: ['bolag'] };
  const ratt = '/api/chef/team?bolag=norr';
  assert.equal(provaBegaran(new Request(URSPRUNG + ratt, { headers: EGNA }), krav).sok.get('bolag'), 'norr');
  for (const [vag, val, headers, kod] of [
    [ratt, { sok: undefined }, {}, 'felformad'],
    [ratt, { sok: ['annat'] }, {}, 'felformad'],
    ['/api/chef/team?bolag=norr&bolag=soder', {}, {}, 'felformad'],
    ['/api/chef/team?bolag=norr&extra=1', {}, {}, 'felformad'],
    [ratt, { slag: 'skriv' }, {}, 'fel_metod'],
    [ratt, {}, { origin: FRAMMANDE }, 'nekad'],
    [ratt, {}, { 'sec-fetch-site': 'cross-site' }, 'nekad'],
    [ratt, {}, { 'next-action': 'prov' }, 'nekad'],
  ] as const) {
    const begaran = new Request(URSPRUNG + vag, { headers: med(EGNA, headers) });
    assert.throws(() => provaBegaran(begaran, { ...krav, ...val } as Begaranskrav), nej(kod), `${vag} ${JSON.stringify([val, headers])}`);
  }
});

test('med varjeVard svarar en läsning på varje värd, men resten av prövningen gäller', () => {
  const krav: Begaranskrav = { ursprung: URSPRUNG, slag: 'las', varjeVard: true };
  const annan = 'http://127.0.0.1:3000';
  // Samma begäran nekas utan valet. Annars hade raderna under inte visat något.
  assert.throws(() => provaBegaran(new Request(`${annan}/api/halsa`), { ...krav, varjeVard: false }), nej('nekad'));
  for (const [adress, headers] of [
    [`${annan}/api/halsa`, {}],
    [`${FRAMMANDE}/api/halsa`, { host: 'annan.exempel.invalid', 'x-forwarded-host': 'tredje.exempel.invalid', 'x-forwarded-proto': 'http' }],
    [`${URSPRUNG}/api/halsa`, { origin: FRAMMANDE, 'sec-fetch-site': 'same-site' }],
  ] as const) {
    assert.equal(provaBegaran(new Request(adress, { headers }), krav).vag, '/api/halsa', adress);
  }
  for (const [adress, val, init, kod] of [
    [`${annan}/api/halsa`, {}, { headers: { 'sec-fetch-site': 'cross-site' } }, 'nekad'],
    [`${annan}/api/halsa`, {}, { headers: { 'next-action': 'prov' } }, 'nekad'],
    [`${annan}/api/halsa?visa=allt`, {}, {}, 'felformad'],
    [`${annan}/api//halsa`, {}, {}, 'saknas'],
    [`${annan}/api/halsa`, {}, { method: 'POST' }, 'fel_metod'],
    // En skrivning får aldrig valet: den prövas mot appens egen adress som vanligt.
    [`${annan}/api/halsa`, { slag: 'skriv' }, { method: 'POST' }, 'nekad'],
  ] as const) {
    assert.throws(() => provaBegaran(new Request(adress, init), { ...krav, ...val } as Begaranskrav), nej(kod), `${adress} ${JSON.stringify([val, init])}`);
  }
});

test('en app på en annan värd prövar inte begärans egen värd i en rutt, men allt annat, och en sida prövas som förut', async () => {
  const VARDENS = 'https://vardens.exempel.invalid';
  const vardens = { host: 'vardens.exempel.invalid', 'x-forwarded-host': 'vardens.exempel.invalid', 'x-forwarded-proto': 'http' };
  let hamtad = 0;
  const pool = async (): Promise<never> => {
    hamtad += 1;
    throw new Error('databasen hämtades');
  };
  const annan = provapp(pool, { logg: () => {}, annanVard: true });
  const vanlig = provapp(pool, { logg: () => {} });
  const svarade = async (app: App, slag: 'las' | 'skriv', adress: string, metod: string, andring: Andring = {}) => {
    const fore = hamtad;
    const rutt = skyddad(app, { slag, sok: ['sida'], yta: 'scout', vy: 'chef', ratt: 'konto.lasa' }, async () => svar(200, {}));
    const ut = await rutt(new Request(adress, { method: metod, headers: med(EGNA, andring) }), params);
    return [ut.status, ((await ut.json()) as { kod: string }).kod, hamtad - fore];
  };
  // Adressen och huvudena var för sig, och båda. 503 är databasen: begäran är godtagen.
  const FRAMME = [503, 'lagring', 1];
  for (const [adress, andring] of [[VARDENS, {}], [URSPRUNG, vardens], [VARDENS, vardens]] as const) {
    for (const [slag, metod] of [['las', 'GET'], ['skriv', 'POST']] as const) {
      const vad = `${slag} ${adress} ${JSON.stringify(andring)}`;
      assert.deepEqual(await svarade(annan, slag, `${adress}/chef?sida=1`, metod, andring), FRAMME, vad);
      assert.deepEqual(await svarade(vanlig, slag, `${adress}/chef?sida=1`, metod, andring), [403, 'nekad', 0], vad);
    }
  }
  const nekade: readonly (readonly ['las' | 'skriv', string, string, Andring, number, KontoFelKod])[] = [
    ['las', '/chef', 'GET', { origin: FRAMMANDE }, 403, 'nekad'],
    ['skriv', '/chef', 'POST', { origin: FRAMMANDE }, 403, 'nekad'],
    // Värdens egen adress är också en annan sajt.
    ['skriv', '/chef', 'POST', { origin: VARDENS }, 403, 'nekad'],
    ['skriv', '/chef', 'POST', { origin: 'null' }, 403, 'nekad'],
    ['skriv', '/chef', 'POST', { origin: null }, 403, 'nekad'],
    ['las', '/chef', 'GET', { 'sec-fetch-site': 'cross-site' }, 403, 'nekad'],
    ['skriv', '/chef', 'POST', { 'sec-fetch-site': 'cross-site' }, 403, 'nekad'],
    ['skriv', '/chef', 'POST', { 'sec-fetch-site': 'same-site' }, 403, 'nekad'],
    ['las', '/chef', 'GET', { 'next-action': '' }, 403, 'nekad'],
    ['skriv', '/chef', 'POST', { 'next-action': 'prov' }, 403, 'nekad'],
    ['las', '/chef%2fspelare', 'GET', {}, 404, 'saknas'],
    ['las', '/chef', 'POST', {}, 405, 'fel_metod'],
    ['las', '/chef?annat=1', 'GET', {}, 400, 'felformad'],
  ];
  for (const [slag, vag, metod, andring, status, kod] of nekade) {
    assert.deepEqual(await svarade(annan, slag, VARDENS + vag, metod, { ...vardens, ...andring }), [status, kod, 0], `${slag} ${vag} ${JSON.stringify(andring)}`);
  }
  const sida = (huvuden: Headers) => provaSida(annan, { yta: 'scout', vy: 'chef', ratt: 'konto.lasa' }, { huvuden, vag: '/chef' });
  assert.deepEqual([await sida(med(EGNA, vardens)), await sida(med(EGNA))], [{ nej: 'nekad' }, { nej: 'fel' }]);
});

test('prövningen rör varken kroppen, kakan eller de andra huvudena', async () => {
  const begaran = new Request(`${URSPRUNG}/api/chef/konton?sida=2`, {
    method: 'POST', headers: { ...EGNA, 'content-type': 'application/json' }, body: '{"steg":3}',
  });
  const provad = provaBegaran(begaran, { ursprung: URSPRUNG, slag: 'skriv', sok: ['sida'] });
  assert.deepEqual([provad.vag, provad.sok.get('sida')], ['/api/chef/konton', '2']);
  for (const [namn, varde] of Object.entries(EGNA)) assert.equal(begaran.headers.get(namn), varde, namn);
  assert.equal(begaran.bodyUsed, false);
  assert.deepEqual(await begaran.json(), { steg: 3 });
});

test('en annan värd nekas, hur den än kommer in, och utan proxyns huvuden räcker adressen', () => {
  const krav: Begaranskrav = { ursprung: URSPRUNG, slag: 'las' };
  for (const andring of [
    { host: 'annan.exempel.invalid' }, { host: `${VARD}.annan.invalid` }, { 'x-forwarded-host': 'annan.exempel.invalid' },
    { 'x-forwarded-host': `${VARD},annan.exempel.invalid` }, { 'x-forwarded-host': `${VARD}:443` }, { 'x-forwarded-host': '' },
    { origin: FRAMMANDE }, { origin: `http://${VARD}` }, { origin: `${URSPRUNG}.annan.invalid` }, { 'x-forwarded-proto': 'http' },
    { 'x-forwarded-proto': 'https,http' }, { 'sec-fetch-site': 'cross-site' }, { 'next-action': 'prov' },
  ]) {
    assert.throws(() => provaBegaran(new Request(`${URSPRUNG}/chef`, { headers: med(EGNA, andring) }), krav), nej('nekad'), JSON.stringify(andring));
  }
  for (const adress of [`${FRAMMANDE}/chef`, `http://${VARD}/chef`]) {
    assert.throws(() => provaBegaran(new Request(adress, { headers: EGNA }), krav), nej('nekad'), adress);
  }
  assert.equal(provaBegaran(new Request(`${URSPRUNG}/chef`), krav).vag, '/chef');
});

test('en läsning med eget ursprung kräver origin, och en äldre telefon utan sec-fetch-site släpps in', () => {
  const krav: Begaranskrav = { ursprung: URSPRUNG, slag: 'las' };
  const las = (andring: Andring, egetUrsprung: boolean) => () =>
    provaBegaran(new Request(`${URSPRUNG}/kanal`, { headers: med(EGNA, andring) }), { ...krav, egetUrsprung });
  assert.doesNotThrow(las({ origin: null, 'sec-fetch-site': 'same-site' }, false));
  assert.throws(las({ origin: null }, true), nej('nekad'));
  assert.throws(las({ 'sec-fetch-site': 'same-site' }, true), nej('nekad'));
  for (const site of [null, 'none', 'same-origin']) assert.doesNotThrow(las({ 'sec-fetch-site': site }, true), String(site));
});

test('en läsning når sessionen: utan den nekas anropet, med den svarar rutten', async (t) => {
  const { app, kaka } = await scout(t);
  let kort = 0;
  const rutt = skyddad(app, { slag: 'las', yta: 'scout', vy: 'chef', ratt: 'oversikt.lasa' }, async ({ aktor }) => {
    kort += 1;
    return svar(200, { konto: aktor.kontoId });
  });
  const hamta = (cookie: string) => rutt(new Request(`${URSPRUNG}/api/chef/oversikt`, { headers: { ...EGNA, cookie } }), params);
  const ut = await hamta(kaka);
  assert.deepEqual([ut.status, await ut.json()], [200, { konto: ID.konton.scout }]);
  assert.equal((await hamta('prov=1')).status, 401);
  assert.equal(kort, 1);
});

test('en skrivning kräver eget ursprung och en roll som har rätten vid varje anrop', async (t) => {
  const { app, admin, kaka } = await scout(t);
  let skrivningar = 0;
  const rutt = skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.bjud_in', indata: (ra) => ra }, async ({ aktor, tx, indata }) => {
    await lasOmAktor(tx, aktor);
    skrivningar += 1;
    assert.deepEqual(indata, { steg: 3 });
    return svar(200, { ok: true });
  });
  const skicka = async (andring: Andring = {}) =>
    (await rutt(new Request(`${URSPRUNG}/api/chef/konton`, {
      method: 'POST', headers: med({ ...EGNA, cookie: kaka, 'content-type': 'application/json' }, andring), body: '{"steg":3}',
    }), params)).status;
  assert.equal(await skicka(), 200);
  assert.equal(await skicka({ origin: null }), 403);
  assert.equal(await skicka({ origin: FRAMMANDE }), 403);
  assert.equal(skrivningar, 1);
  // Rollen byts i databasen, och sessionen får den nya epoken: då är det rätten som nekar, inte sessionen.
  await admin.query("UPDATE identity.accounts SET role = 'developer' WHERE id = $1", [ID.konton.scout]);
  assert.equal(await skicka(), 401);
  await admin.query('UPDATE identity.sessions SET epoch = (SELECT epoch FROM identity.accounts WHERE id = account_id)');
  assert.equal(await skicka(), 403);
  assert.equal(skrivningar, 1);
});

// Sidorna --------------------------------------------------------------------------------------------------------

const sida = (vag: string, andring: Andring = {}, grund: Record<string, string> = LANK) => (): string =>
  provaSidbegaran(med(grund, andring), vag, { ursprung: URSPRUNG, sidor: SIDOR }).vag;

test('en sida öppnas bara på sin egen värd, och huvudena lämnas som de är', () => {
  for (const vag of ['/', '/chef', '/chef/spelare?sida=2&text=a%20b', '/valj-losenord?t=nyckel']) {
    const huvuden = med(EGNA);
    assert.equal(provaSidbegaran(huvuden, vag, { ursprung: URSPRUNG, sidor: SIDOR }).vag, vag.split('?')[0]);
    assert.deepEqual([...huvuden], [...med(EGNA)]);
  }
  for (const andring of [
    { host: 'annan.exempel.invalid' }, { 'x-forwarded-host': 'annan.exempel.invalid' }, { 'x-forwarded-proto': 'http' },
    { origin: FRAMMANDE }, { 'next-action': 'prov' },
  ]) {
    assert.throws(sida('/chef', andring, EGNA), nej('nekad'), JSON.stringify(andring));
  }
});

test('undantaget för länkar gäller bara sidor, och bara ett helt dokument', () => {
  assert.equal(sida('/chef')(), '/chef');
  // En rutt med samma huvuden nekas, också när den ligger på sidans adress.
  assert.throws(() => provaBegaran(new Request(`${URSPRUNG}/chef`, { headers: LANK }), { ursprung: URSPRUNG, slag: 'las' }), nej('nekad'));
  for (const andring of [
    { 'sec-fetch-dest': 'empty' }, { 'sec-fetch-dest': 'iframe' }, { host: 'annan.exempel.invalid' }, { 'x-forwarded-host': `${VARD},annan.exempel.invalid` },
    { 'x-forwarded-proto': 'http' }, { origin: FRAMMANDE }, { origin: 'null' }, { 'next-action': 'prov' },
  ]) {
    assert.throws(sida('/chef', andring), nej('nekad'), JSON.stringify(andring));
  }
  for (const vag of ['/api/chef/oversikt', '/chef#x', '/%63hef', '//chef', '/chef/', 'chef', '']) assert.throws(sida(vag), nej('saknas'), vag);
  assert.throws(sida('/chef?x=1'), nej('felformad'));
});

test('en sida går att läsa när webbläsaren inte säger varifrån anropet kom', () => {
  const tyst = { 'sec-fetch-site': null, 'sec-fetch-mode': null, 'sec-fetch-dest': null };
  for (const vag of ['/chef', '/spelbolag/norr', '/valj-losenord?t=nyckel']) {
    assert.doesNotThrow(sida(vag, tyst), vag);
    assert.throws(sida(vag, { ...tyst, origin: FRAMMANDE }), nej('nekad'), vag);
  }
  assert.throws(sida('/okand', tyst), nej('saknas'));
  // Säger den att det var en annan sajt måste den också säga att det är ett dokument.
  for (const andring of [{ 'sec-fetch-dest': null }, { 'sec-fetch-mode': null }, { 'sec-fetch-mode': 'no-cors' }, { 'sec-fetch-dest': 'iframe' }]) {
    assert.throws(sida('/chef', andring), nej('nekad'), JSON.stringify(andring));
  }
});

test('ett dokument i läget cors, som en proxy kan skicka det, släpper inte in något annat', () => {
  const cors = { 'sec-fetch-mode': 'cors' };
  for (const andring of [
    ...[URSPRUNG, FRAMMANDE, 'null'].map((origin) => ({ origin })),
    ...['iframe', 'frame', 'empty', 'image', null].map((dest) => ({ 'sec-fetch-dest': dest })),
    ...['same-origin', 'no-cors', null].map((mode) => ({ 'sec-fetch-mode': mode })),
    ...['prov', ''].map((action) => ({ 'next-action': action })),
  ]) {
    assert.throws(sida('/chef', { ...cors, ...andring }), nej('nekad'), JSON.stringify(andring));
  }
  for (const vag of ['/api/chef/oversikt', '/chef/okand', '/_next/static/prov.js']) assert.throws(sida(vag, cors), nej('saknas'), vag);
});

test('ett dokument i läget cors utan origin öppnar de kända sidorna', () => {
  for (const vag of ['/', '/chef', '/spelbolag/norr/spel/klassiskt?vy=1']) assert.doesNotThrow(sida(vag, { 'sec-fetch-mode': 'cors' }), vag);
});

test('ett nej säger bara sin kod, aldrig vad som stod i begäran', async () => {
  const hemligt = 'visa-aldrig-detta';
  const huvuden = med(LANK, { origin: hemligt, cookie: hemligt, 'sec-fetch-mode': hemligt, 'sec-fetch-dest': hemligt, 'next-action': hemligt });
  for (const kor of [
    () => provaSidbegaran(huvuden, `/chef?namn=${hemligt}`, { ursprung: URSPRUNG, sidor: SIDOR }),
    () => provaSidbegaran(med(EGNA), `/chef?${hemligt}=1`, { ursprung: URSPRUNG, sidor: SIDOR }),
    () => provaBegaran(new Request(`${URSPRUNG}/${hemligt}?${hemligt}=1`, { headers: EGNA }), { ursprung: URSPRUNG, slag: 'las' }),
  ]) {
    let fel: unknown;
    try {
      kor();
    } catch (kastat) {
      fel = kastat;
    }
    assert.ok(fel instanceof Error);
    assert.equal(`${fel.message} ${JSON.stringify(fel)} ${await felsvar(fel, 'nr').text()}`.includes(hemligt), false);
  }
  const rader: string[] = [];
  const app = provapp(() => Promise.reject(new Error('databasen hämtades')), { logg: (rad) => rader.push(rad) });
  assert.deepEqual(await provaSida(app, { yta: 'player' }, { huvuden, vag: `/chef?namn=${hemligt}` }), { nej: 'nekad' });
  assert.deepEqual(rader, []);
});

test('sidor med platshållare: okända sidor, för många led, ramar, andra metoder och andra värdar nekas', async () => {
  const cors = { 'sec-fetch-mode': 'cors' };
  for (const vag of [
    '/spelbolag', '/spelbolag/', '/spelbolag/norr/okand', '/spelbolag/norr/spel', '/spelbolag/norr/spel/klassiskt/mer', '/spelbolag/norr/_data',
    '/api/spelbolag/norr', '/spelbolag/norr/spel/klassiskt/',
  ]) {
    assert.throws(sida(vag, cors), nej('saknas'), vag);
  }
  for (const andring of [
    { origin: URSPRUNG }, { origin: FRAMMANDE }, { 'sec-fetch-dest': 'iframe' }, { 'sec-fetch-dest': null }, { 'sec-fetch-mode': 'no-cors' },
    { 'next-action': '' }, { host: 'annan.exempel.invalid' }, { 'x-forwarded-host': 'annan.exempel.invalid' }, { 'x-forwarded-proto': 'http' },
  ]) {
    assert.throws(sida('/spelbolag/norr/spel/klassiskt', { ...cors, ...andring }), nej('nekad'), JSON.stringify(andring));
  }
  // En sidas adress tar inte emot en skrivning från en annan sajt, inte ens i en öppen rutt.
  const { app, hamtad } = stangdApp();
  const ut = await oppen(app, { slag: 'skriv' }, async () => svar(200, {}))(
    new Request(`${URSPRUNG}/spelbolag/norr`, { method: 'POST', headers: LANK, body: 'x' }), params);
  assert.deepEqual([ut.status, hamtad()], [403, 0]);
});

test('en platshållare är ett enda led, och en exakt sida går före', () => {
  for (const [vag, vantat] of [
    ['/spelbolag/norr', '/spelbolag/[bolag]'],
    ['/spelbolag/nytt', '/spelbolag/nytt'],
    ['/spelbolag/Norr-1_a.b~c', '/spelbolag/[bolag]'],
    ['/spelbolag/nytt/spel/klassiskt', '/spelbolag/[bolag]/spel/[spel]'],
    ['/spelbolag/norr/spel/klassiskt?vy=1', '/spelbolag/[bolag]/spel/[spel]'],
  ] as const) {
    assert.equal(sida(vag)(), vantat, vag);
  }
  for (const vag of [
    '/spelbolag/..', '/spelbolag/.', '/spelbolag/a b', '/spelbolag/n%6frr', '/spelbolag/norr\\spel', '/spelbolag/[bolag]', '/spelbolag/å',
    '/spelbolag/a;b', '/spelbolag/norr/../chef', '/spelbolag//spel/klassiskt',
  ]) {
    assert.throws(sida(vag), nej('saknas'), vag);
  }
  assert.throws(sida('/spelbolag/norr?vy=1'), nej('felformad'));
  // Ordningen i listan spelar ingen roll, och ett fast led till vänster väger tyngst.
  const sidor: readonly Sida[] = ['/[a]/fast', '/fast/[b]', '/[a]/[b]', '/fast/fast'].map((vag) => ({ vag, sok: [] }));
  for (const lista of [sidor, sidor.toReversed()]) {
    const hitta = (vag: string): string => provaSidbegaran(med(EGNA), vag, { ursprung: URSPRUNG, sidor: lista }).vag;
    assert.deepEqual(['/fast/fast', '/fast/x', '/x/fast', '/x/y'].map(hitta), ['/fast/fast', '/fast/[b]', '/[a]/fast', '/[a]/[b]']);
  }
});
