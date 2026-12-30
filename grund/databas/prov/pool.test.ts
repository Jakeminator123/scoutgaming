import assert from 'node:assert/strict';
import dns from 'node:dns';
import { once } from 'node:events';
import type { EventEmitter } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { inspect } from 'node:util';
import { nyProvdatabas } from '@scout/prov-databas';
import type { Provdatabas } from '@scout/prov-databas';
import { Client } from 'pg';
import { provaAdress, skapaPool } from '../pool.ts';
import { transaktion } from '../transaktion.ts';
import type { Databaspool, Las, Poolval } from '../typer.ts';

const kod = (vantad: string) => (fel: unknown) => (fel as { code?: unknown }).code === vantad;

/** En adress satt ihop av delar, så att ingen hel inloggning står som en sträng i filen. */
const medInloggning = (roll: string, losenord: string, rest: string, schema = 'postgresql'): string =>
  `${schema}://${[roll, losenord].join(':')}@${rest}`;

/** En egen pool genom skapaPool(), som stängs när provet är slut. */
function oppna(t: TestContext, db: Provdatabas, val: Partial<Poolval> = {}): Databaspool {
  const pool = skapaPool({ adress: db.adress('spelserver'), ca: db.ca, ...val });
  t.after(() => pool.end());
  return pool;
}

test('anslutningen är krypterad, och en inloggning utan TLS nekas', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const pool = oppna(t, db, { namn: 'provnamn' });
  const [rad] = (
    await pool.query(`SELECT s.ssl, current_user AS roll, a.application_name AS namn
      FROM pg_stat_ssl s JOIN pg_stat_activity a USING (pid) WHERE pid = pg_backend_pid()`)
  ).rows;
  assert.deepEqual(rad, { ssl: true, roll: 'spelserver', namn: 'provnamn' });

  const okrypterad = new Client({ connectionString: db.adress('spelserver').split('?')[0]!, ssl: false });
  await assert.rejects(okrypterad.connect(), kod('28000'));
});

test('en server utan TLS får varken roll eller lösenord', async (t) => {
  const mottaget: Buffer[] = [];
  const server = createServer((uttag) => {
    uttag.on('error', () => {});
    uttag.on('data', (data) => {
      mottaget.push(data);
      uttag.write('N');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const pool = skapaPool({ adress: medInloggning('rollen', 'losenordet', `127.0.0.1:${port}/databasen?sslmode=require`) });
  t.after(() => pool.end());
  await assert.rejects(pool.query('SELECT 1'), /SSL/);
  // Bara de åtta byte som frågar efter TLS.
  assert.deepEqual(Buffer.concat(mottaget), Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]));
});

test('fel utfärdare eller fel värdnamn i certifikatet nekas, också med sslmode=require', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const adress = new URL(db.adress('spelserver'));
  adress.searchParams.set('sslmode', 'require');
  const utanCa = skapaPool({ adress: adress.href });
  t.after(() => utanCa.end());
  await assert.rejects(utanCa.query('SELECT 1'), kod('DEPTH_ZERO_SELF_SIGNED_CERT'));

  // Samma server under ett namn som certifikatet inte bär. Namnet slås upp till 127.0.0.1 bara här.
  const sla = dns.lookup as (namn: string, ...resten: unknown[]) => void;
  t.mock.method(dns, 'lookup', (namn: string, ...resten: unknown[]) =>
    sla(namn === 'annat-namn.invalid' ? '127.0.0.1' : namn, ...resten),
  );
  adress.hostname = 'annat-namn.invalid';
  await assert.rejects(oppna(t, db, { adress: adress.href }).query('SELECT 1'), kod('ERR_TLS_CERT_ALTNAME_INVALID'));

  adress.hostname = 'localhost';
  assert.equal((await oppna(t, db, { adress: adress.href }).query('SELECT 1')).rowCount, 1);
});

test('en adress utan TLS-krav eller med en del som saknas nekas utan att visas', () => {
  const hel = medInloggning('hemligroll', 'hemligt', 'hemligvard.invalid:6543/hemligdatabas?sslmode=verify-full');
  assert.deepEqual(provaAdress(hel), { vard: 'hemligvard.invalid', port: 6543, databas: 'hemligdatabas', roll: 'hemligroll' });
  assert.deepEqual(provaAdress(medInloggning('r', 'l', '[::1]/d%20b?sslmode=require&channel_binding=require', 'postgres')), {
    vard: '::1',
    port: 5432,
    databas: 'd b',
    roll: 'r',
  });

  const nekas = [
    hel.replace('verify-full', 'disable'),
    hel.replace('verify-full', 'prefer'),
    hel.replace('verify-full', 'no-verify'),
    hel.replace('?sslmode=verify-full', ''),
    hel.replace('hemligroll', ''),
    hel.replace(':hemligt@', '@'),
    hel.replace('hemligdatabas', ''),
    hel.replace('hemligvard.invalid:6543', ''),
    hel.replace('postgresql', 'https'),
    hel.replace('hemligvard.invalid', '%2Fhemlig%2Fsocket'),
    hel.replace('hemligt@', 'hemligt%@'),
    `${hel}#hemligt`,
    // Varje inställning som drivrutinen annars hade läst och som ändrar värden eller TLS-kontrollen.
    `${hel}&host=hemlig.invalid`,
    `${hel}&ssl=0`,
    `${hel}&uselibpqcompat=true`,
    `${hel}&sslrootcert=hemlig`,
    'hemligt',
    '',
  ];
  for (const adress of nekas) {
    for (const forsok of [() => provaAdress(adress), () => skapaPool({ adress })]) {
      assert.throws(forsok, (fel) => {
        assert.match(String(fel), /^Error: Databasens adress /);
        assert.doesNotMatch(inspect(fel, { showHidden: true }), /hemlig/i);
        return true;
      });
    }
  }
});

test('poolen skriver inte ut lösenordet', async () => {
  const pool = skapaPool({ adress: medInloggning('roll', 'hemligt', 'vard.invalid/databas?sslmode=verify-full') });
  assert.doesNotMatch(inspect(pool, { depth: 9 }) + JSON.stringify(pool), /hemligt/);
  await pool.end();
});

test('högst åtta anslutningar öppnas, och resten väntar på sin tur', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const pool = oppna(t, db, { namn: 'atta' });
  const antal = async (): Promise<unknown> =>
    (await db.admin.query("SELECT count(*) AS n FROM pg_stat_activity WHERE application_name = 'atta'")).rows[0]?.n;

  const klienter = await Promise.all(Array.from({ length: 8 }, () => pool.connect()));
  try {
    let nionde = false;
    const vantar = pool.query('SELECT 1').then(() => (nionde = true));
    await vanta(200);
    assert.equal(await antal(), 8);
    assert.equal(pool.waitingCount, 1);
    assert.equal(nionde, false);
    klienter.pop()?.release();
    await vantar;
    assert.equal(await antal(), 8);
  } finally {
    // En klient som inte lämnas tillbaka hade hängt poolens stängning när provet faller.
    for (const klient of klienter) klient.release();
  }

  for (const max of [0, 9, 1.5, Number.NaN]) {
    assert.throws(() => skapaPool({ adress: db.adress('spelserver'), max }), /1 till 8 anslutningar/, String(max));
  }
});

