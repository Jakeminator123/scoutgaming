// Vägen mellan Nodes anrop och rutten, över en riktig förbindelse. Tjänsten är låtsad: ingressen, skyddad och rutten är riktiga.
// Siffran före varje fall är raden i det gamla provet, test/rooms/shared-room-http.mjs.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { provaIngress } from '@scout/grund-ingress';
import { oppen, skyddad, type Verk } from '@scout/grund-konton/kanal';
import { BordskorningsFel } from '@scout/grund-spelbord';
import { FELKODER, type Kommandosvar, tolkaKommando } from '@scout/spel-blackjack/kontrakt/kommandon';
import { bordUrBegaran, skrivSvar, sokUrBegaran, somBegaran, svara } from '../kanal/http.ts';
import { svaraKommando } from '../kanal/kommando.ts';
import type { Huvuden, Kanaltjanst } from '../typer.ts';
import { BORD, type Fragval, INGRESS, KOMMANDOVAG, latsadKanal, NYCKEL, PUBLIK, sessionspool, signeradFraga, SKO, spelaren, tvattade, varv } from './hjalp.ts';

const STORST = 16_384;
const KAKA = `__Host-spelare=${NYCKEL}; sprak=sv`;
const KOMMANDO = { op: 'ready', commandId: '0a1b2c3d-4e5f-4061-8273-8495a6b7c8d9', windowId: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9' };
/** Datorn kan vara fullt lastad, så gränsen är bara till för ett prov som hänger. */
const TID = { timeout: 60_000 };

const svaret = (): Kommandosvar => ({
  result: { op: 'ready', version: 1, started: false }, replay: false, snapshot: { roomId: BORD, version: 1 },
}) as Kommandosvar;

const LYSSNARE = { fraga: ['aborted', 'data', 'readable', 'end', 'error', 'close'], ut: ['close', 'finish', 'error', 'drain'] } as const;
const lyssnare = (fraga: IncomingMessage, ut: ServerResponse) => ({
  fraga: LYSSNARE.fraga.map((namn) => fraga.listenerCount(namn)), ut: LYSSNARE.ut.map((namn) => ut.listenerCount(namn)),
});

type Provsvar = { status: number; huvuden: IncomingHttpHeaders; text: string };
type Val = {
  kommando?: Kanaltjanst['kommando'];
  /** I stället för kommandots rutt. */
  verk?: Verk;
  /** Hoppar över ingressen, för det som http.ts ska klara själv. */
  utanIngress?: boolean;
};

/** Som server.ts: ingressen först, sedan svara. */
async function server(t: TestContext, { kommando = async () => svaret(), verk, utanIngress = false }: Val = {}) {
  const anrop: { kontoId: string; bordId: string; kropp: unknown; avbryt: AbortSignal }[] = [];
  const sedda: { url: string; huvuden: Huvuden }[] = [];
  const klara: { fraga: IncomingMessage; ut: ServerResponse; skickat: boolean }[] = [];
  const pagar = new Set<Promise<void>>();
  const kommen = Promise.withResolvers<void>();
  const rutt = verk ?? skyddad(latsadKanal({ pool: sessionspool() }), { yta: 'player' }, (aktor, begaran) => {
    sedda.push({ url: begaran.url, huvuden: Object.fromEntries(begaran.headers) });
    return svaraKommando({
      async kommando(...argument) {
        const [vem, bordId, kropp, avbryt] = argument;
        anrop.push({ kontoId: vem.kontoId, bordId, kropp, avbryt });
        return kommando(...argument);
      },
      glom: () => assert.fail('glömskan anropas inte i provet'),
    }, FELKODER)(aktor, begaran);
  });

  const lyssnar = http.createServer((fraga, ut) => {
    const provning = provaIngress(fraga, INGRESS);
    const huvuden = utanIngress ? tvattade({ cookie: KAKA, 'content-type': 'application/json' }) : 'huvuden' in provning ? provning.huvuden : null;
    if (!huvuden) {
      ut.writeHead(provning.ok ? 404 : provning.status).end();
      return;
    }
    kommen.resolve();
    const fore = lyssnare(fraga, ut);
    const arbete = svara(fraga, ut, rutt, { ursprung: PUBLIK, huvuden }).then(async () => {
      klara.push({ fraga, ut, skickat: ut.writableFinished || ut.destroyed });
      if (!ut.closed) await once(ut, 'close');
      await varv();
      const efter = lyssnare(fraga, ut);
      // Ett brutet anrop är förstört och tar sina lyssnare med sig. Node lägger själv en på slutet av ett anrop som inte är läst.
      for (const sida of fraga.errored ? (['ut'] as const) : (['fraga', 'ut'] as const)) {
        efter[sida].forEach((antal, nr) => assert.ok(antal <= fore[sida][nr]! + (LYSSNARE[sida][nr] === 'end' ? 1 : 0), `${sida}.${LYSSNARE[sida][nr]} är kvar`));
      }
    });
    pagar.add(arbete);
    void arbete.finally(() => pagar.delete(arbete)).catch(() => {});
  });
  /** Allt som svara har börjat är klart. Ett fel i det faller här. */
  const lugnt = async (): Promise<void> => {
    await Promise.all(pagar);
  };
  t.after(async () => {
    const stangd = once(lyssnar, 'close');
    lyssnar.close();
    lyssnar.closeAllConnections();
    await stangd;
    await lugnt();
  });
  lyssnar.listen(0, '127.0.0.1');
  await once(lyssnar, 'listening');
  const { port } = lyssnar.address() as AddressInfo;

  /** Klienten ber om att få behålla förbindelsen, så att connection: close i svaret är serverns val. */
  function borja(vag: string = KOMMANDOVAG, { metod = 'POST', huvuden = {} }: Fragval = {}) {
    const signerad = signeradFraga(vag, { metod, huvuden: { cookie: KAKA, 'content-type': 'application/json', connection: 'keep-alive', ...huvuden } });
    const klient = http.request({ host: '127.0.0.1', port, path: vag, method: metod, headers: signerad.huvuden, agent: false });
    const svar = (async (): Promise<Provsvar> => {
      const [inkommet] = (await once(klient, 'response')) as [IncomingMessage];
      const text = Buffer.concat(await inkommet.toArray()).toString();
      return { status: inkommet.statusCode!, huvuden: inkommet.headers, text };
    })();
    return { klient, svar };
  }
  async function skicka(vag?: string, val: Fragval = {}): Promise<Provsvar> {
    const { klient, svar } = borja(vag, val);
    const medKropp = !['GET', 'HEAD'].includes(val.metod ?? 'POST');
    klient.end(medKropp ? (typeof val.kropp === 'string' ? val.kropp : JSON.stringify(val.kropp ?? KOMMANDO)) : undefined);
    return svar;
  }
  return { anrop, sedda, klara, pagar, kommen: kommen.promise, lugnt, borja, skicka };
}

/** Koden står i kontraktet med just den statusen: annat litar klienten inte på. */
function nekas({ status, text }: Provsvar, vantad: number, kod: string): void {
  const kropp = JSON.parse(text) as Record<string, unknown>;
  assert.deepEqual([status, Object.keys(kropp), kropp['kod']], [vantad, ['kod', 'begaran'], kod]);
  assert.equal(Object.hasOwn(FELKODER, kod) ? FELKODER[kod as keyof typeof FELKODER] : undefined, vantad, `${kod} ${vantad}: koden och statusen är kontraktets`);
}
function osparat(huvuden: IncomingHttpHeaders): void {
  assert.deepEqual(
    [huvuden['cache-control'], huvuden['cdn-cache-control'], huvuden['x-content-type-options']], ['private, no-store', 'no-store', 'nosniff'],
  );
}

// Genom ingressen och rutten ------------------------------------------------------------------------------------------

// 107
test('ett riktigt anrop bär värd, kaka och ursprung till rutten, och bara bordet och kroppen till tjänsten', TID, async (t) => {
  const prov = await server(t);
  const svar = await prov.skicka();
  assert.equal(svar.status, 200);
  assert.deepEqual(JSON.parse(svar.text), svaret());
  osparat(svar.huvuden);
  assert.equal(svar.huvuden.connection, 'keep-alive');
  assert.equal(svar.huvuden['content-length'], String(Buffer.byteLength(svar.text)));
  const [sedd] = prov.sedda;
  assert.equal(sedd!.url, PUBLIK + KOMMANDOVAG);
  assert.deepEqual([sedd!.huvuden['host'], sedd!.huvuden['origin'], sedd!.huvuden['cookie']], [new URL(PUBLIK).host, PUBLIK, KAKA]);
  assert.deepEqual(prov.anrop.map(({ avbryt, ...resten }) => ({ ...resten, avbruten: avbryt.aborted })), [
    { kontoId: spelaren().kontoId, bordId: BORD, kropp: KOMMANDO, avbruten: false },
  ]);
});

const TRASIGA = [
  '/api/shared-room', '/api/shared-room/', `${KOMMANDOVAG}?`, `${KOMMANDOVAG}?x=1`, `${KOMMANDOVAG}#del`, `/api/shared-room/a/../${BORD}/command`,
  '/api/shared-room/../annat', `/annat/../api/shared-room/${BORD}/command`, `/api/shared-room/%33${BORD.slice(1)}/command`,
  `/api/shared-room/%2e%2e/${BORD}/command`, `/api/shared-room/${BORD}%2fannat/command`, `/api/shared-room/${BORD.toUpperCase()}/command`,
  `/api/shared-room/${BORD}0/command`, `/api/shared-room/./${BORD}/command`, `/api\\shared-room/${BORD}/command`,
];

// 123. Ingressen jämför vägen som den kom. http.ts litar inte på det: en väg som URL räknar om är aldrig en av våra.
test('en väg som inte är exakt en av våra nekas innan den räknas om, med och utan ingressen', TID, async (t) => {
  const med = await server(t);
  for (const vag of [...TRASIGA, '/', '/api/table', `/api/shared-rooms/${BORD}/command`]) assert.equal((await med.skicka(vag)).status, 421, vag);
  assert.deepEqual([med.klara, med.anrop], [[], []]);

  const utan = await server(t, { utanIngress: true });
  for (const vag of [...TRASIGA, `//${new URL(PUBLIK).host}${KOMMANDOVAG}`]) {
    const { status } = await utan.skicka(vag);
    assert.ok(status === 404 || (vag.includes('?') && status === 400), `${vag} ${status}`);
  }
  assert.deepEqual(utan.anrop, []);
  assert.equal((await utan.skicka()).status, 200);
});

// 140. En avstängd kanal finns inte längre. Motsvarigheten är en körning som inte har startat.
test('en körning som inte är igång ger 503 med sin kod', TID, async (t) => {
  const prov = await server(t, { kommando: async () => { throw new BordskorningsFel('inte_igang'); } });
  const svar = await prov.skicka();
  nekas(svar, 503, 'inte_igang');
  osparat(svar.huvuden);
});

// 148
test('fel värd, ursprung, inloggning, metod och fält stannar före tjänsten', TID, async (t) => {
  let gjorda = 0;
  const prov = await server(t, {
    kommando: async (_aktor, bordId, kropp) => {
      tolkaKommando(bordId, kropp);
      gjorda += 1;
      return svaret();
    },
  });
  for (const huvuden of [{ host: 'annan.example.test' }, { 'x-forwarded-host': 'annan.example.test' }, { 'x-scout-hemlighet': 'fel'.repeat(20) }]) {
    assert.equal((await prov.skicka(KOMMANDOVAG, { huvuden: huvuden as unknown as Record<string, string> })).status, 421);
  }
  for (const metod of ['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await prov.skicka(KOMMANDOVAG, { metod })).status, 405);
  assert.deepEqual(prov.klara, [], 'Så långt svarar bara ingressen.');

  for (const [namn, varde] of [
    ['origin', 'https://annan.example.test'], ['origin', ''], ['authorization', 'Bearer hemlig'], ['x-worker-id', 'worker'], ['sec-websocket-protocol', 'hemlig'],
  ] as const) nekas(await prov.skicka(KOMMANDOVAG, { huvuden: { [namn]: varde } }), 403, 'nekad');
  for (const cookie of ['sprak=sv', `__Host-spelare=${'d'.repeat(64)}`]) nekas(await prov.skicka(KOMMANDOVAG, { huvuden: { cookie } }), 401, 'ej_inloggad');
  assert.deepEqual(prov.anrop, []);

  for (const extra of [{ actorId: 'annan' }, { roomId: SKO }, { digest: 'annan' }, { sessionId: 'annan' }]) {
    nekas(await prov.skicka(KOMMANDOVAG, { kropp: { ...KOMMANDO, ...extra } }), 400, 'felformad');
  }
  assert.equal(gjorda, 0);
});

// Kroppen och förbindelsen ---------------------------------------------------------------------------------------------

// 170
test('en för stor kropp i bitar får svaret 413 i stället för en bruten förbindelse', TID, async (t) => {
  const prov = await server(t);
  const { klient, svar } = prov.borja(KOMMANDOVAG, { huvuden: { 'transfer-encoding': 'chunked' } });
  klient.write('x'.repeat(STORST));
  klient.write('x');
  klient.end('x'.repeat(200_000));
  nekas(await svar, 413, 'for_stor');
  await prov.lugnt();
  assert.equal(prov.klara[0]!.fraga.readableLength, 0, 'Resten är läst undan, inte sparad.');
  assert.deepEqual(prov.anrop, []);
});

// 180
test('en för stor uppgiven längd får svaret 413 innan klienten har skickat klart, och förbindelsen används inte igen', TID, async (t) => {
  const prov = await server(t);
  const { klient, svar } = prov.borja(KOMMANDOVAG, { huvuden: { 'content-length': String(STORST + 1) } });
  t.after(() => klient.destroy());
  klient.on('error', () => {});
  klient.write('x');
  const klart = await svar;
  nekas(klart, 413, 'for_stor');
  assert.equal(klart.huvuden.connection, 'close');
  await prov.lugnt();
  assert.deepEqual(prov.anrop, []);
});

// 192
test('ett internt fel visar bara koden, och svara väntar in både tjänsten och svaret', TID, async (t) => {
  const trasig = await server(t, { kommando: async () => { throw new Error('SELECT losenord FROM hemligt'); } });
  nekas(await trasig.skicka(), 503, 'bordet_otillgangligt');

  const inne = Promise.withResolvers<void>();
  const slapp = Promise.withResolvers<void>();
  t.after(() => slapp.resolve());
  const prov = await server(t, {
    kommando: async () => {
      inne.resolve();
      await slapp.promise;
      return svaret();
    },
  });
  const vantar = prov.skicka();
  await inne.promise;
  assert.deepEqual([prov.klara.length, prov.pagar.size], [0, 1]);
  slapp.resolve();
  assert.equal((await vantar).status, 200);
  await prov.lugnt();
  assert.deepEqual(prov.klara.map(({ skickat }) => skickat), [true]);
});

// 206
test('en klient som går medan tjänsten arbetar når dess signal och får aldrig ett sent svar', TID, async (t) => {
  const inne = Promise.withResolvers<void>();
  const slapp = Promise.withResolvers<void>();
  t.after(() => slapp.resolve());
  const prov = await server(t, {
    kommando: async (_aktor, _bordId, _kropp, avbryt) => {
      inne.resolve();
      await once(avbryt, 'abort');
      await slapp.promise;
      return svaret();
    },
  });
  const { klient, svar } = prov.borja();
  const bruten = assert.rejects(svar, { code: 'ECONNRESET' });
  klient.end(JSON.stringify(KOMMANDO));
  await inne.promise;
  klient.destroy();
  await bruten;
  await prov.lugnt();
  assert.equal(prov.anrop[0]!.avbryt.aborted, true);
  const [klar] = prov.klara;
  assert.deepEqual([klar!.ut.destroyed, klar!.ut.headersSent], [true, false]);
  slapp.resolve();
  await varv();
  assert.deepEqual([prov.anrop.length, klar!.ut.headersSent], [1, false]);
});

// 224
test('en klient som går mitt i kroppen når aldrig tjänsten', TID, async (t) => {
  const prov = await server(t);
  const { klient, svar } = prov.borja(KOMMANDOVAG, { huvuden: { 'transfer-encoding': 'chunked' } });
  const bruten = assert.rejects(svar, { code: 'ECONNRESET' });
  klient.write('{"op":');
  await prov.kommen;
  klient.destroy();
  await bruten;
  await prov.lugnt();
  assert.deepEqual(prov.anrop, []);
  assert.deepEqual(prov.klara.map(({ ut }) => ut.headersSent), [false]);
});

// Nya -----------------------------------------------------------------------------------------------------------------

test('ett nej före kroppen svarar direkt, fast klienten inte har skickat klart', TID, async (t) => {
  const prov = await server(t);
  const { klient, svar } = prov.borja(KOMMANDOVAG, { huvuden: { cookie: 'sprak=sv', 'transfer-encoding': 'chunked' } });
  t.after(() => klient.destroy());
  klient.on('error', () => {});
  klient.write('{"op":');
  const klart = await svar;
  nekas(klart, 401, 'ej_inloggad');
  assert.equal(klart.huvuden.connection, 'close');
});

test('frågan lyfts ur adressen till sitt eget huvud, och ett inkommet värde skrivs alltid över', () => {
  const val = { ursprung: PUBLIK, huvuden: tvattade({ 'x-scout-fraga': `?sko=${SKO}` }), avbryt: new AbortController().signal };
  for (const [url, sok] of [[KOMMANDOVAG, ''], [`${KOMMANDOVAG}?`, '?'], [`${KOMMANDOVAG}?a=1&a=2`, '?a=1&a=2'], [`${KOMMANDOVAG}?a?b`, '?a?b']] as const) {
    const begaran = somBegaran({ url, method: 'GET' } as IncomingMessage, val);
    assert.deepEqual([begaran.url, sokUrBegaran(begaran), bordUrBegaran(begaran)], [PUBLIK + KOMMANDOVAG, sok, BORD]);
  }
  for (const url of [undefined, '', '*', '@annan.example.test/', `${PUBLIK}${KOMMANDOVAG}`, '.annan.example.test/', ':99999/']) {
    assert.throws(() => somBegaran({ url, method: 'GET' } as IncomingMessage, val), { kod: 'saknas', status: 404 }, String(url));
  }
});

test('avbrottet följer med begäran', () => {
  const avbrott = new AbortController();
  const begaran = somBegaran({ url: KOMMANDOVAG, method: 'GET' } as IncomingMessage, { ursprung: PUBLIK, huvuden: {}, avbryt: avbrott.signal });
  assert.equal(begaran.signal.aborted, false);
  avbrott.abort();
  assert.equal(begaran.signal.aborted, true);
});

test('bordet kommer ur andra ledet, och bara ett id på rätt form är ett bord', () => {
  assert.equal(bordUrBegaran(new Request(`${PUBLIK}/api/shared-room/${BORD}/skobevis`)), BORD);
  for (const vag of [`/api/shared-room/${BORD}`, `/api/shared-room/${BORD}/`, `/api/shared-room/${BORD}/command/mer`, `/shared-room/${BORD}/command`, '/api/shared-room/bord/command']) {
    assert.throws(() => bordUrBegaran(new Request(PUBLIK + vag)), { kod: 'saknas', status: 404 }, vag);
  }
});

test('inget svar får sparas på vägen, vad rutten än säger, och HEAD får bara huvudena', TID, async (t) => {
  const verk = oppen(async () => new Response('innehåll', { status: 201, headers: { 'Cache-Control': 'public, max-age=60', 'X-Eget': 'ja' } }));
  const prov = await server(t, { verk, utanIngress: true });
  const hamtat = await prov.skicka(KOMMANDOVAG, { metod: 'GET' });
  const huvudet = await prov.skicka(KOMMANDOVAG, { metod: 'HEAD' });
  assert.deepEqual([hamtat.text, huvudet.text], ['innehåll', '']);
  for (const svar of [hamtat, huvudet]) {
    assert.deepEqual([svar.status, svar.huvuden['x-eget']], [201, 'ja']);
    osparat(svar.huvuden);
  }
});

test('svara kastar aldrig: ett verk som ändå gör det blir 503, och ett svar som inte går att läsa bryter förbindelsen', TID, async (t) => {
  const kastar = await server(t, { verk: () => { throw new Error('hemligt'); }, utanIngress: true });
  const svar = await kastar.skicka();
  nekas(svar, 503, 'bordet_otillgangligt');
  osparat(svar.huvuden);

  const olasbart = new ReadableStream({ pull: (styrning) => styrning.error(new Error('hemligt')) });
  const bryts = await server(t, { verk: async () => new Response(olasbart as RequestInit['body']), utanIngress: true });
  await assert.rejects(bryts.skicka(), { code: 'ECONNRESET' });
  await bryts.lugnt();
});

test('skrivSvar skriver ingenting till en klient som har gått', async () => {
  const ut = { destroyed: true } as ServerResponse;
  await skrivSvar(ut, Response.json({}), 'POST');
  assert.deepEqual(Object.keys(ut), ['destroyed']);
});
