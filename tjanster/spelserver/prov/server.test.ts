// Servern som helhet: vad ett anrop når, hälsan genom hela livslängden och riktiga anslutningar före och under stopp.
// Siffran är raden i det gamla provet, ops/cloud/test/runtime.test.mjs. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { createServer } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { oppen } from '@scout/grund-konton/kanal';
import { secureRandom } from '@scout/grund-slump/kalla';
import { skapaSpelserver, type Spelserver } from '@scout/tjanster-spelserver';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { WebSocket } from 'ws';
import { stangServern } from '../avstangning.ts';
import { oppnaEfterProv } from '../start.ts';
import { provaServern } from '../startkontroll.ts';
import { kopplaServer } from '../uppgradering.ts';
import {
  ANSLUTNINGSVAG, INGRESS, KOMMANDOVAG, latsadKanaltjanst, MOTOR, PUBLIK, signeradFraga, sparradPool, START,
} from './hjalp.ts';
import { gaendeKlocka, nyBas } from './starta.ts';

const VARD = new URL(MOTOR).host;
const COMMIT = 'a'.repeat(40);
const BEROENDEN = { ingress: INGRESS, slump: secureRandom(), klocka: { nu: () => START }, commit: COMMIT, karnsumma: null };
type Svar = { status: number; huvuden: http.IncomingHttpHeaders; text: string };

const porten = ({ server }: Spelserver): number => (server.address() as AddressInfo).port;
async function lyssnande(t: TestContext, spelserver: Spelserver): Promise<Spelserver> {
  spelserver.server.listen(0, '127.0.0.1');
  await once(spelserver.server, 'listening');
  t.after(() => stangServern(spelserver.server, 0));
  return spelserver;
}
/** Osignerad om inget annat sägs. */
async function hamta(spelserver: Spelserver, vag: string, val: { metod?: string; huvuden?: Record<string, string>; agent?: http.Agent } = {}): Promise<Svar> {
  const begaran = http.request({
    host: '127.0.0.1', port: porten(spelserver), path: vag, method: val.metod ?? 'GET', agent: val.agent ?? false, headers: { host: VARD, ...val.huvuden },
  });
  begaran.end();
  const [svar] = (await once(begaran, 'response')) as [http.IncomingMessage];
  return { status: svar.statusCode!, huvuden: svar.headers, text: Buffer.concat(await svar.toArray()).toString() };
}

// Vad ett anrop når --------------------------------------------------------------------------------------------------

// runtime 363
test('rutten får den publika värden och klientens eget ursprung, och hälsan får inget av det som skickades', async (t) => {
  const fick: Record<string, string>[] = [];
  const verk = oppen(async (begaran: Request) => {
    fick.push(Object.fromEntries(begaran.headers));
    return Response.json({});
  });
  const rutter = [{ slag: 'halsa', verk }, { slag: 'kommando', verk }] as const;
  const spelserver = await lyssnande(t, kopplaServer(createServer(), INGRESS, latsadKanaltjanst(), rutter));
  const { huvuden } = signeradFraga(KOMMANDOVAG, { kropp: '{}', huvuden: { origin: 'https://ond.example.test', 'x-forwarded-for': '203.0.113.10', cookie: 'prov=1' } });
  await hamta(spelserver, KOMMANDOVAG, { metod: 'POST', huvuden: { ...huvuden, 'content-length': '0' } });
  await hamta(spelserver, '/halsa', { huvuden: { cookie: 'prov=1', authorization: 'Bearer prov', 'x-forwarded-host': 'ond.test' } });
  const [kommandot, halsan] = fick;
  // Ursprunget ändras aldrig: skyddad() ska kunna neka det.
  assert.deepEqual([kommandot!['host'], kommandot!['origin'], kommandot!['cookie']], [new URL(PUBLIK).host, 'https://ond.example.test', 'prov=1']);
  assert.equal(kommandot!['x-forwarded-for'], undefined);
  assert.deepEqual(Object.keys(halsan!).filter((namn) => namn !== 'x-scout-fraga'), ['host']);
});

// runtime 385
test('fel värd och en osignerad fråga får 421, och på motorns värd svarar bara hälsan och versionen', async (t) => {
  const pool = sparradPool();
  const spelserver = await lyssnande(t, skapaSpelserver({ ...BEROENDEN, pool }));
  const status = async (host: string, vag: string): Promise<number> =>
    (await hamta(spelserver, vag, { huvuden: { host, origin: PUBLIK, 'x-forwarded-host': new URL(PUBLIK).host } })).status;
  const publik = new URL(PUBLIK).host;
  for (const [host, vag] of [
    ['ond.example.test', '/halsa'], ['ond.example.test', KOMMANDOVAG], [publik, '/halsa'], [publik, '/version'], [publik, KOMMANDOVAG], [`${VARD}:443`, '/halsa'],
    [VARD, KOMMANDOVAG], [VARD, ANSLUTNINGSVAG], [VARD, '/'], [VARD, '/api/table'], [VARD, '/halsa/'], [VARD, '/halsa?mer=1'],
  ] as const) assert.equal(await status(host, vag), 421, `${host} ${vag}`);
  for (const vag of ['/halsa', '/version']) assert.equal(await status(VARD, vag), 200, vag);
  assert.deepEqual(pool.fragor, []);
});

