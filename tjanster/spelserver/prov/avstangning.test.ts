// Ordningen vid stopp: körningen och HTTP samtidigt, sedan databasen, som aldrig stängs under en körning som inte är klar.
// Siffran är raden i det gamla provet: shutdown är ops/cloud/test, server-shutdown är test/delivery.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http, { createServer, type Server, type ServerResponse } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { startaBarn } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { foljForbindelser, stangIOrdning, stangServern, TIDER } from '../avstangning.ts';
import { INGRESSMILJO } from './hjalp.ts';
import { nyBas, startaSpelserver } from './starta.ts';

async function lyssnande(t: TestContext, svara?: http.RequestListener): Promise<{ server: Server; port: number }> {
  const server = createServer(svara);
  foljForbindelser(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => stangServern(server, 0));
  return { server, port: (server.address() as AddressInfo).port };
}

/** En förbindelse som är uppgraderad. Servern svarar 101 och gör sedan inget mer. */
async function uppgraderad(t: TestContext, server: Server, port: number): Promise<{ serverns: Socket; klienten: Socket }> {
  const kom = once(server, 'upgrade') as Promise<[unknown, Socket]>;
  server.on('upgrade', (_fraga, uttag) => uttag.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'));
  const klienten = connect(port, '127.0.0.1');
  t.after(() => klienten.destroy());
  klienten.on('error', () => {});
  klienten.write('GET /bord HTTP/1.1\r\nHost: prov.test\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
  await once(klienten, 'data');
  return { serverns: (await kom)[1], klienten };
}

const status = async (port: number): Promise<{ status: number; text: string }> => {
  const [svar] = (await once(http.get({ host: '127.0.0.1', port, agent: false }), 'response')) as [http.IncomingMessage];
  return { status: svar.statusCode!, text: Buffer.concat(await svar.toArray()).toString() };
};

// Tiderna ------------------------------------------------------------------------------------------------------------

// shutdown 36
test('det längsta stoppet ryms i värdens 90 sekunder', () => {
  assert.deepEqual(TIDER, { korningMs: 60_000, httpMs: 5_000, databasMs: 10_000 });
  assert.ok(TIDER.korningMs + TIDER.httpMs + TIDER.databasMs < 90_000);
});

// Den riktiga processen ----------------------------------------------------------------------------------------------

/** Processen startas som värden gör det, med en port som är ledig just nu. */
async function starta(t: TestContext, lage: string, signaler = ''): Promise<ReturnType<typeof startaBarn>> {
  const { server, port } = await lyssnande(t);
  await stangServern(server, 0);
  return startaBarn(t, join(import.meta.dirname, 'avstangning-process.ts'), {
    env: {
      ...INGRESSMILJO, PROV_LAGE: lage, PROV_SIGNALER: signaler, PORT: String(port),
      SPELSERVER_DATABAS_URL: ['postgresql://spelserver', 'hemligt-prov@db.example.test/spel?sslmode=verify-full'].join(':'),
    },
  });
}

// shutdown 42, slingan
// Varje signal ska räcka för sig, och den andra får inte ge ett stopp till.
for (const [signaler, lage, vantat] of [
  ['SIGTERM SIGTERM', 'klar', { rad: /"steg":"allt","utfall":"klar"/, slut: /avslutades \(0\)/, databas: true }],
  ['SIGINT SIGINT', 'fastnar', { rad: /"steg":"korning","utfall":"fastnade"/, slut: /avslutades \(1\)/, databas: false }],
  ['SIGTERM SIGINT', 'kastar', { rad: /"steg":"korning","utfall":"fastnade"/, slut: /avslutades \(1\)/, databas: true }],
] as const) {
  test(`${signaler} till processen när körningen ${lage}`, async (t) => {
    const barn = await starta(t, lage, signaler);
    await barn.rad(vantat.rad, 20_000);
    // Raden finns aldrig. Felet säger hur processen slutade och vad den hade skrivit.
    const { message } = await barn.rad(/raden som inte finns/).then(() => assert.fail('raden fanns'), (fel: Error) => fel);
    assert.match(message, vantat.slut);
    const rader = message.split('\n');
    const plats = (rad: string): number => rader.indexOf(rad);
    assert.ok(plats('publik port öppen') > plats('prov klart') && plats('prov klart') > plats('körningen startad'), message);
    assert.ok(plats('körningen stängs') > plats('publik port öppen'), message);
    assert.equal(rader.filter((rad) => rad === 'körningen stängs').length, 1, 'två signaler gav två stopp');
    assert.equal(rader.includes('databasen stängd'), vantat.databas, message);
    if (lage === 'klar') assert.ok(plats('databasen stängd') > plats('körningen klar'), message);
  });
}

for (const [lage, vantad] of [['faller', '23505'], ['faller_utan_kod', 'TypeError']] as const) {
  test(`ett fel som ingen fångar avslutar processen utan att skriva ut det: ${lage}`, async (t) => {
    const barn = await starta(t, lage);
    const rad = await barn.rad(/^Spelservern föll\./, 20_000);
    assert.equal(rad, `Spelservern föll. ${vantad}`);
    const { message } = await barn.rad(/raden som inte finns/).then(() => assert.fail('raden fanns'), (fel: Error) => fel);
    assert.match(message, /avslutades \(1\)/);
    assert.doesNotMatch(message, /hemlig-rad|duplicate|Spelaren|5d1f0b7e|12500|__Host/);
  });
}

// Ordningen ----------------------------------------------------------------------------------------------------------

// shutdown 96
test('lyssnaren och körningen stängs tillsammans, och ett andra stopp gör inget', async (t) => {
  const { server } = await lyssnande(t);
  let korningen = 0;
  const val = { server, stangKorning: async () => void korningen++, stangDatabas: async () => {} };
  assert.deepEqual(await stangIOrdning(val), { klar: true });
  assert.deepEqual([server.listening, korningen], [false, 1]);
  await stangServern(server, 1_000);
  assert.equal(server.listening, false);
});

// server-shutdown 19
test('HTTP slutar lyssna genast, och databasen stängs först när körningen är klar', async (t) => {
  const { server } = await lyssnande(t);
  const handelser: string[] = [];
  const { promise: sparat, resolve: spara } = Promise.withResolvers<void>();
  const stopp = stangIOrdning({
    server,
    stangKorning: async () => {
      handelser.push('körningen stängs');
      await sparat;
      handelser.push('körningen klar');
    },
    stangDatabas: async () => void handelser.push('databasen'),
  });
  await vanta(50);
  assert.equal(server.listening, false);
  assert.deepEqual(handelser, ['körningen stängs']);
  spara();
  assert.deepEqual(await stopp, { klar: true });
  assert.deepEqual(handelser, ['körningen stängs', 'körningen klar', 'databasen']);
});

// server-shutdown 47
test('en server som redan är stängd, eller aldrig har lyssnat, stoppar inte de andra stegen', async () => {
  for (const lyssnade of [true, false]) {
    const server = createServer();
    if (lyssnade) {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      await stangServern(server, 1_000);
    }
    const steg: string[] = [];
    assert.deepEqual(await stangIOrdning({
      server, stangKorning: async () => void steg.push('körningen'), stangDatabas: async () => void steg.push('databasen'),
    }), { klar: true });
    assert.deepEqual(steg, ['körningen', 'databasen']);
  }
});

// server-shutdown 65
test('ett fel i körningen eller databasen ger ett nej, och varje steg körs ändå en gång', async (t) => {
  const fel = (): Promise<never> => Promise.reject(new Error('hemligt fel'));
  const kastar = (): never => {
    throw new Error('hemligt fel');
  };
  for (const [korning, databas, fastnade] of [[fel, fel, 'korning'], [kastar, fel, 'korning'], [async () => {}, fel, 'databas']] as const) {
    const { server } = await lyssnande(t);
    const steg: string[] = [];
    const utfall = await stangIOrdning({
      server,
      stangKorning: () => (steg.push('körningen'), korning()),
      stangDatabas: () => (steg.push('databasen'), databas()),
    });
    assert.deepEqual(utfall, { klar: false, fastnade });
    assert.deepEqual(steg, ['körningen', 'databasen']);
  }
});

// server-shutdown 80
test('ett pågående anrop hinner få sitt svar innan databasen stängs', async (t) => {
  const handelser: string[] = [];
  let ut: ServerResponse | undefined;
  const { server, port } = await lyssnande(t, (_fraga, svar) => {
    ut = svar;
    server.emit('anropet');
  });
  const inne = once(server, 'anropet');
  const svaret = status(port);
  await inne;
  const stopp = stangIOrdning({
    server,
    stangKorning: async () => {
      handelser.push('körningen stängs');
      setTimeout(() => {
        handelser.push('svaret');
        ut!.end('klart');
      }, 100);
    },
    stangDatabas: async () => void handelser.push('databasen'),
  });
  assert.deepEqual(await svaret, { status: 200, text: 'klart' });
  assert.deepEqual(await stopp, { klar: true });
  assert.deepEqual(handelser, ['körningen stängs', 'svaret', 'databasen']);
});

// server-shutdown 123
test('en uppgraderad förbindelse lever tills körningen är klar, och är bruten före databasen', async (t) => {
  const { server, port } = await lyssnande(t);
  const { serverns } = await uppgraderad(t, server, port);
  const brutna: boolean[] = [];
  const utfall = await stangIOrdning({
    server,
    stangKorning: async () => {
      await vanta(200);
      brutna.push(serverns.destroyed);
    },
    stangDatabas: async () => void brutna.push(serverns.destroyed),
  }, { httpMs: 20 });
  assert.deepEqual(utfall, { klar: true });
  assert.deepEqual(brutna, [false, true]);
});

// server-shutdown 148
test('hinner körningen inte klart stängs inte databasen', async (t) => {
  const { server } = await lyssnande(t);
  const { promise: sparat, resolve: spara } = Promise.withResolvers<void>();
  let databasen = 0;
  const utfall = await stangIOrdning({ server, stangKorning: () => sparat, stangDatabas: async () => void databasen++ }, { korningMs: 30 });
  assert.deepEqual(utfall, { klar: false, fastnade: 'korning' });
  assert.equal(server.listening, false);
  spara();
  await vanta(20);
  assert.equal(databasen, 0, 'körningen kan fortfarande spara');
});

test('ett anrop som aldrig får sitt svar bryts, och databasen som hänger rapporteras', async (t) => {
  const { server, port } = await lyssnande(t, () => server.emit('anropet'));
  const inne = once(server, 'anropet');
  const brutet = assert.rejects(status(port), { code: 'ECONNRESET' });
  await inne;
  const borjan = performance.now();
  const utfall = await stangIOrdning(
    { server, stangKorning: async () => {}, stangDatabas: () => new Promise(() => {}) }, { httpMs: 50, databasMs: 50 },
  );
  await brutet;
  assert.deepEqual(utfall, { klar: false, fastnade: 'databas' });
  assert.ok(performance.now() - borjan < 5_000);
});

/** Ett kommando som väntar på bordets lås när stoppet börjar. slapp släpper låset. */
async function vantandeKommando(t: TestContext) {
  const bas = await nyBas(t);
  const { spelserver, fraga } = await startaSpelserver(t, bas);
  const cookie = (await provaktor(bas, 'a1')).huvuden.get('cookie')!;
  const las = await bas.admin.connect();
  let hallet = true;
  const slapp = async (): Promise<void> => {
    if (!hallet) return;
    hallet = false;
    await las.query('ROLLBACK');
    las.release();
  };
  bas.servrar.add(slapp);
  await las.query('BEGIN');
  await las.query('SELECT 1 FROM play.tables WHERE id = $1 FOR UPDATE', [ID.bord.oppet]);
  const svaret = fraga(`/api/shared-room/${ID.bord.oppet}/command`, {
    huvuden: { cookie }, kropp: { op: 'join', commandId: '00000000-0000-4000-9000-000000000001', memberGen: 0, seats: [0], seatGens: { 0: 0 } },
  });
  // Utan den fäller ett brutet svar processen innan provet har hunnit läsa det.
  svaret.catch(() => {});
  const vantar = 'SELECT count(*)::int AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = $1 AND usename = $2';
  while ((await bas.admin.query<{ antal: number }>(vantar, ['Lock', 'spelserver'])).rows[0]!.antal === 0) await vanta(20);
  const kvitton = async (): Promise<number> =>
    (await bas.admin.query<{ antal: number }>('SELECT count(*)::int AS antal FROM play.table_receipts')).rows[0]!.antal;
  return { spelserver, svaret, slapp, kvitton };
}

test('ett pågående kommando hinner klart under stoppet, och databasen stängs efter det', { timeout: 120_000 }, async (t) => {
  const { spelserver, svaret, slapp, kvitton } = await vantandeKommando(t);
  const kvittonVidDatabasen: number[] = [];
  const stopp = stangIOrdning({
    server: spelserver.server, stangKorning: () => spelserver.stang(), stangDatabas: async () => void kvittonVidDatabasen.push(await kvitton()),
  });
  await vanta(300);
  assert.deepEqual([kvittonVidDatabasen, spelserver.server.listening], [[], false]);
  await slapp();
  assert.equal((await svaret).status, 200);
  assert.deepEqual(await stopp, { klar: true });
  assert.deepEqual(kvittonVidDatabasen, [1], 'databasen stängdes före kommandot');
});

test('ett kommando som inte hinner klart håller databasen öppen', { timeout: 120_000 }, async (t) => {
  const { spelserver, svaret, slapp } = await vantandeKommando(t);
  let databasen = 0;
  const utfall = await stangIOrdning(
    { server: spelserver.server, stangKorning: () => spelserver.stang(), stangDatabas: async () => void databasen++ }, { korningMs: 300, httpMs: 100 },
  );
  assert.deepEqual([utfall, databasen], [{ klar: false, fastnade: 'korning' }, 0]);
  await assert.rejects(svaret, { code: 'ECONNRESET' });
  // Databasen är öppen, så kommandot kan avslutas i stället för att brytas mitt i. Böckerna prövas efter provet.
  await slapp();
  await spelserver.stang();
});

// Lyssnaren ----------------------------------------------------------------------------------------------------------

test('stangServern bryter också en uppgraderad förbindelse, men först efter sin tid', async (t) => {
  const { server, port } = await lyssnande(t);
  const { serverns, klienten } = await uppgraderad(t, server, port);
  const bruten = once(klienten, 'close');
  const stopp = stangServern(server, 150);
  await vanta(50);
  assert.equal(serverns.destroyed, false);
  await Promise.all([stopp, bruten]);
  assert.equal(serverns.destroyed, true);
});

test('en förbindelse som blir ledig under stoppet håller det inte kvar', async (t) => {
  const { server, port } = await lyssnande(t, (_fraga, svar) => {
    server.emit('anropet');
    setTimeout(() => svar.end('klart'), 100);
  });
  server.keepAliveTimeout = 120_000;
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  const inne = once(server, 'anropet');
  const svaret = once(http.get({ host: '127.0.0.1', port, agent }), 'response') as Promise<[http.IncomingMessage]>;
  await inne;
  const borjan = performance.now();
  const stopp = stangServern(server, 10_000);
  (await svaret)[0].resume();
  await stopp;
  assert.ok(performance.now() - borjan < 5_000, 'väntade på en ledig förbindelse');
});
