// Spärrarna för pengar i grundschemat. Plånbokens kod provas i grund/planbok/prov från steg 3.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, laggInRunda, NU } from '@scout/prov-fixtur';
import { installera, lasSchemafiler, planera } from '../installera.ts';
import { transaktion } from '../transaktion.ts';
import type { Databaspool, Fragare, Rad, Schemafil } from '../typer.ts';
import { bild, skillnad } from './hjalp-person.ts';

const { a1, scout1, b1 } = ID.spelare;
const AVTRYCK = 'a'.repeat(64);
const RUNDA = '00000000-0000-4000-8000-000000000901';
const START = 100_000;
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });

async function medFixtur(t: TestContext): Promise<Databaspool> {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  return pool;
}

const reservera = (fragare: Fragare, id: string, belopp: number | string, val: { spelare?: string; bord?: string; slag?: string } = {}): Promise<unknown> =>
  fragare.query('INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES ($1, $2, $3, $4, $5)', [
    id,
    val.spelare ?? a1,
    val.bord ?? ID.bord.oppet,
    val.slag ?? 'stake',
    belopp,
  ]);
const andraReservation = (fragare: Fragare, id: string, sats: string): Promise<unknown> =>
  fragare.query(`UPDATE play.wallet_reservations SET ${sats} WHERE reservation_id = $1`, [id]);
const slapp = (fragare: Fragare, id: string): Promise<unknown> => fragare.query('DELETE FROM play.wallet_reservations WHERE reservation_id = $1', [id]);
const hand = (fragare: Fragare, spelare = a1, bord = ID.bord.oppet): Promise<unknown> =>
  fragare.query('INSERT INTO play.wallet_hands (table_id, player_id) VALUES ($1, $2)', [bord, spelare]);
const andraSpelare = (fragare: Fragare, sats: string, spelare = a1): Promise<unknown> =>
  fragare.query(`UPDATE play.players SET ${sats} WHERE id = $1`, [spelare]);

interface Planbok extends Rad {
  balance_minor: number;
  wallet_gen: number;
  status: string;
}
const planbok = async (fragare: Fragare, spelare = a1): Promise<Planbok> =>
  (await fragare.query<Planbok>('SELECT balance_minor, wallet_gen, status FROM play.players WHERE id = $1', [spelare])).rows[0]!;

const bokfor = (fragare: Fragare, val: { spelare?: string; slag: string; belopp: number | string; valuta?: string; nyckel?: string; bord?: string; runda?: string }): Promise<unknown> =>
  fragare.query(
    `INSERT INTO play.ledger (player_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint, table_id, round_id)
     VALUES ($1, $2, $3, 0, $4, $5, $6, $7, $8)`,
    [
      val.spelare ?? a1, val.slag, val.belopp, val.valuta ?? 'SEK', val.nyckel ?? `prov:${val.slag}:${val.belopp}`, AVTRYCK,
      val.bord ?? null, val.runda ?? null,
    ],
  );

test('reserverade pengar kan inte lämna saldot', async (t) => {
  const pool = await medFixtur(t);
  await reservera(pool, 'r1', 60_000);
  await reservera(pool, 'r2', 10_000, { slag: 'insurance' });
  await andraSpelare(pool, 'balance_minor = 70000');
  // Den som skriver bokför först och drar sedan. Nekas saldot följer inte heller raden i ledger med.
  await assert.rejects(
    transaktion(pool, async (tx) => {
      await bokfor(tx, { slag: 'stake', belopp: -1, nyckel: 'nekad' });
      await andraSpelare(tx, 'balance_minor = balance_minor - 1');
    }),
    nekas('wallet_balance_guard'),
  );
  assert.equal((await planbok(pool)).balance_minor, 70_000);
  assert.deepEqual((await pool.query("SELECT id FROM play.ledger WHERE source_key = 'nekad'")).rows, []);
  await slapp(pool, 'r2');
  await andraSpelare(pool, 'balance_minor = 60000');
  await assert.rejects(andraSpelare(pool, 'balance_minor = 59999'), nekas('wallet_balance_guard'));
});

