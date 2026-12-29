// Handslaget över riktiga anslutningar: vad spelservern får, vad webbläsaren får och vad som händer när någon av dem bryter.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { Duplex } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { lasIngress } from '@scout/grund-ingress';
import { WebSocket } from 'ws';
import { TAK } from '../brygga.ts';
import { skapaHandslag } from '../handslag.ts';
import {
  ANSLUTNING, forsok, HANDSLAG, handslagstext, latsadSpelserver, lyssna, MILJO, startaKanal, stangningen, svar101, taEmot, VAG, WEBBLASARE, webblasare,
} from './hjalp.ts';

const TID = { timeout: 15_000 };
const NEKAT = (status: number | string) => `HTTP/1.1 ${status} Nekat\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`;

/** En stängningsram från spelservern. Skälet får vara ogiltigt. */
function stangningsram(kod: number, skal: string | Buffer): Buffer {
  const text = Buffer.from(skal);
  const innehall = Buffer.alloc(2 + text.length);
  innehall.writeUInt16BE(kod);
  text.copy(innehall, 2);
  return Buffer.concat([Buffer.from([0x88, innehall.length]), innehall]);
}

/** En webbläsare genom kanalen, och allt den fick se. */
function folj(t: TestContext, port: number) {
  const ws = webblasare(t, port);
  const sett = { oppnad: 0, fel: [] as string[], stangd: [] as [number, string][] };
  ws.on('error', ({ message }) => sett.fel.push(message));
  ws.on('close', (kod, skal) => sett.stangd.push([kod, String(skal)]));
  ws.once('open', () => sett.oppnad++);
  return { ws, sett, slut: stangningen(ws) };
}

/** Spelservern stänger med ramen, i samma skrivning som sitt 101 eller när webbläsaren har öppnat. */
async function medStangning(t: TestContext, ram: Buffer, sammaSkrivning = true) {
  const uttagen: Duplex[] = [];
  const spel = await latsadSpelserver(t, (fraga, uttag) => {
    uttagen.push(uttag);
    uttag.on('end', () => uttag.end()).resume();
    uttag.write(sammaSkrivning ? Buffer.concat([svar101(fraga), ram]) : svar101(fraga));
  });
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  const { ws, sett, slut } = folj(t, port);
  if (!sammaSkrivning) ws.once('open', () => uttagen[0]?.write(ram));
  await slut;
  const [uppstroms] = spel.uppstroms;
  if (uppstroms?.readyState !== WebSocket.CLOSED) await stangningen(uppstroms!);
  assert.equal(spel.fragor.length, 1, 'kanalen försöker aldrig igen');
  return sett;
}

test('det webbläsaren hittar på själv når aldrig spelservern', TID, async (t) => {
  const spel = await latsadSpelserver(t, taEmot(() => {}));
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  const falska = {
    'x-scout-hemlighet': 'falsk', 'x-scout-publik-adress': 'https://falsk.example.test', 'x-scout-anslutning': ANSLUTNING,
    'x-forwarded-host': 'falsk.example.test', 'x-forwarded-proto': 'http', 'x-forwarded-for': '192.0.2.1', forwarded: 'for=192.0.2.1',
    'x-real-ip': '192.0.2.1', 'accept-language': 'sv', 'sec-websocket-extensions': 'permessage-deflate',
  };
  const ws = webblasare(t, port, { ...WEBBLASARE, ...falska });
  await once(ws, 'open');
  const { host, connection, upgrade, 'sec-websocket-key': nyckel, 'sec-websocket-version': version, ...resten } = spel.fragor[0]!.headers;
  assert.deepEqual([host, connection, upgrade, version], ['motor.example.test', 'Upgrade', 'websocket', '13']);
  assert.ok(nyckel);
  assert.deepEqual(resten, {
    cookie: WEBBLASARE.cookie,
    origin: MILJO.PUBLIK_ADRESS,
    'x-scout-hemlighet': MILJO.INGRESS_HEMLIGHET,
    'x-scout-publik-adress': MILJO.PUBLIK_ADRESS,
    'x-forwarded-host': 'spel.example.test',
    'x-forwarded-proto': 'https',
  });
});

