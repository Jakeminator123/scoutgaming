// Spelarens eget: summor, rundor och konto. netto är ater - insats, spelarens håll.
import { kravLasbevis, type Lasbevis, SakertFel, type Tx } from '@scout/grund-databas';
import { kravAntal } from './listor.ts';
import type { Oren, Spelarhistorik, Spelarkonto, Spelarrunda } from './typer.ts';

/** Spelarens rätt till sina egna pengar. Den står bara här, och grund/konton utfärdar beviset med exakt den texten. */
const EGEN_RATT = 'egna_pengar.lasa';

const FORVAL_RUNDOR = 50;
const FLEST_RUNDOR = 100;

function spelareUr(tx: Tx, bevis: Lasbevis): string {
  const omfang = kravLasbevis(tx, bevis, [EGEN_RATT]);
  if (omfang.slag !== 'spelare') throw new SakertFel('nekad', 403);
  return omfang.spelarId;
}

type Summor = Omit<Spelarhistorik, 'netto' | 'senaste'>;
/** Fälten är null när spelaren inte har någon runda. */
type Senaste = { sistaInsats: Oren | null; sistaAter: Oren; sistaVid: Date };

/** null när spelaren inte finns. En spelare utan rundor får nollor i sin valuta. Svaret bär inga id:n. */
export async function spelarhistorik(tx: Tx, bevis: Lasbevis): Promise<Spelarhistorik | null> {
  // En enda fråga, så att summorna och den senaste rundan alltid är ur samma bild.
  const { rows } = await tx.query<Summor & Senaste>(
    `SELECT p.currency AS valuta, s.*, r.staked_minor AS "sistaInsats", r.returned_minor AS "sistaAter", r.settled_at AS "sistaVid"
     FROM play.players p
     CROSS JOIN LATERAL (
       SELECT count(*) AS rundor,
         count(*) FILTER (WHERE returned_minor > staked_minor) AS vunna,
         count(*) FILTER (WHERE returned_minor < staked_minor) AS forlorade,
         coalesce(sum(staked_minor), 0)::bigint AS insats,
         coalesce(sum(returned_minor), 0)::bigint AS ater
       FROM play.settlements WHERE player_id = p.id
     ) s
     LEFT JOIN LATERAL (
       SELECT staked_minor, returned_minor, settled_at FROM play.settlements WHERE player_id = p.id
       ORDER BY settled_at DESC, round_id DESC LIMIT 1
     ) r ON true
     WHERE p.id = $1::uuid`,
    [spelareUr(tx, bevis)],
  );
  const rad = rows[0];
  if (!rad) return null;
  const { sistaInsats, sistaAter, sistaVid, ...summor } = rad;
  const netto = sistaInsats === null ? 0 : sistaAter - sistaInsats;
  return {
    ...summor,
    netto: summor.ater - summor.insats,
    senaste:
      sistaInsats === null
        ? null
        : { insats: sistaInsats, ater: sistaAter, netto, utfall: netto > 0 ? 'win' : netto < 0 ? 'loss' : 'push', vid: sistaVid },
  };
}

/** Nyast först. fore är den sista raden på förra sidan. Förval 50, högst 100. */
export async function spelarrundor(
  tx: Tx,
  bevis: Lasbevis,
  u: { antal?: number; fore?: { vid: Date; rundaId: string } } = {},
): Promise<readonly Spelarrunda[]> {
  const spelarId = spelareUr(tx, bevis);
  const antal = kravAntal(u.antal ?? FORVAL_RUNDOR, FLEST_RUNDOR);
  // Rundans id skiljer två rundor på samma millisekund åt. Tiden skrivs alltid i hela millisekunder, som en Date.
  const { rows } = await tx.query<Spelarrunda>(
    `SELECT round_id AS "rundaId", game_id AS "spelId", staked_minor AS insats, returned_minor AS ater,
       returned_minor - staked_minor AS netto, currency AS valuta, settled_at AS vid
     FROM play.settlements
     WHERE player_id = $1::uuid AND ($2::timestamptz IS NULL OR (settled_at, round_id) < ($2::timestamptz, $3::uuid))
     ORDER BY settled_at DESC, round_id DESC LIMIT $4`,
    [spelarId, u.fore?.vid.toISOString() ?? null, u.fore?.rundaId ?? null, antal],
  );
  return rows;
}

/** null när spelaren inte finns. Tillträdet till ett bord och saldot i huvudet läses härifrån. */
export async function spelarkonto(tx: Tx, bevis: Lasbevis): Promise<Spelarkonto | null> {
  const { rows } = await tx.query<Spelarkonto>(
    `SELECT id, operator_id AS "bolagId", currency AS valuta, balance_minor AS saldo, status
     FROM play.players WHERE id = $1::uuid`,
    [spelareUr(tx, bevis)],
  );
  return rows[0] ?? null;
}
