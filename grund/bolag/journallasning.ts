// Läser journalen i sidor. Egen fil: läsningen behöver krav.ts, som i sin tur når journal.ts genom bolag.ts.
import { kravLasbevis, type Tx } from '@scout/grund-databas';
import type { Aktor, Ratt } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';
import { kravBehorighet } from './krav.ts';
import type { Journalpost } from './typer.ts';

const RATTEN: Readonly<Record<'allt' | 'publiceringar', Ratt>> = { allt: 'journal.lasa', publiceringar: 'publiceringar.lasa' };
const FORVALT_ANTAL = 50;
const STORSTA_ANTAL = 100;

/**
 * Nyaste raden först. nasta är sidmärket till nästa sida: skicka det som fore. publiceringar ger bara game.published,
 * utan detaljer och utan vem som publicerade: aktorId är null. operatorId null betyder alla bolag och går bara för Scout.
 */
export async function lasJournal(
  tx: Tx,
  aktor: Aktor,
  u: { operatorId: string | null; urval: 'allt' | 'publiceringar'; antal?: number; fore?: number },
): Promise<{ rader: readonly Journalpost[]; nasta: number | null }> {
  const { urval, antal = FORVALT_ANTAL, fore = null } = u;
  if (!Object.hasOwn(RATTEN, urval) || !Number.isInteger(antal) || antal < 1 || antal > STORSTA_ANTAL
    || (fore !== null && (!Number.isSafeInteger(fore) || fore < 1))) {
    throw new BolagsFel('ogiltigt');
  }
  const ratt = RATTEN[urval];
  // Bolaget tas ur beviset, aldrig ur anropet. Bara omfånget alla släpper villkoret på bolaget.
  const omfang = kravLasbevis(tx, await kravBehorighet(tx, aktor, u.operatorId, ratt), [ratt]);
  const { rows } = await tx.query<Journalpost>(
    `SELECT id AS nr, at AS vid, operator_id AS "operatorId", CASE WHEN NOT $3 THEN actor_id END AS "aktorId", action AS handling,
       subject_kind AS slag, subject_id AS id, revision_before AS fore, revision_after AS efter,
       CASE WHEN $3 THEN '{}'::jsonb ELSE detail END AS detalj
     FROM identity.journal
     WHERE ($1 OR operator_id = $2::uuid) AND (NOT $3 OR action = 'game.published') AND ($4::bigint IS NULL OR id < $4)
     ORDER BY journal.id DESC LIMIT $5`,
    [omfang.slag === 'alla', omfang.slag === 'bolag' ? omfang.bolagId : null, urval === 'publiceringar', fore, antal + 1],
  );
  const rader = rows.slice(0, antal);
  return { rader, nasta: rows.length > antal ? rader.at(-1)!.nr : null };
}
