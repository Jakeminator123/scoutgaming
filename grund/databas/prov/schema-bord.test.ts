import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, laggInRunda, NU } from '@scout/prov-fixtur';
import { transaktion } from '../transaktion.ts';
import type { Databaspool, Fragare, Rad } from '../typer.ts';

const { a1, scout1 } = ID.spelare;
const BORD = ID.bord.oppet;
const RUNDA = '00000000-0000-4000-8000-000000000901';
const RUNDA_2 = '00000000-0000-4000-8000-000000000902';
const SKO = '00000000-0000-4000-8000-000000000911';
const SKO_2 = '00000000-0000-4000-8000-000000000912';
const AVTRYCK = 'a'.repeat(64);
const nu = NU.toISOString();
const senare = (ms: number): string => new Date(NU.getTime() + ms).toISOString();
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });

async function medFixtur(t: TestContext): Promise<Databaspool> {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  return pool;
}
const las = async (fragare: Fragare, sql: string): Promise<Rad[]> => (await fragare.query(sql)).rows;
const andraBord = (fragare: Fragare, sats: string, bord = BORD): Promise<unknown> =>
  fragare.query(`UPDATE play.tables SET ${sats} WHERE id = $1`, [bord]);

test('bordets version byts aldrig medan en runda pågår', async (t) => {
  const pool = await medFixtur(t);
  const byt = (sats = 'game_version = 1'): Promise<unknown> => andraBord(pool, sats);
  const nekad = nekas('table_version_guard');
  await laggInRunda(pool, { bord: BORD, id: RUNDA });

  await andraBord(pool, `phase = 'running', open_round_id = '${RUNDA}'`);
  await assert.rejects(byt(), nekad);
  await andraBord(pool, "phase = 'settled'");
  await assert.rejects(byt(), nekad, 'Rundan är avgjord men bordet har inte öppnat.');
  await assert.rejects(byt("game_version = 1, phase = 'running'"), nekad);
  await byt('game_version = game_version, version = version + 1');

  // Rundans pengar ligger kvar tills de är borta ur båda tabellerna, också om bordet öppnar.
  const oppnaOchByt = "game_version = 1, phase = 'open', open_round_id = NULL";
  await pool.query('INSERT INTO play.wallet_hands (table_id, player_id) VALUES ($1, $2)', [BORD, a1]);
  await assert.rejects(byt(oppnaOchByt), nekad);
  await pool.query('DELETE FROM play.wallet_hands');
  await pool.query("INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES ('r1', $1, $2, 'stake', 500)", [a1, BORD]);
  await assert.rejects(byt(oppnaOchByt), nekad);
  await pool.query('DELETE FROM play.wallet_reservations');
  await byt(oppnaOchByt);
  await assert.rejects(byt('game_version = 9'), nekas('tables_game_version', '23503'), 'Versionen finns inte.');
  assert.deepEqual(await las(pool, `SELECT game_version, phase FROM play.tables WHERE id = '${BORD}'`), [{ game_version: 1, phase: 'open' }]);
});

const sattSig = (fragare: Fragare, spelare: string, bordsbolag: string, spelarbolag: string): Promise<unknown> =>
  fragare.query(
    `INSERT INTO play.table_members (table_id, player_id, table_operator_id, player_operator_id, generation, active, joined_at)
     VALUES ($1, $2, $3, $4, 1, true, $5)`,
    [BORD, spelare, bordsbolag, spelarbolag, nu],
  );

test('Scouts spelare vid ett annat bolags bord sparas med båda bolagen', async (t) => {
  const pool = await medFixtur(t);
  await sattSig(pool, scout1, ID.bolag.a, ID.bolag.scout);
  await sattSig(pool, a1, ID.bolag.a, ID.bolag.a);
  assert.deepEqual(await las(pool, 'SELECT player_id, table_operator_id, player_operator_id FROM play.table_members ORDER BY player_id'), [
    { player_id: scout1, table_operator_id: ID.bolag.a, player_operator_id: ID.bolag.scout },
    { player_id: a1, table_operator_id: ID.bolag.a, player_operator_id: ID.bolag.a },
  ]);
});

