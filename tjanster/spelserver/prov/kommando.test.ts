// Kommandots rutt: skyddet, kroppen, avbrottet och felkoderna. Tjänsten är låtsad, men kontonas skyddad är den riktiga.
// Siffran före varje fall är raden i det gamla provet, test/rooms/shared-room-command.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { type Databaspool, Lagringsfel } from '@scout/grund-databas';
import { KontoFel } from '@scout/grund-konton';
import { BordskorningsFel, TableError } from '@scout/grund-spelbord';
import { type Felkod, FELKODER, INTERNA_KODER, type Kommandosvar, type Stangningsskal, tolkaKommando } from '@scout/spel-blackjack/kontrakt/kommandon';
import { KontraktFel } from '@scout/spel-blackjack/kontrakt/lage';
import { TilltradeFel } from '../kanal/tilltrade.ts';
import { rutter } from '../rutter.ts';
import type { Kanaltjanst } from '../typer.ts';
import { BORD, KOMMANDOVAG, latsadKanal, latsadKanaltjanst, MOTOR, NYCKEL, PUBLIK, sessionspool, spelaren, tvattade, varv } from './hjalp.ts';

const STORST = 16_384;
const KAKA = `__Host-spelare=${NYCKEL}`;
const KOMMANDO = { op: 'ready', commandId: '0a1b2c3d-4e5f-4061-8273-8495a6b7c8d9', windowId: '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9' };
const ANNAT_BORD = 'b8a79685-7463-4251-90af-9e8d7c6b5a49';

const byte = (text: string): Uint8Array => new TextEncoder().encode(text);
/** Bara fälten som rutten själv prövar. Resten av läget är speltypens sak. */
const svaret = (val: object = {}): Kommandosvar => ({
  result: { op: 'ready', version: 1, started: false }, replay: false, snapshot: { roomId: BORD, version: 1 }, ...val,
}) as Kommandosvar;

type Kropp = RequestInit['body'];
type Bygge = { vag?: string; metod?: string; huvuden?: Record<string, string>; utan?: string[]; kropp?: Kropp; avbryt?: AbortSignal };
function begaran({ vag = PUBLIK + KOMMANDOVAG, metod = 'POST', huvuden = {}, utan = [], kropp = JSON.stringify(KOMMANDO), avbryt }: Bygge = {}): Request {
  const alla = new Headers(tvattade({ cookie: KAKA, 'content-type': 'application/json', ...huvuden }));
  for (const namn of utan) alla.delete(namn);
  return new Request(vag, {
    method: metod, headers: alla, ...(avbryt ? { signal: avbryt } : {}), ...(metod === 'GET' || metod === 'HEAD' ? {} : { body: kropp, duplex: 'half' }),
  });
}

type Anrop = { kontoId: string; bordId: string; kropp: unknown; avbryt: AbortSignal };
/** Rutten ur rutter.ts, med en låtsad tjänst bakom. */
function rutten(kommando: Kanaltjanst['kommando'] = async () => svaret(), ursprung = PUBLIK, pool: Databaspool = sessionspool()) {
  const anrop: Anrop[] = [];
  const rader: string[] = [];
  const { verk } = rutter(latsadKanaltjanst({
    kanal: latsadKanal({ pool, ursprung, logg: (text) => rader.push(text) }),
    async kommando(aktor, bordId, kropp, avbryt) {
      anrop.push({ kontoId: aktor.kontoId, bordId, kropp, avbryt });
      return kommando(aktor, bordId, kropp, avbryt);
    },
  })).find(({ slag }) => slag === 'kommando')!;
  return { verk, anrop, rader };
}

const UUID = /^[0-9a-f-]{36}$/;
/** Kontraktets status för koden. undefined: koden står inte i kontraktet. */
const iKontraktet = (kod: unknown): number | undefined => (typeof kod === 'string' && Object.hasOwn(FELKODER, kod) ? FELKODER[kod as Felkod] : undefined);

