// Starten nekas av fel databas och av en server som släpper in fel anrop, och orsaken bär aldrig en adress. Siffran är raden
// i det gamla provet, ops/cloud/test/container-entry.test.mjs. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { type Databaspool, skapaPool } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { foljForbindelser, stangServern } from '../avstangning.ts';
import { StartFel, type Startmiljo } from '../miljo.ts';
import { DATABASFILER, fragaStatus, provaDatabasadressen, provaDatabasen, provaServern, startorsak } from '../startkontroll.ts';
import { SPRITES } from './bildhjalp.ts';
import { INGRESS, MOTOR, sparradPool } from './hjalp.ts';

const LOSENORD = 'hemligt-provlosenord';
const VARD = 'db-prov.example.test';
const adress = (val: { roll?: string; vard?: string; databas?: string; lage?: string } = {}): string =>
  `postgresql://${val.roll ?? 'spelserver'}:${LOSENORD}@${val.vard ?? VARD}/${val.databas ?? 'spel'}${val.lage === undefined ? '' : `?sslmode=${val.lage}`}`;
const miljon = (databas: Partial<Startmiljo['databas']>): Startmiljo => ({
  port: 4710, vard: '127.0.0.1', produktion: false, ingress: INGRESS, commit: null,
  databas: { adress: adress({ lage: 'verify-full' }), vantadVard: null, vantatNamn: null, ...databas },
});
const fel = (kod: string, variabel: string) => (fanget: unknown): true => {
  assert.ok(fanget instanceof StartFel, String(fanget));
  assert.deepEqual([fanget.kod, fanget.variabel, fanget.message], [kod, variabel, `${kod}: ${variabel}`]);
  return true;
};

// Adressen -----------------------------------------------------------------------------------------------------------

// container-entry 35
test('en adress som inte kräver ett prövat certifikat nekas innan databasen nås', async () => {
  for (const lage of ['require', 'verify-ca', 'verify-full']) assert.doesNotThrow(() => provaDatabasadressen(miljon({ adress: adress({ lage }) })));
  for (const lage of [undefined, 'disable', 'allow', 'prefer', 'no-verify']) {
    const pool = sparradPool();
    await assert.rejects(provaDatabasen(pool, miljon({ adress: adress({ lage }) })), fel('miljo_ogiltig', 'SPELSERVER_DATABAS_URL'), String(lage));
    assert.deepEqual(pool.fragor, []);
  }
});

test('fel roll, fel värd och fel databas nekas var för sig innan databasen nås', async () => {
  const ratt = { adress: adress({ lage: 'verify-full' }), vantadVard: VARD, vantatNamn: 'spel' };
  assert.doesNotThrow(() => provaDatabasadressen(miljon(ratt)));
  for (const [val, kod, variabel] of [
    ...['migrator', 'webb', 'spelserver2', 'SPELSERVER'].map((roll) => [{ roll }, 'databas_fel_roll', 'SPELSERVER_DATABAS_URL'] as const),
    ...['annan.example.test', `x${VARD}`, `${VARD}.ond.test`, 'db.example.test'].map((vard) => [{ vard }, 'databas_fel_vard', 'SPELSERVER_DATABAS_VARD'] as const),
    ...['annan', 'spel2', 'Spel'].map((databas) => [{ databas }, 'databas_fel_namn', 'SPELSERVER_DATABAS_NAMN'] as const),
  ]) {
    const pool = sparradPool();
    await assert.rejects(provaDatabasen(pool, miljon({ ...ratt, adress: adress({ lage: 'verify-full', ...val }) })), fel(kod, variabel), JSON.stringify(val));
    assert.deepEqual(pool.fragor, []);
  }
  // Utan de två variablerna, på en egen dator, jämförs bara rollen.
  assert.doesNotThrow(() => provaDatabasadressen(miljon({ adress: adress({ vard: 'annan.example.test', databas: 'annan', lage: 'verify-full' }) })));
});

test('poolerns tillägg i värdens första led räknas inte, men bara där och bara det', () => {
  const prova = (vard: string) => () => provaDatabasadressen(miljon({ adress: adress({ vard, lage: 'verify-full' }), vantadVard: VARD }));
  assert.doesNotThrow(prova('db-prov-pooler.example.test'));
  for (const vard of ['db-prov.example-pooler.test', 'db-prov-pooler-pooler.example.test', 'db-prov-poolers.example.test', 'pooler-db-prov.example.test']) {
    assert.throws(prova(vard), { kod: 'databas_fel_vard' }, vard);
  }
});

