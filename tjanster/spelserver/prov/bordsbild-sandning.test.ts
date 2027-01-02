// Vägen till Sprites: versionen, avslagen och en mottagare som är långsam, trasig eller borta. Spelet får aldrig märka något.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type TestContext, test } from 'node:test';
import { ID } from '@scout/prov-fixtur';
import { type Bordsbild, provaBordsbild, STORSTA_KROPP } from '@scout/tjanster-sprites/kontrakt';
import type { Innehall } from '../bordsbild/bilden.ts';
import { LANGSTA_ANROP_MS, type Sandval, skapaSandning, type Utfall } from '../bordsbild/sandning.ts';
import { bildbord, type Bildval, DEALERN, klart, somFetch, SPRITES, type Svara } from './bildhjalp.ts';
import { latsadTid, START, tills, varv } from './hjalp.ts';

const { a1: ETT } = ID.spelare;
const BORDET = { bolag: ID.bolag.a, bord: ID.bord.oppet, dealer: DEALERN };
/** En giltig bild av ett tomt bord. valutan skiljer en bild från en annan. */
const innehall = (valuta = 'SEK', val: Partial<Innehall> = {}): Innehall =>
  ({ runda: null, fas: 'insatser', sprak: 'sv', valuta, synligFran: START, slut: null, tur: null, dealerkort: [], platser: [], ...val });
const nej = (orsak: string): Response => Response.json({ orsak }, { status: 409 });

function rigg(t: TestContext, svara: Svara = klart, val: Partial<Sandval> = {}) {
  const tid = latsadTid(t);
  const bilder: Bordsbild[] = [];
  const anrop: { adress: string; init: RequestInit }[] = [];
  const utfall: Utfall[] = [];
  const sandning = skapaSandning({
    sprites: SPRITES, klocka: tid, vidUtfall: (_, ett) => utfall.push(ett),
    hamta: async (adress, init) => {
      const bild = provaBordsbild(JSON.parse(String(init!.body)));
      assert.ok(bild.ok);
      bilder.push(bild.varde);
      anrop.push({ adress: String(adress), init: init! });
      return somFetch(svara(bild.varde), init!.signal!);
    },
    ...val,
  });
  t.after(() => sandning.stang());
  return { tid, bilder, anrop, utfall, sandning, skicka: (ett: Innehall) => sandning.skicka(BORDET, ett, tid.nu()) };
}
const aldrig = (): Promise<Response> => new Promise(() => {});

test('anropet går till /bordsbild med nyckeln i huvudet, och följer aldrig en omdirigering', async (t) => {
  const r = rigg(t);
  r.skicka(innehall());
  await varv();
  const [{ adress, init }] = r.anrop as [{ adress: string; init: RequestInit }];
  assert.deepEqual([adress, init.method, init.redirect, init.headers], [
    'https://sprites.example.test/bordsbild', 'POST', 'manual', { authorization: `Bearer ${SPRITES.nyckel}`, 'content-type': 'application/json' },
  ]);
  assert.ok(!String(init.body).includes(SPRITES.nyckel));
  assert.deepEqual(r.utfall, [{ orsak: 'klart' }]);
});

test('versionen ökar för varje bild, också med en klocka som står still, och börjar aldrig om efter en omstart', async (t) => {
  const r = rigg(t);
  for (const valuta of ['SEK', 'EUR', 'USD']) {
    r.skicka(innehall(valuta));
    await varv();
  }
  r.tid.stega(5_000);
  const ny = skapaSandning({
    sprites: SPRITES, klocka: r.tid, vidUtfall: () => {}, hamta: async (_, init) => (r.bilder.push(JSON.parse(String(init!.body))), klart()),
  });
  t.after(() => ny.stang());
  ny.skicka(BORDET, innehall(), r.tid.nu());
  await varv();
  const versioner = r.bilder.map(({ version }) => version);
  assert.deepEqual(versioner, [START, START + 1, START + 2, START + 5_000]);
});