/** Felsvaret är exakt koden och begärans id, och koden står i kontraktet med just den statusen. */
async function nekas(svar: Response, status: number, kod: string): Promise<void> {
  const kropp = await svar.json() as Record<string, unknown>;
  assert.deepEqual([svar.status, Object.keys(kropp), kropp['kod']], [status, ['kod', 'begaran'], kod]);
  assert.match(String(kropp['begaran']), UUID);
  assert.equal(iKontraktet(kod), status, `${kod} ${status}: koden och statusen är kontraktets`);
}

// Vägen, värden och inloggningen --------------------------------------------------------------------------------------

// 40
test('ett giltigt kommando når tjänsten en gång, med sessionens spelare, adressens bord och kroppen som den kom', async () => {
  const { verk, anrop, rader } = rutten();
  const svar = await verk(begaran());
  assert.equal(svar.status, 200);
  assert.deepEqual(await svar.json(), svaret());
  assert.deepEqual(anrop.map(({ avbryt, ...resten }) => ({ ...resten, avbruten: avbryt.aborted })), [
    { kontoId: spelaren().kontoId, bordId: BORD, kropp: KOMMANDO, avbruten: false },
  ]);
  assert.deepEqual(rader, []);
});

// 48. Vägar utanför /api/shared-room når aldrig rutten: ingressen släpper bara in de tre signerade. Se http.test.ts.
test('en trasig, kodad eller förlängd väg och en väg med fråga når aldrig tjänsten', async () => {
  const { verk, anrop } = rutten();
  for (const vag of [
    '/', '/api/shared-room', '/api/shared-room/', `/api/shared-rooms/${BORD}/command`, `${KOMMANDOVAG}/`, `${KOMMANDOVAG}#del`,
    `/api/shared-room/${BORD.toUpperCase()}/command`, `/api/shared-room//${BORD}/command`, `/api/shared-room/%33${BORD.slice(1)}/command`,
    `/api/shared-room/${BORD}%2Fannat/command`, '/api/shared-room/room-a/command', `/api/shared-room/${BORD}0/command`,
  ]) await nekas(await verk(begaran({ vag: PUBLIK + vag })), 404, 'saknas');
  await nekas(await verk(begaran({ vag: `${PUBLIK + KOMMANDOVAG}?id=annat` })), 400, 'felformad');
  // Så kommer frågan från somBegaran, som har lyft bort den ur adressen.
  for (const fraga of ['?', '?id=annat']) await nekas(await verk(begaran({ huvuden: { 'x-scout-fraga': fraga } })), 400, 'felformad');
  assert.deepEqual(anrop, []);
});

// 64
test('bara POST är ett kommando', async () => {
  const { verk, anrop } = rutten();
  for (const metod of ['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']) await nekas(await verk(begaran({ metod })), 405, 'fel_metod');
  assert.deepEqual(anrop, []);
});

// 73. Spelserverns egen adress är inte längre ett giltigt ursprung: ingressen har redan bytt värden mot den publika.
test('värd och ursprung är exakt den publika adressen', async () => {
  const { verk, anrop } = rutten();
  const fel: Bygge[] = [
    { utan: ['origin'] }, { huvuden: { origin: MOTOR } }, { huvuden: { origin: `${PUBLIK}/` } }, { huvuden: { origin: `${PUBLIK}, ${PUBLIK}` } },
    { huvuden: { host: 'annan.example.test', 'x-forwarded-host': new URL(PUBLIK).host } },
    { huvuden: { host: `${new URL(PUBLIK).host}, ${new URL(PUBLIK).host}` } }, { huvuden: { 'x-forwarded-host': 'annan.example.test' } },
    { vag: MOTOR + KOMMANDOVAG }, { vag: MOTOR + KOMMANDOVAG, huvuden: { host: new URL(MOTOR).host } }, { vag: `https://annan.example.test${KOMMANDOVAG}` },
  ];
  for (const ett of fel) await nekas(await verk(begaran(ett)), 403, 'nekad');
  assert.deepEqual(anrop, []);
  assert.equal((await verk(begaran())).status, 200);
});

