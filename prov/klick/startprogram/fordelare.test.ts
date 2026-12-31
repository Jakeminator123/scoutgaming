import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type RequestListener, type RequestOptions } from 'node:http';
import { connect, createServer as skapaUttag, type AddressInfo, type Socket } from 'node:net';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { test, type TestContext } from 'node:test';
import { taPort } from '../provsida.ts';
import { lasRegler, skapaFordelare, skapaUppgradering } from './fordelare.ts';

const vercelJson: unknown = JSON.parse(await readFile(join(import.meta.dirname, '../../../vercel.json'), 'utf8'));
const regler = lasRegler(vercelJson);
/** Ett fel som gör att något hänger ska falla här, inte efter hela körningens åtta minuter. */
const TID = { timeout: 10_000 };

async function starta(t: TestContext, svara: RequestListener): Promise<number> {
  const server = createServer(svara).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return (server.address() as AddressInfo).port;
}

/** En fördelare med repots regler framför de tjänster som anges. */
async function fordela(t: TestContext, tjanster: Record<string, RequestListener>): Promise<{ port: number; portar: Map<string, number> }> {
  const portar = new Map<string, number>();
  for (const [namn, svara] of Object.entries(tjanster)) portar.set(namn, await starta(t, svara));
  return { port: await starta(t, skapaFordelare(regler, portar)), portar };
}

/** Ett anrop precis som det skrivs. fetch hade städat adressen och nekat flera av huvudena. */
const anropa = (port: number, path: string, val: RequestOptions = {}, kropp: readonly string[] = []): Promise<IncomingMessage> =>
  new Promise((klar, avbruten) => {
    const ut = request({ host: '127.0.0.1', port, path, agent: false, ...val }, klar).once('error', avbruten);
    for (const bit of kropp) ut.write(bit);
    ut.end();
  });

const svarar =
  (namn: string): RequestListener =>
  (fraga, svar) =>
    void svar.end(`${namn} ${fraga.url}`);

test('repots vercel.json: varje adress går till tjänsten i den första regeln som passar', TID, async (t) => {
  const { port } = await fordela(t, { realtidskanal: svarar('realtidskanal'), webb: svarar('webb') });
  const vantat = {
    '/shared-room': 'realtidskanal',
    '/shared-room/halsa': 'realtidskanal',
    '/shared-room/a/b?c=1&d=%2F': 'realtidskanal',
    // Vercel skiljer på stora och små bokstäver och på ett avslutande snedstreck.
    '/shared-room/': 'webb',
    '/Shared-room/halsa': 'webb',
    '/shared-rooms': 'webb',
    '/shared-rooms/halsa': 'webb',
    '/api/shared-room/x/command': 'webb',
    '/?vag=/shared-room/halsa': 'webb',
    '/': 'webb',
  };
  for (const [adress, tjanst] of Object.entries(vantat)) {
    assert.equal(await text(await anropa(port, adress)), `${tjanst} ${adress}`);
  }
  const { rewrites, ...resten } = vercelJson as { rewrites: unknown[] };
  const [forsta] = lasRegler({ ...resten, rewrites: rewrites.toReversed() });
  assert.ok(forsta?.passar('/shared-room/halsa') && forsta.tjanst === 'webb', 'filens ordning gäller');
});

test('en regel eller tjänst som fördelaren inte kan kastar', () => {
  const med = (regel: object) => () => lasRegler({ services: { webb: {} }, rewrites: [{ source: '/(.*)', destination: { service: 'webb' }, ...regel }] });
  assert.equal(med({})().length, 1);
  for (const source of ['/spel/:id', '/spel/:path+', '/spel/(.*)', '/a/b/:path*', '/:path*', 'spel/:path*', '(.*)', '/a.b/:path*', undefined]) {
    assert.throws(med({ source }), /kan inte regeln/, String(source));
  }
  assert.throws(med({ has: [{ type: 'host', value: 'exempel.test' }] }), /bara regler med source och destination/);
  for (const destination of [{ service: 'studio' }, { service: 'toString' }, { service: 'webb', path: '/x' }, '/annan', undefined]) {
    assert.throws(med({ destination }), /inte till någon av tjänsterna/, JSON.stringify(destination));
  }
  for (const fil of [null, {}, { services: {} }, { services: {}, rewrites: [] }]) assert.throws(() => lasRegler(fil), /saknar/);
});