test('samma pengar kan inte reserveras två gånger, inte heller vid ett annat bord', async (t) => {
  const pool = await medFixtur(t);
  await reservera(pool, 'r1', 60_000);
  await assert.rejects(reservera(pool, 'r2', 40_001, { bord: ID.bord.bOppet }), nekas('wallet_reservation_guard'));
  await reservera(pool, 'r2', 40_000, { bord: ID.bord.bOppet });
  await assert.rejects(andraReservation(pool, 'r1', 'amount_minor = 60001'), nekas('wallet_reservation_guard'));
  await andraReservation(pool, 'r2', 'amount_minor = 39999');
  await andraReservation(pool, 'r1', 'amount_minor = 60001');
  await assert.rejects(reservera(pool, 'r3', 0), nekas('wallet_reservations_amount_minor_check'));
  await assert.rejects(reservera(pool, 'r1', 1, { spelare: scout1 }), nekas('wallet_reservations_pkey', '23505'));
});

test('en reservation byter aldrig spelare, bord eller slag, och spärren sätter dess generation', async (t) => {
  const pool = await medFixtur(t);
  await reservera(pool, 'r1', 1_000);
  for (const sats of [`player_id = '${scout1}'`, `table_id = '${ID.bord.bOppet}'`, "kind = 'insurance'", "reservation_id = 'r9'"]) {
    await assert.rejects(andraReservation(pool, 'r1', sats), nekas('wallet_reservation_guard'), sats);
  }
  const generation = async (): Promise<unknown> =>
    (await pool.query("SELECT generation FROM play.wallet_reservations WHERE reservation_id = 'r1'")).rows[0]!.generation;
  assert.equal(await generation(), 1);
  await andraReservation(pool, 'r1', 'amount_minor = 2000, generation = 77');
  assert.equal(await generation(), 2);
  await andraReservation(pool, 'r1', 'amount_minor = 2000, generation = 77');
  assert.equal(await generation(), 2);
});

test('en spärrad spelare får behålla det som är lagt men inte lägga mer', async (t) => {
  const pool = await medFixtur(t);
  await reservera(pool, 'r1', 2_000);
  await andraSpelare(pool, "status = 'blocked'");
  await assert.rejects(reservera(pool, 'r2', 1), nekas('wallet_reservation_guard'));
  await assert.rejects(andraReservation(pool, 'r1', 'amount_minor = 2001'), nekas('wallet_reservation_guard'));
  await andraReservation(pool, 'r1', 'amount_minor = 1500');
  // En insats som redan är tagen spelas klart och betalas ut.
  await transaktion(pool, async (tx) => {
    await slapp(tx, 'r1');
    await andraSpelare(tx, 'balance_minor = balance_minor - 1500');
    await hand(tx);
  });
  await andraSpelare(pool, 'balance_minor = balance_minor + 3000');
  assert.equal((await planbok(pool)).balance_minor, START + 1_500);
});

test('plånbokens generation höjs vid varje ändring och sänks aldrig', async (t) => {
  const pool = await medFixtur(t);
  const steg = async (arbete: () => Promise<unknown>): Promise<number> => {
    const fore = (await planbok(pool)).wallet_gen;
    await arbete();
    return (await planbok(pool)).wallet_gen - fore;
  };
  assert.equal(await steg(() => andraSpelare(pool, 'balance_minor = balance_minor + 1')), 1);
  assert.equal(await steg(() => andraSpelare(pool, "status = 'blocked'")), 1);
  assert.equal(await steg(() => andraSpelare(pool, "status = 'active', balance_minor = balance_minor - 1")), 1);
  assert.equal(await steg(() => andraSpelare(pool, 'balance_minor = balance_minor')), 0, 'Samma saldo är ingen ändring.');
  assert.equal(await steg(() => reservera(pool, 'r1', 500)), 1);
  assert.equal(await steg(() => andraReservation(pool, 'r1', 'amount_minor = 600')), 1);
  assert.equal(await steg(() => andraReservation(pool, 'r1', 'amount_minor = 600')), 0);
  assert.equal(await steg(() => slapp(pool, 'r1')), 1);
  await assert.rejects(andraSpelare(pool, 'wallet_gen = wallet_gen - 1'), nekas('wallet_generation'));
  assert.equal(await steg(() => andraSpelare(pool, 'wallet_gen = 0, balance_minor = balance_minor + 1')), 1, 'Höjningen går före.');
});

test('samma källnyckel bokförs en gång, också för en annan spelare', async (t) => {
  const pool = await medFixtur(t);
  await bokfor(pool, { slag: 'payout', belopp: 500, nyckel: 'runda-1:a1:payout' });
  await assert.rejects(bokfor(pool, { slag: 'payout', belopp: 500, nyckel: 'runda-1:a1:payout' }), nekas('ledger_source_key', '23505'));
  await assert.rejects(
    bokfor(pool, { slag: 'refill', belopp: 900, nyckel: 'runda-1:a1:payout', spelare: scout1 }),
    nekas('ledger_source_key', '23505'),
  );
});