// 91
test('en annan sorts inloggning än kakan nekas', async () => {
  const { verk, anrop } = rutten();
  for (const namn of ['authorization', 'upgrade', 'x-worker-id', 'sec-websocket-protocol']) {
    await nekas(await verk(begaran({ huvuden: { [namn]: 'hemlig' } })), 403, 'nekad');
  }
  await nekas(await verk(begaran({ utan: ['cookie'] })), 401, 'ej_inloggad');
  assert.deepEqual(anrop, []);
});

// Kroppen -------------------------------------------------------------------------------------------------------------

// 99
test('kroppen är JSON i strikt UTF-8, och bara ett objekt är ett kommando', async () => {
  const { verk, anrop } = rutten();
  for (const typ of ['text/plain', 'application/json, application/json', 'application/json; charset=latin1', 'application/x-www-form-urlencoded']) {
    await nekas(await verk(begaran({ huvuden: { 'content-type': typ } })), 415, 'fel_typ');
  }
  await nekas(await verk(begaran({ utan: ['content-type'], kropp: byte(JSON.stringify(KOMMANDO)) })), 415, 'fel_typ');
  await nekas(await verk(begaran({ huvuden: { 'content-encoding': 'gzip' } })), 415, 'fel_typ');
  // Det sista är giltig JSON där ett tecken i texten är trasig UTF-8.
  const trasigt = Buffer.concat([byte('{"op":"'), new Uint8Array([0xff, 0xfe]), byte('"}')]);
  for (const kropp of ['', '{trasig', 'null', '[]', '5', '"text"', trasigt]) {
    await nekas(await verk(begaran({ kropp })), 400, 'felformad');
  }
  assert.deepEqual(anrop, []);
  assert.equal((await verk(begaran({ huvuden: { 'content-type': 'application/json; charset="UTF-8"' } }))).status, 200);
});

// 116
test('taket räknar byten i strömmen, och längden som uppges ska stämma', async () => {
  const fyll = (antal: number): Uint8Array => {
    const tom = byte(JSON.stringify({ ...KOMMANDO, fyllnad: 'ä' })).byteLength - 2;
    const rest = antal - tom;
    return byte(JSON.stringify({ ...KOMMANDO, fyllnad: 'ä'.repeat(Math.floor(rest / 2)) + 'a'.repeat(rest % 2) }));
  };
  const precis = fyll(STORST);
  const over = fyll(STORST + 1);
  assert.deepEqual([precis.byteLength, over.byteLength], [STORST, STORST + 1]);
  const { verk, anrop } = rutten();
  // Ett tecken delas mellan två bitar, för de är tre byte långa.
  const bitar = ReadableStream.from((function* () {
    for (let plats = 0; plats < precis.length; plats += 3) yield precis.subarray(plats, plats + 3);
  })());
  assert.equal((await verk(begaran({ kropp: bitar as Kropp, huvuden: { 'content-length': String(STORST) } }))).status, 200);
  assert.equal(anrop.length, 1);

  await nekas(await verk(begaran({ kropp: over })), 413, 'for_stor');
  let slutade = false;
  const utanSlut = new ReadableStream({ pull: (styrning) => styrning.enqueue(new Uint8Array(1_000)), cancel: () => { slutade = true; } });
  await nekas(await verk(begaran({ kropp: utanSlut as Kropp })), 413, 'for_stor');
  assert.equal(slutade, true, 'Resten läses inte.');
  await nekas(await verk(begaran({ huvuden: { 'content-length': String(STORST + 1) } })), 413, 'for_stor');
  for (const langd of ['-1', 'garbage', '5, 5', '999999999999999999999', '1', '1.5']) {
    await nekas(await verk(begaran({ huvuden: { 'content-length': langd } })), 400, 'felformad');
  }
  assert.equal(anrop.length, 1);
});

// 134. Fälten prövas av speltypens tolkaKommando, som tjänsten anropar före databasen.
test('ett fält som påstår vem, var eller vad nekar hela kommandot', async () => {
  let gjorda = 0;
  const { verk } = rutten(async (_aktor, bordId, kropp) => {
    tolkaKommando(bordId, kropp);
    gjorda += 1;
    return svaret();
  });
  for (const extra of [
    { actorId: 'annan' }, { roomId: ANNAT_BORD }, { sessionId: 'annan' }, { name: 'annan' }, { configVersion: 2 }, { digest: 'annan' }, { okant: 1 },
    { op: 'okant' }, { commandId: 'request-1' },
  ]) await nekas(await verk(begaran({ kropp: JSON.stringify({ ...KOMMANDO, ...extra }) })), 400, 'felformad');
  assert.equal(gjorda, 0);
  assert.equal((await verk(begaran())).status, 200);
  assert.equal(gjorda, 1);
});