test('påhittade adresser når aldrig tjänsten, och huvuden för en anslutning stannar', TID, async (t) => {
  let fick: IncomingMessage['headersDistinct'] = {};
  const { port } = await fordela(t, {
    webb: (fraga, svar) => {
      fick = fraga.headersDistinct;
      svar.writeHead(200, { 'x-eget': 'kvar', 'proxy-authenticate': 'Basic', 'keep-alive': 'timeout=99' }).end();
    },
  });
  const svar = await anropa(port, '/', {
    headers: {
      host: 'localhost:4440',
      accept: 'text/html',
      forwarded: 'for=203.0.113.9',
      'x-real-ip': '203.0.113.9',
      'X-Forwarded-For': ['203.0.113.9', '203.0.113.10'],
      'x-forwarded-host': 'annan.test',
      'x-forwarded-proto': 'https',
      'x-forwarded-port': '443',
      'x-vercel-forwarded-for': '203.0.113.9',
      'x-vercel-id': 'arn1',
      connection: 'keep-alive, X-Bara-Har',
      'x-bara-har': '1',
      te: 'trailers',
      upgrade: 'websocket',
    },
  });
  svar.resume();
  // Node skriver sitt eget connection-huvud på den nya anslutningen.
  const { connection, ...resten } = fick;
  assert.deepEqual(connection, ['close']);
  assert.deepEqual({ ...resten }, {
    host: ['localhost:4440'],
    accept: ['text/html'],
    'x-forwarded-for': ['127.0.0.1'],
    'x-forwarded-host': ['localhost:4440'],
    'x-forwarded-proto': ['http'],
  });
  assert.equal(svar.headers['x-eget'], 'kvar');
  assert.equal(svar.headers['proxy-authenticate'], undefined);
  assert.notEqual(svar.headers['keep-alive'], 'timeout=99');
});

test('kropp, kakor och svar går igenom oförändrade, bit för bit', TID, async (t) => {
  const { port } = await fordela(t, {
    webb: async (fraga, svar) => {
      if (fraga.url === '/eko') {
        const fick = `${fraga.method} ${fraga.headers.cookie} ${await text(fraga)}`;
        svar.writeHead(418, 'Egen text', { 'set-cookie': ['a=1; Path=/', 'b=2; HttpOnly'], 'content-security-policy': "default-src 'self'" });
        svar.end(fick);
        return;
      }
      // Inget mer skickas förrän besökaren har svarat på det den fått, så ett svar som samlas ihop först hänger.
      svar.flushHeaders();
      for await (const bit of fraga) svar.write(`fick ${bit}`);
      svar.end();
    },
  });
  // DELETE med en kropp utan längd: Node skriver den utan slut om ingen säger till.
  for (const method of ['POST', 'DELETE']) {
    const svar = await anropa(port, '/eko', { method, headers: { cookie: 'x=1; y=2', 'transfer-encoding': 'chunked' } }, ['hej ', 'då å']);
    assert.equal(await text(svar), `${method} x=1; y=2 hej då å`);
    assert.deepEqual([svar.statusCode, svar.statusMessage], [418, 'Egen text']);
    assert.deepEqual(svar.headers['set-cookie'], ['a=1; Path=/', 'b=2; HttpOnly']);
    assert.equal(svar.headers['content-security-policy'], "default-src 'self'");
  }
  const ut = request({ host: '127.0.0.1', port, path: '/bitar', method: 'POST', agent: false });
  ut.flushHeaders();
  const [svar] = (await once(ut, 'response')) as [IncomingMessage];
  for (const bit of ['ett', 'två']) {
    ut.write(bit);
    assert.equal(String((await once(svar, 'data'))[0]), `fick ${bit}`);
  }
  ut.end();
  await once(svar, 'end');
});

test('en tjänst utan port ger 503, och en som inte svarar ger 502', TID, async (t) => {
  const { port, portar } = await fordela(t, { webb: svarar('webb') });
  const utan = await anropa(port, '/shared-room/halsa');
  assert.equal(utan.statusCode, 503);
  assert.equal(await text(utan), 'Bordets anslutning är inte startad.');

  // Porten kommer efter hand, utan en ny fördelare.
  let brytVidare = false;
  portar.set('realtidskanal', await starta(t, (fraga, svar) => {
    if (brytVidare) svar.write('halva', () => fraga.socket.destroy());
    else fraga.socket.destroy();
  }));
  const dog = await anropa(port, '/shared-room/halsa', { method: 'POST' }, ['kropp']);
  assert.equal(dog.statusCode, 502);
  assert.equal(await text(dog), 'Bordets anslutning svarar inte.');

  // Ett halvt svar får aldrig se helt ut.
  brytVidare = true;
  await assert.rejects(async () => text(await anropa(port, '/shared-room/halsa')));

  const stangd = createServer().listen(0, '127.0.0.1');
  await once(stangd, 'listening');
  portar.set('realtidskanal', (stangd.address() as AddressInfo).port);
  await new Promise((klar) => stangd.close(klar));
  assert.equal((await anropa(port, '/shared-room/halsa')).statusCode, 502);
  assert.equal(await text(await anropa(port, '/')), 'webb /');
});

