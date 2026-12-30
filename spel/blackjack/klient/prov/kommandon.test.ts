import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { skapaKommandoklient, type Avsikt, type Kommandoutfall } from '../kommandon.ts';

const BORD = 'bord-a';
const NEJ = { BETTING_CLOSED: 409, INVALID_CHIP: 400, LIMITS: 409, ej_inloggad: 401, AUTHORITY_REJECTED: 403, spelet_stangt: 403, NOT_YOUR_BOX: 403, FOR_MANGA: 429, LAGRING: 503 };
const bet: Avsikt = { op: 'bet', windowId: 'fonster-1', seat: 2, field: 'main', chip: 500 };
const nummer = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Några varv i händelseslingan, så att allt som inte väntar på en timer hinner bli klart. */
const lugn = async () => { for (let i = 0; i < 3; i++) await new Promise((klar) => { setImmediate(klar); }); };

const ok = (op = 'bet', mer: object = {}) => ({ result: { op, version: 7 }, replay: false, snapshot: { roomId: BORD }, ...mer });
const json = (varde: unknown, status = 200) => Response.json(varde, { status });
/** Samma form som felsvar i grund/konton: koden och begärans id. */
const nej = (kod: unknown, status: number) => json({ kod, begaran: 'begaran-1' }, status);
const nekat = (kod: keyof typeof NEJ) => nej(kod, NEJ[kod]);
const tappat = (): never => { throw new TypeError('Nätet försvann.'); };
type Anrop = { adress: string; val: RequestInit; kropp: string };

/** Klienten med ett nät, en klocka och en nummerlapp som provet styr. svara får anropets nummer, från 1. */
function bygg(svara: (nr: number, anrop: Anrop) => Response | Promise<Response>, val: { langstaSvar?: number } = {}) {
  const anrop: Anrop[] = [];
  const timrar = new Map<number, { gor: () => void; vid: number }>();
  let nu = 0, nr = 0, nummerNr = 0;
  const klient = skapaKommandoklient({
    bordId: BORD, felkoder: NEJ, ...val,
    nyttId: () => nummer(++nummerNr),
    async hamta(adress, init) { const a = { adress, val: init, kropp: String(init.body) }; anrop.push(a); return svara(anrop.length, a); },
    tid: { satt(gor, ms) { timrar.set(++nr, { gor, vid: nu + ms }); return nr; }, rensa(id) { timrar.delete(id as number); } },
  });
  /** Låter tiden gå. Timrarna går i tidsordning. */
  async function ga(ms: number) {
    const till = nu + ms;
    await lugn();
    for (;;) {
      const nasta = [...timrar].filter(([, t]) => t.vid <= till).sort((a, b) => a[1].vid - b[1].vid)[0];
      if (!nasta) break;
      timrar.delete(nasta[0]); nu = nasta[1].vid; nasta[1].gor();
      await lugn();
    }
    nu = till;
  }
  return { klient, anrop, timrar, ga, antalNummer: () => nummerNr };
}

test('anropet går till bordets egen adress, och svarets läge och okända fält följer inte med', async () => {
  const h = bygg(() => json(ok('bet', { result: { op: 'bet', version: 7, reserved: 500 } })));
  assert.deepEqual(await h.klient.skicka(bet), { status: 'ok', commandId: nummer(1), replay: false, resultat: { op: 'bet', version: 7 } });
  const { adress, val } = h.anrop[0]!;
  assert.equal(adress, '/api/shared-room/bord-a/command');
  assert.deepEqual([val.method, val.credentials, val.mode, val.redirect, val.cache], ['POST', 'same-origin', 'same-origin', 'error', 'no-store']);
  assert.deepEqual(val.headers, { 'Content-Type': 'application/json' });
  assert.equal(h.klient.lage, 'ledig');
  assert.equal(h.timrar.size, 0, 'tidsgränsen är borttagen');
});