// Databasen ----------------------------------------------------------------------------------------------------------

test('en databas utan någon av de åtta filerna nekas, och bara numret följer med', async (t) => {
  const databas = await nyProvdatabas(t);
  const pool = databas.som('spelserver');
  const miljo = miljon({ adress: databas.adress('spelserver'), vantadVard: new URL(databas.adress('spelserver')).hostname, vantatNamn: databas.namn });
  await provaDatabasen(pool, miljo);

  assert.deepEqual(DATABASFILER, [1, 10, 11, 30, 32, 33, 40, 75]);
  await databas.admin.query('ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER');
  for (const nummer of [1, 10, 11, 30, 32, 33, 40, 75]) {
    const { rows: [rad] } = await databas.admin.query('DELETE FROM ops.schema_migrations WHERE version = $1 RETURNING *', [nummer]);
    assert.ok(rad, `fil ${nummer} var inte körd`);
    await assert.rejects(provaDatabasen(pool, miljo), {
      name: 'StartFel', kod: 'databas_fel_schema',
      message: `databas_fel_schema: SPELSERVER_DATABAS_URL: Schemat saknar version ${String(nummer).padStart(3, '0')}. Kör installationen.`,
    });
    const falt = Object.keys(rad);
    await databas.admin.query(
      `INSERT INTO ops.schema_migrations (${falt.join(', ')}) VALUES (${falt.map((_, plats) => `$${plats + 1}`).join(', ')})`, Object.values(rad),
    );
  }
  await provaDatabasen(pool, miljo);

  const tom = await nyProvdatabas(t, { tom: true });
  await assert.rejects(provaDatabasen(tom.som('spelserver'), miljo), { kod: 'databas_fel_schema' });
});

test('glömskans kö krävs bara när Sprites är på', async (t) => {
  const databas = await nyProvdatabas(t);
  const pool = databas.som('spelserver');
  const utan = miljon({ adress: databas.adress('spelserver') });
  const med: Startmiljo = { ...utan, sprites: SPRITES };
  await provaDatabasen(pool, med);
  await databas.admin.query('ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER');
  await databas.admin.query('DELETE FROM ops.schema_migrations WHERE version = 76');
  await provaDatabasen(pool, utan);
  await assert.rejects(provaDatabasen(pool, med), { kod: 'databas_fel_schema', message: /Schemat saknar version 076\./ });
});

test('ett certifikat som ingen känner till nekas av den riktiga poolen', async (t) => {
  const databas = await nyProvdatabas(t);
  const riktig = databas.adress('spelserver');
  // Utan databasens certifikatutfärdare, som när en annan server svarar på samma adress.
  const pool: Databaspool = skapaPool({ adress: riktig, max: 1 });
  try {
    await assert.rejects(provaDatabasen(pool, miljon({ adress: riktig })), (fanget: StartFel) => {
      assert.equal(fanget.kod, 'databas_onadd');
      assert.match(fanget.message, /^databas_onadd: SPELSERVER_DATABAS_URL: [A-Z_]*(?:CERT|ISSUER|SIGNATURE)[A-Z_]*$/);
      return true;
    });
  } finally {
    await pool.end();
  }
});

// Den egna servern ---------------------------------------------------------------------------------------------------

type Utbyte = (fraga: IncomingMessage) => number | null;

