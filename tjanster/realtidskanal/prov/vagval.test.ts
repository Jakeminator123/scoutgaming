// Vägen från vercel.json till spelservern, och vad som nekas på vägen.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { setImmediate as varv } from 'node:timers/promises';
import { lasIngress, provaIngress } from '@scout/grund-ingress';
import { WebSocket, WebSocketServer } from 'ws';
import { TAK } from '../brygga.ts';
import { skapaHandslag } from '../handslag.ts';
import {
  BORD, forsok, HANDSLAG, LatsadAnslutning, latsadSpelserver, MILJO, MOTOR, PUBLIK, startaKanal, stangningen, svar101, taEmot, VAG, WEBBLASARE, webblasare,
} from './hjalp.ts';

const ROT = join(import.meta.dirname, '..', '..', '..');
const TID = { timeout: 15_000 };
const vercel = JSON.parse(readFileSync(join(ROT, 'vercel.json'), 'utf8')) as {
  rewrites: { source: string; destination: { service: string } }[];
  services: Record<string, { root: string; framework: string; entrypoint?: string; functions?: Record<string, { maxDuration: number }> }>;
};

/** En kanal vars spelserver aldrig ska få något anrop. */
async function stangdKanal(t: TestContext, val: Parameters<typeof startaKanal>[1] = {}) {
  let anrop = 0;
  const { WebSocket: Lokal } = await latsadSpelserver(t, (_fraga, uttag) => void uttag.destroy());
  class Raknad extends Lokal {
    constructor(...val: ConstructorParameters<typeof WebSocket>) {
      super(...val);
      anrop++;
    }
  }
  return { ...(await startaKanal(t, { WebSocket: Raknad, ...val })), anrop: () => anrop };
}

/** Handslaget med låtsade anslutningar åt båda håll. */
function latsatHandslag(t: TestContext) {
  const uppstroms: (LatsadAnslutning & { argument: unknown[] })[] = [];
  const servrar: unknown[] = [];
  const webblasare: LatsadAnslutning[] = [];
  class Klient extends LatsadAnslutning {
    readonly argument: unknown[];
    constructor(...argument: unknown[]) {
      super();
      this.readyState = WebSocket.CONNECTING;
      this.argument = argument;
      uppstroms.push(this);
    }
  }
  class Server extends EventEmitter {
    constructor(val: unknown) {
      super();
      servrar.push(val);
    }
    handleUpgrade(_fraga: unknown, _uttag: unknown, _borjan: unknown, klar: (ws: LatsadAnslutning) => void) {
      webblasare.push(new LatsadAnslutning());
      klar(webblasare.at(-1) as LatsadAnslutning);
    }
  }
  const handslag = skapaHandslag({
    ingress: lasIngress(MILJO),
    WebSocket: Klient as unknown as typeof WebSocket,
    WebSocketServer: Server as unknown as typeof WebSocketServer,
  });
  t.after(() => handslag.stang());
  return { handslag, uppstroms, servrar, webblasare };
}
const anrop = (huvuden: Record<string, string> = {}): IncomingMessage => {
  const alla = { ...HANDSLAG, ...huvuden };
  return { method: 'GET', url: VAG, headers: alla, rawHeaders: Object.entries(alla).flat() } as unknown as IncomingMessage;
};
/** Ett uttag som minns det som skrevs. */
function uttaget() {
  const skrivet: string[] = [];
  const uttag = new Duplex({ read() {}, write: (bit, _kod, klar) => void (skrivet.push(String(bit)), klar()) });
  return { uttag, skrivet };
}

