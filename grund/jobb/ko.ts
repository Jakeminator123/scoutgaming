// Kön sedd från dealerworkern: hämta, livstecken, lämna tillbaka och avsluta. Sist står utrullningens fråga.
// Tiden kommer alltid in som nu. Avbrott begärs av studion i koa.ts, och det här är koden som rättar sig efter det.
import { type Databaspool, type Las, transaktion, type Tx } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { KOSTNADSFRIA, regelFor } from './jobbtyper.ts';
import { provaFelkod, provaFramsteg } from './koder.ts';
import { betalt, omtagTid, SKICKAT, stada } from './stada.ts';
import type { Felkod, Framsteg, Hamtat, Jobblage, Jobbtyp, Koder, Utfall } from './typer.ts';

/** Samma form som databasens spärr på worker_id. */
const ARBETARE = /^[A-Za-z0-9._:-]{1,128}$/;

/** Jobbet var arbetarens i det försöket, men kan vara slut. Bara för köpet: leverantörens svar gäller också när det kommer sent. */
export const VARMITT = 'j.id = $1 AND j.worker_id = $2 AND j.attempts = $3 AND j.started_at = $4';
/** Beviset för att jobbet är arbetarens. Starttiden behövs: vanta räknar ned försöket, så numret kan komma igen. */
export const MITT = `${VARMITT} AND j.status = 'running'`;
export const mitt = ({ id, arbetare, forsok, startad }: Hamtat): unknown[] => [id, arbetare, forsok, startad];

type Hamtrad = {
  id: string; kind: Jobbtyp; payload: Koder; target_key: string | null; order_id: string | null; person_id: string | null;
  created_by: string; worker_id: string; attempts: number; max_attempts: number; started_at: Date;
};

/** Städar och tar sedan det äldsta jobbet av de begärda typerna, eller null. Två arbetare får aldrig samma jobb. */
export async function hamta(
  db: Databaspool,
  { typer, arbetare, nu }: { typer: readonly Jobbtyp[]; arbetare: string; nu: Date },
): Promise<Hamtat | null> {
  if (typer.length === 0 || typer.some((typ) => regelFor(typ) === null)) throw new JobbFel('felformad', { falt: 'typer' });
  if (!ARBETARE.test(arbetare)) throw new JobbFel('felformad', { falt: 'arbetare' });
  return transaktion(db, async (tx) => {
    await stada(tx, nu);
    // Framsteget och felkoden från förra försöket gäller inte det nya.
    // Starttiden är alltid senare än den förra. Annars hade ett gammalt hämtat jobb kunnat se ut som det nya.
    const { rows: [rad] } = await tx.query<Hamtrad>(
      `WITH nasta AS (
         SELECT j.id FROM studio.jobs j
         WHERE j.status = 'queued' AND j.available_at <= $1 AND j.kind = ANY ($2::text[]) AND j.cancel_requested_at IS NULL
           AND (j.after_job_id IS NULL
             OR EXISTS (SELECT FROM studio.jobs fore WHERE fore.id = j.after_job_id AND fore.status = 'succeeded'))
         ORDER BY j.available_at, j.created_at, j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED
       )
       UPDATE studio.jobs j SET status = 'running', attempts = j.attempts + 1, worker_id = $3, heartbeat_at = $1, progress = NULL, last_error = NULL,
         started_at = greatest($1, j.started_at + interval '1 millisecond')
       FROM nasta WHERE j.id = nasta.id
       RETURNING j.id, j.kind, j.payload, j.target_key, j.order_id, j.person_id, j.created_by, j.worker_id, j.attempts,
         j.max_attempts, j.started_at`,
      [nu, typer, arbetare],
    );
    if (!rad) return null;
    return {
      id: rad.id, typ: rad.kind, payload: rad.payload, mal: rad.target_key, bestallningId: rad.order_id, personId: rad.person_id,
      skapadAv: rad.created_by, arbetare: rad.worker_id, forsok: rad.attempts, hogstForsok: rad.max_attempts,
      startad: rad.started_at, tidsgransS: regelFor(rad.kind)!.tidsgransS,
    };
  });
}

/**
 * forlorat: jobbet är inte längre arbetarens, sluta. avbryt: någon har begärt avbrott, avsluta med avbrutet.
 * Är köpet skickat svarar det kvar, för då ska resultatet sparas.
 */
export async function livstecken(
  db: Las,
  hamtat: Hamtat,
  { framsteg, nu }: { framsteg: Framsteg | null; nu: Date },
): Promise<'kvar' | 'avbryt' | 'forlorat'> {
  const nytt = framsteg === null ? null : JSON.stringify(provaFramsteg(framsteg));
  // Ett försenat livstecken flyttar aldrig tiden bakåt.
  const { rows: [rad] } = await db.query<{ begart: boolean }>(
    `UPDATE studio.jobs j SET heartbeat_at = greatest(j.heartbeat_at, $5), progress = coalesce($6::jsonb, j.progress)
     WHERE ${MITT} RETURNING j.cancel_requested_at IS NOT NULL AS begart`,
    [...mitt(hamtat), nu, nytt],
  );
  if (!rad) return 'forlorat';
  if (!rad.begart) return 'kvar';
  // En egen fråga, så att den ser köpet som skickades medan satsen väntade på raden. Ett skickat köp förblir skickat.
  const { rows: skickade } = await db.query(`SELECT FROM studio.jobs j WHERE j.id = $1 AND ${SKICKAT}`, [hamtat.id]);
  return skickade.length > 0 ? 'kvar' : 'avbryt';
}

