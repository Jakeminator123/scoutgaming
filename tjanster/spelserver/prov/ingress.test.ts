// Ingressen går före allt: utan rätt signatur når ett anrop varken en rutt, en session eller databasen.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { oppen } from '@scout/grund-konton/kanal';
import { secureRandom } from '@scout/grund-slump/kalla';
import { skapaSpelserver } from '@scout/tjanster-spelserver';
import { stangServern } from '../avstangning.ts';
import type { Huvuden } from '../typer.ts';
import { kopplaServer } from '../uppgradering.ts';
import {
  ANSLUTNINGSVAG, BORD, type Fragval, INGRESS, INGRESSMILJO, KOMMANDOVAG, latsadKanal, latsadKanaltjanst, PUBLIK, signeradFraga, SKO,
  sparradPool, START,
} from './hjalp.ts';

const SKOBEVIS = `/api/shared-room/${BORD}/skobevis?sko=${SKO}`;
const BEROENDEN = { ingress: INGRESS, slump: secureRandom(), klocka: { nu: () => START }, commit: null, karnsumma: null };
const HANDSLAG = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'cHJvdm55Y2tlbHByb3Zueg==' };
/** En kaka som ser riktig ut, så att en rutt som nås också frågar databasen. */
const KAKA = `__Host-spelare=${'a'.repeat(64)}`;

type Svar = { status: number; huvuden: http.IncomingHttpHeaders; text: string };

async function lyssnande(t: TestContext, { server }: { server: http.Server }): Promise<(vag: string, val?: Fragval) => Promise<Svar>> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => stangServern(server, 0));
  return async (vag, val) => {
    const { metod, huvuden, kropp } = signeradFraga(vag, val);
    const begaran = http.request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: vag, method: metod, headers: huvuden, agent: false });
    begaran.end(kropp);
    const [svar] = (await once(begaran, 'response')) as [http.IncomingMessage];
    return { status: svar.statusCode!, huvuden: svar.headers, text: Buffer.concat(await svar.toArray()).toString() };
  };
}

// vercel-ingress 266
test('signerade vägar går genom samma gräns, och signaturen når aldrig rutten', async (t) => {
  const nadde: { slag: string; vag: string; metod: string; huvuden: Huvuden }[] = [];
  const verk = (slag: 'kommando' | 'skobevis') => ({
    slag,
    verk: oppen(async (begaran: Request) => {
      const { pathname, origin } = new URL(begaran.url);
      nadde.push({ slag, vag: origin + pathname, metod: begaran.method, huvuden: Object.fromEntries(begaran.headers) });
      return Response.json({ agare: slag });
    }),
  });
  const pool = sparradPool();
  const tjanst = latsadKanaltjanst({ kanal: latsadKanal({ pool }) });
  const fraga = await lyssnande(t, kopplaServer(createServer(), INGRESS, tjanst, [verk('kommando'), verk('skobevis')]));

  const forfalskade = {
    cookie: 'prov=1', forwarded: 'host=ond.test', 'x-forwarded-for': '203.0.113.10', 'x-forwarded-uri': '/annan', 'x-vercel-id': 'prov', 'x-scout-aktor': 'annan',
  };
  for (const [vag, val, agare] of [
    [KOMMANDOVAG, { kropp: { op: 'join' }, huvuden: forfalskade }, 'kommando'], [SKOBEVIS, { huvuden: forfalskade }, 'skobevis'],
  ] as const) {
    const svar = await fraga(vag, val);
    assert.deepEqual([svar.status, svar.text], [200, JSON.stringify({ agare })]);
  }
  assert.deepEqual(nadde.map(({ slag, vag, metod }) => [slag, vag, metod]), [
    ['kommando', PUBLIK + KOMMANDOVAG, 'POST'], ['skobevis', `${PUBLIK}/api/shared-room/${BORD}/skobevis`, 'GET'],
  ]);
  for (const { huvuden } of nadde) {
    assert.deepEqual([huvuden['host'], huvuden['origin'], huvuden['cookie']], [new URL(PUBLIK).host, PUBLIK, 'prov=1']);
    // x-scout-fraga är sökfrågan som http.ts själv skriver. Allt annat med de här namnen är signaturen eller en förfalskning.
    const kvar = Object.keys(huvuden).filter((namn) => /^(?:x-scout-(?!fraga$)|x-forwarded-|x-vercel-|forwarded$)/.test(namn));
    assert.deepEqual(kvar, []);
    assert.equal(JSON.stringify(huvuden).includes(INGRESSMILJO.INGRESS_HEMLIGHET), false);
  }

  for (const [vag, val] of [
    [KOMMANDOVAG, { kropp: '{}', huvuden: { 'x-scout-hemlighet': 'fel' } }], [`${KOMMANDOVAG}/mer`, { kropp: '{}' }], ['/api/shared-room/okand', {}], ['/api/table', {}],
  ] as const) assert.equal((await fraga(vag, val)).status, 421, vag);
  assert.equal(nadde.length, 2, 'ett nekat anrop nådde en rutt');
  assert.deepEqual(pool.fragor, []);
});