test('en fråga direkt på poolen har samma tidsgränser som en transaktion', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const granser = async (fragare: Las) =>
    (await fragare.query("SELECT current_setting('statement_timeout') AS sats, current_setting('lock_timeout') AS las")).rows;
  // Förvalen står på rollerna i roller/01-roller.sql. Utan dem håller en läsning som väntar på ett lås sin anslutning utan slut.
  for (const roll of ['spelserver', 'webb', 'studio', 'dealerworker'] as const) {
    const pool = db.som(roll);
    assert.deepEqual(await granser(pool), await transaktion(pool, granser), roll);
  }
});

test('med svarMs faller en fråga som inte får svar i tid, i stället för att vänta på servern', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const pool = oppna(t, db, { max: 1, svarMs: 500 });
  await assert.rejects(pool.query('SELECT pg_sleep(5)'), /timeout/);
  await assert.rejects(transaktion(pool, (tx) => tx.query('SELECT pg_sleep(5)')), /timeout/);
  assert.equal((await pool.query('SELECT 1')).rowCount, 1, 'platsen i poolen är ledig igen');
  for (const svarMs of [0, -1, 1.5, Number.NaN]) assert.throws(() => skapaPool({ adress: db.adress('spelserver'), svarMs }), /svarMs/, String(svarMs));
});

test('int8 blir ett säkert tal eller ett fel, och numeric blir text', async (t) => {
  const pool = oppna(t, await nyProvdatabas(t, { tom: true }));
  const { rows } = await pool.query(`SELECT 9007199254740991::int8 AS storst, (-9007199254740991)::int8 AS minst,
    NULL::int8 AS tomt, count(*) AS antal, sum(3::int8) AS summa, 0.10::numeric AS decimaler,
    ARRAY[1, NULL, 3]::int8[] AS lista, ARRAY[0.10]::numeric[] AS decimallista`);
  assert.deepEqual(rows, [
    {
      storst: Number.MAX_SAFE_INTEGER,
      minst: Number.MIN_SAFE_INTEGER,
      tomt: null,
      antal: 1,
      summa: '3',
      decimaler: '0.10',
      lista: [1, null, 3],
      decimallista: ['0.10'],
    },
  ]);
  for (const uttryck of ['9007199254740992::int8', '(-9007199254740993)::int8', 'ARRAY[1, 9007199254740993]::int8[]']) {
    // Talet står inte i felet.
    await assert.rejects(pool.query(`SELECT ${uttryck}`), (fel) => {
      assert.ok(fel instanceof RangeError);
      assert.doesNotMatch(fel.message, /\d/);
      return true;
    });
  }
  assert.equal((await pool.query('SELECT 1')).rowCount, 1, 'anslutningen går att använda efteråt');
});

test('en bruten anslutning fäller inte processen, och poolen byter ut den', async (t) => {
  const db = await nyProvdatabas(t, { tom: true });
  const pool = oppna(t, db, { max: 1 });
  const pid = async (): Promise<unknown> => (await pool.query('SELECT pg_backend_pid() AS pid')).rows[0]?.pid;
  /** Bryter anslutningen och väntar tills drivrutinen har märkt det. */
  const bryt = async (nummer: unknown, kalla: unknown, handelse: string): Promise<void> => {
    const markt = Promise.withResolvers<void>();
    (kalla as EventEmitter).once(handelse, () => markt.resolve());
    const vakt = setTimeout(() => markt.reject(new Error('drivrutinen märkte inte avbrottet')), 10_000);
    await db.admin.query('SELECT pg_terminate_backend($1)', [nummer]);
    await markt.promise.finally(() => clearTimeout(vakt));
  };

  const ledig = await pid();
  await bryt(ledig, pool, 'remove');
  const ny = await pid();
  assert.notEqual(ny, ledig);

  const klient = await pool.connect();
  try {
    await bryt(ny, klient, 'end');
    await assert.rejects(klient.query('SELECT 1'));
  } finally {
    klient.release();
  }
  assert.notEqual(await pid(), ny);
});