/**
 * Lämnar tillbaka jobbet till en viss tid, utan att försöket räknas. Är avbrott begärt stänger nästa städning det.
 * Ett betalt jobb går inte att lämna tillbaka: det är ett fel i jobbets kod och ger felformad.
 */
export async function vanta(db: Databaspool, hamtat: Hamtat, till: Date): Promise<void> {
  await transaktion(db, async (tx) => {
    // FOR UPDATE väntar också på ett köp som håller på att sparas. Det gör inte en UPDATE utan låset före.
    const { rows } = await tx.query(`SELECT FROM studio.jobs j WHERE ${MITT} FOR UPDATE`, mitt(hamtat));
    if (rows.length === 0) throw new JobbFel('forlorat');
    // En egen fråga efter låset, som i klart.
    const { rowCount } = await tx.query(
      `UPDATE studio.jobs j SET status = 'queued', attempts = j.attempts - 1, available_at = $2
       WHERE j.id = $1 AND NOT ${betalt('$3')}`,
      [hamtat.id, till, KOSTNADSFRIA],
    );
    if (rowCount === 0) throw new JobbFel('felformad', { falt: 'betalt' });
  });
}

/** Läget som utfallet ger, och koden som sparas. Kastar när utfallet inte får sparas. avbryt är falskt när köpet är skickat. */
function avgor(utfall: Utfall, { avbryt, kanKoasOm }: { avbryt: boolean; kanKoasOm: boolean }): [Jobblage, Felkod | null] {
  if (utfall.lage === 'klart') {
    if (avbryt) throw new JobbFel('avbrutet');
    return ['succeeded', null];
  }
  if (utfall.lage === 'avbrutet' && !avbryt) throw new JobbFel('felformad', { falt: 'utfall' });
  if (utfall.lage === 'avbrutet' || avbryt) return ['cancelled', 'avbruten'];
  return [utfall.omtag && kanKoasOm ? 'queued' : 'failed', provaFelkod(utfall.kod)];
}

/**
 * Avslutar jobbet i samma transaktion som resultatets rader, och anropas före dem. Raden är låst tills transaktionen är
 * slut, så ett avbrott som begärs samtidigt hinner antingen före och nekar resultatet, eller kommer för sent.
 * Släpp alltid ut felet ur transaktionen: då rullas resultatet tillbaka.
 * Raderingen av en person är undantaget från ordningen: erase_person kräver att jobbet pågår, så den anropas först och klart
 * sist, i samma transaktion.
 */
export async function klart(tx: Tx, hamtat: Hamtat, utfall: Utfall, nu: Date): Promise<Jobblage> {
  const { rows } = await tx.query(`SELECT FROM studio.jobs j WHERE ${MITT} FOR UPDATE`, mitt(hamtat));
  if (rows.length === 0) throw new JobbFel('forlorat');
  // En egen fråga efter låset, så att den ser det som sparades medan låset väntade.
  const { rows: [rad] } = await tx.query<{ avbryt: boolean; kanKoasOm: boolean }>(
    `SELECT j.cancel_requested_at IS NOT NULL AND NOT ${SKICKAT} AS avbryt,
       j.attempts < j.max_attempts AND NOT ${betalt('$2')} AS "kanKoasOm"
     FROM studio.jobs j WHERE j.id = $1`,
    [hamtat.id, KOSTNADSFRIA],
  );
  const [lage, kod] = avgor(utfall, rad!);
  await tx.query(
    lage === 'queued'
      ? `UPDATE studio.jobs j SET status = $2, last_error = $3, available_at = ${omtagTid('$4')} WHERE j.id = $1`
      : 'UPDATE studio.jobs SET status = $2, last_error = $3, finished_at = $4 WHERE id = $1',
    [hamtat.id, lage, kod, nu],
  );
  return lage;
}

/**
 * Utrullningen startar om dealerworkern. Ett kostnadsfritt jobb som pågår körs då om, men ett betalt går förlorat. Ett betalt
 * jobb som väntar stoppar också, för det kan hämtas när som helst. Kan det inte bli klart, till exempel för att den gamla
 * arbetaren inte känner typen, går det att avbryta: ett köat jobb med begärt avbrott startar aldrig, så det stoppar inget.
 */
export async function farRullasUt(db: Las): Promise<{ ja: boolean; skal: string | null }> {
  const { rows: [rad] } = await db.query<{ pagar: boolean }>(
    `SELECT j.status = 'running' AS pagar FROM studio.jobs j
     WHERE (j.status = 'running' OR j.status = 'queued' AND j.cancel_requested_at IS NULL) AND ${betalt('$1')}
     ORDER BY pagar DESC LIMIT 1`,
    [KOSTNADSFRIA],
  );
  if (!rad) return { ja: true, skal: null };
  return {
    ja: false,
    skal: rad.pagar
      ? 'Ett betalt jobb pågår. Försök igen när det är klart.'
      : 'Ett betalt jobb väntar i kön. Försök igen när det är klart, eller avbryt det först.',
  };
}
