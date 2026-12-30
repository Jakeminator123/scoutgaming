// Vem som får ändra pengar, prövat av databasen själv: riktig PostgreSQL med en inloggning per roll.
// Insats och rörelse görs med direkt SQL, så att provet säger något om rättigheten och inte om plånbokens kod.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Roll, transaktion } from '@scout/grund-databas';
import { ID, laggInRunda } from '@scout/prov-fixtur';
import { skapaSpelare, sattSpelarstatus } from '../konto.ts';
import { bokslut, riggaRiktig } from './hjalp.ts';

const NEKAD = { code: '42501' };
const { a1, a2 } = ID.spelare;
const TJANSTER = ['spelserver', 'webb', 'studio', 'dealerworker', 'lasning'] as const satisfies readonly Roll[];
const AVTRYCK = 'a'.repeat(64);

/** En riktig skrivning i var och en av plånbokens tabeller, och kolumnerna som ingen tjänst får ändra. */
const SKRIVNINGAR: Readonly<Record<string, string>> = {
  'ny spelare': `INSERT INTO play.players (id, operator_id, currency) VALUES ('${randomUUID()}', '${ID.bolag.a}', 'SEK')`,
  saldo: `UPDATE play.players SET balance_minor = balance_minor + 1 WHERE id = '${a1}'`,
  läge: `UPDATE play.players SET status = 'blocked' WHERE id = '${a1}'`,
  bolag: `UPDATE play.players SET operator_id = '${ID.bolag.b}' WHERE id = '${a1}'`,
  valuta: `UPDATE play.players SET currency = 'EUR' WHERE id = '${a1}'`,
  'raderad spelare': `DELETE FROM play.players WHERE id = '${a1}'`,
  ledgerrad: `INSERT INTO play.ledger (player_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
    VALUES ('${a1}', 'refill', 1, 100001, 'SEK', 'prov', '${AVTRYCK}')`,
  'ändrad ledgerrad': `UPDATE play.ledger SET amount_minor = 1 WHERE player_id = '${a1}'`,
  'raderad ledgerrad': `DELETE FROM play.ledger WHERE player_id = '${a1}'`,
  reservation: `INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor)
    VALUES ('prov', '${a1}', '${ID.bord.oppet}', 'stake', 1)`,
  'öppen hand': `INSERT INTO play.wallet_hands (table_id, player_id) VALUES ('${ID.bord.oppet}', '${a1}')`,
  avräkning: `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency,
    staked_minor, returned_minor, settled_at) VALUES ('${randomUUID()}', '${a1}', '${ID.bolag.a}', '${ID.bolag.a}', '${ID.spel.oppet}',
    '${ID.bord.oppet}', 'SEK', 1, 0, now())`,
  'ändrad avräkning': 'UPDATE play.settlements SET returned_minor = 1',
  'raderad avräkning': 'DELETE FROM play.settlements',
};
/** Det enda en tjänst får skriva direkt, och bara spelservern. */
const SPELSERVERNS = ['saldo', 'ledgerrad', 'reservation', 'öppen hand', 'avräkning'];

test('bara spelservern ändrar pengar, och ingen tjänst ändrar läge, bolag eller valuta', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const fore = await bokslut(admin);
  for (const roll of TJANSTER) {
    const gick: string[] = [];
    const klient = await som(roll).connect();
    try {
      // lasning läser skrivskyddat som förval. Det går att stänga av, så skyddet är rättigheten.
      await klient.query('SET default_transaction_read_only = off');
      for (const [vad, sql] of Object.entries(SKRIVNINGAR)) {
        await klient.query('BEGIN');
        try {
          await klient.query(sql);
          gick.push(vad);
        } catch (fel) {
          assert.equal((fel as { code?: string }).code, NEKAD.code, `${roll}, ${vad}: ${String(fel)}`);
        }
        await klient.query('ROLLBACK');
      }
    } finally {
      klient.release(true);
    }
    assert.deepEqual(gick, roll === 'spelserver' ? SPELSERVERNS : [], roll);
  }
  assert.deepEqual(await bokslut(admin), fore);
});

