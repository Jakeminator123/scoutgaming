// Starten: den egna servern prövas på 127.0.0.1 innan den publika porten öppnas, och hela processen mot en riktig databas.
// Siffran är raden i det gamla provet, ops/cloud/test/launch.test.mjs. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http, { createServer, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { SPELGRANSER } from '@scout/grund-databas';
import { oppen } from '@scout/grund-konton/kanal';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { secureRandom } from '@scout/grund-slump/kalla';
import { skapaSpelserver } from '@scout/tjanster-spelserver';
import { startaBarn } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { WebSocket } from 'ws';
import { foljForbindelser, stangServern, TIDER } from '../avstangning.ts';
import { raknaKarnsumma } from '../karnsumma.ts';
import { StartFel } from '../miljo.ts';
import { rutter } from '../rutter.ts';
import { kor, LANGSTA_SVAR_MS, oppnaEfterProv, oppnaPool } from '../start.ts';
import { fragaStatus, provaServern } from '../startkontroll.ts';
import { kopplaServer } from '../uppgradering.ts';
import { INGRESS, INGRESSMILJO, latsadKanaltjanst, MOTOR, signeradFraga, sparradPool, START } from './hjalp.ts';
import { nyBas } from './starta.ts';

const ROT = join(import.meta.dirname, '..');
const BEROENDEN = { ingress: INGRESS, slump: secureRandom(), klocka: { nu: () => START }, commit: null, karnsumma: null };
const aldrig = (): AbortSignal => new AbortController().signal;

function tom(t: TestContext): { server: Server; adresser: string[] } {
  const server = createServer((_fraga, ut) => ut.end());
  foljForbindelser(server);
  const adresser: string[] = [];
  server.on('listening', () => adresser.push((server.address() as AddressInfo).address));
  t.after(() => stangServern(server, 0));
  return { server, adresser };
}
async function ledigPort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  await stangServern(server, 0);
  return port;
}

// Prövningen av den egna servern -------------------------------------------------------------------------------------

// launch 40
test('frågorna i starten går igenom i den riktiga servern, utan att röra databasen', async (t) => {
  const pool = sparradPool();
  const { server } = skapaSpelserver({ ...BEROENDEN, pool });
  t.after(() => stangServern(server, 0));
  let provad = 0;
  await oppnaEfterProv(server, { port: 0, vard: '127.0.0.1', stopp: aldrig() }, async (bas) => {
    await provaServern(bas, INGRESS);
    provad++;
  });
  assert.deepEqual([provad, server.listening, pool.fragor], [1, true, []]);
});

// launch 48
for (const [slag, namn] of [['kommando', 'kommando_utan_session'], ['skobevis', 'skobevis_utan_session']] as const) {
  test(`starten nekas om vägen ${slag} svarar utan session`, async (t) => {
    const tjanst = latsadKanaltjanst();
    // Som om någon hade skrivit oppen() i stället för skyddad().
    const oskyddade = rutter(tjanst).map((rutt) => (rutt.slag === slag ? { slag, verk: oppen(async () => Response.json({})) } : rutt));
    const { server } = kopplaServer(createServer(), INGRESS, tjanst, oskyddade);
    t.after(() => stangServern(server, 0));
    await assert.rejects(
      oppnaEfterProv(server, { port: 0, vard: '127.0.0.1', stopp: aldrig() }, (bas) => provaServern(bas, INGRESS)), { message: `egen_server: ${namn}: 200` },
    );
    assert.equal(server.listening, false);
  });
}

// launch 54
test('ingen publik port öppnas när provet faller', async (t) => {
  const { server, adresser } = tom(t);
  await assert.rejects(oppnaEfterProv(server, { port: 0, vard: '0.0.0.0', stopp: aldrig() }, async () => {
    assert.equal((server.address() as AddressInfo).address, '127.0.0.1');
    throw new Error('provet föll');
  }), /provet föll/);
  assert.deepEqual([adresser, server.listening], [['127.0.0.1'], false]);
});

