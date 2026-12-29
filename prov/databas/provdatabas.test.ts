import assert from 'node:assert/strict';
import test from 'node:test';
import type { Fragare } from '@scout/grund-databas';
import { ROLLER } from '@scout/grund-databas/roller';
import { startaKluster } from './kluster.ts';
import { grundlagg, provkluster } from './mall.ts';
import { nyPglite } from './pglite.ts';
import { egetKluster, nyProvdatabas } from './provdatabas.ts';

test('varje prov får en egen databas som försvinner efteråt', async (t) => {
  const [en, annan] = await Promise.all([nyProvdatabas(t), nyProvdatabas(t)]);
  assert.notEqual(en.namn, annan.namn);
  await en.som('migrator').query('CREATE TABLE play.bara_har (tal int)');
  const { rows } = await annan.admin.query(`SELECT to_regclass('play.bara_har') AS har, to_regclass('play.players')::text AS schema`);
  assert.deepEqual(rows, [{ har: null, schema: 'play.players' }]);
  const kvar = async () => (await annan.admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [en.namn])).rows.length;
  assert.equal(await kvar(), 1);
  await en.stang();
  assert.equal(await kvar(), 0);
  await en.stang(); // provets egen städning gör det en gång till
});

test('en klient som aldrig lämnas tillbaka fäller provet, och databasen tas bort ändå', async (t) => {
  const kluster = await startaKluster({ fsync: false });
  t.after(() => kluster.stang());
  const { nyDatabas, slappAlla } = provkluster(await grundlagg(kluster), 1_000);
  const lackt = await nyDatabas({ tom: true });
  await lackt.som('studio').query('SELECT 1');
  await lackt.som('webb').connect();
  await assert.rejects(lackt.stang(), /klient .* aldrig .* roll: webb\./);

  const annan = await nyDatabas({ tom: true });
  const { rows } = await annan.admin.query(`SELECT datname FROM pg_database WHERE datname LIKE 'prov\\_%'`);
  assert.deepEqual(rows, [{ datname: annan.namn }]);
  await annan.som('lasning').connect();
  await assert.rejects(slappAlla(), /klient .* aldrig .* roll: lasning\./, 'ett eget kluster säger också ifrån');
});

test('ett eget kluster stänger poolerna innan servern stoppas', async (t) => {
  let svar: unknown;
  await t.test('ett prov med ett eget kluster', async (inre) => {
    const { admin } = await (await egetKluster(inre)).nyDatabas({ tom: true });
    const stang = admin.end.bind(admin);
    admin.end = async () => {
      svar = (await admin.query('SELECT 1 AS ett')).rows[0]?.ett;
      await stang();
    };
  });
  assert.equal(svar, 1, 'servern svarar fortfarande när poolen stängs');
});

test('varje roll har en riktig inloggning, och ingen av dem är superanvändare', async (t) => {
  const databas = await nyProvdatabas(t);
  for (const roll of ROLLER) {
    const { rows } = await databas.som(roll, { max: 1 }).query(`SELECT session_user::text AS roll, u.usesuper AS super, s.ssl AS tls
      FROM pg_user u, pg_stat_ssl s WHERE u.usename = session_user AND s.pid = pg_backend_pid()`);
    assert.deepEqual(rows, [{ roll, super: false, tls: true }]);
    assert.equal(new URL(databas.adress(roll)).username, roll);
  }
  assert.equal(new Set(ROLLER.map((roll) => new URL(databas.adress(roll)).password)).size, ROLLER.length);
});

test('kopian är överlämnad: migrator äger den och ingen annan än rollerna får ansluta', async (t) => {
  for (const val of [{}, { tom: true }]) {
    const databas = await nyProvdatabas(t, val);
    const { rows } = await databas.admin.query(`SELECT pg_get_userbyid(datdba)::text AS agare,
      (SELECT count(*)::int FROM aclexplode(datacl) WHERE grantee = 0) AS alla,
      has_database_privilege('webb', datname, 'CONNECT') AS webb,
      (SELECT count(*)::int FROM pg_namespace WHERE nspname IN ('identity', 'play', 'publish', 'studio', 'ops')) AS scheman
      FROM pg_database WHERE datname = current_database()`);
    assert.deepEqual(rows, [{ agare: 'migrator', alla: 0, webb: true, scheman: val.tom ? 0 : 5 }]);
  }
});