// Avbrottet -----------------------------------------------------------------------------------------------------------

// 142
test('ett avbrott före och under läsningen når aldrig tjänsten', async () => {
  const { verk, anrop, rader } = rutten();
  let slutade = 0;
  const last = Promise.withResolvers<void>();
  const hanger = (): Kropp => new ReadableStream({
    pull: () => {
      last.resolve();
      return new Promise(() => {});
    },
    cancel: () => { slutade += 1; },
  }, { highWaterMark: 0 }) as Kropp;
  await nekas(await verk(begaran({ avbryt: AbortSignal.abort() })), 503, 'avbruten');
  await nekas(await verk(begaran({ avbryt: AbortSignal.abort(), kropp: hanger() })), 503, 'avbruten');

  const under = new AbortController();
  const vantar = verk(begaran({ avbryt: under.signal, kropp: hanger() }));
  await last.promise;
  under.abort();
  await nekas(await vantar, 503, 'avbruten');
  assert.equal(slutade, 2, 'Resten läses inte.');

  // Hela kommandot är framme, men klienten går innan strömmen har tagit slut.
  const sist = new AbortController();
  const helt = new ReadableStream({
    start: (styrning) => styrning.enqueue(byte(JSON.stringify(KOMMANDO))),
    pull: () => sist.abort(),
  }, { highWaterMark: 1 });
  await nekas(await verk(begaran({ avbryt: sist.signal, kropp: helt as Kropp })), 503, 'avbruten');
  assert.deepEqual(anrop, []);
  assert.deepEqual(rader, [], 'En klient som går är inget fel hos oss.');
});

// 156
test('ett avbrott medan tjänsten arbetar når dess signal och ger aldrig ett sent svar', async () => {
  const inne = Promise.withResolvers<void>();
  const slapp = Promise.withResolvers<void>();
  const { verk, anrop, rader } = rutten(async () => {
    inne.resolve();
    await slapp.promise;
    throw new Error('Ett sent fel ska inte bli ett löfte som ingen fångar.');
  });
  const avbrott = new AbortController();
  const vantar = verk(begaran({ avbryt: avbrott.signal }));
  await inne.promise;
  avbrott.abort();
  await nekas(await vantar, 503, 'avbruten');
  assert.equal(anrop[0]!.avbryt.aborted, true);
  slapp.resolve();
  await varv();
  assert.equal(anrop.length, 1);
  assert.deepEqual(rader, []);
});

// Felkoderna ----------------------------------------------------------------------------------------------------------