test('ett anrop utan signatur får 421 utan cache, och varken en session eller databasen rörs', async (t) => {
  const pool = sparradPool();
  const fraga = await lyssnande(t, skapaSpelserver({ ...BEROENDEN, pool }));
  const { huvuden: signerade } = signeradFraga(KOMMANDOVAG, { kropp: '{}' });
  const signaturen = Object.keys(signerade).filter((namn) => /^x-(?:scout|forwarded)-/.test(namn));
  assert.ok(signaturen.length >= 3);

  const vagar = [[KOMMANDOVAG, { kropp: '{}' }, {}], [SKOBEVIS, {}, {}], [ANSLUTNINGSVAG, {}, HANDSLAG]] as const;
  for (const [vag, val, handslag] of vagar) {
    for (const namn of signaturen) {
      const svar = await fraga(vag, { ...val, huvuden: { cookie: KAKA, ...handslag, [namn]: undefined } });
      assert.deepEqual([svar.status, svar.huvuden['cache-control'], svar.text], [421, 'no-store', ''], `${vag} utan ${namn}`);
    }
    assert.equal((await fraga(vag, { ...val, huvuden: { cookie: KAKA, ...handslag, host: new URL(PUBLIK).host } })).status, 421, vag);
  }
  const felMetod = await fraga(KOMMANDOVAG, { metod: 'GET' });
  assert.deepEqual([felMetod.status, felMetod.huvuden['cache-control']], [405, 'no-store']);
  assert.deepEqual(pool.fragor, []);

  // Samma anrop med signaturen kommer fram till sessionen. Utan det hade provet varit grönt för en server som nekar allt.
  await fraga(KOMMANDOVAG, { kropp: '{}', huvuden: { cookie: KAKA } });
  assert.equal(pool.fragor.length, 1);
});

test('den som når dörren kan inte byta ut en rutt eller kanalen', async (t) => {
  const pool = sparradPool();
  let utbytta = 0;
  // Som någon som går förbi typerna: dörren tar bara beroenden, och allt annat läses aldrig.
  const dorren = skapaSpelserver as unknown as (...allt: unknown[]) => ReturnType<typeof skapaSpelserver>;
  const delar = {
    rutter: () => (utbytta++, [{ slag: 'kommando', verk: oppen(async () => Response.json({})) }]),
    skapaKanaltjanst: () => (utbytta++, latsadKanaltjanst()),
  };
  const fraga = await lyssnande(t, dorren({ ...BEROENDEN, pool, ...delar }, delar));
  assert.equal((await fraga(KOMMANDOVAG, { kropp: '{}' })).status, 401);
  assert.equal(utbytta, 0);
});
