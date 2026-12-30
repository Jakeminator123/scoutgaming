// Underlaget till ett skobevis: skorna, kedjan och antalet i en enda läsning.
import type { Las } from '@scout/grund-databas';
import type { Skounderlag } from './typer.ts';

const FLEST_SKOR = 50;
const FLEST_RADER = 10_000;

// Allt läses som json, aldrig jsonb: nycklarnas ordning ingår i det som hashas, och jsonb byter den.
const sko = (proof: string): string => `s.id AS "shoeId", s.table_id AS room, s.commitment,
  (extract(epoch FROM s.opened_at) * 1000)::bigint AS "openedAt", (extract(epoch FROM s.closed_at) * 1000)::bigint AS "closedAt", ${proof} AS proof`;

// En sats, så att skon, kedjan och antalet är samma ögonblicksbild också när någon spelar samtidigt.
// Kedjan är gemensam för alla bord till steg 8. En rad mindre och hashen går inte att räkna om, så alla bords rader är med.
const UNDERLAG = `SELECT
  (SELECT coalesce(json_agg(r ORDER BY r."openedAt" DESC, r."shoeId"), '[]'::json) FROM (
    SELECT ${sko('NULL::json')} FROM play.shoes s WHERE s.table_id = b.id ORDER BY s.opened_at DESC, s.id LIMIT ${FLEST_SKOR}
  ) r) AS skor,
  (SELECT row_to_json(r) FROM (SELECT ${sko('s.proof')} FROM play.shoes s WHERE s.table_id = b.id AND s.id = $2::uuid) r) AS vald,
  (SELECT coalesce(json_agg(r ORDER BY r.seq), '[]'::json) FROM (
    SELECT a.seq, a.table_id AS room, a.round_id AS "roundId", a.at_ms AS at, a.parent_seq AS parent, a.type, a.payload,
      a.previous_hash AS "previousHash", a.hash
    FROM play.table_audit a ORDER BY a.seq LIMIT ${FLEST_RADER}
  ) r) AS kedja,
  (SELECT count(*) FROM play.table_audit) AS rader
FROM play.tables b
WHERE b.id = $1::uuid AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM play.shoes s WHERE s.table_id = b.id AND s.id = $2::uuid))`;

/**
 * De senaste 50 skorna vid bordet, den valda skon och de första 10 000 raderna i kedjan. rader säger hur många som finns.
 * Beviset följer bara med i vald: i listan är proof alltid null. Svaret är null när bordet eller den valda skon inte finns.
 * Kedjan bär också andra bords rader och skickas aldrig vidare. Det gör bara utfallet av speltypens prövning.
 */
export async function lasSkounderlag(db: Las, bordId: string, skoId?: string): Promise<Skounderlag | null> {
  const { rows } = await db.query<Skounderlag>(UNDERLAG, [bordId, skoId ?? null]);
  return rows[0] ?? null;
}