// 165
test('ett väntat nej ger sin kod och status, och allt annat är 503 utan ett ord om varför', async () => {
  const drift: [number, string] = [503, 'bordet_otillgangligt'];
  const fall: [unknown, number, string][] = [
    [new TableError('STALE_COMMAND', 'hemligt'), 409, 'STALE_COMMAND'],
    [new TableError('REQUEST_REUSED', 'hemligt'), 409, 'REQUEST_REUSED'],
    [new TableError('AUTHORITY_REJECTED', 'hemligt'), 403, 'AUTHORITY_REJECTED'],
    [new TableError('REFILL_REFUSED', 'hemligt'), 409, 'REFILL_REFUSED'],
    [new TableError('ROUND_IN_PROGRESS', 'hemligt'), 409, 'ROUND_IN_PROGRESS'],
    [new TilltradeFel('utloggad'), 401, 'ej_inloggad'],
    [new TilltradeFel('nekad'), 403, 'nekad'],
    [new TilltradeFel('spelet_stangt'), 403, 'spelet_stangt'],
    [new TilltradeFel('spelaren_stangd'), 403, 'spelaren_stangd'],
    [new BordskorningsFel('inte_igang'), 503, 'inte_igang'],
    [new BordskorningsFel('bordet_vilar'), 503, 'bordet_vilar'],
    [new KontraktFel('kommando_ogiltigt'), 400, 'felformad'],
    // En status på felet räknas inte. Det gör bara tabellen.
    [Object.assign(new Error('fel status'), { code: 'INVALID_CHIP', status: 200 }), 400, 'INVALID_CHIP'],
    // Ett svar som inte går att visa och ett fel i databasen säger aldrig att kommandot inte hände.
    [new KontraktFel('svar_ogiltigt'), ...drift],
    [new KontraktFel('lage_ogiltigt'), ...drift],
    [new Lagringsfel('konflikt'), ...drift],
    [new Lagringsfel('ogiltig_data'), ...drift],
    [new Lagringsfel('upptaget'), ...drift],
    [new Lagringsfel('otillganglig'), ...drift],
    [Object.assign(new Error('SELECT losenord FROM hemligt'), { code: '23505', status: 400 }), ...drift],
    [new DOMException('En egen tidsgräns', 'AbortError'), ...drift],
    [new Error('databasen svarade med en hemlig adress'), ...drift],
    [Object.assign(new Error('ärvt namn'), { code: 'constructor' }), ...drift],
    ['en text', ...drift], [undefined, ...drift], [null, ...drift],
    ...[...INTERNA_KODER].map((kod): [unknown, number, string] => [new TableError(kod, 'hemligt'), ...drift]),
  ];
  for (const [fel, status, kod] of fall) {
    const { verk, anrop, rader } = rutten(async () => { throw fel; });
    await nekas(await verk(begaran()), status, kod);
    assert.equal(anrop.length, 1, 'Inget försöks om av sig själv.');
    assert.equal(rader.length, status === 503 ? 1 : 0, `${kod}: bara det som är vårt eget fel loggas.`);
  }
});

// 187. Speltypens urval tar bort de privata fälten i resultatet, se spel/blackjack/prov/kommandon.test.ts.
test('svaret är exakt tre fält, och ett svar som inte hör till kommandot går aldrig ut', async () => {
  const { verk } = rutten(async () => svaret({ bokforing: { annan: 'privat' } }));
  assert.deepEqual(await (await verk(begaran())).json(), svaret());
  for (const fel of [
    null, undefined, {}, svaret({ replay: 'ja' }), svaret({ result: { op: 'next', version: 1 } }), svaret({ result: null }), svaret({ snapshot: null }),
    svaret({ snapshot: { roomId: ANNAT_BORD, version: 1 } }),
  ]) await nekas(await rutten(async () => fel as Kommandosvar).verk(begaran()), 503, 'bordet_otillgangligt');
});

// 198
test('ett omförsök går fram oförändrat, och rutten försöker aldrig om själv', async () => {
  const sedda = new Map<string, string>();
  let andringar = 0;
  const { verk, anrop } = rutten(async (_aktor, _bordId, kropp) => {
    const { commandId } = kropp as typeof KOMMANDO;
    const text = JSON.stringify(kropp);
    const forra = sedda.get(commandId);
    if (forra !== undefined && forra !== text) throw new TableError('REQUEST_REUSED', 'hemligt');
    if (forra === undefined) andringar += 1;
    sedda.set(commandId, text);
    return svaret({ replay: forra !== undefined });
  });
  const replay = async (): Promise<unknown> => (await (await verk(begaran())).json() as Kommandosvar).replay;
  assert.deepEqual([await replay(), await replay()], [false, true]);
  await nekas(await verk(begaran({ kropp: JSON.stringify({ ...KOMMANDO, windowId: ANNAT_BORD }) })), 409, 'REQUEST_REUSED');
  assert.deepEqual([andringar, anrop.length], [1, 3]);
});

// 213. Rutten har inga val längre: taket är fast, och ursprunget kommer ur ingressen. Kvar är att ett felskrivet aldrig öppnar något.
test('ett ursprung som är felskrivet stänger rutten för alla', async () => {
  for (const ursprung of ['', `${PUBLIK}/`, 'https://namn:ord@spel.example.test', 'https://*.example.test']) {
    const { verk, anrop } = rutten(undefined, ursprung);
    await nekas(await verk(begaran()), 403, 'nekad');
    assert.deepEqual(anrop, []);
  }
});