test('skickad är tiden då bordet lästes, också för en bild som har väntat på sin tur. En kastad bild skickas aldrig', async (t) => {
  const svaren: (() => void)[] = [];
  const r = rigg(t, () => new Promise((klar) => svaren.push(() => klar(klart()))));
  r.skicka(innehall('SEK'));
  r.skicka(innehall('EUR'));
  r.tid.stega(2_500);
  svaren.shift()!();
  await varv();
  // Glömdes spelaren av en annan server medan bilden väntade är den äldre än glömskan, och det ska Sprites kunna se.
  assert.deepEqual(r.bilder.map(({ valuta, skickad }) => [valuta, skickad]), [['SEK', START], ['EUR', START]]);
  assert.ok(r.bilder[1]!.version >= START + 2_500, 'versionen är däremot sändningens');
  r.skicka(innehall('USD'));
  r.sandning.kasta(BORDET.bord);
  svaren.shift()!();
  await varv();
  assert.equal(r.bilder.length, 2);
});

test('ett svar på en bild från före kasta räknas inte: nästa skickas fast den visar samma sak, och bara en gång', async (t) => {
  const svaren: (() => void)[] = [];
  const r = rigg(t, () => new Promise((klar) => svaren.push(() => klar(klart()))));
  r.skicka(innehall());
  r.sandning.kasta(BORDET.bord);
  r.skicka(innehall());
  for (const antal of [2, 2]) {
    svaren.shift()!();
    await varv();
    r.skicka(innehall());
    await varv();
    assert.equal(r.bilder.length, antal);
  }
});

test('en bild i taget per bord: den nyaste väntar, och bilderna däremellan skickas aldrig', async (t) => {
  const svaren: (() => void)[] = [];
  const r = rigg(t, () => new Promise((klar) => svaren.push(() => klar(klart()))));
  for (const valuta of ['SEK', 'EUR', 'USD', 'NOK']) r.skicka(innehall(valuta));
  await varv();
  assert.deepEqual(r.bilder.map(({ valuta }) => valuta), ['SEK']);
  r.sandning.skicka({ ...BORDET, bord: ID.bord.pausat }, innehall('DKK'), r.tid.nu());
  await varv();
  assert.deepEqual(r.bilder.map(({ valuta }) => valuta), ['SEK', 'DKK'], 'ett annat bord väntar inte');
  svaren[0]!();
  await varv();
  assert.deepEqual(r.bilder.map(({ valuta }) => valuta), ['SEK', 'DKK', 'NOK']);
  svaren[2]!();
  await varv();
  // Det Sprites redan har skickas inte om.
  r.skicka(innehall('NOK', { synligFran: START - 5 }));
  await varv();
  assert.equal(r.bilder.length, 3);
});

test('gammal_version höjer versionen förbi den högre, och nästa bild går som vanligt', async (t) => {
  // Sprites har en bild som är en timme före serverns klocka.
  let hogst = START + 3_600_000;
  const r = rigg(t, ({ version }) => (version > hogst ? ((hogst = version), klart()) : nej('gammal_version')));
  const nekade = (): number => r.utfall.filter(({ orsak }) => orsak === 'gammal_version').length;
  for (let nr = 0; nr < 10 && r.utfall.at(-1)?.orsak !== 'klart'; nr++) {
    r.skicka(innehall());
    await varv();
    assert.equal(r.bilder.length, nr + 1, 'nejet skickas inte om av sig självt');
  }
  assert.deepEqual([r.utfall.at(-1), nekade() <= 7], [{ orsak: 'klart' }, true]);
  const fore = nekade();
  r.skicka(innehall('EUR'));
  await varv();
  assert.deepEqual([r.utfall.at(-1)!.orsak, nekade(), r.bilder.at(-1)!.version], ['klart', fore, hogst]);
});

test('en bild som prövaren nekar skickas aldrig, och bara fältets namn sägs', async (t) => {
  const r = rigg(t);
  const plats = { plats: 2, spelare: 'f'.repeat(64), namn: 'provperson@example.test', saldo: 77, insats: 0, hander: [], historik: { senaste: [], sittning: { hander: 0, netto: 0 } } };
  r.skicka(innehall('SEK', { platser: [plats] }));
  r.tid.stega(1);
  r.skicka(innehall('SEK', { synligFran: START + 60_000 }));
  await varv();
  // Den andra ersatte inte den första: den hann prövas innan nästa kom.
  assert.deepEqual([r.anrop.length, r.utfall], [0, [{ orsak: 'bilden_nekad', falt: 'platser_0_namn' }, { orsak: 'bilden_nekad', falt: 'synligFran' }]]);
});