test('fel bolag i någon av kolumnerna nekas', async (t) => {
  const pool = await medFixtur(t);
  await assert.rejects(sattSig(pool, scout1, ID.bolag.scout, ID.bolag.scout), nekas('table_members_table_operator', '23503'));
  await assert.rejects(sattSig(pool, scout1, ID.bolag.b, ID.bolag.scout), nekas('table_members_table_operator', '23503'));
  await assert.rejects(sattSig(pool, scout1, ID.bolag.a, ID.bolag.a), nekas('table_members_player_operator', '23503'));
  await assert.rejects(sattSig(pool, a1, ID.bolag.a, ID.bolag.b), nekas('table_members_player_operator', '23503'));
  await assert.rejects(
    pool.query("INSERT INTO play.tables (operator_id, game_id, table_no, game_version, state) VALUES ($1, $2, 2, 1, '{}')", [ID.bolag.b, ID.spel.oppet]),
    nekas('tables_game', '23503'),
    'Ett bord hör till spelets bolag.',
  );
  assert.deepEqual(await las(pool, 'SELECT * FROM play.table_members'), []);
});

test('en runda avslutas en gång och är annars fast', async (t) => {
  const pool = await medFixtur(t);
  await laggInRunda(pool, { bord: BORD, id: RUNDA });
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE play.rounds SET ${sats}`);
  const nekad = nekas('round_settled_once');
  for (const sats of ['game_version = 1', "started_at = now(), settled_at = now()", `id = '${RUNDA_2}'`]) {
    await assert.rejects(andra(sats), nekad, sats);
  }
  await andra(`settled_at = '${nu}'`);
  for (const sats of ['settled_at = NULL', 'settled_at = now()', `settled_at = '${nu}'`]) await assert.rejects(andra(sats), nekad, sats);
  await assert.rejects(pool.query('DELETE FROM play.rounds'), nekas('append_only'));
});

test('en sko stängs en gång, och åtagandet ändras aldrig', async (t) => {
  const pool = await medFixtur(t);
  await pool.query('INSERT INTO play.shoes (id, table_id, commitment, opened_at) VALUES ($1, $2, $3, $4)', [SKO, BORD, AVTRYCK, nu]);
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE play.shoes SET ${sats}`);
  await assert.rejects(andra('closed_at = now()'), nekas('shoes_proof_when_closed'));
  await assert.rejects(andra("proof = '{}'"), nekas('shoes_proof_when_closed'));
  await assert.rejects(andra(`closed_at = now(), proof = '{}', commitment = '${'b'.repeat(64)}'`), nekas('shoe_closed_once'));
  await andra(`closed_at = '${nu}', proof = '{"b":1,"a":2}'`);
  for (const sats of ["proof = '{\"a\":2,\"b\":1}'", 'closed_at = NULL, proof = NULL', 'closed_at = now()']) {
    await assert.rejects(andra(sats), nekas('shoe_closed_once'), sats);
  }
  await assert.rejects(pool.query('DELETE FROM play.shoes'), nekas('append_only'));
});

test('samma kommando och samma klockhändelse sparas en gång', async (t) => {
  const pool = await medFixtur(t);
  const kvitto = (spelare: string, svar: string): Promise<unknown> =>
    pool.query('INSERT INTO play.table_receipts (table_id, player_id, command_id, input_fingerprint, response, at) VALUES ($1, $2, $3, $4, $5, $6)', [
      BORD, spelare, RUNDA, AVTRYCK, svar, nu,
    ]);
  await kvitto(a1, '{"ok":true}');
  await assert.rejects(kvitto(a1, '{"ok":false}'), nekas('table_receipts_pkey', '23505'));
  await kvitto(scout1, '{"ok":true}');

  const klocka = (bord: string, utfall: string): Promise<unknown> =>
    pool.query("INSERT INTO play.table_ticks (tick_id, table_id, outcome, body, at) VALUES ('bord:window.close:1', $1, $2, '{}', $3)", [bord, utfall, nu]);
  await klocka(BORD, 'applied');
  await assert.rejects(klocka(ID.bord.bOppet, 'blocked'), nekas('table_ticks_pkey', '23505'));
  await assert.rejects(klocka(BORD, 'maybe'), nekas('table_ticks_outcome_check'));
});