const SCHEMAN = `('identity', 'play', 'publish', 'studio', 'ops')`;
const LIKA: Record<string, string> = {
  kolumner: `SELECT table_schema || '.' || table_name || '.' || column_name AS namn, data_type, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema IN ${SCHEMAN} ORDER BY 1`,
  'spärrar': `SELECT conrelid::regclass::text AS tabell, conname, pg_get_constraintdef(oid) AS text
    FROM pg_constraint WHERE connamespace::regnamespace::text IN ${SCHEMAN} ORDER BY 1, 2`,
  index: `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname IN ${SCHEMAN} ORDER BY schemaname, indexname`,
  triggrar: `SELECT tgrelid::regclass::text AS tabell, tgname, pg_get_triggerdef(oid) AS text
    FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`,
  funktioner: `SELECT oid::regprocedure::text AS namn, pg_get_functiondef(oid) AS text, proacl::text AS ratt
    FROM pg_proc WHERE pronamespace::regnamespace::text IN ${SCHEMAN} ORDER BY 1`,
  tabellratt: `SELECT oid::regclass::text AS namn, relkind::text, pg_get_userbyid(relowner)::text AS agare,
    ARRAY(SELECT acl::text FROM unnest(relacl) acl ORDER BY 1) AS ratt
    FROM pg_class WHERE relnamespace::regnamespace::text IN ${SCHEMAN} ORDER BY 1`,
  kolumnratt: `SELECT attrelid::regclass::text || '.' || attname AS namn, ARRAY(SELECT acl::text FROM unnest(attacl) acl ORDER BY 1) AS ratt
    FROM pg_attribute WHERE attacl IS NOT NULL AND attrelid::regclass::text ~ '^(identity|play|publish|studio|ops)[.]' ORDER BY 1`,
  schemaratt: `SELECT nspname, ARRAY(SELECT acl::text FROM unnest(nspacl) acl ORDER BY 1) AS ratt
    FROM pg_namespace WHERE nspname IN ${SCHEMAN} ORDER BY 1`,
};
const SVAR = `SELECT 9007199254740991::int8 AS stort, ARRAY[1, NULL, 3]::int8[] AS lista, 1.50::numeric AS tal, ARRAY[1.5]::numeric[] AS tallista,
  '{"b":1,"a":2}'::json AS json, '{"b":1,"a":2}'::jsonb AS jsonb, '\\x00ff'::bytea AS byte, true AS flagga, 1.5::float8 AS flyttal,
  '2030-01-01 12:00:00+00'::timestamptz AS tid, ARRAY['a', 'b'] AS texter, NULL AS inget,
  lower('ÅÄÖ') AS sma, 'Ä' < 'a' AS ordning, 'å' ~ '[[:alpha:]]' AS bokstav`;

test('PGlite och riktig PostgreSQL har samma tabeller, spärrar och rättigheter och svarar likadant', async (t) => {
  const riktig = (await nyProvdatabas(t)).admin;
  const { pool } = await nyPglite(t);
  const las = async (fragare: Fragare, sql: string) => (await fragare.query(sql)).rows;
  for (const [namn, sql] of Object.entries(LIKA)) {
    const rader = await las(riktig, sql);
    assert.ok(rader.length > 0, `${namn}: frågan hittar något`);
    assert.deepEqual(await las(pool, sql), rader, namn);
  }
  assert.deepEqual(await las(pool, SVAR), await las(riktig, SVAR));
  const varden = [9007199254740991, 'text', null, new Date('2030-01-01T12:00:00.000Z'), { a: [1] }, ['x', null], Buffer.from([0, 255]), true];
  const sql = 'SELECT $1::int8 AS a, $2::text AS b, $3::text AS c, $4::timestamptz AS d, $5::jsonb AS e, $6::text[] AS f, $7::bytea AS g, $8::bool AS h';
  assert.deepEqual((await pool.query(sql, varden)).rows, (await riktig.query(sql, varden)).rows, 'värden in');
  for (const fragare of [pool, riktig]) await assert.rejects(fragare.query('SELECT 9007199254740993::int8'), RangeError);
});