// launch 66
test('den publika porten öppnas först när provet är klart', async (t) => {
  const { server } = tom(t);
  const handelser: string[] = [];
  server.on('listening', () => handelser.push((server.address() as AddressInfo).address));
  await oppnaEfterProv(server, { port: 0, vard: '0.0.0.0', stopp: aldrig() }, async (bas) => {
    assert.equal(bas, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    handelser.push('provat');
  });
  assert.deepEqual(handelser, ['127.0.0.1', 'provat', '0.0.0.0']);
});

// launch 79
test('ett stopp under provet öppnar inte den publika porten', async (t) => {
  const { server, adresser } = tom(t);
  const avbrott = new AbortController();
  await assert.rejects(oppnaEfterProv(server, { port: 0, vard: '0.0.0.0', stopp: avbrott.signal }, async () => avbrott.abort()), { name: 'AbortError' });
  assert.deepEqual([adresser, server.listening], [['127.0.0.1'], false]);
});

// launch 88
test('en fråga som inte får svar i tid bryts, och felet säger inget om svaret', async (t) => {
  const { server } = tom(t);
  server.removeAllListeners('request').on('request', (_fraga, ut: http.ServerResponse) => void ut.writeHead(200).write('hemligt-svar'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const borjan = performance.now();
  await assert.rejects(fragaStatus(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { vag: '/halsa' }, 50),
    (fel: Error) => !JSON.stringify([fel.message, { ...fel }]).includes('hemligt-svar'));
  assert.ok(performance.now() - borjan < 2_000);
});

test('processen öppnar inte den publika porten när den egna servern svarar fel', { timeout: 20_000 }, async (t) => {
  t.mock.method(process.stderr, 'write', () => true);
  const { server, adresser } = tom(t);
  const steg: string[] = [];
  const slutkod = await kor([], {
    ...INGRESSMILJO, PORT: String(await ledigPort()), SPELSERVER_DATABAS_URL: ['postgresql://spelserver', 'hemligt@db.example.test/spel?sslmode=verify-full'].join(':'),
  }, {
    skapaPool: () => ({ ...sparradPool(), end: async () => void steg.push('databasen stängd') }), provaDatabasen: async () => {},
    skapaSpelserver: () => ({
      server, halsa: () => ({ lever: true, klar: true, commit: null, coreSha: null }),
      starta: async () => void steg.push('startad'), stang: async () => void steg.push('stängd'),
    }),
    provaServern: async (bas, ingress) => {
      assert.match(bas, /^http:\/\/127\.0\.0\.1:\d+$/);
      assert.equal(ingress.publikAdress, INGRESS.publikAdress);
      steg.push('prövad');
      throw new StartFel('egen_server', 'halsa', '500');
    },
  });
  assert.equal(slutkod, 1);
  assert.deepEqual(steg, ['startad', 'prövad', 'stängd', 'databasen stängd']);
  assert.deepEqual(adresser, ['127.0.0.1']);
  assert.equal(server.listening, false);
});

// launch 97
test('en uppgraderad förbindelse på den öppnade servern håller inte stoppet längre än sin tid', async (t) => {
  const { server } = tom(t);
  let serverns: Socket | undefined;
  server.on('upgrade', (_fraga, uttag) => {
    serverns = uttag as Socket;
    uttag.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
  });
  await oppnaEfterProv(server, { port: 0, vard: '127.0.0.1', stopp: aldrig() }, async () => {});
  const klienten = connect((server.address() as AddressInfo).port, '127.0.0.1');
  t.after(() => klienten.destroy());
  klienten.on('error', () => {});
  klienten.write('GET /bord HTTP/1.1\r\nHost: prov.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
  await once(klienten, 'data');
  const bruten = once(klienten, 'close');
  const borjan = performance.now();
  await stangServern(server, 40);
  await bruten;
  assert.ok(performance.now() - borjan < 2_000);
  assert.equal(serverns?.destroyed, true);
});

// Poolen -------------------------------------------------------------------------------------------------------------

test('processens pool ger upp en fråga utan svar: senare än serverns gränser, och två väntningar ryms i stoppet', async (t) => {
  const pool = oppnaPool(['postgresql://spelserver', 'hemligt@db.example.test/spel?sslmode=verify-full'].join(':'));
  t.after(() => pool.end());
  // Drivrutinens egen klocka per fråga. Poolen ansluter först vid en fråga, så provet rör ingen databas.
  assert.equal((pool as unknown as { options: { query_timeout?: number } }).options.query_timeout, LANGSTA_SVAR_MS);
  // En frisk fråga får sitt svar eller sitt fel från servern först. En transaktion utan svar tar satsen och dess ROLLBACK.
  assert.ok(LANGSTA_SVAR_MS > Math.max(SPELGRANSER.satsMs, SPELGRANSER.lasMs) && 2 * LANGSTA_SVAR_MS < TIDER.korningMs, String(LANGSTA_SVAR_MS));
});

// Slumpen ------------------------------------------------------------------------------------------------------------

test('processen kopplar in den säkra slumpen, och ingen annan fil läser den', async () => {
  let slump: RandomPort | undefined;
  const slutkod = await kor([], {
    ...INGRESSMILJO, PORT: '4712', SPELSERVER_DATABAS_URL: ['postgresql://spelserver', 'hemligt@db.example.test/spel?sslmode=verify-full'].join(':'),
    // Inget i miljön kan byta den.
    SLUMP: 'seeded', SEED: '1', NODE_ENV: '',
  }, {
    skapaPool: () => sparradPool(), provaDatabasen: async () => {},
    skapaSpelserver: (beroenden) => {
      ({ slump } = beroenden);
      throw new Error('provet är klart');
    },
  });
  assert.equal(slutkod, 1);
  assert.deepEqual([slump?.rng().mode, slump?.allowDeterministic], ['secure', undefined]);
  assert.notEqual(slump?.nonce(), slump?.nonce());
  assert.notEqual(slump?.uuid(), slump?.uuid());

  const filer = globSync(['*.ts', 'kanal/*.ts'], { cwd: ROT });
  const lasare = filer.filter((fil) => /@scout\/grund-slump\/(?:kalla|generator)/.test(readFileSync(join(ROT, fil), 'utf8')));
  assert.deepEqual(lasare, ['start.ts']);
  const starten = readFileSync(join(ROT, 'start.ts'), 'utf8');
  assert.match(starten, /^import \{ secureRandom \} from '@scout\/grund-slump\/kalla';$/m);
  // Oförändrad: inget läggs runt den och inget byts ut i den.
  assert.deepEqual(starten.match(/\bsecureRandom\b.*/g), ["secureRandom } from '@scout/grund-slump/kalla';", 'secureRandom(), klocka: { nu: Date.now },']);
});

test('processen startar utan kärnans summa, men skriver en rad om varför den saknas', async (t) => {
  const rader: unknown[] = [];
  const skriv = process.stdout.write.bind(process.stdout);
  // Provkörningen skriver till samma ström, så bara serverns egna rader tas undan.
  t.mock.method(process.stdout, 'write', ((bit: string | Uint8Array, ...resten: never[]) => {
    if (typeof bit !== 'string' || !bit.startsWith('{"slag":')) return skriv(bit, ...resten);
    rader.push(JSON.parse(bit));
    return true;
  }) as typeof process.stdout.write);
  t.mock.method(process.stderr, 'write', () => true);
  let karnsumma: string | null | undefined;
  await kor([], {
    ...INGRESSMILJO, PORT: '4714', SPELSERVER_DATABAS_URL: ['postgresql://spelserver', 'hemligt@db.example.test/spel?sslmode=verify-full'].join(':'),
  }, {
    skapaPool: () => sparradPool(), provaDatabasen: async () => {},
    raknaKarnsumma: (logga) => raknaKarnsumma(logga, join(tmpdir(), 'scout-finns-inte')),
    skapaSpelserver: (beroenden) => {
      ({ karnsumma } = beroenden);
      throw new Error('provet är klart');
    },
  });
  assert.equal(karnsumma, null, 'starten kom inte förbi summan');
  assert.deepEqual(rader.filter((rad) => !/^(?:start|stopp)$/.test((rad as { slag: string }).slag)), [{ slag: 'karnsumma_saknas', kod: 'ENOENT' }]);
});

// Hela processen -----------------------------------------------------------------------------------------------------

/** Slutraden och det som processen skrev. Barnet säger det bara i felet om en rad som inte kom. */
async function slutet(barn: ReturnType<typeof startaBarn>): Promise<string> {
  return barn.rad(/raden som inte finns/, 30_000).then(() => assert.fail('raden fanns'), (fel: Error) => fel.message);
}

test('hela processen: startar mot databasen, släpper in en spelare och stängs i ordning', { timeout: 180_000 }, async (t) => {
  const bas = await nyBas(t);
  const mapp = mkdtempSync(join(tmpdir(), 'scout-spelserver-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const [certifikat, stoppfil] = [join(mapp, 'ca.pem'), join(mapp, 'stopp')];
  writeFileSync(certifikat, bas.ca);
  const port = await ledigPort();
  const adress = bas.adress('spelserver');
  const commit = 'b'.repeat(40);
  const barn = startaBarn(t, join(import.meta.dirname, 'avstangning-process.ts'), {
    env: {
      ...INGRESSMILJO, PORT: String(port), SPELSERVER_DATABAS_URL: adress, SPELSERVER_DATABAS_NAMN: bas.namn, SPELSERVER_COMMIT: commit,
      NODE_EXTRA_CA_CERTS: certifikat, PROV_LAGE: 'riktig', PROV_STOPPFIL: stoppfil,
    },
  });
  // Barnet ska vara borta innan databasen stängs, också när provet faller.
  bas.servrar.add(() => barn.doda());
  await barn.rad(/"steg":"lyssna","utfall":"klar"/, 60_000);

  const [halsan] = (await once(http.get({ host: '127.0.0.1', port, path: '/halsa', headers: { host: new URL(MOTOR).host }, agent: false }), 'response')) as [http.IncomingMessage];
  assert.deepEqual(JSON.parse(Buffer.concat(await halsan.toArray()).toString()), { lever: true, klar: true, commit, coreSha: raknaKarnsumma(() => {}) });

  const cookie = (await provaktor(bas, 'a1')).huvuden.get('cookie')!;
  // Processen går på riktig tid, och fixturens sessioner är från 2030.
  await bas.admin.query("UPDATE identity.sessions SET expires_at = now() + interval '1 day'");
  const vag = `/shared-room/${ID.bord.oppet}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}${vag}`, [], {
    headers: signeradFraga(vag, { huvuden: { cookie } }).huvuden, followRedirects: false, perMessageDeflate: false, handshakeTimeout: 10_000, maxPayload: 1 << 20,
  });
  const stangd = once(ws, 'close') as Promise<[number, Buffer]>;
  const [ram] = (await Promise.race([once(ws, 'message'), stangd])) as [Buffer | number];
  assert.equal(JSON.parse(ram.toString()).roomId, ID.bord.oppet);

  writeFileSync(stoppfil, '');
  assert.equal((await stangd)[0], 1012);
  const utdata = await slutet(barn);
  assert.match(utdata, /avslutades \(0\)/);
  const stegen = [...utdata.matchAll(/"slag":"(start|stopp)","steg":"(\w+)","utfall":"(\w+)"/g)].map(([, slag, steg, utfall]) => `${slag} ${steg} ${utfall}`);
  assert.deepEqual(stegen, ['start miljo klar', 'start databas klar', 'start korning klar', 'start lyssna klar', 'stopp allt klar']);
  // startaBarn maskar det som stod i miljön, så här syns bara det som inte kom därifrån.
  for (const hemligt of [cookie.split('=')[1]!, ID.spelare.a1, new URL(adress).password]) assert.equal(utdata.includes(hemligt), false);
});

test('processen slutar med 1 och säger bara orsaken när starten nekas', { timeout: 180_000 }, async (t) => {
  const bas = await nyBas(t);
  const start = async (env: Record<string, string>): Promise<string> =>
    slutet(startaBarn(t, join(ROT, 'start.ts'), { env: { ...INGRESSMILJO, PORT: String(await ledigPort()), ...env } }));
  for (const [env, orsak] of [
    [{}, 'miljo_saknas: SPELSERVER_DATABAS_URL'],
    [{ SPELSERVER_DATABAS_URL: bas.adress('migrator') }, 'databas_fel_roll: SPELSERVER_DATABAS_URL'],
    [{ SPELSERVER_DATABAS_URL: bas.adress('spelserver'), SPELSERVER_DATABAS_NAMN: 'annan' }, 'databas_fel_namn: SPELSERVER_DATABAS_NAMN'],
    // Utan NODE_EXTRA_CA_CERTS är provdatabasens certifikat okänt.
    [{ SPELSERVER_DATABAS_URL: bas.adress('spelserver') }, 'databas_onadd: SPELSERVER_DATABAS_URL: '],
  ] as const) {
    const utdata = await start(env);
    assert.match(utdata, /avslutades \(1\)/);
    assert.ok(utdata.includes(`Spelservern startade inte. ${orsak}`), `${orsak}\n${utdata}`);
    assert.doesNotMatch(utdata, /postgres(?:ql)?:|"steg":"(?:korning|lyssna)"/);
  }
});

test('--prova säger bara om inställningarna duger, och öppnar varken databasen eller en port', async (t) => {
  t.mock.method(process.stderr, 'write', () => true);
  const skapade: string[] = [];
  const prova = (roll: string): Promise<0 | 1> => kor(['--prova'], {
    ...INGRESSMILJO, PORT: '4713', SPELSERVER_DATABAS_URL: [`postgresql://${roll}`, 'hemligt@db.example.test/spel?sslmode=verify-full'].join(':'),
  }, {
    skapaPool: () => (skapade.push('pool'), sparradPool()), provaDatabasen: async () => {},
    skapaSpelserver: () => {
      skapade.push('server');
      throw new Error('--prova startade servern');
    },
  });
  assert.deepEqual([await prova('spelserver'), await prova('webb')], [0, 1]);
  assert.deepEqual(skapade, []);
});

test('ett felstavat argument startar inget', async (t) => {
  const skrivet: string[] = [];
  t.mock.method(process.stderr, 'write', (text: string) => (skrivet.push(text), true));
  assert.equal(await kor(['--prov'], {}), 1);
  assert.deepEqual(skrivet, ['Spelservern startade inte. okant_argument\n']);
});
