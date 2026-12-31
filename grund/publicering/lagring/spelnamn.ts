// Spelens namn till listor som bara bär id:n: spelarens historik och rapporten. Också för borttagna spel.
import { kravLasbevis, type Lasbevis, type Tx } from '@scout/grund-databas';
import { tolkaId } from './gemensamt.ts';

/** Rätterna bakom de listorna: spelarens egna pengar, ett bolags rapport och alla bolags rapport. */
const RATTER = ['egna_pengar.lasa', 'rapport.lasa', 'rapport.lasa_alla'];

/**
 * Namnet nu, eller det som spelet hade när det togs bort. Beviset avgör vilka spel som är med:
 *
 *   alla      varje spel.
 *   bolag     bolagets egna, också utkast.
 *   spelare   spel som har en utlagd version och inte är utkast. Lobbyn visar aldrig ett utkast, inte heller ett med version.
 *
 * Ett id som inte finns, har fel form eller som beviset inte räcker till saknas i svaret, och går inte att skilja åt.
 * Nycklarna är id:n i gemener.
 */
export async function lasSpelnamn(tx: Tx, bevis: Lasbevis, gameIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const omfang = kravLasbevis(tx, bevis, RATTER);
  const ids = gameIds.map((id) => tolkaId(id)).filter((id) => id !== null);
  if (ids.length === 0) return new Map();
  const { rows } = await tx.query<{ id: string; namn: string }>(
    `SELECT g.id, g.name AS namn FROM publish.games g
     WHERE g.id = ANY($1::uuid[]) AND CASE $2::text
       WHEN 'alla' THEN true
       WHEN 'bolag' THEN g.operator_id = $3::uuid
       WHEN 'spelare' THEN g.current_version IS NOT NULL AND g.status <> 'draft'
       ELSE false END`,
    [ids, omfang.slag, omfang.slag === 'bolag' ? omfang.bolagId : null],
  );
  return new Map(rows.map(({ id, namn }) => [id, namn]));
}