test('bordets väg utan ett riktigt handslag är ett vanligt nej', async (t) => {
  const pool = sparradPool();
  const spelserver = await lyssnande(t, skapaSpelserver({ ...BEROENDEN, pool }));
  // Utan Connection: Upgrade gör Node frågan till en vanlig.
  const { huvuden } = signeradFraga(ANSLUTNINGSVAG, { huvuden: { cookie: 'prov=1', upgrade: 'websocket', connection: 'close' } });
  const svar = await hamta(spelserver, ANSLUTNINGSVAG, { huvuden: { ...huvuden } });
  assert.deepEqual([svar.status, svar.huvuden['cache-control'], svar.text], [426, 'no-store', '']);
  assert.deepEqual(pool.fragor, []);
});

// Livslängden --------------------------------------------------------------------------------------------------------

// runtime 416
test('hälsan och versionen svarar från prövningen till stoppet, och aldrig med något ur frågan', async (t) => {
  const pool = sparradPool();
  const beroenden = { ...BEROENDEN, pool };
  const spelserver = skapaSpelserver({ ...beroenden, logga: () => { throw new Error('loggen är borta'); } });
  const { server } = spelserver;
  t.after(() => stangServern(server, 0));
  const adresser: string[] = [];
  server.on('listening', () => adresser.push((server.address() as AddressInfo).address));
  await oppnaEfterProv(server, { port: 0, vard: '127.0.0.1', stopp: new AbortController().signal }, async (bas) => {
    assert.equal(bas, `http://127.0.0.1:${porten(spelserver)}`);
    assert.equal((await hamta(spelserver, '/halsa')).status, 200);
  });
  assert.equal(adresser.length, 2);

  const hemligt = { cookie: 'hemlig-kaka', authorization: 'Bearer hemlig', 'x-request-id': 'hemlig-id', 'x-scout-hemlighet': 'hemlig' };
  const halsan = await hamta(spelserver, '/halsa', { huvuden: hemligt });
  // Körningen är inte startad, så bordet är inte klart. Processen lever ändå, och värden ska inte starta om den.
  assert.deepEqual([halsan.status, JSON.parse(halsan.text)], [200, { lever: true, klar: false, commit: COMMIT, coreSha: null }]);
  const versionen = await hamta(spelserver, '/version', { metod: 'HEAD', huvuden: hemligt });
  assert.deepEqual([versionen.status, versionen.text], [200, '']);
  assert.equal(JSON.stringify([halsan, versionen]).includes('hemlig'), false);

  await spelserver.stang();
  const efter = await hamta(spelserver, '/halsa');
  assert.deepEqual([efter.status, JSON.parse(efter.text).lever, spelserver.halsa().lever], [503, false, false]);
  assert.deepEqual(pool.fragor, []);
});

// runtime 493
test('en trasig commit och en trasig summa syns varken i hälsan eller i versionen', async (t) => {
  const spelserver = await lyssnande(t, skapaSpelserver({ ...BEROENDEN, pool: sparradPool(), commit: 'hemlig-trasig', karnsumma: 'hemlig\nsumma' }));
  const [halsan, versionen] = [await hamta(spelserver, '/halsa'), await hamta(spelserver, '/version')];
  assert.deepEqual([halsan.status, versionen.status], [200, 503]);
  assert.deepEqual(JSON.parse(halsan.text), { lever: true, klar: false, commit: null, coreSha: null });
  assert.equal(JSON.stringify([halsan, versionen]).includes('hemlig'), false);
});

test('servern startar en gång, och aldrig efter att den har stängts', async () => {
  const anrop: string[] = [];
  const tjanst = latsadKanaltjanst({ starta: async () => void anrop.push('starta'), stang: async () => void anrop.push('stang') });
  const ny = (): Spelserver => kopplaServer(createServer(), INGRESS, tjanst, []);
  const ena = ny();
  await ena.starta();
  await assert.rejects(ena.starta(), /startas en gång/);
  await Promise.all([ena.stang(), ena.stang()]);
  await assert.rejects(ena.starta(), /startas en gång/);
  const andra = ny();
  await andra.stang();
  await assert.rejects(andra.starta(), /startas en gång/);
  assert.deepEqual(anrop, ['starta', 'stang', 'stang']);
});

