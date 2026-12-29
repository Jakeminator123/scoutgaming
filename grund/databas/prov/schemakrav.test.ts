import assert from 'node:assert/strict';
import test from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { kravSchema } from '../schemakrav.ts';
import type { Fragare } from '../typer.ts';

const saknar = (nummer: string) => ({
  name: 'Lagringsfel', kod: 'saknar_schema', status: 503, message: `Schemat saknar version ${nummer}. Kör installationen.`,
});

test('kravet godtar det som är kört och namnger precis det som saknas', async (t) => {
  const { pool } = await nyPglite(t);
  await kravSchema(pool, [1]);
  await kravSchema(pool, [2, 1, 2]);
  // Stegen har varsin nummerserie. Ett högre nummer säger därför inget om ett lägre.
  await pool.query(`INSERT INTO ops.schema_migrations (version, name, checksum, applied_by, commit_sha)
    VALUES (900, 'prov', repeat('0', 64), 'prov', repeat('0', 40))`);
  await kravSchema(pool, [1, 900]);
  await assert.rejects(kravSchema(pool, [901, 1, 899, 901]), saknar('899, 901'));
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
    await assert.rejects(kravSchema(lyssnar, [998]), saknar('998'));
    assert.ok(satser.length > 0 && satser.every((sats) => /^\s*SELECT\b/.test(sats)), roll);
    await klient.query('COMMIT');
    klient.release();
  }
});

test('ett krav som inte kräver något nekas', async () => {
  const ingen: Fragare = { query: () => Promise.reject(new Error('databasen ska inte frågas')) };
  for (const versioner of [[], [0], [1.5], [-1], [1000], [Number.NaN]]) {
    await assert.rejects(kravSchema(ingen, versioner), RangeError);
  }
});