test('en bokförd rad med en runda har också rundans bord', async (t) => {
  const pool = await medFixtur(t);
  const insats = { slag: 'stake', belopp: -500 };
  await laggInRunda(pool, { bord: ID.bord.oppet, id: RUNDA });
  await assert.rejects(bokfor(pool, { ...insats, bord: ID.bord.bOppet, runda: RUNDA }), nekas('ledger_round', '23503'));
  await assert.rejects(bokfor(pool, { ...insats, runda: RUNDA }), nekas('ledger_round_has_table'), 'Utan bord prövas inte rundan.');
  await bokfor(pool, { ...insats, bord: ID.bord.oppet, runda: RUNDA });
  await bokfor(pool, { slag: 'refill', belopp: 500, bord: ID.bord.oppet });
});

test('tecknet på beloppet stämmer med slaget, och beloppet är hela ören', async (t) => {
  const pool = await medFixtur(t);
  for (const slag of ['stake', 'insurance', 'double', 'split']) {
    await bokfor(pool, { slag, belopp: -500 });
    for (const belopp of [500, 0]) await assert.rejects(bokfor(pool, { slag, belopp }), nekas('ledger_amount_sign'), `${slag} ${belopp}`);
  }
  for (const slag of ['start_credit', 'payout', 'refill']) {
    await bokfor(pool, { slag, belopp: 500 });
    for (const belopp of [-500, 0]) await assert.rejects(bokfor(pool, { slag, belopp }), nekas('ledger_amount_sign'), `${slag} ${belopp}`);
  }
  await assert.rejects(bokfor(pool, { slag: 'bonus', belopp: 500 }), nekas('ledger_kind_check'));
  await assert.rejects(bokfor(pool, { slag: 'payout', belopp: '10.50' }), { code: '22P02' });
  await assert.rejects(reservera(pool, 'r1', '10.50'), { code: '22P02' });
  await assert.rejects(andraSpelare(pool, 'balance_minor = 9007199254740992'), nekas('players_balance_minor_check'));
  await assert.rejects(andraSpelare(pool, 'balance_minor = -1'), { code: '23514' });
});

test('en spelare stängs inte med en reservation eller en öppen hand', async (t) => {
  const pool = await medFixtur(t);
  const stang = (): Promise<unknown> => andraSpelare(pool, "status = 'closed'");
  await reservera(pool, 'r1', 500);
  await assert.rejects(stang(), nekas('wallet_account_guard'));
  await slapp(pool, 'r1');
  await hand(pool);
  await assert.rejects(stang(), nekas('wallet_account_guard'));
  assert.equal((await planbok(pool)).status, 'active');
  await andraSpelare(pool, "status = 'blocked'");
  await pool.query('DELETE FROM play.wallet_hands WHERE player_id = $1', [a1]);
  await stang();
  await assert.rejects(hand(pool), nekas('wallet_hand_guard'));
  await assert.rejects(reservera(pool, 'r2', 1), nekas('wallet_reservation_guard'));
});

test('ett lås på spelaren stoppar en andra dragning men inte en ny rad som pekar på spelaren', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await reservera(db.admin, 'r1', 500);
  await hand(db.admin);
  const [drar, andra] = [await db.som('spelserver').connect(), await db.som('spelserver').connect()];
  const narvaro = (): Promise<unknown> =>
    andra.query('INSERT INTO play.table_presence (table_id, player_id, seen_at) VALUES ($1, $2, now())', [ID.bord.bOppet, a1]);
  // Var och en låser spelarens rad på sitt eget ställe i spärrarna, så de provas en i taget.
  const dragningar: Record<string, () => Promise<unknown>> = {
    'ny reservation': () => reservera(drar, 'r2', 500),
    'släppt reservation': () => slapp(drar, 'r1'),
    'ny hand': () => hand(drar, a1, ID.bord.pausat),
    'avslutad hand': () => drar.query('DELETE FROM play.wallet_hands WHERE player_id = $1', [a1]),
  };
  try {
    await andra.query("SET lock_timeout = '200ms'");
    for (const [namn, dra] of Object.entries(dragningar)) {
      await drar.query('BEGIN');
      await dra();
      await andra.query('BEGIN');
      await narvaro();
      await assert.rejects(hand(andra, a1, ID.bord.bOppet), { code: '55P03' }, `${namn}: den andra dragningen väntar`);
      await andra.query('ROLLBACK');
      await drar.query('ROLLBACK');
    }
  } finally {
    drar.release(true);
    andra.release(true);
  }
});