test('utan inställning, med en trasig och efter ett nej görs inget nytt försök', TID, async (t) => {
  t.mock.method(console, 'error', () => {});
  const spel = await latsadSpelserver(t, (_fraga, uttag) => void uttag.end(NEKAT(401)));
  for (const [miljo, status, antal] of [[{}, 503, 0], [{ ...MILJO, INGRESS_HEMLIGHET: '' }, 503, 0], [MILJO, 401, 1]] as const) {
    const { port } = await startaKanal(t, { WebSocket: spel.WebSocket, miljo });
    const { sett, slut } = folj(t, port);
    await slut;
    assert.deepEqual(sett, { oppnad: 0, fel: [`Unexpected server response: ${status}`], stangd: [[1006, '']] });
    assert.equal(spel.fragor.length, antal);
  }
});

test('fel väg och fel uppgifter når aldrig spelservern', TID, async (t) => {
  let skapade = 0;
  class Forbjuden extends WebSocket {
    constructor(...val: ConstructorParameters<typeof WebSocket>) {
      skapade++;
      super(...val);
    }
  }
  const { port } = await startaKanal(t, { WebSocket: Forbjuden });
  const nekad = async (vag: string, huvuden: Record<string, string>) => {
    const ws = webblasare(t, port, huvuden, vag);
    const [{ message }] = (await once(ws, 'error')) as [Error];
    return Number(/response: (\d+)$/.exec(message)?.[1]);
  };
  for (const vag of ['/speech-stream', '/api/shared-room', `${VAG}/`, `${VAG}?biljett=prov`, VAG.replace('shared', '%73hared')]) {
    assert.equal(await nekad(vag, WEBBLASARE), 404, vag);
  }
  assert.equal(await nekad(VAG, { ...WEBBLASARE, origin: 'https://annan.example.test' }), 403);
  assert.equal(await nekad(VAG, { host: 'spel.example.test', authorization: 'Bearer prov', 'x-worker-id': 'prov' }), 403);
  assert.equal(await nekad(VAG, { host: 'spel.example.test', origin: MILJO.PUBLIK_ADRESS }), 401);
  assert.equal(skapade, 0);
});

test('en webbläsare som går under handslaget får inget 101, och spelserverns anslutning släpps', TID, async (t) => {
  for (const satt of ['stänger', 'återställer']) {
    const framme = Promise.withResolvers<Duplex>();
    const spel = await latsadSpelserver(t, (_fraga, uttag) => framme.resolve(uttag));
    const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
    const uttag = net.connect(port, '127.0.0.1');
    let svar = '';
    uttag.on('data', (bit) => (svar += String(bit)));
    uttag.write(handslagstext());
    const spelets = await framme.promise;
    const slapptes = once(spelets.once('end', () => spelets.destroy()).resume(), 'close');
    // Spelservern har inte svarat, så bara webbläsarens avbrott kan släppa anslutningen före de 10 sekunderna.
    if (satt === 'stänger') uttag.end();
    else uttag.resetAndDestroy();
    const start = performance.now();
    await slapptes;
    assert.ok(performance.now() - start < 5_000, satt);
    assert.doesNotMatch(svar, / 101 /);
    assert.equal((await fetch(`http://127.0.0.1:${port}/shared-room/halsa`)).status, 200, 'kanalen lever');
  }
});

test('en stängning i samma skrivning som 101 ger samma kod och skäl som en stängning efteråt', TID, async (t) => {
  for (const sammaSkrivning of [true, false]) {
    for (const [kod, skal] of [[1008, 'fel_bolag'], [1008, 'bordet_saknas'], [1012, 'omstart'], [4001, `${'å'.repeat(59)}😀!`], [1000, '']] as const) {
      await t.test(`${sammaSkrivning ? 'samma skrivning' : 'efteråt'}: ${kod} ${skal.slice(0, 20)}`, async (del) => {
        const sett = await medStangning(del, stangningsram(kod, skal), sammaSkrivning);
        assert.deepEqual(sett, { oppnad: 1, fel: [], stangd: [[kod, skal]] });
      });
    }
  }
});

