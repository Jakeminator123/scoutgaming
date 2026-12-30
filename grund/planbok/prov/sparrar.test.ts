// Fem av databasens skydd för pengar. Varje prov ser skyddet neka, tar bort det i sin egen databas och ser samma
// skrivning gå igenom. Annars vet ingen om det var skyddet som nekade.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Las, Svar } from '@scout/grund-databas';
import { ID, laggInRunda, NU } from '@scout/prov-fixtur';
import { nyckel, rigga } from './hjalp.ts';

const { a1, scout1 } = ID.spelare;
const BORD = ID.bord.oppet;
const RUNDA = '00000000-0000-4000-8000-000000000901';
const AVTRYCK = 'a'.repeat(64);
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });

const reservera = (las: Las, belopp: number, spelare = a1): Promise<Svar> =>
  las.query("INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES ('r1', $1, $2, 'stake', $3)", [
    spelare,
    BORD,
    belopp,
  ]);
const bokfor = (las: Las, key: string): Promise<Svar> =>
  las.query(
    `INSERT INTO play.ledger (player_id, table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
     SELECT id, $2, $3, 'payout', 500, balance_minor + 500, currency, $4, $5 FROM play.players WHERE id = $1`,
    [a1, BORD, RUNDA, key, AVTRYCK],
  );
const avrakna = (las: Las): Promise<Svar> =>
  las.query(
    `INSERT INTO play.settlements (round_id, player_id, player_operator_id, game_operator_id, game_id, table_id, currency,
       staked_minor, returned_minor, settled_at)
     SELECT $2, id, operator_id, $3, $4, $5, currency, 1000, 500, $6 FROM play.players WHERE id = $1`,
    [a1, RUNDA, ID.bolag.a, ID.spel.oppet, BORD, NU.toISOString()],
  );

test('utan triggern kan saldot understiga reservationerna', async (t) => {
  const { admin, som } = await rigga(t);
  const spelserver = som('spelserver');
  await reservera(spelserver, 60_000);
  const dra = (): Promise<Svar> => spelserver.query('UPDATE play.players SET balance_minor = 59999 WHERE id = $1', [a1]);
  await assert.rejects(dra(), nekas('wallet_balance_guard'));
  await admin.query('DROP TRIGGER player_guard ON play.players');
  assert.equal((await dra()).rowCount, 1);
});

test('utan triggern kan en spelare stängas med en reservation eller en öppen hand', async (t) => {
  const { admin, som } = await rigga(t);
  await reservera(som('spelserver'), 1);
  await som('spelserver').query('INSERT INTO play.wallet_hands (table_id, player_id) VALUES ($1, $2)', [BORD, scout1]);
  // Ingen tjänsteroll får skriva läget direkt, så admin gör det. Triggern gäller också admin.
  const stang = (spelare: string): Promise<Svar> => admin.query("UPDATE play.players SET status = 'closed' WHERE id = $1", [spelare]);
  for (const spelare of [a1, scout1]) await assert.rejects(stang(spelare), nekas('wallet_account_guard'));
  await admin.query('DROP TRIGGER player_guard ON play.players');
  for (const spelare of [a1, scout1]) assert.equal((await stang(spelare)).rowCount, 1);
});

test('utan den unika nyckeln bokförs samma rörelse två gånger', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: BORD, id: RUNDA });
  const key = nyckel(a1, 'payout');
  await bokfor(som('spelserver'), key);
  await assert.rejects(bokfor(som('spelserver'), key), nekas('ledger_source_key', '23505'));
  await admin.query('ALTER TABLE play.ledger DROP CONSTRAINT ledger_source_key');
  assert.equal((await bokfor(som('spelserver'), key)).rowCount, 1);
});

test('utan primärnyckeln avräknas samma spelare två gånger i en runda', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: BORD, id: RUNDA });
  await avrakna(som('spelserver'));
  await assert.rejects(avrakna(som('spelserver')), nekas('settlements_pkey', '23505'));
  await admin.query('ALTER TABLE play.settlements DROP CONSTRAINT settlements_pkey');
  assert.equal((await avrakna(som('spelserver'))).rowCount, 1);
});

test('utan triggern går det att ändra och ta bort en rad i ledgern och en avräkning', async (t) => {
  const { admin, som } = await rigga(t);
  await laggInRunda(admin, { bord: BORD, id: RUNDA });
  await bokfor(som('spelserver'), nyckel(a1, 'payout'));
  await avrakna(som('spelserver'));
  // Tjänsterollerna saknar rätten helt. Triggern är skyddet mot den som har den, därför admin.
  for (const [tabell, sats] of [['ledger', 'amount_minor = 501'], ['settlements', 'returned_minor = 501']] as const) {
    const andra = (): Promise<Svar> => admin.query(`UPDATE play.${tabell} SET ${sats} WHERE player_id = $1 AND round_id = $2`, [a1, RUNDA]);
    const taBort = (): Promise<Svar> => admin.query(`DELETE FROM play.${tabell} WHERE player_id = $1 AND round_id = $2`, [a1, RUNDA]);
    await assert.rejects(andra(), nekas('append_only'), `ändra ${tabell}`);
    await assert.rejects(taBort(), nekas('append_only'), `ta bort ur ${tabell}`);
    await admin.query(`DROP TRIGGER append_only ON play.${tabell}`);
    assert.equal((await andra()).rowCount, 1, `ändra ${tabell}`);
    assert.equal((await taBort()).rowCount, 1, `ta bort ur ${tabell}`);
  }
});