test('den som inte svarar överges efter den korta tiden, och nästa bild är den senaste', async (t) => {
  const r = rigg(t, ({ valuta }) => (valuta === 'SEK' ? aldrig() : klart()));
  r.skicka(innehall('SEK'));
  await varv();
  r.skicka(innehall('EUR'));
  r.skicka(innehall('USD'));
  r.tid.stega(LANGSTA_ANROP_MS - 1);
  await varv();
  assert.equal(r.bilder.length, 1);
  r.tid.stega(1);
  await varv();
  assert.deepEqual([r.utfall, r.bilder.map(({ valuta }) => valuta)], [[{ orsak: 'tidsgrans' }, { orsak: 'klart' }], ['SEK', 'USD']]);
});

test('stängningen bryter det som är på väg, och inget skickas efteråt', async (t) => {
  const r = rigg(t, aldrig);
  r.skicka(innehall('SEK'));
  r.skicka(innehall('EUR'));
  await varv();
  await r.sandning.stang();
  r.skicka(innehall('USD'));
  await varv();
  assert.deepEqual([r.bilder.length, r.utfall], [1, []]);
});

// Ett riktigt svar över nätet ----------------------------------------------------------------------------------------------

test('över nätet: omdirigering, stängd förbindelse, skräp, fel status, för stort och tyst ger varsitt skäl, aldrig en adress', async (t) => {
  let svaret: RequestListener = () => {};
  let hos = 0;
  const server = http.createServer((fraga, svar) => {
    hos++;
    fraga.resume();
    svaret(fraga, svar);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const adress = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const utfall: Utfall[] = [];
  const sandning = skapaSandning({ sprites: { ...SPRITES, adress }, klocka: { nu: Date.now }, vidUtfall: (_, ett) => utfall.push(ett), anropMs: 500 });
  t.after(async () => {
    await sandning.stang();
    server.closeAllConnections();
    if (server.listening) await new Promise((klar) => server.close(klar));
  });
  async function prova(listener: RequestListener): Promise<Utfall> {
    svaret = listener;
    const antal = utfall.length;
    sandning.skicka(BORDET, innehall('SEK', { synligFran: 1 }), Date.now());
    while (utfall.length === antal) await new Promise((klar) => setTimeout(klar, 5));
    return utfall.at(-1)!;
  }
  const json = (status: number, kropp: unknown): RequestListener => (_, svar) => {
    svar.writeHead(status, { 'content-type': 'application/json' }).end(typeof kropp === 'string' ? kropp : JSON.stringify(kropp));
  };
  assert.deepEqual(await prova((_, svar) => svar.writeHead(307, { location: `${adress}/annat` }).end()), { orsak: 'status', status: 307 });
  assert.equal(hos, 1, 'omdirigeringen följdes inte');
  assert.deepEqual(await prova(json(500, { fel: 'något' })), { orsak: 'status', status: 500 });
  assert.deepEqual(await prova(json(401, {})), { orsak: 'status', status: 401 });
  assert.deepEqual(await prova(json(200, '<html>')), { orsak: 'trasigt_svar', status: 200 });
  assert.deepEqual(await prova(json(200, { klart: true, mer: 1 })), { orsak: 'trasigt_svar', status: 200 });
  assert.deepEqual(await prova(json(409, { orsak: 'annat' })), { orsak: 'trasigt_svar', status: 409 });
  assert.deepEqual(await prova(json(200, 'x'.repeat(STORSTA_KROPP + 1))), { orsak: 'trasigt_svar', status: 200 });
  assert.deepEqual(await prova(json(409, { orsak: 'klockan_skiljer' })), { orsak: 'klockan_skiljer' });
  assert.equal((await prova((fraga) => fraga.socket.destroy())).orsak, 'nas_inte');
  assert.deepEqual(await prova(() => {}), { orsak: 'tidsgrans' });
  assert.deepEqual(await prova(json(200, { klart: true })), { orsak: 'klart' });
  server.closeAllConnections();
  await new Promise((klar) => server.close(klar));
  sandning.skicka(BORDET, innehall('EUR', { synligFran: 1 }), Date.now());
  const antal = utfall.length;
  while (utfall.length === antal) await new Promise((klar) => setTimeout(klar, 5));
  // ECONNREFUSED, eller ECONNRESET när en gammal förbindelse hann återanvändas. Koden är allt som sägs.
  const { orsak, kod, ...mer } = utfall.at(-1)! as { orsak: string; kod?: string };
  assert.deepEqual([orsak, /^[A-Z_]{3,40}$/.test(kod ?? ''), mer], ['nas_inte', true, {}]);
});

// Spelet ------------------------------------------------------------------------------------------------------------------------

const MOTTAGARE: Readonly<Record<string, Svara>> = {
  'svarar': klart,
  'svarar aldrig': aldrig,
  'svarar långsamt': () => new Promise((klar) => setTimeout(() => klar(klart()), 2_500)),
  'svarar 500': () => new Response('fel', { status: 500 }),
  'stänger förbindelsen': () => Promise.reject(new TypeError('fetch failed', { cause: Object.assign(new Error('reset'), { code: 'ECONNRESET' }) })),
  'svarar med skräp': () => new Response('\u0000{'),
  'nekar varje bild': () => nej('okant_bord'),
};

test('en runda är lika snabb och har samma utfall och saldo vad Sprites än gör, och utan Sprites', async (t) => {
  async function spela(t2: TestContext, val: Bildval): Promise<unknown> {
    const b = await bildbord(t2, val);
    await b.satt(ETT, [3]);
    await b.satsa(ETT, 3);
    b.laggSko(['6♠', '10♦', '5♥', '7♣', '10♠']);
    await b.klar(ETT);
    const tider: number[] = [];
    await b.till(async () => (await b.lage(ETT)).plan!.turnAt <= b.tid.nu());
    await b.gor(ETT, 'double');
    tider.push(b.tid.nu() - START);
    await b.till(async () => (await b.lage(ETT)).phase === 'settled');
    tider.push(b.tid.nu() - START);
    await b.till(async () => (await b.lage(ETT)).phase === 'bets');
    tider.push(b.tid.nu() - START);
    if (val.svara) assert.ok(b.kroppar.length > 0, 'bilder skickades');
    const { me } = await b.lage(ETT);
    const { ledger, settlements, rundor, audit, balance } = b.kontroll;
    return { tider, kvitto: me.lastSettlement, saldo: balance(ETT), ledger: ledger(), avrakningar: settlements(), rundor: rundor(), kedja: audit().length };
  }
  let facit: unknown;
  await t.test('utan Sprites', async (t2) => {
    facit = await spela(t2, { sprites: null });
    assert.equal((facit as { saldo: number }).saldo, 120_000);
  });
  for (const [namn, svara] of Object.entries(MOTTAGARE)) {
    // Väntar något vid bordet på svaret står provet still. Då faller det här i stället för att hänga.
    await t.test(namn, { timeout: 20_000 }, async (t2) => assert.deepEqual(await spela(t2, { svara }), facit));
  }
});

test('okant_bord ger en ny bild direkt, men högst en per kort stund. Loggen har en rad per orsak och minut', async (t) => {
  const b = await bildbord(t, { svara: () => nej('okant_bord') });
  await b.satt(ETT, [3]);
  await tills(() => b.kroppar.length === 2, 'den nya bilden');
  // Varvet ser kommandot en gång, och sedan är bordet stilla: ett nej till ger inget nytt försök.
  await b.ga(1_000);
  const stilla = b.kroppar.length;
  await b.ga(20_000);
  assert.deepEqual([stilla <= 3, b.kroppar.length], [true, stilla]);
  await b.satsa(ETT, 3);
  await varv();
  assert.equal(b.kroppar.length, stilla + 2, 'insatsen, och en gång till');
  const rader = (): { orsak: string; antal: number }[] =>
    b.logg.map((rad) => JSON.parse(rad) as { slag: string; orsak: string; antal: number }).filter(({ slag }) => slag === 'bordsbild');
  assert.deepEqual(rader().map(({ orsak, antal }) => [orsak, antal]), [['okant_bord', 1]]);
  await b.ga(60_000);
  await b.skicka(ETT, 'refill');
  assert.ok(rader().length >= 2 && rader()[1]!.antal > 1, 'nästa rad säger hur många som samlats');
});