test('ett stopp nekar nya uppgraderingar innan kanalen är klar, och en som kanalen glömmer bryts till slut', async (t) => {
  const klar = Promise.withResolvers<void>();
  let slappta = 0;
  const tjanst = latsadKanaltjanst({
    uppgradera: (_begaran, uttag) => {
      slappta++;
      uttag.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    },
    stang: () => klar.promise,
  });
  const spelserver = await lyssnande(t, kopplaServer(createServer(), INGRESS, tjanst, []));
  const { vag, huvuden } = signeradFraga(ANSLUTNINGSVAG, { huvuden: { cookie: 'prov=1', connection: 'Upgrade', upgrade: 'websocket' } });
  const anslut = async (): Promise<{ status: string; uttag: Socket }> => {
    const uttag = connect(porten(spelserver), '127.0.0.1').on('error', () => {});
    t.after(() => uttag.destroy());
    uttag.write([`GET ${vag} HTTP/1.1`, ...Object.entries(huvuden).map(([namn, varde]) => `${namn}: ${varde}`), '', ''].join('\r\n'));
    const [data] = (await once(uttag, 'data')) as [Buffer];
    return { status: data.toString().slice(9, 12), uttag };
  };
  const forsta = await anslut();
  assert.equal(forsta.status, '101');
  const stoppet = spelserver.stang();
  assert.equal((await anslut()).status, '503');
  assert.equal(slappta, 1);
  klar.resolve();
  await stoppet;
  assert.equal(forsta.uttag.closed, false);
  const bruten = once(forsta.uttag, 'close');
  await stangServern(spelserver.server, 40);
  await bruten;
});

// runtime 514
test('en server som har prövats och öppnats igen släpper in riktiga anslutningar, nekar andra och tömmer dem vid stopp', { timeout: 120_000 }, async (t) => {
  const bas = await nyBas(t);
  const spelserver = skapaSpelserver({ ...BEROENDEN, pool: bas.som('spelserver'), klocka: gaendeKlocka() });
  const { server } = spelserver;
  bas.servrar.add(async () => {
    await spelserver.stang();
    await stangServern(server, 0);
  });
  await spelserver.starta();
  // Startens riktiga prov: alla frågorna, stängningen på 127.0.0.1 och öppnandet av samma server.
  await oppnaEfterProv(server, { port: 0, vard: '127.0.0.1', stopp: new AbortController().signal }, (adress) => provaServern(adress, INGRESS));

  const vag = `/shared-room/${ID.bord.oppet}`;
  const kakan = (await provaktor(bas, 'a1')).huvuden.get('cookie')!;
  const anslut = (huvuden: Record<string, string | undefined> = {}): WebSocket => {
    const ws = new WebSocket(`ws://127.0.0.1:${porten(spelserver)}${vag}`, [], {
      headers: signeradFraga(vag, { huvuden: { cookie: kakan, ...huvuden } }).huvuden, perMessageDeflate: false, followRedirects: false,
      handshakeTimeout: 10_000, maxPayload: 1 << 20,
    });
    ws.on('error', () => {});
    return ws;
  };
  const nekad = async (huvuden: Record<string, string | undefined>): Promise<number> => {
    const ws = anslut(huvuden);
    const [, svar] = (await once(ws, 'unexpected-response')) as [unknown, http.IncomingMessage];
    ws.terminate();
    return svar.statusCode!;
  };
  const ws = anslut();
  const [ram] = (await once(ws, 'message')) as [Buffer];
  assert.equal(JSON.parse(ram.toString()).type, 'shared-room-state');
  assert.equal(await nekad({ 'x-scout-hemlighet': 'fel' }), 421);
  assert.equal(await nekad({ origin: 'https://ond.example.test' }), 421);
  assert.equal(await nekad({ cookie: 'prov=1' }), 401);

  const stangd = once(ws, 'close') as Promise<[number, Buffer]>;
  await spelserver.stang();
  assert.equal((await stangd)[0], 1012);
  assert.equal(await nekad({}), 503, 'efter stoppet tas ingen ny anslutning emot');
  await stangServern(server, 1_000);
  assert.equal(server.listening, false);
});

// runtime 571
test('en vilande förbindelse lever längre än Nodes fem sekunder, och nästa anrop på den prövas som det första', { timeout: 30_000 }, async (t) => {
  const spelserver = await lyssnande(t, skapaSpelserver({ ...BEROENDEN, pool: sparradPool() }));
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  // Som nätet framför: den lyder inte serverns tips om hur länge förbindelsen får vila.
  agent.on('free', (uttag: Socket) => uttag.setTimeout(0));
  t.after(() => agent.destroy());
  let forbindelser = 0;
  spelserver.server.on('connection', () => forbindelser++);
  const forsta = await hamta(spelserver, '/halsa', { agent });
  assert.match(String(forsta.huvuden['keep-alive']), /(?:^|,\s*)timeout=120(?:,|$)/);
  await vanta(6_500);
  assert.equal((await hamta(spelserver, '/halsa', { agent })).status, 200);
  assert.equal((await hamta(spelserver, '/halsa', { agent, huvuden: { host: 'ond.example.test' } })).status, 421);
  assert.equal((await hamta(spelserver, KOMMANDOVAG, { agent })).status, 421);
  assert.equal(forbindelser, 1, 'förbindelsen stängdes medan den vilade');
  assert.equal(spelserver.server.headersTimeout, 120_000);
});