test('kedjans nummer är unikt över alla bord, och rader pekar på något som finns', async (t) => {
  const pool = await medFixtur(t);
  const rad = (fragare: Fragare, bord: string, nr: number, runda: string | null = null): Promise<unknown> =>
    fragare.query(
      `INSERT INTO play.table_audit (table_id, seq, round_id, at_ms, type, payload, previous_hash, hash)
       VALUES ($1, $2, $3, $4, 'round.started', '{}', $5, $6)`,
      [bord, nr, runda, NU.getTime(), nr === 1 ? 'genesis' : AVTRYCK, AVTRYCK],
    );
  await rad(pool, BORD, 1);
  await assert.rejects(rad(pool, ID.bord.bOppet, 1), nekas('table_audit_global_seq', '23505'));
  await rad(pool, ID.bord.bOppet, 2);
  await assert.rejects(rad(pool, BORD, 3, RUNDA), nekas('table_audit_round', '23503'));
  // Rundan får skrivas efter raden så länge båda finns vid commit.
  await transaktion(pool, async (tx) => {
    await rad(tx, BORD, 3, RUNDA);
    await laggInRunda(tx, { bord: BORD, id: RUNDA });
  });
});

test('en paus kan bara förlängas', async (t) => {
  const pool = await medFixtur(t);
  const paus = (till: string): Promise<unknown> =>
    pool.query('INSERT INTO play.player_breaks (player_id, until_at) VALUES ($1, $2) ON CONFLICT (player_id) DO UPDATE SET until_at = excluded.until_at', [a1, till]);
  await paus(senare(1_000));
  await paus(senare(2_000));
  await paus(senare(2_000));
  await assert.rejects(paus(senare(1_999)), nekas('player_break_extends'));
  await assert.rejects(pool.query('UPDATE play.player_breaks SET player_id = $1', [scout1]), nekas('player_break_extends'));
  assert.deepEqual(await las(pool, 'SELECT until_at FROM play.player_breaks'), [{ until_at: new Date(senare(2_000)) }]);
});

const nyRunda = (fragare: Fragare, val: { id?: string; bord?: string; version?: number; sko?: string } = {}): Promise<unknown> =>
  fragare.query('INSERT INTO play.rounds (id, table_id, game_id, game_version, shoe_id, started_at) VALUES ($1, $2, $3, $4, $5, $6)', [
    val.id ?? RUNDA, val.bord ?? BORD, ID.spel.oppet, val.version ?? 2, val.sko ?? null, nu,
  ]);
const nySko = (fragare: Fragare, bord: string, id = SKO): Promise<unknown> =>
  fragare.query('INSERT INTO play.shoes (id, table_id, commitment, opened_at) VALUES ($1, $2, $3, $4)', [id, bord, AVTRYCK, nu]);

test('en runda har bordets spelversion när den skrivs och så länge den är öppen', async (t) => {
  const pool = await medFixtur(t);
  await assert.rejects(nyRunda(pool, { version: 1 }), nekas('round_version_guard'));
  await assert.rejects(nyRunda(pool, { bord: RUNDA_2 }), nekas('rounds_table', '23503'), 'Bordet finns inte.');
  await nyRunda(pool);
  // Bordet är öppet och får byta version, men då kan rundan inte bli dess öppna runda.
  await andraBord(pool, 'game_version = 1');
  const oppna = `phase = 'running', open_round_id = '${RUNDA}'`;
  await assert.rejects(andraBord(pool, oppna), nekas('tables_open_round', '23503'));
  await andraBord(pool, 'game_version = 2');
  await andraBord(pool, oppna);
  await andraBord(pool, "phase = 'open', open_round_id = NULL, game_version = 1");
  assert.deepEqual(await las(pool, 'SELECT game_version FROM play.rounds'), [{ game_version: 2 }], 'Den avslutade rundan behåller sin version.');
  await nyRunda(pool, { id: RUNDA_2, version: 1 });
});