test('alla 15 kommandon har rätt fält, sitt nummer och aldrig ett extra fält', async () => {
  const w = 'fonster-1', roundId = 'runda-1';
  const alla: Avsikt[] = [
    { op: 'join', memberGen: 0, seats: [2], seatGens: { 2: 0 } }, { op: 'leave', memberGen: 1 }, bet, { op: 'allSeats', windowId: w, chip: 100 },
    { op: 'undo', windowId: w }, { op: 'clear', windowId: w }, { op: 'doubleBets', windowId: w }, { op: 'repeat', windowId: w }, { op: 'ready', windowId: w },
    { op: 'act', roundId, turnSeq: 3, box: 2, handIndex: 0, action: 'stand' }, { op: 'insurance', roundId, phase: 'insurance', take: false },
    { op: 'next', roundId }, { op: 'pause' }, { op: 'refill' }, { op: 'wait' },
  ];
  assert.equal(new Set(alla.map(({ op }) => op)).size, 15);
  const h = bygg((nr) => {
    const { op } = alla[nr - 1]!;
    return json(op === 'pause' ? ok(op, { result: { op, pausedUntil: 1000 }, snapshot: null }) : ok(op));
  });
  for (const [i, avsikt] of alla.entries()) {
    const medExtra: Avsikt = Object.assign({}, avsikt, { roomId: 'annat', commandId: 'eget', extra: 1 });
    const utfall = await h.klient.skicka(medExtra);
    assert.deepEqual(utfall, { status: 'ok', commandId: nummer(i + 1), replay: false, resultat: avsikt.op === 'pause' ? { op: 'pause', pausedUntil: 1000 } : { op: avsikt.op, version: 7 } });
    assert.deepEqual(JSON.parse(h.anrop[i]!.kropp), { ...avsikt, commandId: nummer(i + 1) });
  }
});

test('ett ogiltigt belopp, ett fält som saknas eller ett okänt kommando skickas aldrig', async () => {
  const h = bygg(() => json(ok()));
  for (const chip of [0, -5, 0.5, NaN, Infinity, 2 ** 53, '5', null]) await assert.rejects(h.klient.skicka({ ...bet, chip } as Avsikt), TypeError, String(chip));
  for (const avsikt of [{ op: 'leave' }, { op: 'toString' }, { op: 'okand' }]) await assert.rejects(h.klient.skicka(avsikt as Avsikt), TypeError);
  assert.deepEqual([h.anrop.length, h.antalNummer(), h.klient.lage], [0, 0, 'ledig']);
});

test('svaret försvinner: omförsöket har samma nummer och exakt samma byte', async () => {
  const h = bygg((nr) => (nr === 1 ? tappat() : json(ok('bet', { replay: true }))));
  const avsikt = { ...bet };
  const svar = h.klient.skicka(avsikt);
  avsikt.chip = 9900;
  await h.ga(499);
  assert.equal(h.anrop.length, 1, 'omförsöket väntar en halv sekund');
  await h.ga(1);
  assert.equal(h.anrop.length, 2);
  assert.equal(h.anrop[1]!.kropp, h.anrop[0]!.kropp);
  assert.deepEqual(JSON.parse(h.anrop[1]!.kropp), { ...bet, commandId: nummer(1) });
  assert.deepEqual(await svar, { status: 'ok', commandId: nummer(1), replay: true, resultat: { op: 'bet', version: 7 } });
  assert.equal(h.antalNummer(), 1);
});

test('två snabba tryck ger ett anrop och ett nummer, också under pausen före omförsöket', async () => {
  const h = bygg((nr) => (nr === 1 ? tappat() : json(ok())));
  const forsta = h.klient.skicka(bet);
  assert.deepEqual(await h.klient.skicka(bet), { status: 'upptagen' });
  await h.ga(100);
  assert.equal(h.klient.lage, 'skickar');
  assert.deepEqual(await h.klient.skicka(bet), { status: 'upptagen' });
  assert.deepEqual(await h.klient.forsokIgen(), { status: 'upptagen' });
  assert.deepEqual([h.anrop.length, h.antalNummer()], [1, 1]);
  await h.ga(400);
  assert.equal((await forsta).status, 'ok');
  assert.deepEqual([h.anrop.length, h.antalNummer()], [2, 1]);
  assert.deepEqual(await h.klient.forsokIgen(), { status: 'upptagen' }, 'inget osäkert tryck finns');
  assert.equal(h.anrop.length, 2);
});

test('två försök utan svar ger osäkert, och bara forsokIgen skickar samma byte igen', async () => {
  const h = bygg((nr) => (nr < 4 ? tappat() : json(ok())));
  const svar = h.klient.skicka(bet);
  await h.ga(500);
  assert.deepEqual(await svar, { status: 'osakert', commandId: nummer(1) });
  assert.equal(h.klient.lage, 'osaker');
  await h.ga(60_000);
  assert.equal(h.anrop.length, 2, 'bara ett omförsök görs av sig självt');
  assert.deepEqual(await h.klient.skicka(bet), { status: 'upptagen' });
  assert.equal((await h.klient.forsokIgen()).status, 'osakert');
  assert.equal((await h.klient.forsokIgen()).status, 'ok');
  assert.equal(new Set(h.anrop.map(({ kropp }) => kropp)).size, 1);
  assert.deepEqual([h.anrop.length, h.antalNummer(), h.klient.lage], [4, 1, 'ledig']);
});

