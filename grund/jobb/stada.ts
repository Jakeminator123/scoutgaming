// Städningen: det som hamta gör först, i samma transaktion. Den väntar aldrig på en rad som någon annan håller, utan tar
// den nästa gång. Här står också frågorna som kön ställer på flera ställen: om ett jobb är betalt, om köpet är skickat, och hur länge det väntar.
import type { Tx } from '@scout/grund-databas';
import { KOSTNADSFRIA } from './jobbtyper.ts';
import type { Felkod } from './typer.ts';

/**
 * Betalt, som en del av en fråga om jobbet j. kostnadsfria är platsen för KOSTNADSFRIA, till exempel $2. En typ som koden
 * inte känner räknas som betald, och en köprad gör jobbet betalt vilken typ det än har. Ett betalt jobb köas aldrig om.
 */
export const betalt = (kostnadsfria: string): string =>
  `(j.kind <> ALL (${kostnadsfria}::text[]) OR EXISTS (SELECT FROM studio.purchases p WHERE p.job_id = j.id))`;

/** Köpet är skickat, så resultatet är betalt. Då gäller inget avbrott längre, som i begarAvbrott. En del av en fråga om jobbet j. */
export const SKICKAT = "EXISTS (SELECT FROM studio.purchases p WHERE p.job_id = j.id AND p.state <> 'approved')";

/** När ett jobb som köas om får hämtas igen: 30 s, 60 s, 120 s, högst 15 min efter nu. */
export const omtagTid = (nu: string): string => `${nu}::timestamptz + make_interval(secs => least(900, 30 * power(2, j.attempts - 1)))`;

const kod = (felkod: Felkod): string => `'${felkod}'`;

/** Stänger och köar om i den ordning som gör att en bruten kedja stängs i samma varv som jobbet som bröt den, och köpen sist. */
export async function stada(tx: Tx, nu: Date): Promise<void> {
  // Låset och beslutet är två frågor. Den andra ser ett köp eller ett avbrott som sparades precis före låset.
  const { rows } = await tx.query<{ id: string }>(
    `SELECT j.id FROM studio.jobs j
     WHERE j.status = 'running' AND j.heartbeat_at < $1::timestamptz - make_interval(secs => j.lease_seconds)
     FOR UPDATE SKIP LOCKED`,
    [nu],
  );
  if (rows.length > 0) {
    await tx.query(
      `UPDATE studio.jobs j SET
         status = ny.lage,
         finished_at = CASE WHEN ny.lage = 'queued' THEN NULL ELSE $1::timestamptz END,
         available_at = CASE WHEN ny.lage = 'queued' THEN ${omtagTid('$1')} ELSE j.available_at END,
         last_error = CASE WHEN ny.lage = 'cancelled' THEN ${kod('avbruten')} ELSE ${kod('forlorad')} END
       FROM (
         SELECT j.id, CASE WHEN j.cancel_requested_at IS NOT NULL AND NOT ${SKICKAT} THEN 'cancelled'
                           WHEN j.attempts < j.max_attempts AND NOT ${betalt('$2')} THEN 'queued' ELSE 'failed' END AS lage
         FROM studio.jobs j WHERE j.id = ANY ($3::uuid[])
       ) ny WHERE j.id = ny.id`,
      [nu, KOSTNADSFRIA, rows.map(({ id }) => id)],
    );
  }

  await tx.query(
    `UPDATE studio.jobs SET status = 'cancelled', finished_at = $1, last_error = ${kod('avbruten')}
     WHERE id IN (SELECT id FROM studio.jobs WHERE status = 'queued' AND cancel_requested_at IS NOT NULL FOR UPDATE SKIP LOCKED)`,
    [nu],
  );

  // Ett led som någon annan håller hoppas över, men leden efter stängs ändå: ett jobb efter ett som inte lyckades startar aldrig.
  await tx.query(
    `WITH RECURSIVE brutna AS (
       SELECT j.id FROM studio.jobs j JOIN studio.jobs fore ON fore.id = j.after_job_id
         WHERE j.status = 'queued' AND fore.status IN ('failed', 'cancelled')
       UNION
       SELECT j.id FROM studio.jobs j JOIN brutna ON brutna.id = j.after_job_id WHERE j.status = 'queued'
     )
     UPDATE studio.jobs SET status = 'cancelled', finished_at = $1, last_error = ${kod('foregaende')}
     WHERE id IN (SELECT id FROM studio.jobs WHERE status = 'queued' AND id IN (SELECT id FROM brutna) FOR UPDATE SKIP LOCKED)`,
    [nu],
  );

  // Ett slutat jobb skickar aldrig sitt köp. Ett godkänt skickades alltså inte. Ett skickat utan nummer vet ingen något om, och
  // det räknas mot taket tills en människa har rett ut det. Ett med nummer står kvar: resultatet går att hämta.
  await tx.query(
    `UPDATE studio.purchases SET
       state = CASE WHEN state = 'approved' THEN 'failed' ELSE 'unknown' END,
       credits_charged = CASE WHEN state = 'approved' THEN 0 END,
       finished_at = CASE WHEN state = 'approved' THEN $1::timestamptz END
     WHERE id IN (
       SELECT p.id FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id
       WHERE j.finished_at IS NOT NULL AND (p.state = 'approved' OR p.state = 'submitted' AND p.provider_task_id IS NULL)
       FOR UPDATE OF p SKIP LOCKED
     )`,
    [nu],
  );
}