test('en runda och en rad i kedjan bär aldrig ett annat bords sko eller runda', async (t) => {
  const pool = await medFixtur(t);
  await nySko(pool, ID.bord.bOppet, SKO_2);
  await laggInRunda(pool, { bord: ID.bord.bOppet, id: RUNDA_2 });
  await assert.rejects(nyRunda(pool, { sko: SKO_2 }), nekas('rounds_shoe', '23503'));
  let nr = 0;
  const rad = (fragare: Fragare, runda: string | null, sko: string | null): Promise<unknown> =>
    fragare.query(
      `INSERT INTO play.table_audit (table_id, seq, round_id, shoe_id, at_ms, type, payload, previous_hash, hash)
       VALUES ($1, $2, $3, $4, $5, 'engine.draw', '{}', $6, $6)`,
      [BORD, ++nr, runda, sko, NU.getTime(), AVTRYCK],
    );
  await assert.rejects(rad(pool, RUNDA_2, null), nekas('table_audit_round', '23503'));
  await assert.rejects(rad(pool, null, SKO_2), nekas('table_audit_shoe', '23503'));
  // Bordets egna går in, i valfri ordning så länge allt finns vid commit.
  await transaktion(pool, async (tx) => {
    await rad(tx, RUNDA, SKO);
    await nyRunda(tx, { sko: SKO });
    await nySko(tx, BORD);
  });
});

test('den öppna rundan är en runda vid just det bordet', async (t) => {
  const pool = await medFixtur(t);
  await laggInRunda(pool, { bord: ID.bord.bOppet, id: RUNDA_2 });
  await assert.rejects(andraBord(pool, "phase = 'running'"), nekas('tables_round_unless_open'));
  await assert.rejects(andraBord(pool, `open_round_id = '${RUNDA_2}'`), nekas('tables_round_unless_open'));
  await assert.rejects(andraBord(pool, `phase = 'running', open_round_id = '${RUNDA_2}'`), nekas('tables_open_round', '23503'));
  await assert.rejects(andraBord(pool, `phase = 'running', open_round_id = '${RUNDA}'`), nekas('tables_open_round', '23503'));
  await transaktion(pool, async (tx) => {
    await andraBord(tx, `phase = 'running', open_round_id = '${RUNDA}'`);
    await laggInRunda(tx, { bord: BORD, id: RUNDA });
  });
});

test('det som hashas kommer tillbaka tecken för tecken', async (t) => {
  const pool = await medFixtur(t);
  const text = '{"z": 1,  "a": [2.50, 1e2], "z": 3}';
  await pool.query('UPDATE play.tables SET state = $2 WHERE id = $1', [BORD, text]);
  await pool.query('INSERT INTO play.shoes (id, table_id, commitment, opened_at, closed_at, proof) VALUES ($1, $2, $3, $4, $4, $5)', [SKO, BORD, AVTRYCK, nu, text]);
  await pool.query('INSERT INTO play.table_receipts (table_id, player_id, command_id, input_fingerprint, response, at) VALUES ($1, $2, $3, $4, $5, $6)', [
    BORD, a1, RUNDA, AVTRYCK, text, nu,
  ]);
  assert.deepEqual(
    await las(pool, `SELECT t.state::text AS state, s.proof::text AS proof, r.response::text AS response
      FROM play.tables t JOIN play.shoes s ON s.table_id = t.id JOIN play.table_receipts r ON r.table_id = t.id`),
    [{ state: text, proof: text, response: text }],
  );
});

test('utkorgen tar emot varje version en gång per bord', async (t) => {
  const pool = await medFixtur(t);
  const lagg = (ver: number): Promise<unknown> => pool.query("INSERT INTO play.presentation_outbox (table_id, ver, body) VALUES ($1, $2, '{}')", [BORD, ver]);
  await lagg(1);
  await lagg(2);
  await assert.rejects(lagg(2), nekas('presentation_outbox_pkey', '23505'));
  await assert.rejects(pool.query("UPDATE play.presentation_outbox SET status = 'lost'"), nekas('presentation_outbox_status_check'));
  await assert.rejects(
    pool.query("INSERT INTO play.presentation_receiver (table_id, ver, fingerprint, body) VALUES ($1, 0, $2, '{}')", [BORD, AVTRYCK]),
    nekas('presentation_receiver_ver_check'),
  );
});