test('vercel.json skickar bordets väg till kanalens ingång före allt annat', () => {
  const bordet = vercel.rewrites.findIndex(({ source }) => source === '/shared-room/:path*');
  const forstaAndra = vercel.rewrites.findIndex(({ destination }) => destination.service !== 'realtidskanal');
  assert.ok(bordet >= 0 && bordet < forstaAndra);
  assert.deepEqual(vercel.rewrites[bordet]?.destination, { service: 'realtidskanal' });
  const { framework, root, entrypoint = '' } = vercel.services.realtidskanal!;
  // Vercel fångar listen() bara i en ingång av slaget node.
  assert.deepEqual([framework, root, entrypoint], ['node', 'tjanster/realtidskanal', 'start.ts']);
  assert.ok(existsSync(join(ROT, root, entrypoint)));
});

test('vägen och kakan når spelservern oförändrade, och webbläsaren får 101 först efter spelserverns', TID, async (t) => {
  const natt = Promise.withResolvers<() => void>();
  const spel = await latsadSpelserver(t, (fraga, uttag) => natt.resolve(() => void uttag.write(svar101(fraga))));
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  const ws = webblasare(t, port);
  let oppen = false;
  const oppnad = once(ws, 'open').then(() => (oppen = true));
  const svara = await natt.promise;
  assert.equal(spel.fragor[0]?.url, VAG);
  assert.equal(spel.fragor[0]?.headers.cookie, WEBBLASARE.cookie);
  assert.equal(spel.fragor[0]?.headers.origin, PUBLIK);
  // Ett helt annat anrop hinner fram och tillbaka utan att webbläsaren har fått sitt 101.
  assert.equal((await fetch(`http://127.0.0.1:${port}/shared-room/halsa`)).status, 200);
  assert.equal(oppen, false);
  svara();
  await oppnad;
  assert.equal(spel.fragor.length, 1);
});

test('okända vägar, frågor, kodade tecken och trasiga bords-id får 404 utan att spelservern kontaktas', TID, async (t) => {
  const { port, anrop: antal } = await stangdKanal(t);
  for (const vag of [
    '/', '/shared-room', '/shared-room/', `${VAG}/`, `${VAG}?`, `${VAG}?chat-reactions=1`, `${VAG}?aktor=annan`, `${VAG}#bord`, `${VAG}/x`, `/${VAG}`,
    `/shared-room/${BORD.toUpperCase()}`, `/shared-room/%33${BORD.slice(1)}`, `/%73hared-room/${BORD}`, `/shared-room/../shared-room/${BORD}`,
    '/shared-room/halsa', '/shared-room/bord-a', `/shared-room/${BORD}0`, `/api${VAG}`, `/api${VAG}/command`, `${PUBLIK}${VAG}`,
    '/speech-stream', '/lipsync-worker', '/moving-speech-stream',
  ]) {
    assert.equal((await forsok(port, { vag })).status, 404, vag);
  }
  assert.equal(antal(), 0);
});

test('bara den publika värden och ursprunget med en kaka släpps in, utan andra bevis', TID, async (t) => {
  const { port, anrop: antal } = await stangdKanal(t);
  const fall: [Record<string, string | undefined>, number][] = [
    [{ host: 'annan.example.test' }, 403],
    [{ host: 'motor.example.test' }, 403],
    [{ host: undefined }, 403],
    [{ origin: 'https://annan.example.test' }, 403],
    [{ origin: `${PUBLIK}/` }, 403],
    [{ origin: undefined }, 403],
    [{ authorization: 'Bearer prov' }, 403],
    [{ 'x-worker-id': 'prov' }, 403],
    [{ 'sec-websocket-protocol': 'prov-v1' }, 403],
    [{ cookie: undefined }, 401],
    [{ cookie: '' }, 401],
    // Ett annat slags uppgradering är ingen WebSocket.
    [{ upgrade: 'h2c' }, 426],
  ];
  for (const [andrat, status] of fall) {
    assert.equal((await forsok(port, { huvuden: { ...HANDSLAG, ...andrat } })).status, status, JSON.stringify(andrat));
  }
  assert.equal((await forsok(port, { metod: 'POST' })).status, 400);
  assert.equal(antal(), 0);

  // Node tar emot 16 kB huvuden i allt, så kakans egen gräns prövas utan nät.
  const { handslag, uppstroms } = latsatHandslag(t);
  const lang = uttaget();
  handslag.ta(anrop({ cookie: 'x'.repeat(16_385) }), lang.uttag, Buffer.alloc(0));
  assert.match(lang.skrivet.join(''), /^HTTP\/1\.1 401 /);
  assert.equal(uppstroms.length, 0);
  handslag.ta(anrop({ cookie: 'x'.repeat(16_384) }), uttaget().uttag, Buffer.alloc(0));
  assert.equal(uppstroms.length, 1);
});