test('två samtidiga reservationer kan inte ta samma pengar', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const [forst, sedan] = [await db.som('spelserver').connect(), await db.som('spelserver').connect()];
  try {
    await forst.query('BEGIN');
    await reservera(forst, 'r1', 60_000);
    const vantar = assert.rejects(reservera(sedan, 'r2', 60_000, { bord: ID.bord.bOppet }), nekas('wallet_reservation_guard'));
    const { rows: [pid] } = await forst.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    // Den andra ska stå i kön innan den första sparar, annars provas inget lås.
    for (let forsok = 0; ; forsok++) {
      const { rows } = await db.admin.query('SELECT pid FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))', [pid!.pid]);
      if (rows.length > 0) break;
      assert.ok(forsok < 200, 'Den andra reservationen väntade aldrig.');
      await new Promise((klar) => setTimeout(klar, 25));
    }
    await forst.query('COMMIT');
    await vantar;
    assert.deepEqual((await db.admin.query('SELECT reservation_id FROM play.wallet_reservations')).rows, [{ reservation_id: 'r1' }]);
  } finally {
    forst.release(true);
    sedan.release(true);
  }
});

test('en hand har fast identitet och kräver en spelare', async (t) => {
  const pool = await medFixtur(t);
  await hand(pool);
  await assert.rejects(pool.query('UPDATE play.wallet_hands SET player_id = $1', [scout1]), nekas('wallet_hand_guard'));
  await assert.rejects(pool.query('UPDATE play.wallet_hands SET table_id = $1', [ID.bord.bOppet]), nekas('wallet_hand_guard'));
  await assert.rejects(hand(pool), nekas('wallet_hands_pkey', '23505'));
  await assert.rejects(hand(pool, ID.konton.aAdmin), nekas('wallet_hand_guard', '23503'));
  await assert.rejects(reservera(pool, 'r1', 1, { spelare: ID.konton.aAdmin }), nekas('wallet_reservation_guard', '23503'));
});

test('spelarens bolag och valuta ändras aldrig', async (t) => {
  const pool = await medFixtur(t);
  for (const sats of [`operator_id = '${ID.bolag.b}'`, "currency = 'EUR'", `operator_id = '${ID.bolag.scout}', balance_minor = 0`]) {
    await assert.rejects(andraSpelare(pool, sats), nekas('player_identity_guard'), sats);
  }
  assert.deepEqual(await planbok(pool), { balance_minor: START, wallet_gen: 0, status: 'active' });
});

interface Avrakning {
  spelare: string;
  spelarbolag: string;
  spelbolag?: string;
  spel?: string;
  bord?: string;
  valuta?: string;
  insats?: number;
}
const avrakna = (fragare: Fragare, val: Avrakning): Promise<unknown> =>
  fragare.query(
    `INSERT INTO play.settlements (round_id, player_id, player_operator_id, game_operator_id, game_id, table_id, currency,
       staked_minor, returned_minor, settled_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 250, $9)`,
    [
      RUNDA,
      val.spelare,
      val.spelarbolag,
      val.spelbolag ?? ID.bolag.a,
      val.spel ?? ID.spel.oppet,
      val.bord ?? ID.bord.oppet,
      val.valuta ?? 'SEK',
      val.insats ?? 1_000,
      NU.toISOString(),
    ],
  );

test('avräkningen sparar både spelets och spelarens bolag, och fel bolag nekas', async (t) => {
  const pool = await medFixtur(t);
  await laggInRunda(pool, { bord: ID.bord.oppet, id: RUNDA });
  const scouts = { spelare: scout1, spelarbolag: ID.bolag.scout };
  await avrakna(pool, scouts);
  await avrakna(pool, { spelare: a1, spelarbolag: ID.bolag.a, insats: 0 });
  await assert.rejects(avrakna(pool, scouts), nekas('settlements_pkey', '23505'), 'En runda avräknas en gång per spelare.');

  const a2 = { spelare: ID.spelare.a2, spelarbolag: ID.bolag.a };
  await assert.rejects(avrakna(pool, { ...a2, spelarbolag: ID.bolag.scout }), nekas('settlements_player_operator', '23503'));
  await assert.rejects(avrakna(pool, { ...a2, spelbolag: ID.bolag.scout }), nekas('settlements_game_operator', '23503'));
  await assert.rejects(avrakna(pool, { ...a2, spel: ID.spel.pausat }), nekas('settlements_round', '23503'), 'Fel spel för rundan.');
  await assert.rejects(avrakna(pool, { ...a2, bord: ID.bord.bOppet }), nekas('settlements_round', '23503'), 'Fel bord för rundan.');
  await assert.rejects(avrakna(pool, { ...a2, insats: -1 }), nekas('settlements_staked_minor_check'));
  assert.deepEqual(
    (await pool.query(`SELECT game_operator_id AS bolag, currency, sum(staked_minor - returned_minor) AS netto FROM play.settlements GROUP BY 1, 2`)).rows,
    [{ bolag: ID.bolag.a, currency: 'SEK', netto: '500' }],
  );
});