test('avbryter besökaren anropet avbryts det också mot tjänsten', TID, async (t) => {
  for (const borjarSvara of [false, true]) {
    const iTjansten = Promise.withResolvers<{ stangs: Promise<unknown> }>();
    const { port } = await fordela(t, {
      webb: (_, svar) => {
        if (borjarSvara) svar.write('början');
        // Går provets tid ut ska det sluta här, inte starta nya servrar som ingen stänger.
        iTjansten.resolve({ stangs: once(svar, 'close', { signal: t.signal }) });
      },
    });
    const ut = request({ host: '127.0.0.1', port, path: '/', agent: false }).on('error', () => {});
    ut.end();
    if (borjarSvara) await once(ut, 'response');
    // I ett objekt: await hade annars väntat på att anslutningen stängs.
    const { stangs } = await iTjansten.promise;
    ut.destroy();
    await stangs;
  }
});

/** En tjänst som bara är ett uttag, så att varje byte som kommer fram syns. */
async function startaUttag(t: TestContext, svara: (uttag: Socket) => void): Promise<number> {
  const alla = new Set<Socket>();
  const server = skapaUttag((uttag) => {
    alla.add(uttag.on('error', () => {}));
    svara(uttag);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    for (const uttag of alla) uttag.destroy();
  });
  return (server.address() as AddressInfo).port;
}

async function ledigPort(): Promise<number> {
  const server = skapaUttag().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  await new Promise((klar) => server.close(klar));
  return port;
}

/** Fördelaren som startprogrammet har den: taPort med uppgraderingar. stang bryter dem först och stänger sedan servern. */
async function fordelaUttag(t: TestContext, portar: ReadonlyMap<string, number>) {
  const uppgradering = skapaUppgradering(regler, portar);
  const { port, stang: stangServern } = await taPort(skapaFordelare(regler, portar), ['127.0.0.1'], [await ledigPort()], uppgradering.ta);
  const stang = (): Promise<void> => {
    uppgradering.stang();
    return stangServern();
  };
  t.after(stang);
  return { port, stang };
}

function anslut(t: TestContext, port: number, skicka: string | Buffer): Socket {
  const uttag = connect(port, '127.0.0.1').on('error', () => {});
  t.after(() => uttag.destroy());
  uttag.write(skicka);
  return uttag;
}

/** Läser så många byte, och kastar om det tar slut innan. Kommer det fler syns det i jämförelsen. */
const las = (uttag: Socket, antal: number): Promise<Buffer> =>
  new Promise((klar, avbruten) => {
    let fick = Buffer.alloc(0);
    const slut = (): void => avbruten(new Error(`Det kom bara ${fick.length} byte av ${antal}.`));
    const bit = (mer: Buffer): void => {
      fick = Buffer.concat([fick, mer]);
      if (fick.length < antal) return;
      uttag.pause().off('data', bit).off('close', slut);
      klar(fick);
    };
    uttag.on('data', bit).once('close', slut).resume();
  });

const HANDSLAG = 'GET /shared-room/bord-1?x=%2F HTTP/1.1\r\nHost: localhost:4440\r\nConnection: keep-alive, Upgrade\r\nUpgrade: websocket\r\n';
const ALLA_BYTE = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

test('en WebSocket går fram bit för bit åt båda hållen, och bara plattformens huvuden byts', TID, async (t) => {
  const { promise, resolve } = Promise.withResolvers<Socket>();
  const { port } = await fordelaUttag(t, new Map([['realtidskanal', await startaUttag(t, resolve)]]));
  const egna =
    'Origin: http://localhost:4440\r\nCookie: a=1\r\nCookie: b=\xe5\r\nSec-WebSocket-Key: MDEyMzQ1Njc4OWFiY2RlZg==\r\n' +
    'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: ett\r\nsec-websocket-protocol: tva\r\n';
  const pahittade =
    'X-Forwarded-For: 203.0.113.9\r\nx-forwarded-host: annan.test\r\nX-Forwarded-Proto: https\r\nx-forwarded-port: 443\r\n' +
    'Forwarded: for=203.0.113.9\r\nX-Real-IP: 203.0.113.9\r\nX-Vercel-Id: arn1\r\nx-vercel-forwarded-for: 203.0.113.9\r\n';
  // De första bitarna kommer i samma skrivning som handslaget.
  const besokare = anslut(t, port, Buffer.concat([Buffer.from(`${HANDSLAG}${pahittade}${egna}\r\n`, 'latin1'), ALLA_BYTE]));
  const vantat = Buffer.concat([
    Buffer.from(`${HANDSLAG}${egna}x-forwarded-for: 127.0.0.1\r\nx-forwarded-proto: http\r\nx-forwarded-host: localhost:4440\r\n\r\n`, 'latin1'),
    ALLA_BYTE,
  ]);
  const tjanst = await promise;
  assert.equal((await las(tjanst, vantat.length)).toString('latin1'), vantat.toString('latin1'));

  const svar = Buffer.concat([Buffer.from('HTTP/1.1 101 Egen text\r\nUpgrade: websocket\r\nX-Eget: 1\r\n\r\n'), ALLA_BYTE]);
  tjanst.write(svar);
  assert.deepEqual(await las(besokare, svar.length), svar);
  // Mer än vad buffertarna rymmer, åt båda hållen.
  const mycket = Buffer.alloc(2_000_000, ALLA_BYTE);
  for (const [fran, till] of [[besokare, tjanst], [tjanst, besokare]] as const) {
    fran.write(mycket);
    assert.ok((await las(till, mycket.length)).equals(mycket));
  }
});