// Nya -----------------------------------------------------------------------------------------------------------------

test('kontonas fel och tillträdets nej har samma status som speltypens tabell', () => {
  const gemensamma = Object.entries(FELKODER).flatMap(([kod, status]) => {
    const kontots = new KontoFel(kod as KontoFel['kod']).status as number | undefined;
    return kontots === undefined ? [] : [[kod, kontots, status] as const];
  });
  assert.deepEqual(gemensamma.map(([kod]) => kod).sort(), [
    'ej_inloggad', 'fel_metod', 'fel_typ', 'felformad', 'for_stor', 'lagring', 'nekad', 'saknas',
  ]);
  for (const [kod, kontots, tabellens] of gemensamma) assert.equal(tabellens, kontots, kod);
  for (const skal of ['nekad', 'spelet_stangt', 'spelaren_stangd'] satisfies Stangningsskal[]) assert.equal(new TilltradeFel(skal).status, FELKODER[skal]);
});

// Kontonas skyddad läser sessionen före kommandot. Dess egna koder för ett databasfel, som 423 upptaget för en låst rad
// och 409 konflikt för en krock, står inte i kontraktet.
test('ett databasfel när sessionen läses är 503 med en kod ur kontraktet, och ett vanligt nej är oförändrat', async () => {
  const kodat = (code: string): Error => Object.assign(new Error('SELECT hemligt FROM identity.sessions'), { code });
  /** Statusen är kontraktets egen för koden. */
  const urKontraktet = async (svar: Response, status: number, kod: Felkod): Promise<void> => {
    assert.equal(FELKODER[kod], status, kod);
    await nekas(svar, status, kod);
  };
  // Låst rad, krock, dödläge, dubblett, fel form, saknad tabell, avstängd databas, bruten anslutning och ett svar som uteblev.
  const fel = [
    ...['55P03', '40001', '40P01', '23505', '22P02', '42P01', '57P01', 'ECONNRESET'].map(kodat), new Error('Query read timeout'),
  ];
  for (const ett of fel) {
    const namn = (ett as { code?: string }).code ?? ett.message;
    const { verk, anrop, rader } = rutten(undefined, PUBLIK, { ...sessionspool(), query: () => Promise.reject(ett) });
    await urKontraktet(await verk(begaran()), 503, 'bordet_otillgangligt');
    assert.deepEqual(anrop, [], `${namn}: kommandot når aldrig tjänsten`);
    assert.equal(rader.length, 1, `${namn}: felet är vårt eget och loggas`);
    const rad = JSON.parse(rader[0]!) as { kod: string; orsak: { kod: string } | null };
    assert.deepEqual([rad.kod, rad.orsak?.kod ?? null], ['bordet_otillgangligt', (ett as { code?: string }).code ?? null], namn);
    assert.equal(rader[0]!.includes('hemligt'), false, namn);
  }

  // Ett nej som inte är databasens går igenom som förut, och loggas inte.
  const utan = rutten();
  await urKontraktet(await utan.verk(begaran({ utan: ['cookie'] })), 401, 'ej_inloggad');
  await urKontraktet(await utan.verk(begaran({ huvuden: { cookie: `__Host-spelare=${'d'.repeat(64)}` } })), 401, 'ej_inloggad');
  await urKontraktet(await utan.verk(begaran({ utan: ['origin'] })), 403, 'nekad');
  assert.deepEqual([utan.anrop, utan.rader], [[], []]);
  const bordets = rutten(async () => { throw new TableError('BETTING_CLOSED', 'hemligt'); });
  await urKontraktet(await bordets.verk(begaran()), 409, 'BETTING_CLOSED');
  assert.deepEqual([bordets.anrop.length, bordets.rader], [1, []]);
});

