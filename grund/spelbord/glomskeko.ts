// Glömskans kö: play.forget_requests. Raden skrivs innan spelaren får sitt svar, och står kvar tills Sprites har glömt.
// Varje tid är databasens, så att två servrar med olika klockor räknar lika. Reglerna står i LAS-MIG.md.
import type { Databaspool, Rad } from '@scout/grund-databas';

/** Väntan till nästa försök: den första, och taket. Den dubblas för varje försök. Ett anrop måste vara kortare än den första. */
export const FORSTA_VANTAN_MS = 6_000;
export const LANGSTA_VANTAN_MS = 300_000;
/** Så länge syns en glömska för de andra servrarna, räknat från begäran och en gång till från det att den är klar. Sedan tas raden bort. */
export const GLOMSKAN_SYNS_MS = 600_000;

/** Spelarens avtryck hos Sprites, aldrig kontot. hos är dealern i bolaget, och null är överallt. */
export type Glomska = Readonly<{ spelare: string; hos: Readonly<{ bolag: string; dealer: string }> | null }>;
/** skriven är databasens tid i Unix-ms. Den skiljer en begäran från nästa för samma spelare. */
export type Glomskerad = Glomska & Readonly<{ skriven: number }>;
/** forsok räknar det här försöket. */
export type TagenGlomska = Glomskerad & Readonly<{ forsok: number }>;
export type Glomskeko = ReturnType<typeof skapaGlomskeko>;

type Koradrad = Rad & { player_ref: string; operator_id: string | null; dealer_id: string | null; requested_at: Date; attempts: number };
const FALTEN = 'f.player_ref, f.operator_id, f.dealer_id, f.requested_at, f.attempts';
/** Samma spelare, slag och dealer som $1, $2 och $3. */
const RADEN = 'f.player_ref = $1 AND f.operator_id IS NOT DISTINCT FROM $2::uuid AND f.dealer_id IS NOT DISTINCT FROM $3::uuid';
const nyckeln = ({ spelare, hos }: Glomska): readonly (string | null)[] => [spelare, hos?.bolag ?? null, hos?.dealer ?? null];
const raden = ({ player_ref: spelare, operator_id: bolag, dealer_id: dealer, requested_at: tid, attempts: forsok }: Koradrad): TagenGlomska =>
  ({ spelare, hos: bolag !== null && dealer !== null ? { bolag, dealer } : null, skriven: tid.getTime(), forsok });

export function skapaGlomskeko(pool: Databaspool) {
  return Object.freeze({
    /**
     * Skriver begäran, högst en rad per spelare, slag och dealer. Väntar raden redan behåller den sin plats i omförsöken, men får en
     * ny tid: den tar med det som har hänt sedan dess. Tiden ökar alltid, också med en klocka som står still.
     */
    async lagg(glomska: Glomska): Promise<Glomskerad> {
      const { rows } = await pool.query<Koradrad>(
        `INSERT INTO play.forget_requests AS f (player_ref, operator_id, dealer_id, kind, requested_at, next_attempt_at)
         VALUES ($1, $2::uuid, $3::uuid, $4, date_trunc('milliseconds', now()), now())
         ON CONFLICT ON CONSTRAINT forget_requests_one_each DO UPDATE SET
           requested_at = greatest(excluded.requested_at, f.requested_at + interval '1 millisecond'),
           attempts = CASE WHEN f.next_attempt_at IS NULL THEN 0 ELSE f.attempts END,
           next_attempt_at = coalesce(f.next_attempt_at, excluded.next_attempt_at), done_at = NULL
         RETURNING ${FALTEN}`, [...nyckeln(glomska), glomska.hos ? 'dealer' : 'player'],
      );
      return raden(rows[0]!);
    },

    /**
     * Den äldsta raden vars tid har kommit, eller null. Nästa försök skrivs redan här. Därför får ingen annan server samma rad under
     * anropet, och kraschar servern mitt i tar någon raden igen av sig själv.
     */
    async ta(): Promise<TagenGlomska | null> {
      const { rows } = await pool.query<Koradrad>(
        `WITH tur AS MATERIALIZED (
           SELECT player_ref, operator_id, dealer_id FROM play.forget_requests WHERE next_attempt_at <= now()
           ORDER BY requested_at, player_ref LIMIT 1 FOR UPDATE SKIP LOCKED
         )
         UPDATE play.forget_requests f SET attempts = f.attempts + 1,
           next_attempt_at = now() + least($1::float8, $2::float8 * 2 ^ least(f.attempts, 20)) * interval '1 millisecond'
         FROM tur WHERE f.player_ref = tur.player_ref AND f.operator_id IS NOT DISTINCT FROM tur.operator_id AND f.dealer_id IS NOT DISTINCT FROM tur.dealer_id
         RETURNING ${FALTEN}`, [LANGSTA_VANTAN_MS, FORSTA_VANTAN_MS],
      );
      return rows[0] ? raden(rows[0]) : null;
    },

    /** Sprites har glömt. En begäran som skrevs under anropet är nyare än glömskan, så den står kvar och skickas. */
    async klar(tagen: TagenGlomska): Promise<void> {
      await pool.query(`UPDATE play.forget_requests f SET next_attempt_at = NULL, done_at = now() WHERE ${RADEN} AND f.requested_at = $4`, [...nyckeln(tagen), new Date(tagen.skriven)]);
    },

    /** Skjuter upp nästa försök, för ett fel som inte går över av sig självt. */
    async vanta(tagen: TagenGlomska, ms: number): Promise<void> {
      await pool.query(`UPDATE play.forget_requests f SET next_attempt_at = now() + $4::float8 * interval '1 millisecond' WHERE ${RADEN}
        AND f.next_attempt_at IS NOT NULL`, [...nyckeln(tagen), ms]);
    },

    /** Glömskorna som någon server har skrivit nyss, klara eller inte. */
    async nya(): Promise<readonly Glomskerad[]> {
      const { rows } = await pool.query<Koradrad>(
        `SELECT ${FALTEN} FROM play.forget_requests f WHERE f.requested_at > now() - $1::float8 * interval '1 millisecond' ORDER BY f.requested_at`,
        [GLOMSKAN_SYNS_MS],
      );
      return rows.map(raden);
    },

    /** Glömskorna som Sprites har gjort nyss, vilken server som än skickade dem och hur länge de än väntade. */
    async gjorda(): Promise<readonly Glomskerad[]> {
      const { rows } = await pool.query<Koradrad>(
        `SELECT ${FALTEN} FROM play.forget_requests f WHERE f.done_at > now() - $1::float8 * interval '1 millisecond' ORDER BY f.done_at`, [GLOMSKAN_SYNS_MS],
      );
      return rows.map(raden);
    },

    /** Tar bort de klara som ingen server längre behöver se. En rad som väntar tas aldrig bort. */
    async stada(): Promise<void> {
      await pool.query(
        `DELETE FROM play.forget_requests WHERE done_at <= now() - $1::float8 * interval '1 millisecond'`, [GLOMSKAN_SYNS_MS],
      );
    },
  });
}