test('ett sent svar från försök 1 ändrar inget, varken under försök 2 eller efter ett nytt tryck', async () => {
  const lost: ((svar: Response) => void)[] = [];
  const h = bygg(() => new Promise((klar) => { lost.push(klar); }));
  const forsta = h.klient.skicka(bet);
  await h.ga(10_500);
  assert.equal(h.anrop.length, 2, 'tidsgränsen och pausen har gått');
  assert.equal(h.anrop[0]!.val.signal!.aborted, true);
  lost[0]!(nekat('BETTING_CLOSED'));
  await lugn();
  assert.equal(h.klient.lage, 'skickar', 'försök 2 pågår fortfarande');
  lost[1]!(json(ok('bet', { replay: true })));
  assert.equal((await forsta).status, 'ok');

  const andra = h.klient.skicka(bet);
  await h.ga(10_500);
  const tredje = lost[2]!;
  lost[3]!(json(ok()));
  assert.equal((await andra).status, 'ok');
  const nytt = h.klient.skicka({ op: 'undo', windowId: 'fonster-1' });
  await lugn();
  tredje(json(ok('undo')));
  await lugn();
  assert.equal(h.klient.lage, 'skickar', 'det nya trycket väntar på sitt eget svar');
  lost[4]!(json(ok('undo')));
  assert.deepEqual(await nytt, { status: 'ok', commandId: nummer(3), replay: false, resultat: { op: 'undo', version: 7 } });
});

test('ett 401 eller 403 efter ett osäkert försök behåller numret, men i första försöket är det ett nej', async () => {
  for (const [kod, http] of [['ej_inloggad', 401], ['AUTHORITY_REJECTED', 403], ['spelet_stangt', 403]] as const) {
    const h = bygg((nr) => (nr === 1 ? tappat() : nr < 4 ? nekat(kod) : json(ok('bet', { replay: true }))));
    const svar = h.klient.skicka(bet);
    await h.ga(500);
    assert.deepEqual(await svar, { status: 'osakert', commandId: nummer(1), http, kod });
    assert.equal(h.klient.lage, 'osaker');
    assert.deepEqual(await h.klient.forsokIgen(), { status: 'osakert', commandId: nummer(1), http, kod });
    assert.equal((await h.klient.forsokIgen()).status, 'ok');
    assert.deepEqual([new Set(h.anrop.map(({ kropp }) => kropp)).size, h.antalNummer()], [1, 1]);

    const direkt = bygg(() => nekat(kod));
    assert.deepEqual(await direkt.klient.skicka(bet), { status: 'nekat', commandId: nummer(1), http, kod });
    assert.deepEqual([direkt.klient.lage, direkt.anrop.length], ['ledig', 1]);
  }
});

test('en ruta som en annan hann ta är ett säkert nej, också efter ett osäkert försök, och låser inga knappar', async () => {
  // Första insatsen kom aldrig fram. Bordet letar efter numret innan det svarar NOT_YOUR_BOX, så insatsen är inte lagd.
  const h = bygg((nr) => (nr === 1 ? tappat() : nr === 2 ? nekat('NOT_YOUR_BOX') : json(ok('act'))));
  const svar = h.klient.skicka(bet);
  await h.ga(500);
  assert.deepEqual(await svar, { status: 'nekat', commandId: nummer(1), http: 403, kod: 'NOT_YOUR_BOX' });
  assert.equal(h.klient.lage, 'ledig');
  assert.equal((await h.klient.skicka({ op: 'act', roundId: 'runda-1', turnSeq: 3, box: 1, handIndex: 0, action: 'stand' })).status, 'ok');
  assert.equal(h.antalNummer(), 2);
});

test('ett nej med serverns form { kod, begaran } känns igen vid första försöket och låser inga knappar', async () => {
  const h = bygg((nr) => (nr === 1 ? Response.json({ kod: 'LIMITS', begaran: 'begaran-1' }, { status: 409 }) : json(ok())));
  const svar = h.klient.skicka(bet);
  await h.ga(500);
  assert.deepEqual(await svar, { status: 'nekat', commandId: nummer(1), http: 409, kod: 'LIMITS' });
  assert.deepEqual([h.klient.lage, h.anrop.length], ['ledig', 1]);
  assert.equal((await h.klient.skicka(bet)).status, 'ok');
});