/** En server som svarar rätt på varje fråga, utom där utbytet säger något annat. */
async function server(t: TestContext, utbyte: Utbyte = () => null): Promise<string> {
  const ratt = (fraga: IncomingMessage): number => {
    if (fraga.headers.host !== new URL(MOTOR).host) return 421;
    if (fraga.url === '/halsa') return 200;
    return fraga.headers['x-scout-hemlighet'] === INGRESS.hemlighet ? 401 : 421;
  };
  const den = createServer((fraga, ut) => ut.writeHead(utbyte(fraga) ?? ratt(fraga)).end('hemligt-svar'));
  foljForbindelser(den);
  den.on('upgrade', (fraga, uttag) => {
    const status = utbyte(fraga) ?? ratt(fraga);
    if (status === 101) uttag.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    else uttag.end(`HTTP/1.1 ${status} Nej\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  });
  den.listen(0, '127.0.0.1');
  await once(den, 'listening');
  t.after(() => stangServern(den, 0));
  return `http://127.0.0.1:${(den.address() as AddressInfo).port}`;
}

test('varje fråga till den egna servern måste få precis sitt svar', async (t) => {
  const fragor: string[] = [];
  await provaServern(await server(t, (fraga) => (fragor.push(`${fraga.method} ${fraga.url}`), null)), INGRESS);
  assert.equal(fragor.length, 7);

  const signerad = (fraga: IncomingMessage): boolean => fraga.headers['x-scout-hemlighet'] !== undefined;
  const den = (vag: string, sign: boolean) => (fraga: IncomingMessage): boolean => fraga.url!.includes(vag) && signerad(fraga) === sign;
  const motorn = (fraga: IncomingMessage): boolean => fraga.headers.host === new URL(MOTOR).host;
  for (const [namn, vilken, status] of [
    ['halsa', (fraga: IncomingMessage) => fraga.url === '/halsa' && motorn(fraga), 503],
    ['okand_vard', (fraga: IncomingMessage) => !motorn(fraga), 200],
    ['osignerat_kommando', den('/command', false), 401],
    ['osignerad_anslutning', (fraga: IncomingMessage) => !signerad(fraga) && fraga.headers.upgrade !== undefined, 101],
    ['kommando_utan_session', den('/command', true), 200],
    ['skobevis_utan_session', den('/skobevis', true), 200],
    ['anslutning_utan_session', (fraga: IncomingMessage) => signerad(fraga) && fraga.headers.upgrade !== undefined, 101],
  ] as const) {
    const bas = await server(t, (fraga) => (vilken(fraga) ? status : null));
    await assert.rejects(provaServern(bas, INGRESS), { name: 'StartFel', kod: 'egen_server', message: `egen_server: ${namn}: ${status}` });
  }
});

test('en server som inte svarar i tid nekas, och inget ur svaret följer med', async (t) => {
  const tyst = createServer((_fraga, ut) => void ut.writeHead(200).write('hemligt-svar'));
  tyst.listen(0, '127.0.0.1');
  await once(tyst, 'listening');
  t.after(() => stangServern(tyst, 0));
  const bas = `http://127.0.0.1:${(tyst.address() as AddressInfo).port}`;
  const borjan = performance.now();
  await assert.rejects(provaServern(bas, INGRESS, 100), { message: 'egen_server: halsa: inget svar' });
  assert.ok(performance.now() - borjan < 5_000);
  await assert.rejects(fragaStatus(bas, { vag: '/halsa' }, 100), (fanget: Error) => !fanget.message.includes('hemligt-svar'));
});

// Orsaken ------------------------------------------------------------------------------------------------------------

// container-entry 51
test('orsaken är en kort rad: koden före texten, och varje adress maskad innan raden kortas', () => {
  const med = (text: string, code?: unknown): Error => Object.assign(new Error(text), { code });
  assert.equal(startorsak(med('listen EADDRINUSE: address already in use 0.0.0.0:10000', 'EADDRINUSE')), 'EADDRINUSE');
  assert.equal(startorsak(med('password authentication failed for user "spelserver"', '28P01')), '28P01');
  assert.equal(startorsak(new StartFel('miljo_saknas', 'PORT')), 'miljo_saknas: PORT');
  const lackt = startorsak(new Error(`når inte ${adress({ lage: 'require' })}\noch inte https://spel.example.test/vag`));
  assert.equal(lackt, 'når inte [adress] och inte [adress]');
  // En kod med mellanslag eller en adress i går aldrig före den maskade texten.
  assert.equal(startorsak(med('fel https://x.test', 'se https://x.test')), 'fel [adress]');
  assert.equal(startorsak(new Error(`${'x'.repeat(500)} https://hemlig.example.test`)), 'x'.repeat(200));
  assert.doesNotMatch(startorsak(new Error(`${'y'.repeat(195)} https://hemlig.example.test`)), /hemlig|http/);
  for (const varde of [undefined, null, '', 'text', {}, new Error('')]) assert.equal(startorsak(varde), 'okant');
});