test('en ram från webbläsaren medan spelservern stänger byter varken kod eller skäl', TID, async (t) => {
  for (const [kod, skal] of [[1008, 'fel_bolag'], [1012, 'omstart']] as const) {
    let slapp = () => {};
    const spel = await latsadSpelserver(t, (fraga, uttag) => {
      // Spelservern väntar med att släppa anslutningen, så att den står i läget att stänga.
      slapp = () => void uttag.end();
      uttag.resume();
      uttag.write(Buffer.concat([svar101(fraga), stangningsram(kod, skal)]));
    });
    const { port } = await startaKanal(t, { WebSocket: spel.WebSocket, brygga: { closeTimeoutMs: 5_000 } });
    const { ws, sett, slut } = folj(t, port);
    await once(ws, 'open');
    assert.equal(spel.uppstroms[0]?.readyState, WebSocket.CLOSING);
    ws.send(Buffer.from('{"t":"sync"}'), { binary: false }, () => {});
    // Svaret på en ping säger att kanalen har läst ramen före den.
    const last = once(ws, 'pong');
    ws.ping();
    await last;
    assert.deepEqual(sett.stangd, []);
    slapp();
    await slut;
    assert.deepEqual(sett, { oppnad: 1, fel: [], stangd: [[kod, skal]] });
  }
});

test('ett nej före 101 förblir ett HTTP-svar, och en ogiltig stängning från spelservern går aldrig vidare', TID, async (t) => {
  let svara = (_fraga: http.IncomingMessage): string | Buffer => '';
  const spel = await latsadSpelserver(t, (fraga, uttag) => void uttag.end(svara(fraga)));
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  for (const [fran, till] of [
    ...[400, 401, 403, 409, 429, 503, 504].map((status) => [status, status]),
    ...[200, 404, 405, 421, 426, 500, 502].map((status) => [status, 502]),
  ]) {
    svara = () => NEKAT(fran!);
    assert.equal((await forsok(port)).status, till, `spelservern svarade ${fran}`);
  }
  svara = () => NEKAT(302).replace('\r\n\r\n', `\r\nLocation: wss://annan.example.test${VAG}\r\n\r\n`);
  assert.equal((await forsok(port)).status, 502, 'följer aldrig en omdirigering');
  svara = (fraga) => svar101(fraga, [], 'fel');
  assert.equal((await forsok(port)).status, 502, 'spelserverns 101 måste vara äkta');
  svara = (fraga) => svar101(fraga, ['Sec-WebSocket-Protocol: prov-v1']);
  assert.equal((await forsok(port)).status, 502, 'spelservern får inte välja underprotokoll');
  assert.equal(spel.fragor.length, 17, 'ett försök var');

  for (const ram of [stangningsram(1004, 'ogiltig kod'), stangningsram(1008, Buffer.from([0xc3, 0x28]))]) {
    await t.test('ogiltig stängningsram', async (del) => {
      assert.deepEqual(await medStangning(del, ram), { oppnad: 1, fel: [], stangd: [[1011, 'Transport closed']] });
    });
  }
});

test('tusen stängningar i rad behåller den första och släpper allt', TID, async (t) => {
  const ramar = Buffer.concat([stangningsram(1008, 'fel_bolag'), ...Array.from({ length: 1_000 }, () => stangningsram(1012, 'senare'))]);
  assert.deepEqual(await medStangning(t, ramar), { oppnad: 1, fel: [], stangd: [[1008, 'fel_bolag']] });
});

