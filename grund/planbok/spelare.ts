// Spelarens rad: låsa och hämta den, läsa läget och bokföra en rörelse. bokfor() är den enda satsen som ändrar ett saldo.
import type { Las, Tx } from '@scout/grund-databas';
import { nyttSaldo } from './belopp.ts';
import { PlanbokFel, WalletDenied } from './fel.ts';
import type { Nekandeskal, Oren, Spelare } from './typer.ts';

/** Spelarens rad och det som är tillgängligt: saldot minus alla reservationer. */
export type Konto = Spelare & { tillgangligt: Oren };

const KOLUMNER =
  'p.id, p.operator_id AS "bolagId", p.currency AS valuta, p.balance_minor AS saldo, p.status, p.wallet_gen::text AS gen';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** TypeError om texten inte är en uuid med små bokstäver. Annars hade databasen fallit mitt i transaktionen. */
export function kravId(varde: unknown, vad: string): asserts varde is string {
  if (typeof varde !== 'string' || !UUID.test(varde)) throw new TypeError(`Ogiltigt id för ${vad}.`);
}

const saknas = (): PlanbokFel => new PlanbokFel('PLAYER_UNAVAILABLE', 'Spelaren finns inte.');

/** Sorterat på id, FOR NO KEY UPDATE. Dubbletter tas bort. Saknas någon: PlanbokFel PLAYER_UNAVAILABLE. */
export async function taSpelarlas(tx: Tx, spelarIds: readonly string[]): Promise<Spelare[]> {
  const ider = [...new Set(spelarIds)];
  for (const id of ider) kravId(id, 'spelaren');
  if (ider.length === 0) return [];
  // Raderna låses i den ordning de sorteras. Två transaktioner med samma spelare väntar då aldrig på varandra i ring.
  const { rows } = await tx.query<Spelare>(
    `SELECT ${KOLUMNER} FROM play.players p WHERE p.id = ANY($1::uuid[]) ORDER BY p.id FOR NO KEY UPDATE`,
    [ider],
  );
  if (rows.length !== ider.length) throw saknas();
  return rows;
}

export async function hamtaSpelare(las: Las, spelarId: string): Promise<Spelare | null> {
  kravId(spelarId, 'spelaren');
  const { rows } = await las.query<Spelare>(`SELECT ${KOLUMNER} FROM play.players p WHERE p.id = $1`, [spelarId]);
  return rows[0] ?? null;
}

// Det som följer används bara av planbok.ts och avrakning.ts -----------------------------------------------------

export async function lasKonto(las: Las, spelarId: string): Promise<Konto> {
  const { rows } = await las.query<Konto>(
    `SELECT ${KOLUMNER}, (p.balance_minor - coalesce(
       (SELECT sum(r.amount_minor) FROM play.wallet_reservations r WHERE r.player_id = p.id), 0))::bigint AS tillgangligt
     FROM play.players p WHERE p.id = $1`,
    [spelarId],
  );
  const [konto] = rows;
  if (!konto) throw saknas();
  return konto;
}

export const nekat = (konto: Konto, reason: Nekandeskal, reservationId: string | null = null): WalletDenied =>
  new WalletDenied({ playerId: konto.id, reservationId, walletGen: konto.gen, reason });

/** En blockerad spelare får slutföra det som redan är lovat, men inget nytt. En stängd får ingenting. */
export function kravLage(konto: Konto, val: { reservationId?: string; lovat?: boolean } = {}): void {
  if (konto.status === 'active' || (val.lovat && konto.status === 'blocked')) return;
  throw nekat(konto, 'player account is inactive', val.reservationId);
}

/** Rörelsen som redan är bokförd med nyckeln, eller null. Samma nyckel med annat innehåll nekas. */
export async function tidigareRorelse(tx: Tx, key: string, avtryck: string): Promise<{ ledgerId: string; amount: Oren } | null> {
  const { rows } = await tx.query<{ ledgerId: string; amount: Oren; avtryck: string }>(
    `SELECT l.id::text AS "ledgerId", abs(l.amount_minor) AS amount, l.source_fingerprint AS avtryck
     FROM play.ledger l WHERE l.source_key = $1`,
    [key],
  );
  const [rad] = rows;
  if (!rad) return null;
  if (rad.avtryck !== avtryck) throw new PlanbokFel('LEDGER_KEY_REUSED', 'Nyckeln är redan använd för en annan rörelse.');
  return { ledgerId: rad.ledgerId, amount: rad.amount };
}

/**
 * Ändrar saldot och skriver raden i ledger i en enda sats, så att det ena aldrig finns utan det andra. andring är
 * negativ för en dragning. Anroparen har spelarens lås, och har redan prövat läget, pengarna och nyckeln.
 */
export async function bokfor(
  tx: Tx,
  konto: Konto,
  i: { slag: string; andring: Oren; bordId: string; rundaId: string | null; key: string; avtryck: string },
): Promise<string> {
  nyttSaldo(konto.saldo, i.andring);
  const { rows } = await tx.query<{ ledgerId: string }>(
    `WITH ny AS (
       UPDATE play.players SET balance_minor = balance_minor + $2::bigint WHERE id = $1::uuid
       RETURNING id, balance_minor, currency
     )
     INSERT INTO play.ledger (player_id, table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
     SELECT ny.id, $3::uuid, $4::uuid, $5::text, $2::bigint, ny.balance_minor, ny.currency, $6::text, $7::text FROM ny
     RETURNING id::text AS "ledgerId"`,
    [konto.id, i.andring, i.bordId, i.rundaId, i.slag, i.key, i.avtryck],
  );
  const [rad] = rows;
  if (!rad) throw saknas();
  return rad.ledgerId;
}
