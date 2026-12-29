import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { stammerLosenord, type Databaspool, type Rad } from '@scout/grund-databas';
import { installera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID } from './id.ts';
import { INLOGGNING, laggInFixtur, laggInRunda, PROVLOSENORD } from './index.ts';
import { fixturrader } from './innehall.ts';
import { NU } from './klocka.ts';

async function medFixtur(t: TestContext): Promise<Databaspool> {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  return pool;
}

const las = async <R extends Rad>(pool: Databaspool, sql: string, varden?: unknown[]): Promise<R[]> => (await pool.query<R>(sql, varden)).rows;

test('fixturen går in i ett nytt grundschema, en gång', async (t) => {
  const pool = await medFixtur(t);
  const antal = async (): Promise<Rad> => {
    const svar: Rad = {};
    for (const { tabell } of fixturrader({ salt: '', hash: '' })) {
      svar[tabell] = (await las<{ antal: number }>(pool, `SELECT count(*)::int AS antal FROM ${tabell}`))[0]?.antal;
    }
    return svar;
  };
  const vantat = Object.fromEntries(fixturrader({ salt: '', hash: '' }).map(({ tabell, rader }) => [tabell, rader.length]));
  // Raden för Scout kommer från grundschemat.
  vantat['identity.operators']! += 1;
  assert.deepEqual(await antal(), vantat);

  await assert.rejects(laggInFixtur(pool));
  assert.deepEqual(await antal(), vantat, 'Ett andra försök lämnar inget efter sig.');
});

test('en databas som inte är provriggens nekas, och inget läggs in', async (t) => {
  const db = await nyPglite(t, { tom: true });
  const migrator = db.som('migrator');
  const [mal] = await las<{ databas: string }>(migrator, 'SELECT current_database()::text AS databas');
  // Som i drift: samma schemafiler, men en vanlig commit.
  const plan = await installera(migrator, {
    mal: { vard: 'localhost', databas: mal!.databas, roll: 'migrator' },
    bekrafta: true,
    commit: 'c'.repeat(40),
  });
  assert.equal(plan.klar, true);
  for (const pool of [migrator, db.pool]) await assert.rejects(laggInFixtur(pool), /inte en provdatabas/);
  assert.deepEqual(await las(db.pool, 'SELECT id FROM identity.accounts'), []);
});

test('en enda schemafil med en vanlig commit räcker för att neka', async (t) => {
  const { pool } = await nyPglite(t);
  await pool.query(
    `INSERT INTO ops.schema_migrations (version, name, checksum, commit_sha) VALUES (999, 'prov', '${'a'.repeat(64)}', '${'c'.repeat(40)}')`,
  );
  await assert.rejects(laggInFixtur(pool), /inte en provdatabas/);
  assert.deepEqual(await las(pool, 'SELECT id FROM identity.accounts'), []);
});

test('innehållet är det som LAS-MIG.md lovar', async (t) => {
  const pool = await medFixtur(t);
  assert.deepEqual(
    await las(pool, `SELECT o.slug, o.status, array_agg(p.currency::text ORDER BY p.id) AS valutor
      FROM identity.operators o JOIN play.players p ON p.operator_id = o.id GROUP BY o.id ORDER BY o.id`),
    [
      { slug: 'scout', status: 'active', valutor: ['SEK', 'EUR'] },
      { slug: 'bolag-a', status: 'active', valutor: ['SEK', 'SEK'] },
      { slug: 'bolag-b', status: 'active', valutor: ['EUR', 'EUR'] },
      { slug: 'bolag-c', status: 'suspended', valutor: ['SEK', 'SEK'] },
    ],
  );
  assert.deepEqual(
    await las(pool, `SELECT account_id, operator_id, role, status FROM identity.operator_memberships ORDER BY account_id`),
    [
      { account_id: ID.konton.aAdmin, operator_id: ID.bolag.a, role: 'admin', status: 'active' },
      { account_id: ID.konton.aLasare, operator_id: ID.bolag.a, role: 'member', status: 'active' },
      { account_id: ID.konton.bAdmin, operator_id: ID.bolag.b, role: 'admin', status: 'active' },
      { account_id: ID.konton.bLasare, operator_id: ID.bolag.b, role: 'member', status: 'active' },
      { account_id: ID.konton.avstangtMedlemskap, operator_id: ID.bolag.a, role: 'member', status: 'suspended' },
    ],
  );
  assert.deepEqual(
    await las(pool, `SELECT g.id, g.operator_id, g.status, g.currency::text AS currency, g.current_version,
        (SELECT count(*)::int FROM publish.game_versions v WHERE v.game_id = g.id) AS versioner,
        (SELECT t.id FROM play.tables t WHERE t.game_id = g.id AND t.phase = 'open') AS bord
      FROM publish.games g ORDER BY g.id`),
    [
      { id: ID.spel.oppet, operator_id: ID.bolag.a, status: 'live', currency: 'SEK', current_version: 2, versioner: 2, bord: ID.bord.oppet },
      { id: ID.spel.pausat, operator_id: ID.bolag.a, status: 'paused', currency: 'SEK', current_version: 1, versioner: 1, bord: ID.bord.pausat },
      { id: ID.spel.borttaget, operator_id: ID.bolag.a, status: 'removed', currency: 'SEK', current_version: 1, versioner: 1, bord: ID.bord.borttaget },
      { id: ID.spel.bOppet, operator_id: ID.bolag.b, status: 'live', currency: 'EUR', current_version: 1, versioner: 1, bord: ID.bord.bOppet },
    ],
  );
  assert.deepEqual(await las(pool, `SELECT scene_id, array_agg(version ORDER BY version) AS versioner FROM studio.scene_versions GROUP BY scene_id ORDER BY scene_id`), [
    { scene_id: ID.scener.scen1, versioner: [1, 2] },
    { scene_id: ID.scener.scen2, versioner: [1, 2] },
  ]);
});

