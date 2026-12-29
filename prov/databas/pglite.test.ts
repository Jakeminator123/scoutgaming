import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { nyPglite, oppnaPglite } from './pglite.ts';

const SPELARE = '00000000-0000-4000-8000-0000000000aa';

async function medSpelare(t: TestContext) {
  const { pool } = await nyPglite(t);
  await transaktion(pool, async (tx) => {
    await tx.query(`INSERT INTO identity.accounts (id, role, display_name) VALUES ($1, 'player', 'Spelare 1')`, [SPELARE]);
    await tx.query(`INSERT INTO play.players (id, operator_id, currency, balance_minor)
      SELECT $1, id, 'SEK', 100000 FROM identity.operators WHERE is_house`, [SPELARE]);
  });
  const saldo = async () => (await pool.query('SELECT balance_minor FROM play.players')).rows[0]?.balance_minor;
  return { pool, saldo };
}

test('grundschemat är installerat och svaren har samma form som från pg', async (t) => {
  const { pool, saldo } = await medSpelare(t);
  const svar = await pool.query('SELECT 9007199254740991::int8 AS stort, 1.5::numeric AS tal, 2 AS litet, true AS flagga');
  assert.deepEqual(svar.rows, [{ stort: 9007199254740991, tal: '1.5', litet: 2, flagga: true }]);
  assert.equal(svar.command, 'SELECT');
  assert.equal(svar.rowCount, 1);
  assert.equal((await pool.query('UPDATE play.players SET balance_minor = balance_minor')).rowCount, 1);
  await assert.rejects(pool.query('SELECT 9007199254740993::int8'), /exakt/);
  const flera = await pool.query('SELECT 1 AS a; SELECT 2 AS a') as unknown as { rows: unknown[] }[];
  assert.deepEqual(flera.map(({ rows }) => rows), [[{ a: 1 }], [{ a: 2 }]], 'utan värden: ett svar per sats');
  assert.equal(await saldo(), 100000);
  for (const tabell of ['play.tables', 'play.wallet_reservations', 'studio.motion_bakes']) {
    assert.equal((await pool.query('SELECT to_regclass($1)::text AS t', [tabell])).rows[0]?.t, tabell);
  }
});

test('en misslyckad transaktion och ett fel som sväljs rullas tillbaka', async (t) => {
  const { pool, saldo } = await medSpelare(t);
  await assert.rejects(transaktion(pool, async (tx) => {
    await tx.query('UPDATE play.players SET balance_minor = 0');
    throw new Error('arbetet föll');
  }), /arbetet föll/);
  // transaktion() minns felet också när arbetet fångar det. Den skickar aldrig COMMIT, och databasens fel når anroparen.
  await assert.rejects(transaktion(pool, async (tx) => {
    await tx.query('UPDATE play.players SET balance_minor = 1');
    await tx.query('SELECT 1/0').catch(() => {});
  }), { code: '22012' });
  assert.equal(await saldo(), 100000);
});

test('COMMIT efter ett fel som fångas svarar ROLLBACK, som i PostgreSQL', async (t) => {
  const { pool, saldo } = await medSpelare(t);
  const klient = await pool.connect();
  await klient.query('BEGIN');
  await klient.query('UPDATE play.players SET balance_minor = 1');
  await assert.rejects(klient.query('SELECT 1/0'), { code: '22012' });
  await assert.rejects(klient.query('SELECT 1'), { code: '25P02' }, 'transaktionen är avbruten');
  assert.equal((await klient.query('COMMIT')).command, 'ROLLBACK');
  klient.release();
  assert.equal(await saldo(), 100000);
});

test('en klient som aldrig lämnas tillbaka fäller provet också här', async () => {
  const { pool, stang } = await oppnaPglite({ tom: true, vantaMs: 200 });
  await pool.connect();
  await assert.rejects(stang(), /lämnades aldrig tillbaka/);
  await assert.rejects(pool.query('SELECT 1'), /stängd|enda session/, 'databasen är stängd ändå');
});

test('en session: klienter går i tur och ordning, och en klient inuti en annan faller i stället för att hänga', async (t) => {
  const prov = await oppnaPglite({ tom: true, vantaMs: 200 });
  t.after(() => prov.stang());
  const { pool } = prov;
  const ordning: string[] = [];
  const forst = await pool.connect();
  await forst.query('BEGIN');
  const koad = pool.query('SELECT 1').then(() => ordning.push('fråga'));
  await new Promise((klar) => setTimeout(klar, 50));
  ordning.push('commit');
  await forst.query('COMMIT');
  forst.release();
  await koad;
  assert.deepEqual(ordning, ['commit', 'fråga']);
  await assert.rejects(forst.query('SELECT 1'), /lämnad tillbaka/);

  const hallen = await pool.connect();
  await assert.rejects(pool.connect(), /enda session/);
  hallen.release();
  assert.deepEqual((await pool.query('SELECT 1 AS ett')).rows, [{ ett: 1 }], 'en uppgiven väntan låser inte kön');

  await pool.query('CREATE TABLE public.prov (tal int)');
  const glomd = await pool.connect();
  await glomd.query('BEGIN');
  await glomd.query('INSERT INTO public.prov VALUES (1)');
  glomd.release();
  assert.deepEqual((await pool.query('SELECT tal FROM public.prov')).rows, [], 'en öppen transaktion följer inte med till nästa');
});

test('som(roll) prövas av databasen själv, och pool är superanvändaren också efter en roll', async (t) => {
  const prov = await nyPglite(t);
  const vem = async (pool: typeof prov.pool): Promise<unknown> =>
    (await pool.query('SELECT session_user::text AS session, current_user::text AS nu, usesuper AS super FROM pg_user WHERE usename = current_user')).rows[0];
  assert.deepEqual(await vem(prov.som('webb')), { session: 'webb', nu: 'webb', super: false });
  await assert.rejects(prov.som('lasning').query('SELECT * FROM identity.accounts'), { code: '42501' });
  await assert.rejects(prov.som('spelserver').query('CREATE TABLE play.ny (tal int)'), { code: '42501' });
  assert.deepEqual(await vem(prov.pool), { session: 'postgres', nu: 'postgres', super: true });
});

test('varje prov får en egen kopia, och en tom har roller och ägare men inget schema', async (t) => {
  const [en, annan, tom] = [await nyPglite(t), await nyPglite(t), await nyPglite(t, { tom: true })];
  await en.som('migrator').query('CREATE TABLE play.bara_har (tal int)');
  const finns = async ({ pool }: typeof en, namn: string) => (await pool.query('SELECT to_regclass($1) IS NOT NULL AS finns', [namn])).rows[0]?.finns;
  assert.equal(await finns(en, 'play.bara_har'), true);
  assert.equal(await finns(annan, 'play.bara_har'), false);
  assert.equal(await finns(tom, 'play.players'), false);
  assert.deepEqual((await tom.som('migrator').query(
    'SELECT pg_get_userbyid(datdba)::text AS agare FROM pg_database WHERE datname = current_database()')).rows, [{ agare: 'migrator' }]);
});