// Varje väg ut ur rutten som inte är 200. Koderna som kontona och lagringen har för sig själva, som 409 inaktuell, 423 upptaget
// och 429 for_manga, står inte i kontraktet. Klienten litar bara på ett 4xx vars kod och status är kontraktets.
test('vad tjänsten och sessionsläsningen än kastar har svaret en kod och en status ur kontraktet', async () => {
  const kontots = ['felformad', 'ej_inloggad', 'nekad', 'saknas', 'fel_metod', 'inaktuell', 'upptaget', 'sista_admin', 'stangt', 'for_stor', 'fel_typ', 'ogiltigt', 'for_manga', 'lagring'] satisfies KontoFel['kod'][];
  const lagringens = ['konflikt', 'ogiltig_data', 'upptaget', 'saknar_tabell', 'saknar_schema', 'fel_roll', 'ogiltig_transaktion', 'laseskalering', 'otillganglig'] satisfies Lagringsfel['kod'][];
  const kastat: unknown[] = [
    ...kontots.map((kod) => new KontoFel(kod, { vanta: 30 })),
    ...lagringens.map((kod) => new Lagringsfel(kod)),
    ...['55P03', '40001', '40P01', '23505', '23503', '23514', '22P02', '42P01', '57P01', '08006'].map((code) => Object.assign(new Error('hemligt'), { code })),
    ...[409, 422, 423, 429, 500].map((status) => Object.assign(new Error('hemligt'), { kod: 'egen_kod', status })),
    new Error('hemligt'), 'en text', undefined,
  ];
  const provat = new Set<string>();
  const prova = async (led: string, fel: unknown, verk: (begaran: Request) => Promise<Response>, vantad?: string): Promise<void> => {
    const svar = await verk(begaran());
    const kropp = await svar.json() as Record<string, unknown>;
    const namn = `${led}: ${String((fel as { kod?: unknown } | undefined)?.kod ?? (fel as { code?: unknown } | undefined)?.code ?? fel)}`;
    assert.deepEqual(Object.keys(kropp), ['kod', 'begaran'], namn);
    assert.notEqual(svar.status, 200, namn);
    assert.equal(iKontraktet(kropp['kod']), svar.status, `${namn} gav ${String(kropp['kod'])} ${svar.status}`);
    assert.equal(svar.headers.has('retry-after'), false, namn);
    if (vantad) assert.equal(kropp['kod'], vantad, namn);
    provat.add(String(kropp['kod']));
  };
  for (const fel of kastat) {
    await prova('tjänsten', fel, rutten(async () => { throw fel; }).verk);
    // Ur sessionens fråga är allt 503: ett 4xx hade sagt att kommandot är nekat.
    await prova('sessionen', fel, rutten(undefined, PUBLIK, { ...sessionspool(), query: () => Promise.reject(fel) }).verk, 'bordet_otillgangligt');
  }
  // Kontots koder som också är kontraktets går fram som de är. Resten blev 503.
  assert.deepEqual([...provat].sort(), ['bordet_otillgangligt', 'ej_inloggad', 'fel_metod', 'fel_typ', 'felformad', 'for_stor', 'lagring', 'nekad', 'saknas']);
});

test('ett internt fel ger en loggrad som säger var, aldrig vem eller hur mycket', async () => {
  const hemligt = [spelaren().kontoId, 'c'.repeat(64), '125000', 'Provkontot'];
  function trasigtSteg(): never {
    throw Object.assign(new Error(`Spelaren ${hemligt.join(' ')}\n    at ${hemligt.join(' ')}`), { code: 'INVALID_STATE' });
  }
  const { verk, rader } = rutten(async () => trasigtSteg());
  const svar = await verk(begaran());
  const { begaran: nummer } = await svar.clone().json() as { begaran: string };
  await nekas(svar, 503, 'bordet_otillgangligt');
  assert.equal(rader.length, 1);
  const rad = JSON.parse(rader[0]!) as Record<string, unknown>;
  assert.deepEqual([rad['kod'], (rad['orsak'] as Record<string, unknown>)['kod'], rad['begaran']], ['bordet_otillgangligt', 'INVALID_STATE', nummer]);
  assert.match(String((rad['stack'] as string[])[0]), /trasigtSteg/);
  for (const ord of hemligt) assert.equal(rader[0]!.includes(ord), false, ord);
});
