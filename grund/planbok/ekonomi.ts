// Bolagets och chefens rapport ur settlements. Den räknas på spelets bolag, och netto är insats - ater, bolagets håll.
// Valutor läggs aldrig ihop. Ett läsfel kastas: det får aldrig se ut som noll kronor.
import { kravLasbevis, type Lasbevis, SakertFel, type Tx } from '@scout/grund-databas';
import type { Bolagsrad, Chefsrad, Oren, Period, Valuta } from './typer.ts';

/** Scouts fasta id ur grundschemat. Plånboken får inte läsa identity.operators. */
const SCOUT = '00000000-0000-4000-8000-000000000001';

const LANGSTA_PERIOD = 366 * 24 * 60 * 60 * 1000;

/** En ogiltig tid ger NaN, och då stämmer inget av villkoren. */
function kravPeriod({ fran, till }: Period): [fran: string, till: string] {
  const langd = till.getTime() - fran.getTime();
  if (!(langd >= 0 && langd <= LANGSTA_PERIOD)) throw new RangeError('Perioden är omvänd, ogiltig eller längre än 366 dygn.');
  return [fran.toISOString(), till.toISOString()];
}

function bolagUr(tx: Tx, bevis: Lasbevis): string {
  const omfang = kravLasbevis(tx, bevis, ['rapport.lasa']);
  if (omfang.slag !== 'bolag') throw new SakertFel('nekad', 403);
  return omfang.bolagId;
}

function kravAlla(tx: Tx, bevis: Lasbevis): void {
  if (kravLasbevis(tx, bevis, ['rapport.lasa_alla']).slag !== 'alla') throw new SakertFel('nekad', 403);
}

type Summor = { valuta: Valuta; rundor: number; insats: Oren; ater: Oren; scoutrundor: number; scoutinsats: Oren; scoutater: Oren };

/** $1 och $2 är perioden, $3 är Scout. En runda med två spelare är två rader men en runda. */
const SUMMOR = `currency AS valuta, count(DISTINCT round_id) AS rundor,
  sum(staked_minor)::bigint AS insats, sum(returned_minor)::bigint AS ater,
  count(DISTINCT round_id) FILTER (WHERE player_operator_id = $3::uuid) AS scoutrundor,
  coalesce(sum(staked_minor) FILTER (WHERE player_operator_id = $3::uuid), 0)::bigint AS scoutinsats,
  coalesce(sum(returned_minor) FILTER (WHERE player_operator_id = $3::uuid), 0)::bigint AS scoutater`;
const I_PERIODEN = 'settled_at >= $1::timestamptz AND settled_at < $2::timestamptz';

const medNetto = <Rad extends Summor>({ scoutrundor, scoutinsats, scoutater, ...rad }: Rad) => ({
  ...rad,
  netto: rad.insats - rad.ater,
  varavScout: { rundor: scoutrundor, insats: scoutinsats, ater: scoutater },
});

/** Ett bolag, per spel, dag och valuta. En dag utan rundor har ingen rad. */
export async function bolagsrapport(tx: Tx, bevis: Lasbevis, i: { period: Period }): Promise<Bolagsrad[]> {
  const bolagId = bolagUr(tx, bevis);
  const { rows } = await tx.query<Summor & { spelId: string; dag: string }>(
    `SELECT game_id AS "spelId", to_char(settled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS dag, ${SUMMOR}
     FROM play.settlements WHERE game_operator_id = $4::uuid AND ${I_PERIODEN}
     GROUP BY game_id, dag, currency ORDER BY dag, game_id, currency`,
    [...kravPeriod(i.period), SCOUT, bolagId],
  );
  return rows.map(medNetto);
}

/** Alla bolag, per bolag och valuta. Ett bolag utan rundor har ingen rad. */
export async function chefsrapport(tx: Tx, bevis: Lasbevis, i: { period: Period }): Promise<Chefsrad[]> {
  kravAlla(tx, bevis);
  const { rows } = await tx.query<Summor & { bolagId: string; aktiva: number }>(
    `SELECT game_operator_id AS "bolagId", count(DISTINCT player_id) AS aktiva, ${SUMMOR}
     FROM play.settlements WHERE ${I_PERIODEN}
     GROUP BY game_operator_id, currency ORDER BY game_operator_id, currency`,
    [...kravPeriod(i.period), SCOUT],
  );
  return rows.map(medNetto);
}

/** En spelare som har spelat hos två bolag räknas en gång. Därför går siffran inte att lägga ihop ur chefsrapporten. */
export async function aktivaSpelare(
  tx: Tx,
  bevis: Lasbevis,
  i: { period: Period },
): Promise<{ valuta: Valuta; aktiva: number }[]> {
  kravAlla(tx, bevis);
  const { rows } = await tx.query<{ valuta: Valuta; aktiva: number }>(
    `SELECT currency AS valuta, count(DISTINCT player_id) AS aktiva
     FROM play.settlements WHERE ${I_PERIODEN} GROUP BY currency ORDER BY currency`,
    kravPeriod(i.period),
  );
  return rows;
}
