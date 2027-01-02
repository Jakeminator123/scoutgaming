import assert from 'node:assert/strict';
import test from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { lasSchemafiler } from '../schemafiler.ts';
import { kravSchema, SUMMOR } from '../schemakrav.ts';
import type { Fragare } from '../typer.ts';

const saknar = (nummer: string) => ({
  name: 'Lagringsfel', kod: 'saknar_schema', status: 503, message: `Schemat saknar version ${nummer}. Kör installationen.`,
});

const andrad = (nummer: string) => ({
  name: 'Lagringsfel', kod: 'saknar_schema', status: 503,
  message: `Schemat har en annan text i version ${nummer} än den som tjänsten är byggd med.`,
});
/** Listan är fast, så provet stänger av spärren. */
const utanSparr = (sats: string): string =>
  `ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER; ${sats}; ALTER TABLE ops.schema_migrations ENABLE TRIGGER USER`;

test('varje schemafil har sin kontrollsumma i SUMMOR, och en ändrad fil nekas, också baslinjen', async () => {
  const filer = await lasSchemafiler();
  for (const { version, namn, kontrollsumma } of filer) {
    const rad = `${version}: '${kontrollsumma}'`;
    assert.equal(
      SUMMOR[version], kontrollsumma,
      SUMMOR[version] === undefined
        ? `${namn} är ny. Skriv ${rad} i SUMMOR i schemakrav.ts.`
        : `${namn} är ändrad. En körd fil ändras aldrig: återställ den och skriv ändringen i en ny fil. Bara en fil som aldrig har legat på main får en ny summa: ${rad}.`,
    );
  }
  assert.deepEqual(Object.keys(SUMMOR).map(Number), filer.map(({ version }) => version), 'en rad utan fil');
});

test('kravet godtar det som är kört och namnger precis det som saknas', async (t) => {
  const { pool } = await nyPglite(t);
  await kravSchema(pool, [1]);
  await kravSchema(pool, [2, 1, 2]);
  await kravSchema(pool, Object.keys(SUMMOR).map(Number));
  // Stegen har varsin nummerserie. Ett högre nummer säger därför inget om ett lägre.
  await pool.query(utanSparr('DELETE FROM ops.schema_migrations WHERE version = 1'));
  await kravSchema(pool, [2]);
  await assert.rejects(kravSchema(pool, [2, 1, 2]), saknar('001'));
});

test('en version som kördes från en annan text nekas', async (t) => {
  const prov = await nyPglite(t);
  await prov.pool.query(utanSparr(`UPDATE ops.schema_migrations SET checksum = repeat('0', 64) WHERE version = 1`));
  const spelserver = prov.som('spelserver');
  await kravSchema(spelserver, [2]);
  await assert.rejects(kravSchema(spelserver, [1, 2]), andrad('001'));
  await prov.pool.query(utanSparr('DELETE FROM ops.schema_migrations WHERE version = 2'));
  await assert.rejects(kravSchema(spelserver, [1, 2]), { message: `${saknar('002').message} ${andrad('001').message}` });
});

test('en tom databas ger saknar_schema, och anroparens transaktion lever vidare', async (t) => {
  const { pool } = await nyPglite(t, { tom: true });
  await assert.rejects(kravSchema(pool, [2, 1]), saknar('001, 002'));
  const klient = await pool.connect();
  await klient.query('BEGIN');
  await assert.rejects(kravSchema(klient, [1]), saknar('001'));
  assert.equal((await klient.query('SELECT 1 AS ett')).rows.length, 1);
  await klient.query('COMMIT');
  klient.release();
});

test('kravet skriver inget och går att ställa som varje tjänst', async (t) => {
  const prov = await nyPglite(t);
  for (const roll of ['spelserver', 'webb', 'studio', 'dealerworker', 'lasning'] as const) {
    const klient = await prov.som(roll).connect();
    await klient.query('BEGIN READ ONLY');
    const satser: string[] = [];
    const lyssnar: Fragare = { query: (sql, varden) => (satser.push(sql), klient.query(sql, varden)) };
    await kravSchema(lyssnar, [1, 2]);
    assert.ok(satser.length > 0 && satser.every((sats) => /^\s*SELECT\b/.test(sats)), roll);
    await klient.query('COMMIT');
    klient.release();
  }
});

test('ett krav som inte kräver något, eller en version utan fil, nekas', async () => {
  const ingen: Fragare = { query: () => Promise.reject(new Error('databasen ska inte frågas')) };
  for (const versioner of [[], [0], [1.5], [-1], [1000], [Number.NaN], [1, 999]]) {
    await assert.rejects(kravSchema(ingen, versioner), RangeError);
  }
});
