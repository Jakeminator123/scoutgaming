// Lobbyns två publika läsningar. För mycket är ett fel, aldrig en kapad lista.
import { arBolagsslug, UPPTAGNA } from '@scout/grund-bolag/slug';
import type { Las } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import { type Bolagslobby, type LobbySpel, provaBolagslista, provaBolagslobby } from '../lobbyform.ts';
import { MAX_BOLAG, MAX_SPEL, MAX_SVARSBYTE } from '../tak.ts';
import { medLagringsfel } from './gemensamt.ts';
import { iNamnordning } from './namnordning.ts';
import { SPELBART } from './spelbart.ts';

/** Svaret oförändrat, eller lagring när det är större än så många byte som JSON. */
export function inomTaket<T>(svar: T, hogst: number): T {
  if (Buffer.byteLength(JSON.stringify(svar), 'utf8') > hogst) throw new PubliceringsFel('lagring');
  return svar;
}

/**
 * Aktiva bolag med minst ett spelbart spel, i namnordning. Ett bolag vars adress en sida har tagit över är inte med:
 * dess lobby ger saknas, och med raden i svaret hade prövningen fällt listan för alla bolag.
 */
export async function lasBolagslista(db: Las): Promise<readonly { slug: string; namn: string }[]> {
  return medLagringsfel(async () => {
    // En rad över taket räcker för att prövningen ska säga nej. Adresserna sållas därför i frågan, före taket.
    // Taket kapar aldrig listan, så ordningen avgör inte vilka rader som är med. Den görs i koden.
    const { rows } = await db.query(
      `SELECT o.slug, o.name AS namn FROM identity.operators o
       WHERE o.slug <> ALL ($1::text[])
         AND EXISTS (SELECT 1 FROM publish.games g WHERE g.operator_id = o.id AND ${SPELBART})
       LIMIT ${MAX_BOLAG + 1}`,
      [UPPTAGNA],
    );
    return iNamnordning(inomTaket(provaBolagslista(rows), MAX_SVARSBYTE), ({ slug }) => slug);
  });
}

/** Ett aktivt bolag utan spelbara spel ger en rad där spelets fält är tomma. */
type Lobbyrad = { slug: string; bolagsnamn: string } & (LobbySpel | { id: null });

/** Okänt, avstängt och borttaget bolag ger saknas. */
export async function lasBolagslobby(db: Las, slug: string): Promise<Bolagslobby> {
  if (!arBolagsslug(slug)) throw new PubliceringsFel('saknas');
  return medLagringsfel(async () => {
    // Stillbilden är scenens egen, och en som inte ligger i det publika lagret visas inte. Den hämtas i en egen
    // delfråga: med JOIN hade hela vyn lästs, nu bara raderna för spelets scen.
    const { rows } = await db.query<Lobbyrad>(
      `SELECT o.slug, o.name AS bolagsnamn, g.id, g.name AS namn, g.kind AS spel, a.address AS adress, v.language AS sprak,
         g.currency AS valuta, v.min_minor AS "minMinor", v.max_minor AS "maxMinor",
         (SELECT f.path FROM studio.scene_files f WHERE f.scene_id = v.scene_id AND f.scene_version = v.scene_version
            AND f.part = 'still' AND f.store = 'public') AS stillbild
       FROM identity.operators o
       LEFT JOIN publish.games g ON g.operator_id = o.id AND ${SPELBART}
       LEFT JOIN publish.game_addresses a ON a.operator_id = g.operator_id AND a.game_id = g.id AND a.state = 'current'
       LEFT JOIN publish.game_versions v ON v.game_id = g.id AND v.version = g.current_version
       WHERE o.slug = $1 AND o.status = 'active'
       LIMIT ${MAX_SPEL + 1}`,
      [slug],
    );
    const [forsta] = rows;
    if (!forsta) throw new PubliceringsFel('saknas');
    const { bolag, spel } = provaBolagslobby({
      bolag: { slug: forsta.slug, namn: forsta.bolagsnamn },
      // Bolagets två fält är okända för ett spel och följer inte med ut.
      spel: rows.filter(({ id }) => id !== null),
    });
    return inomTaket({ bolag, spel: iNamnordning(spel, ({ id }) => id) }, MAX_SVARSBYTE);
  });
}