test('ett tydligt nej släpper numret, också efter ett osäkert försök', async () => {
  const h = bygg((nr) => (nr === 2 ? tappat() : nekat(nr === 1 ? 'INVALID_CHIP' : 'BETTING_CLOSED')));
  assert.deepEqual(await h.klient.skicka(bet), { status: 'nekat', commandId: nummer(1), http: 400, kod: 'INVALID_CHIP' });
  const svar = h.klient.skicka(bet);
  await h.ga(500);
  assert.deepEqual(await svar, { status: 'nekat', commandId: nummer(2), http: 409, kod: 'BETTING_CLOSED' });
  assert.equal(h.klient.lage, 'ledig');
});

test('en server som sparar kvitton drar insatsen en enda gång när svaret försvinner', async () => {
  let saldo = 10_000;
  const kvitton = new Map<string, string>();
  const h = bygg((nr, { kropp }) => {
    const { commandId, chip } = JSON.parse(kropp) as { commandId: string; chip: number };
    const replay = kvitton.has(commandId);
    if (replay) assert.equal(kvitton.get(commandId), kropp, 'samma nummer med ett annat innehåll');
    else { saldo -= chip; kvitton.set(commandId, kropp); }
    // De tre första svaren försvinner efter att servern har dragit insatsen.
    return nr <= 3 ? tappat() : json(ok('bet', { replay }));
  });
  const svar = h.klient.skicka(bet);
  await h.ga(500);
  assert.equal((await svar).status, 'osakert');
  assert.equal((await h.klient.forsokIgen()).status, 'osakert');
  const till = await h.klient.forsokIgen();
  assert.ok(till.status === 'ok' && till.replay);
  assert.deepEqual([h.anrop.length, saldo], [4, 9500]);
  await h.klient.skicka(bet);
  assert.equal(saldo, 9000, 'nästa tryck är en ny insats');
});

test('ett svar som inte går att lita på behåller numret', async () => {
  const fall: Record<string, () => Response> = {
    '503 med en känd kod': () => nekat('LAGRING'), '429 med en känd kod': () => nekat('FOR_MANGA'), '500 utan kropp': () => new Response(null, { status: 500 }),
    '201': () => json(ok(), 201), '204': () => new Response(null, { status: 204 }), 'tom kropp': () => new Response(null),
    HTML: () => new Response('<html>fel</html>', { headers: { 'content-type': 'text/html' } }), 'avkortad JSON': () => new Response('{"result":'),
    'trasig text': () => new Response(new Uint8Array([0xc3, 0x28])),
    'avbruten kropp': () => new Response(new ReadableStream({ pull(styr) { styr.error(new Error('bruten')); } })),
    'för stort': () => json(ok('bet', { fyllnad: 'x'.repeat(256 * 1024) })),
    'fel op': () => json(ok('undo')), 'fel bord': () => json(ok('bet', { snapshot: { roomId: 'annat' } })), 'inget läge': () => json(ok('bet', { snapshot: undefined })),
    'replay är text': () => json(ok('bet', { replay: 'ja' })), 'ingen version': () => json(ok('bet', { result: { op: 'bet' } })), 'null': () => json(null),
    'okänd kod': () => nej('OKAND', 409), 'ärvd kod': () => nej('toString', 409), 'kod med fel status': () => nej('BETTING_CLOSED', 400),
    'koden är en lista': () => nej(['BETTING_CLOSED'], 409), 'ingen kod': () => json({ begaran: 'begaran-1' }, 409),
    omdirigerat: () => Object.defineProperty(json(ok()), 'redirected', { value: true }),
  };
  for (const [namn, svar] of Object.entries(fall)) {
    const h = bygg((nr) => (nr < 3 ? svar() : json(ok())));
    const utfall = h.klient.skicka(bet);
    await h.ga(500);
    assert.deepEqual(await utfall, { status: 'osakert', commandId: nummer(1) }, namn);
    assert.equal((await h.klient.forsokIgen()).status, 'ok', namn);
    assert.deepEqual([h.anrop.length, h.antalNummer()], [3, 1], namn);
  }
});