test('varje spel har ett bord som ingen har öppnat, och dess state är JSON-värdet null', async (t) => {
  const pool = await medFixtur(t);
  assert.deepEqual(
    await las(pool, `SELECT t.id, t.game_version = g.current_version AS spelets_version, t.version, t.state::text AS state
      FROM play.tables t JOIN publish.games g ON g.id = t.game_id ORDER BY t.id`),
    Object.values(ID.bord).sort().map((id) => ({ id, spelets_version: true, version: 0, state: 'null' })),
  );
});

test('varje konto har inloggningsnamnet i INLOGGNING', async (t) => {
  const pool = await medFixtur(t);
  const namn = await las<{ account_id: string; name_key: string }>(pool, `SELECT account_id, name_key FROM identity.account_logins`);
  assert.deepEqual(
    new Map(namn.map(({ account_id, name_key }) => [account_id, name_key])),
    new Map(Object.entries({ ...ID.konton, ...ID.spelare }).map(([vem, id]) => [id, INLOGGNING[vem as keyof typeof INLOGGNING]])),
  );
});

test('alla konton kan provlösenordet', async (t) => {
  const pool = await medFixtur(t);
  const konton = await las<{ salt: string; hash: string }>(pool, `SELECT DISTINCT password_salt AS salt, password_hash AS hash FROM identity.accounts`);
  assert.equal(konton.length, 1);
  assert.equal(await stammerLosenord(PROVLOSENORD, konton[0]!), true);
  assert.equal(await stammerLosenord(`${PROVLOSENORD} fel`, konton[0]!), false);
});

test('saldot är summan av ledger och börjar med en startkredit', async (t) => {
  const pool = await medFixtur(t);
  const spelare = await las<{ balance_minor: number; summa: number; slag: string[] }>(
    pool,
    `SELECT p.balance_minor, (sum(l.amount_minor))::bigint AS summa, array_agg(l.kind ORDER BY l.id) AS slag
     FROM play.players p LEFT JOIN play.ledger l ON l.player_id = p.id AND l.currency = p.currency GROUP BY p.id`,
  );
  assert.equal(spelare.length, 8);
  for (const { balance_minor, summa, slag } of spelare) {
    assert.ok(Number.isSafeInteger(balance_minor) && balance_minor > 0, 'Saldot är hela ören.');
    assert.equal(summa, balance_minor);
    assert.deepEqual(slag, ['start_credit']);
  }
});

test('fel scen går att prova åt båda håll', async (t) => {
  const pool = await medFixtur(t);
  const publicera = (spel: string, bolag: string, scen: string): Promise<unknown> =>
    pool.query(
      `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor,
         side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by, published_at)
       SELECT game_id, 9, $2::uuid, $3::uuid, 1, language, limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor,
         bet_ms, action_ms, lead_ms, card_ms, gen_random_uuid(), published_by, published_at
       FROM publish.game_versions WHERE game_id = $1::uuid AND version = 1`,
      [spel, bolag, scen],
    );
  const nekas = { code: '23503' };
  await assert.rejects(publicera(ID.spel.oppet, ID.bolag.a, ID.scener.scen2), nekas);
  await assert.rejects(publicera(ID.spel.bOppet, ID.bolag.b, ID.scener.scen1), nekas);
  // Ett annat bolags spel nekas också när bolaget har scenen.
  await assert.rejects(publicera(ID.spel.oppet, ID.bolag.b, ID.scener.scen2), nekas);
  await publicera(ID.spel.oppet, ID.bolag.a, ID.scener.scen1);
  await publicera(ID.spel.bOppet, ID.bolag.b, ID.scener.scen2);
});

test('en runda får bordets spel och version', async (t) => {
  const pool = await medFixtur(t);
  const oppen = '00000000-0000-4000-8000-000000000901';
  const avgjord = '00000000-0000-4000-8000-000000000902';
  await laggInRunda(pool, { bord: ID.bord.oppet, id: oppen });
  await laggInRunda(pool, { bord: ID.bord.bOppet, id: avgjord, avgjord: true });
  const rundor = await las<{ id: string; game_id: string; game_version: number; started_at: Date; settled_at: Date | null }>(
    pool,
    `SELECT id, game_id, game_version, started_at, settled_at FROM play.rounds ORDER BY id`,
  );
  assert.deepEqual(rundor, [
    { id: oppen, game_id: ID.spel.oppet, game_version: 2, started_at: NU, settled_at: null },
    { id: avgjord, game_id: ID.spel.bOppet, game_version: 1, started_at: NU, settled_at: new Date(NU.getTime() + 60_000) },
  ]);
  await assert.rejects(laggInRunda(pool, { bord: ID.spel.oppet, id: avgjord }), /Bordet .* finns inte/);
});