test('som spelserver går en hel runda: reservation, dragning, öppen hand, utbetalning och avräkning', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const spelserver = som('spelserver');
  const runda = randomUUID();
  await transaktion(spelserver, async (tx) => {
    const bokfor = async (slag: string, belopp: number): Promise<void> => {
      const { rows: [rad] } = await tx.query<{ balance_minor: number }>(
        'UPDATE play.players SET balance_minor = balance_minor + $2 WHERE id = $1 RETURNING balance_minor', [a1, belopp]);
      await tx.query(
        `INSERT INTO play.ledger (player_id, table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
         VALUES ($1, $2, $3, $4, $5, $6, 'SEK', $7, $8)`,
        [a1, ID.bord.oppet, runda, slag, belopp, rad!.balance_minor, `prov:${slag}`, AVTRYCK],
      );
    };
    await tx.query('SELECT id FROM play.players WHERE id = $1 FOR NO KEY UPDATE', [a1]);
    await tx.query(SKRIVNINGAR.reservation!);
    await tx.query("UPDATE play.wallet_reservations SET amount_minor = 500 WHERE reservation_id = 'prov'");
    await laggInRunda(tx, { bord: ID.bord.oppet, id: runda });
    await tx.query("DELETE FROM play.wallet_reservations WHERE reservation_id = 'prov'");
    await bokfor('stake', -500);
    await tx.query(SKRIVNINGAR['öppen hand']!);
    await bokfor('payout', 1_000);
    await tx.query('DELETE FROM play.wallet_hands WHERE player_id = $1', [a1]);
    await tx.query(
      `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency, staked_minor, returned_minor, settled_at)
       VALUES ($1, $2, $3, $3, $4, $5, 'SEK', 500, 1000, now())`,
      [runda, a1, ID.bolag.a, ID.spel.oppet, ID.bord.oppet],
    );
  });
  const { rows } = await admin.query('SELECT kind, amount_minor, balance_after_minor FROM play.ledger WHERE player_id = $1 ORDER BY id', [a1]);
  assert.deepEqual(rows, [
    { kind: 'start_credit', amount_minor: 100_000, balance_after_minor: 100_000 },
    { kind: 'stake', amount_minor: -500, balance_after_minor: 99_500 },
    { kind: 'payout', amount_minor: 1_000, balance_after_minor: 100_500 },
  ]);
  assert.deepEqual((await admin.query('SELECT balance_minor FROM play.players WHERE id = $1', [a1])).rows, [{ balance_minor: 100_500 }]);
});

test('bara webben får köra de två databasfunktionerna', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const fore = await bokslut(admin);
  const kor = (roll: Roll) => ({
    skapa: () =>
      transaktion(som(roll), (tx) =>
        skapaSpelare(tx, {
          spelarId: randomUUID(),
          bolagId: ID.bolag.a,
          namnnyckel: `ny-${roll}`,
          epost: null,
          visningsnamn: 'Ny Spelare',
          sprak: 'sv',
          losenord: { salt: 'a1'.repeat(16), hash: 'b2'.repeat(64) },
          aktorId: ID.konton.scout,
        })),
    sparra: () => transaktion(som(roll), (tx) => sattSpelarstatus(tx, { spelarId: a2, status: 'blocked', aktorId: ID.konton.scout, skal: null })),
  });
  for (const roll of TJANSTER) {
    if (roll === 'webb') continue;
    await assert.rejects(kor(roll).skapa(), NEKAD, roll);
    await assert.rejects(kor(roll).sparra(), NEKAD, roll);
  }
  assert.deepEqual(await bokslut(admin), fore);
  assert.equal((await kor('webb').skapa()).skapad, true);
  assert.equal((await kor('webb').sparra()).andrad, true);
});