test('ett nej från spelservern, och en webbläsare som går under handslaget, ger aldrig 101', TID, async (t) => {
  const pagar = Promise.withResolvers<void>();
  const spel = await latsadSpelserver(t, (_fraga, uttag) => {
    if (spel.fragor.length === 1) uttag.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    else pagar.resolve();
  });
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  const { status, svar } = await forsok(port);
  assert.equal(status, 403);
  assert.match(svar, /\r\nCache-Control: private, no-store\r\nCDN-Cache-Control: no-store\r\n/);

  const ws = webblasare(t, port);
  let oppen = false;
  ws.once('open', () => (oppen = true));
  ws.on('error', () => {});
  await pagar.promise;
  const slapptes = stangningen(spel.uppstroms[1]!);
  ws.terminate();
  await slapptes;
  assert.equal(oppen, false);
});

test('ramar går fram, och en stängning från någon av sidorna, en för stor ram och kanalens stopp släpper båda', TID, async (t) => {
  const spelets: WebSocket[] = [];
  const spel = await latsadSpelserver(t, taEmot((ws) => spelets.push(ws)));
  const { kanal, port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  const oppna = async () => {
    const ws = webblasare(t, port);
    ws.on('error', () => {});
    await once(ws, 'open');
    const spelet = spelets.at(-1)!;
    spelet.on('error', () => {});
    return { ws, spelet, koder: Promise.all([ws, spelet].map(stangningen)) };
  };
  const skicka = (ws: WebSocket, text: string) => ws.send(Buffer.from(text), { binary: false }, () => {});

  const nekad = await oppna();
  const fran = once(nekad.ws, 'message');
  skicka(nekad.spelet, '{"slag":"lage"}');
  assert.equal(String((await fran)[0]), '{"slag":"lage"}');
  const till = once(nekad.spelet, 'message');
  skicka(nekad.ws, '{"t":"sync"}');
  assert.equal(String((await till)[0]), '{"t":"sync"}');
  nekad.spelet.close(1008, 'utloggad');
  assert.deepEqual(await nekad.koder, [[1008, 'utloggad'], [1008, 'utloggad']]);

  // Webbläsarens egen stängning når spelservern med sin kod. Försvinner den utan stängningsram blir det 1011.
  const lamnad = await oppna();
  lamnad.ws.close(4001, 'spelaren_gick');
  assert.deepEqual(await lamnad.koder, [[4001, 'spelaren_gick'], [4001, 'spelaren_gick']]);
  const borta = await oppna();
  borta.ws.terminate();
  assert.deepEqual(await borta.koder, [[1006, ''], [1011, 'Transport closed']]);

  // En för stor ram: den som skickade den får 1009 och den andra sidan 1011.
  const stort = await oppna();
  skicka(stort.spelet, 'x'.repeat(TAK.maxBuffrat + 1));
  assert.deepEqual(await stort.koder, [[1011, 'Transport closed'], [1009, '']]);
  const mycket = await oppna();
  skicka(mycket.ws, 'x'.repeat(1_025));
  assert.deepEqual(await mycket.koder, [[1009, ''], [1011, 'Transport closed']]);

  const oppen = await oppna();
  const stangd = once(kanal, 'close');
  kanal.close();
  assert.deepEqual(await oppen.koder, [[1011, 'Transport closed'], [1011, 'Transport closed']]);
  await stangd;
});

test('en anslutning lever i 590 sekunder, inom tjänstens egen gräns, och båda sidor pingas var 25:e sekund', async (t) => {
  assert.ok(TAK.livstidMs <= vercel.services.realtidskanal!.functions!['start.ts']!.maxDuration * 1_000 - 10_000);
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { handslag, uppstroms, servrar, webblasare: oppnade } = latsatHandslag(t);
  handslag.ta(anrop(), uttaget().uttag, Buffer.alloc(0));
  const [spelservern] = uppstroms;
  assert.ok(spelservern);
  const [adress, underprotokoll, { headers, ...val }] = spelservern.argument as [string, string[], { headers: object }];
  assert.deepEqual([adress, underprotokoll], [`${MOTOR.replace('https', 'wss')}${VAG}`, []]);
  assert.equal(Object.keys(headers).length, 6);
  assert.deepEqual(val, { followRedirects: false, perMessageDeflate: false, handshakeTimeout: 10_000, maxPayload: 262_144 });
  const [{ handleProtocols, ...server }] = servrar as [{ handleProtocols(namn: Set<string>): unknown }];
  assert.deepEqual(server, { noServer: true, perMessageDeflate: false, maxPayload: 1_024, allowSynchronousEvents: false, autoPong: false });
  assert.equal(handleProtocols(new Set(['prov-v1'])), false);

  spelservern.readyState = WebSocket.OPEN;
  spelservern.emit('open');
  await varv();
  const [webblasaren] = oppnade;
  assert.ok(webblasaren);
  const pingar = () => [webblasaren.pingar, spelservern.pingar];
  const koder = () => [webblasaren.koder, spelservern.koder];
  t.mock.timers.tick(24_999);
  assert.deepEqual(pingar(), [0, 0]);
  t.mock.timers.tick(1);
  assert.deepEqual(pingar(), [1, 1]);
  t.mock.timers.tick(590_000 - 25_000 - 1);
  assert.deepEqual([pingar(), koder()], [[23, 23], [[], []]]);
  t.mock.timers.tick(1);
  assert.deepEqual(koder(), [[1001], [1001]]);
  t.mock.timers.tick(60_000);
  assert.deepEqual(pingar(), [23, 23], 'ingen ping efter slutet');
});

test('ett skyddat huvud två gånger, och mer än en ram före 101, nekas med 403. En kanal som stänger svarar 503', TID, async (t) => {
  const { kanal, port, anrop: antal } = await stangdKanal(t);
  for (const [namn, varde] of Object.entries({ ...HANDSLAG, authorization: 'a', 'x-worker-id': 'a', 'sec-websocket-protocol': 'a' })) {
    const huvuden = { ...HANDSLAG, [namn]: varde };
    assert.equal((await forsok(port, { huvuden, extra: [`${namn.toUpperCase()}: ${varde}`] })).status, 403, namn);
  }
  assert.equal((await forsok(port, { borjan: Buffer.alloc(1_039) })).status, 403);
  assert.equal(antal(), 0);
  // Ett oskyddat huvud får stå två gånger, och en ram får följa med. Då är det spelservern som svarar.
  assert.equal((await forsok(port, { extra: ['accept-language: sv', 'accept-language: en'], borjan: Buffer.alloc(1_038) })).status, 502);
  assert.equal(antal(), 1);

  kanal.close();
  const { uttag, skrivet } = uttaget();
  kanal.emit('upgrade', anrop(), uttag, Buffer.alloc(0));
  assert.match(skrivet.join(''), /^HTTP\/1\.1 503 /);
  assert.equal(antal(), 1);
});

test('spelserverns ingress godtar det kanalen skickar, och det är bara sex huvuden utöver handslagets egna', TID, async (t) => {
  const spel = await latsadSpelserver(t, taEmot(() => {}));
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  await once(webblasare(t, port), 'open');
  const [fraga] = spel.fragor;
  assert.ok(fraga);
  const provning = provaIngress(fraga, lasIngress(MILJO)!);
  assert.ok(provning.ok && provning.slag === 'anslutning');
  assert.equal(provning.huvuden.host, 'spel.example.test');
  assert.equal(provning.huvuden.cookie, WEBBLASARE.cookie);
  assert.deepEqual(
    Object.keys(fraga.headers).filter((namn) => !['host', 'connection', 'upgrade', 'sec-websocket-key', 'sec-websocket-version'].includes(namn)).sort(),
    ['cookie', 'origin', 'x-forwarded-host', 'x-forwarded-proto', 'x-scout-hemlighet', 'x-scout-publik-adress'],
  );
});

test('utan inställning, eller med en trasig, svarar bordets väg 503 och hälsofrågan 200, och loggen säger varför', TID, async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const fall: [Record<string, string>, string][] = [
    [{}, 'ingen inställning'],
    [{ ...MILJO, SPELSERVER_ADRESS: '' }, 'ingress_saknas, SPELSERVER_ADRESS'],
    [{ ...MILJO, INGRESS_HEMLIGHET: 'kort' }, 'ingress_ogiltig, INGRESS_HEMLIGHET'],
  ];
  for (const [miljo, rad] of fall) {
    logg.mock.resetCalls();
    const { port, anrop: antal } = await stangdKanal(t, { miljo });
    const rader = logg.mock.calls.map(({ arguments: [text] }) => String(text));
    assert.deepEqual(rader, [`Bordets väg är stängd: ${rad}.`]);
    const status = async (vag: string) => (await fetch(`http://127.0.0.1:${port}${vag}`)).status;
    assert.deepEqual([await status(VAG), await status('/shared-room/halsa'), await status('/shared-room/x')], [503, 200, 404]);
    assert.equal((await forsok(port)).status, 503);
    assert.equal((await forsok(port, { vag: '/shared-room/x' })).status, 404);
    assert.equal(antal(), 0);
  }
});