test('ett nej till en WebSocket kommer fram helt: tjänstens eget, 503 och 502', TID, async (t) => {
  const portar = new Map<string, number>();
  const { port } = await fordelaUttag(t, portar);
  const nej = async (): Promise<string> => text(anslut(t, port, `${HANDSLAG}\r\n`));
  const egetNej = (status: string, kropp: string): string =>
    `HTTP/1.1 ${status}\r\ncontent-type: text/plain; charset=utf-8\r\ncache-control: no-store\r\ncontent-length: ${Buffer.byteLength(kropp)}\r\nconnection: close\r\n\r\n${kropp}`;

  assert.equal(await nej(), egetNej('503 Service Unavailable', 'Bordets anslutning är inte startad.'));

  const tjanstens = `HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 300000\r\n\r\n${'x'.repeat(300_000)}`;
  portar.set('realtidskanal', await startaUttag(t, (uttag) => uttag.once('data', () => uttag.end(tjanstens))));
  assert.equal(await nej(), tjanstens);

  // En tjänst som lägger på utan ett ord, och en som inte finns.
  portar.set('realtidskanal', await startaUttag(t, (uttag) => uttag.once('data', () => uttag.end())));
  assert.equal(await nej(), egetNej('502 Bad Gateway', 'Bordets anslutning svarar inte.'));
  portar.set('realtidskanal', await ledigPort());
  assert.equal(await nej(), egetNej('502 Bad Gateway', 'Bordets anslutning svarar inte.'));

  // Utan en regel som passar.
  const utanRegel = createServer().on('upgrade', skapaUppgradering([], portar).ta).listen(0, '127.0.0.1');
  t.after(() => utanRegel.close());
  await once(utanRegel, 'listening');
  const svar = await text(anslut(t, (utanRegel.address() as AddressInfo).port, `${HANDSLAG}\r\n`));
  assert.equal(svar, egetNej('404 Not Found', 'Ingen tjänst har den adressen.'));
});

test('stänger eller faller en sida av en WebSocket stängs den andra, och stang bryter resten', TID, async (t) => {
  let iTjansten = Promise.withResolvers<Socket>();
  const portar = new Map([['realtidskanal', await startaUttag(t, (uttag) => iTjansten.resolve(uttag))]]);
  const { port, stang } = await fordelaUttag(t, portar);
  const oppna = async (): Promise<{ besokare: Socket; tjanst: Socket }> => {
    iTjansten = Promise.withResolvers<Socket>();
    const besokare = anslut(t, port, `${HANDSLAG}\r\n`);
    const tjanst = await iTjansten.promise;
    tjanst.write('101');
    await las(besokare, 3);
    tjanst.resume();
    besokare.resume();
    return { besokare, tjanst };
  };
  for (const vem of ['besokare', 'tjanst'] as const) {
    for (const hur of ['end', 'destroy', 'resetAndDestroy'] as const) {
      const par = await oppna();
      const andra = once(par[vem === 'besokare' ? 'tjanst' : 'besokare'], 'close', { signal: t.signal });
      par[vem][hur]();
      await andra;
    }
  }
  const { besokare, tjanst } = await oppna();
  const bada = Promise.all([once(besokare, 'close', { signal: t.signal }), once(tjanst, 'close', { signal: t.signal })]);
  // Hänger servern på en öppen anslutning går provets tid ut här.
  await stang();
  await bada;

  // En ny efter stang nekas, också på en server som fortfarande lyssnar.
  const uppgradering = skapaUppgradering(regler, portar);
  const server = createServer().on('upgrade', uppgradering.ta).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  uppgradering.stang();
  assert.equal(await text(anslut(t, (server.address() as AddressInfo).port, `${HANDSLAG}\r\n`)), '');
});