test('många små ramar från en webbläsare delar processen med de andra, och tomma pingar över taket stänger med 1008', TID, async (t) => {
  const spelets = Promise.withResolvers<WebSocket>();
  const spel = await latsadSpelserver(t, taEmot(spelets.resolve));
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  const uttag = net.connect(port, '127.0.0.1');
  t.after(() => uttag.destroy());
  uttag.write(handslagstext());
  assert.match(String((await once(uttag, 'data'))[0]), / 101 /);
  const spelet = await spelets.promise;

  // Kanalen lämnar över högst en ram per varv. Annars väntar alla andra tills hela läsningen är tolkad.
  let varvet = 0;
  let klocka = setImmediate(function nasta() {
    varvet++;
    klocka = setImmediate(nasta);
  });
  t.after(() => clearImmediate(klocka));
  const uppstroms = spel.uppstroms[0]!;
  const skicka = uppstroms.send.bind(uppstroms);
  const varven: number[] = [];
  uppstroms.send = (...val) => {
    varven.push(varvet);
    skicka(...val);
  };
  const ramar = (slag: number, antal: number) => Buffer.concat(Array.from({ length: antal }, () => Buffer.from([slag, 0x80, 1, 2, 3, 4])));
  let framme = 0;
  const alla = new Promise<void>((klar) => spelet.on('message', () => ++framme === 500 && klar()));
  uttag.write(ramar(0x82, 500));
  await alla;
  assert.equal(new Set(varven).size, 500);

  const svar: Buffer[] = [];
  uttag.on('data', (bit: Buffer) => svar.push(bit));
  uttag.write(ramar(0x89, 1_000));
  const [kod] = await stangningen(spelet);
  assert.equal(kod, 1008);
  await once(uttag, 'close');
  const pongar = Buffer.concat(Array.from({ length: TAK.maxPingar }, () => Buffer.from([0x8a, 0])));
  assert.deepEqual(Buffer.concat(svar), Buffer.concat([pongar, stangningsram(1008, 'Transport closed')]));
});

test('spelservern får 10 sekunder på sig, och en som inte går att nå ger 502', TID, async (t) => {
  const spel = await latsadSpelserver(t, () => {});
  const handslag = skapaHandslag({ ingress: lasIngress(MILJO), WebSocket: spel.WebSocket, handslagMs: 100, brygga: { closeTimeoutMs: 50 } });
  t.after(() => handslag.stang());
  const port = await lyssna(t, http.createServer().on('upgrade', handslag.ta));
  assert.equal((await forsok(port)).status, 502);
  assert.equal(spel.fragor.length, 1);

  // En port som ingen lyssnar på.
  const ledig = net.createServer().listen(0, '127.0.0.1');
  await once(ledig, 'listening');
  const { port: tom } = ledig.address() as net.AddressInfo;
  await new Promise((klar) => ledig.close(klar));
  class Ingen extends WebSocket {
    constructor(...[, underprotokoll, val]: ConstructorParameters<typeof WebSocket>) {
      super(`ws://127.0.0.1:${tom}`, underprotokoll, val);
    }
  }
  assert.equal((await forsok((await startaKanal(t, { WebSocket: Ingen })).port)).status, 502);

  // Ett kast får inte bli ett ofångat fel.
  const Kastar = function () {
    throw new Error('går inte');
  } as unknown as typeof WebSocket;
  assert.equal((await forsok((await startaKanal(t, { WebSocket: Kastar })).port)).status, 502);
});

test('anslutningens namn följer med på webbläsarens 101. Dubbelt eller trasigt ger 502, och utan det öppnas anslutningen', TID, async (t) => {
  let rader: string[] = [];
  const spel = await latsadSpelserver(t, (fraga, uttag) => void uttag.write(svar101(fraga, rader)));
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  const namnet = async () => {
    const { status, svar } = await forsok(port);
    return [status, [...svar.matchAll(/^x-scout-anslutning: (.*)\r$/gim)].map(([, varde]) => varde)];
  };
  assert.deepEqual(await namnet(), [101, []]);
  rader = [`X-Scout-Anslutning: ${ANSLUTNING}`];
  assert.deepEqual(await namnet(), [101, [ANSLUTNING]]);
  for (const fel of [
    [`x-scout-anslutning: ${ANSLUTNING}`, `X-Scout-Anslutning: ${ANSLUTNING}`],
    ['x-scout-anslutning: v1.prov'],
    [`x-scout-anslutning: ${ANSLUTNING.replace('v1', 'v2')}`],
    ['x-scout-anslutning: '],
  ]) {
    rader = fel;
    assert.deepEqual(await namnet(), [502, []], fel.join(' och '));
  }
  // Webbläsarens eget värde kommer aldrig tillbaka.
  rader = [];
  const { status, svar } = await forsok(port, { extra: [`x-scout-anslutning: ${ANSLUTNING}`] });
  assert.equal(status, 101);
  assert.doesNotMatch(svar, /x-scout/i);
});