test('ledger går bara i spelarens valuta, och avräkningen också bara i spelets', async (t) => {
  const pool = await medFixtur(t);
  await laggInRunda(pool, { bord: ID.bord.oppet, id: RUNDA });
  await assert.rejects(bokfor(pool, { slag: 'payout', belopp: 500, valuta: 'EUR' }), nekas('ledger_player_currency', '23503'));
  await assert.rejects(bokfor(pool, { slag: 'payout', belopp: 500, valuta: 'SEK', spelare: b1 }), nekas('ledger_player_currency', '23503'));
  await assert.rejects(avrakna(pool, { spelare: a1, spelarbolag: ID.bolag.a, valuta: 'EUR' }), nekas('settlements_player_currency', '23503'));
  // Scouts andra spelare har EUR och spelet går i SEK.
  const scouts = { spelare: ID.spelare.scout2, spelarbolag: ID.bolag.scout };
  await assert.rejects(avrakna(pool, { ...scouts, valuta: 'EUR' }), nekas('settlements_game_currency', '23503'));
  await assert.rejects(avrakna(pool, { ...scouts, valuta: 'SEK' }), nekas('settlements_player_currency', '23503'));
  await bokfor(pool, { slag: 'payout', belopp: 500, valuta: 'EUR', spelare: b1 });
});

/** Spelare vars saldo inte är summan av ledger. Ska alltid vara tom. */
const FEL_SALDO = `SELECT p.id, p.balance_minor - coalesce(sum(l.amount_minor), 0) AS skillnad
  FROM play.players p LEFT JOIN play.ledger l ON l.player_id = p.id GROUP BY p.id
  HAVING p.balance_minor <> coalesce(sum(l.amount_minor), 0) ORDER BY p.id`;

test('kontrollfrågan hittar ett saldo som inte är summan av ledger', async (t) => {
  const pool = await medFixtur(t);
  assert.deepEqual((await pool.query(FEL_SALDO)).rows, []);
  await transaktion(pool, async (tx) => {
    await andraSpelare(tx, 'balance_minor = balance_minor - 700');
    await bokfor(tx, { slag: 'stake', belopp: -700 });
  });
  assert.deepEqual((await pool.query(FEL_SALDO)).rows, []);
  await andraSpelare(pool, 'balance_minor = balance_minor + 1');
  await bokfor(pool, { slag: 'refill', belopp: 300, spelare: scout1 });
  assert.deepEqual((await pool.query(FEL_SALDO)).rows, [
    { id: scout1, skillnad: '-300' },
    { id: a1, skillnad: '1' },
  ]);
});

test('075 går in i en databas med rader i ledgern: indexet har bara dragningarna per bord, och ingen rad ändras', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]) => installera(migrator, { mal: (await planera(migrator)).mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  assert.equal((await kor(filer.filter(({ version }) => version !== 75))).klar, true);
  await laggInFixtur(pool);
  await laggInRunda(pool, { bord: ID.bord.oppet, id: RUNDA });
  await bokfor(pool, { slag: 'stake', belopp: -500, bord: ID.bord.oppet, runda: RUNDA });
  await bokfor(pool, { slag: 'payout', belopp: 700, bord: ID.bord.oppet, runda: RUNDA });
  const index = async (): Promise<Rad[]> => (await pool.query(
    `SELECT pg_get_indexdef(indexrelid) AS text, indisvalid AND indisready AS helt FROM pg_index
     WHERE indrelid = 'play.ledger'::regclass AND indexrelid::regclass::text = 'play.ledger_table_debits'`,
  )).rows;
  assert.deepEqual(await index(), []);
  const fore = await bild(pool);

  assert.equal((await kor(filer)).klar, true);
  assert.deepEqual(skillnad(fore, await bild(pool)), { 'ops.schema_migrations 75': 'ny' });
  assert.deepEqual(await index(), [
    { text: 'CREATE INDEX ledger_table_debits ON play.ledger USING btree (table_id, id) WHERE (amount_minor < 0)', helt: true },
  ]);
});
