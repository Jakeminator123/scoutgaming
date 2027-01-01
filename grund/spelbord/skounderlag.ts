// Underlaget till ett skobevis: skorna, den valda skon och stycket av kedjan där den levde, i en enda läsning.
import type { Las } from '@scout/grund-databas';
import type { Skounderlag } from './typer.ts';

const FLEST_SKOR = 50;
const FLEST_RADER = 10_000;

// Allt läses som json, aldrig jsonb: nycklarnas ordning ingår i det som hashas, och jsonb byter den.
const sko = (proof: string): string => `s.id AS "shoeId", s.table_id AS room, s.commitment,
  (extract(epoch FROM s.opened_at) * 1000)::bigint AS "openedAt", (extract(epoch FROM s.closed_at) * 1000)::bigint AS "closedAt", ${proof} AS proof`;
const SKOR = `(SELECT coalesce(json_agg(r ORDER BY r."openedAt" DESC, r."shoeId"), '[]'::json) FROM (
    SELECT ${sko('NULL::json')} FROM play.shoes s WHERE s.table_id = b.id ORDER BY s.opened_at DESC, s.id LIMIT ${FLEST_SKOR}
  ) r)`;

// Listan nämner aldrig kedjan: den ska vara lika lätt hur lång kedjan än är.
const LISTAN = `SELECT ${SKOR} AS skor, NULL::json AS vald, '[]'::json AS kedja, 0 AS rader FROM play.tables b WHERE b.id = $1::uuid`;

// En sats, så att skon, stycket och antalet är samma ögonblicksbild också när någon spelar samtidigt.
// Början är den tidigaste orsaken till skons egna rader: trycket som startade första rundan ligger före shoe.opened.
// Slutet är den betalda starten som stängde skon. Den hör till nästa sko, och utan den går stängningen inte att pröva.
// Kedjan är gemensam för alla bord till steg 8. En rad mindre och hashen går inte att räkna om, så alla bords rader är med.
const MED_VALD = `WITH egna AS (
  SELECT a.seq, a.parent_seq, a.type FROM play.shoes s JOIN play.table_audit a ON a.table_id = s.table_id AND a.shoe_id = s.id
  WHERE s.table_id = $1::uuid AND s.id = $2::uuid AND s.closed_at IS NOT NULL
), stycket AS (
  SELECT min(least(e.seq, e.parent_seq)) AS fran, greatest(max(e.seq), (
    SELECT a.seq FROM play.table_audit a
    WHERE a.table_id = $1::uuid AND a.type = 'engine.start' AND a.seq > (SELECT max(seq) FROM egna WHERE type = 'shoe.closed')
    ORDER BY a.seq LIMIT 1
  )) AS till FROM egna e
)
SELECT ${SKOR} AS skor,
  (SELECT row_to_json(r) FROM (SELECT ${sko('s.proof')} FROM play.shoes s WHERE s.table_id = b.id AND s.id = $2::uuid) r) AS vald,
  (SELECT coalesce(json_agg(r ORDER BY r.seq), '[]'::json) FROM (
    SELECT a.seq, a.table_id AS room, a.round_id AS "roundId", a.at_ms AS at, a.parent_seq AS parent, a.type, a.payload,
      a.previous_hash AS "previousHash", a.hash
    FROM play.table_audit a WHERE a.seq >= (SELECT fran FROM stycket) AND a.seq <= (SELECT till FROM stycket)
    ORDER BY a.seq LIMIT ${FLEST_RADER}
  ) r) AS kedja,
  (SELECT coalesce(till - fran + 1, 0) FROM stycket) AS rader
FROM play.tables b
WHERE b.id = $1::uuid AND EXISTS (SELECT 1 FROM play.shoes s WHERE s.table_id = b.id AND s.id = $2::uuid)`;

/**
 * De senaste 50 skorna vid bordet, den valda skon och stycket av kedjan där den levde. Listan och en öppen sko läser ingen kedja.
 * Beviset följer bara med i vald: i listan är proof alltid null. Svaret är null när bordet eller den valda skon inte finns.
 * Stycket bär också andra bords rader och skickas aldrig vidare. Det gör bara utfallet av speltypens prövning.
 */
export async function lasSkounderlag(db: Las, bordId: string, skoId?: string): Promise<Skounderlag | null> {
  const { rows } = skoId === undefined
    ? await db.query<Skounderlag>(LISTAN, [bordId])
    : await db.query<Skounderlag>(MED_VALD, [bordId, skoId]);
  return rows[0] ?? null;
}