test('en webbläsare som bryter medan svaret skrivs fäller inte processen, och nästa försök går igenom', TID, async (t) => {
  let neka = true;
  const oppna = taEmot(() => {});
  const spel = await latsadSpelserver(t, (fraga, uttag, borjan) => (neka ? void uttag.end(NEKAT(401)) : oppna(fraga, uttag, borjan)));
  const { kanal, port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  // Varje skrivning faller, som när webbläsaren har återställt anslutningen. Utan felhanterare blir det ett ofångat fel.
  const brutet = async (andrat: Record<string, string>, url = VAG) => {
    const uttag = new Duplex({ read() {}, write: (_bit, _kod, klar) => klar(Object.assign(new Error('write ECONNRESET'), { code: 'ECONNRESET' })) });
    const stangt = new Promise<void>((klar) => uttag.once('close', () => klar()));
    const headers = { ...HANDSLAG, ...andrat };
    kanal.emit('upgrade', { method: 'GET', url, headers, rawHeaders: Object.entries(headers).flat() }, uttag, Buffer.alloc(0));
    await stangt;
  };
  await brutet({}, '/okand');
  await brutet({ origin: 'https://annan.example.test' });
  await brutet({ cookie: '' });
  await brutet({});
  // Samma sak över nätet.
  for (let i = 0; i < 20; i++) {
    const uttag = net.connect(port, '127.0.0.1');
    uttag.on('error', () => {});
    uttag.write(handslagstext({ vag: '/okand' }), () => uttag.resetAndDestroy());
    await once(uttag, 'close');
  }
  neka = false;
  await once(webblasare(t, port), 'open');
});

test('ett nekat försök släpper båda anslutningarna, också när ingen annan stänger dem', TID, async (t) => {
  const spelets = Promise.withResolvers<unknown>();
  const spel = await latsadSpelserver(t, (_fraga, uttag) => {
    spelets.resolve(once(uttag.once('end', () => uttag.destroy()).resume(), 'close'));
    uttag.write(NEKAT(401));
  });
  const { kanal, port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  for (const vag of ['/okand', VAG]) {
    const inkommen = once(kanal, 'connection') as Promise<[net.Socket]>;
    const uttag = net.connect({ port, host: '127.0.0.1', allowHalfOpen: true });
    uttag.on('error', () => {});
    t.after(() => uttag.destroy());
    const [kanalens] = await inkommen;
    const slapptes = once(kanalens, 'close');
    uttag.write(handslagstext({ vag }));
    uttag.resume();
    await slapptes;
  }
  await spelets.promise;
});

test('en ogiltig nyckel eller version nekas av ws, och spelserverns anslutning släpps', TID, async (t) => {
  const spel = await latsadSpelserver(t, taEmot(() => {}));
  const { port } = await startaKanal(t, { WebSocket: spel.WebSocket });
  for (const [i, andrat] of [{ 'sec-websocket-key': 'kort' }, { 'sec-websocket-version': '12' }].entries()) {
    assert.equal((await forsok(port, { huvuden: { ...HANDSLAG, ...andrat } })).status, 400);
    const uppstroms = spel.uppstroms[i]!;
    if (uppstroms.readyState !== WebSocket.CLOSED) await stangningen(uppstroms);
  }
});
