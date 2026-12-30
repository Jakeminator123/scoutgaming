// Spelarlista, antal och pengajournal, för ett bolag eller för alla. Listorna bär bara id:n, aldrig namn eller inloggning.
import { kravLasbevis, type Lasbevis, SakertFel, type Tx } from '@scout/grund-databas';
import type { Journalrad, Lista, Spelarrad } from './typer.ts';

const FLEST_SPELARE = 500;
const FLEST_RORELSER = 100;

/** Ett antal utanför gränsen är ett fel. Svaret kortas aldrig utan att någon får veta det. */
export function kravAntal(antal: number, flest: number): number {
  if (!Number.isInteger(antal) || antal < 1 || antal > flest) throw new RangeError(`Antalet är 1 till ${flest}.`);
  return antal;
}

/**
 * Villkoret $1 OR operator_id = $2 i varje fråga. Alla bolag kräver ett uttryckligt true: ett bolags-id som saknas ger
 * då inga rader, aldrig allas.
 */
function urval(tx: Tx, bevis: Lasbevis): [alla: boolean, bolagId: string | null] {
  const omfang = kravLasbevis(tx, bevis, ['spelare.lasa']);
  if (omfang.slag === 'alla') return [true, null];
  if (omfang.slag === 'bolag') return [false, omfang.bolagId];
  throw new SakertFel('nekad', 403);
}

/** Frågan hämtar en rad mer än den visar. */
const avkorta = <Rad>(rader: Rad[], antal: number): Lista<Rad> => ({ rader: rader.slice(0, antal), fler: rader.length > antal });

/** Nyast först, förval och högst 500. En tom lista i spelarIds ger ingen spelare. */
export async function spelarlista(
  tx: Tx,
  bevis: Lasbevis,
  i: { spelarIds?: readonly string[]; antal?: number } = {},
): Promise<Lista<Spelarrad>> {
  const vilka = urval(tx, bevis);
  const antal = kravAntal(i.antal ?? FLEST_SPELARE, FLEST_SPELARE);
  const { rows } = await tx.query<Spelarrad>(
    `SELECT id, operator_id AS "bolagId", currency AS valuta, balance_minor AS saldo, status, created_at AS skapad
     FROM play.players
     WHERE ($1::boolean OR operator_id = $2::uuid) AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))
     ORDER BY created_at DESC, id DESC LIMIT $4`,
    [...vilka, i.spelarIds ?? null, antal + 1],
  );
  return avkorta(rows, antal);
}

export async function antalSpelare(tx: Tx, bevis: Lasbevis): Promise<number> {
  const { rows } = await tx.query<{ antal: number }>(
    'SELECT count(*) AS antal FROM play.players WHERE $1::boolean OR operator_id = $2::uuid',
    urval(tx, bevis),
  );
  return rows[0]!.antal;
}

/** Nyast först, förval och högst 100. spelarId är ett urval inom beviset och ger aldrig mer än det. */
export async function pengajournal(
  tx: Tx,
  bevis: Lasbevis,
  i: { spelarId?: string; antal?: number } = {},
): Promise<Lista<Journalrad>> {
  const vilka = urval(tx, bevis);
  const antal = kravAntal(i.antal ?? FLEST_RORELSER, FLEST_RORELSER);
  const { rows } = await tx.query<Journalrad>(
    `SELECT l.player_id AS "spelarId", l.kind AS slag, l.amount_minor AS belopp, l.balance_after_minor AS "saldoEfter",
       l.currency AS valuta, l.at AS vid
     FROM play.ledger l JOIN play.players p ON p.id = l.player_id
     WHERE ($1::boolean OR p.operator_id = $2::uuid) AND ($3::uuid IS NULL OR l.player_id = $3::uuid)
     ORDER BY l.id DESC LIMIT $4`,
    [...vilka, i.spelarId ?? null, antal + 1],
  );
  return avkorta(rows, antal);
}