test('vanliga anrop: hälsofrågan, 426 på bordets väg och 404 för allt annat, aldrig ur en cache', TID, async (t) => {
  const { kanal, port, anrop: antal } = await stangdKanal(t);
  const fall: [string, string, number, object | null][] = [
    ['GET', '/shared-room/halsa', 200, { lever: true, commit: 'abc123' }],
    ['GET', '/shared-room/halsa?x=1', 200, { lever: true, commit: 'abc123' }],
    ['HEAD', '/shared-room/halsa', 200, null],
    ['POST', '/shared-room/halsa', 404, { fel: 'Adressen finns inte.' }],
    ['GET', VAG, 426, { fel: 'Adressen tar bara emot en WebSocket.' }],
    ['POST', VAG, 426, { fel: 'Adressen tar bara emot en WebSocket.' }],
    ['GET', `${VAG}?x=1`, 404, { fel: 'Adressen finns inte.' }],
    ['GET', `/api${VAG}/command`, 404, { fel: 'Adressen finns inte.' }],
  ];
  for (const [method, vag, status, innehall] of fall) {
    const svar = await fetch(`http://127.0.0.1:${port}${vag}`, { method });
    const text = await svar.text();
    assert.deepEqual([svar.status, text ? JSON.parse(text) : null], [status, innehall], `${method} ${vag}`);
    assert.deepEqual([svar.headers.get('cache-control'), svar.headers.get('cdn-cache-control')], ['private, no-store', 'no-store']);
  }
  // Ett anrop som redan är inne när kanalen stänger.
  const svarat = Promise.withResolvers<number>();
  kanal.close();
  const svar = { writeHead: (status: number) => svarat.resolve(status), end() {} };
  kanal.emit('request', { method: 'GET', url: VAG }, svar);
  assert.equal(await svarat.promise, 503);
  assert.equal(antal(), 0);
});