test('ett svar strax under taket läses, och ett som är för stort släpps', async () => {
  const under = bygg(() => json(ok('bet', { fyllnad: 'x'.repeat(255 * 1024) })));
  assert.equal((await under.klient.skicka(bet)).status, 'ok');
  let slappt = 0;
  const over = bygg(() => new Response(new ReadableStream({ start(styr) { styr.enqueue(new Uint8Array(65)); }, cancel() { slappt++; } })), { langstaSvar: 64 });
  const svar = over.klient.skicka(bet);
  await over.ga(500);
  assert.equal((await svar).status, 'osakert');
  assert.equal(slappt, 2);
});

test('pausen kräver ett klockslag och får sakna läge', async () => {
  const h = bygg((nr) => json({ result: nr === 1 ? { op: 'pause', version: 1 } : { op: 'pause', pausedUntil: 1000 }, replay: false, snapshot: null }));
  const svar = h.klient.skicka({ op: 'pause' });
  await h.ga(500);
  assert.deepEqual(await svar, { status: 'ok', commandId: nummer(1), replay: false, resultat: { op: 'pause', pausedUntil: 1000 } });
  assert.equal(h.anrop.length, 2);
});

test('en kropp som hänger tar slut vid tidsgränsen', async () => {
  const h = bygg((nr) => (nr === 1 ? new Response(new ReadableStream({})) : json(ok())));
  const svar = h.klient.skicka(bet);
  await h.ga(9_999);
  assert.equal(h.anrop[0]!.val.signal!.aborted, false);
  await h.ga(501);
  assert.equal((await svar).status, 'ok');
  assert.equal(h.anrop.length, 2);
});

test('ett avbrott från sidan ger osäkert utan omförsök: före, under anropet och i pausen', async () => {
  for (const [nar, anrop] of [['före', 0], ['under', 1], ['i pausen', 1]] as const) {
    const styr = new AbortController();
    const h = bygg((nr) => (nr > anrop ? json(ok()) : nar === 'under' ? new Promise(() => {}) : tappat()));
    if (nar === 'före') styr.abort();
    const svar = h.klient.skicka(bet, { signal: styr.signal });
    await h.ga(100);
    styr.abort();
    assert.deepEqual(await svar, { status: 'osakert', commandId: nummer(1) }, nar);
    await h.ga(60_000);
    assert.deepEqual([h.anrop.length, h.klient.lage, h.timrar.size], [anrop, 'osaker', 0], nar);
    assert.equal(getEventListeners(styr.signal, 'abort').length, 0, nar);
    assert.equal((await h.klient.forsokIgen()).status, 'ok', nar);
    assert.equal(h.antalNummer(), 1);
  }
});

test('stoppa är slutgiltigt: ledig, under anropet, i pausen och osäker', async () => {
  for (const nar of ['ledig', 'under', 'i pausen', 'osäker'] as const) {
    const h = bygg(() => (nar === 'under' ? new Promise(() => {}) : tappat()));
    const svar: Promise<Kommandoutfall> | null = nar === 'ledig' ? null : h.klient.skicka(bet);
    await h.ga(nar === 'osäker' ? 500 : 100);
    if (nar === 'osäker') assert.equal((await svar)?.status, 'osakert');
    const anrop = h.anrop.length, antal = h.antalNummer();
    h.klient.stoppa(); h.klient.stoppa();
    if (nar === 'under' || nar === 'i pausen') assert.deepEqual(await svar, { status: 'stoppad' }, nar);
    assert.deepEqual(await h.klient.skicka(bet), { status: 'stoppad' });
    assert.deepEqual(await h.klient.forsokIgen(), { status: 'stoppad' });
    await h.ga(60_000);
    assert.deepEqual([h.klient.lage, h.anrop.length, h.antalNummer(), h.timrar.size], ['stoppad', anrop, antal, 0], nar);
  }
});

test('ett bord eller ett nummer i fel form stoppas innan något skickas', async () => {
  const delar = { felkoder: NEJ, hamta: async () => assert.fail('inget får skickas'), tid: { satt: () => 0, rensa() {} } };
  for (const bordId of ['', '../annat', 'a/b', 'a?b', 'a'.repeat(129)]) assert.throws(() => skapaKommandoklient({ ...delar, bordId, nyttId: () => nummer(1) }), TypeError, bordId);
  const klient = skapaKommandoklient({ ...delar, bordId: BORD, nyttId: () => 'inget uuid' });
  await assert.rejects(klient.skicka(bet), TypeError);
  assert.equal(klient.lage, 'ledig');
});
