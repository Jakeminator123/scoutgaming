import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type RequestListener, type RequestOptions } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { test, type TestContext } from 'node:test';
import { lasRegler, skapaFordelare } from './fordelare.ts';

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
