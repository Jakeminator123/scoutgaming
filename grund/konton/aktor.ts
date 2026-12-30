// Omläsningen av konto och session under lås, märket att den är gjord och spelarens eget läsbevis.
import type { Las, Lasbevis, Rad, Tx } from '@scout/grund-databas';
import { utfardaLasbevis } from '@scout/grund-databas/utfarda';
import { KontoFel } from './fel.ts';
import { type Ratt, scoutHarRatt, ytaFor } from './roller.ts';
import type { Aktor, ScoutAktor, SpelarAktor } from './typer.ts';

/** Varje aktör som lasAktor har gjort. En kopia eller en hemgjord aktör finns inte här. */
const AKTA = new WeakSet<Aktor>();
/** Aktörerna som är lästa eller omlästa i en transaktion. Nyckeln är transaktionen, aldrig en pool. */
const OMLASTA = new WeakMap<Las, WeakSet<Aktor>>();

const arTransaktion = (db: Tx | Las): db is Tx => 'lage' in db;

function markera(tx: Tx, aktor: Aktor): void {
  const klara = OMLASTA.get(tx) ?? new WeakSet<Aktor>();
  OMLASTA.set(tx, klara.add(aktor));
}

const sammaKonto = (aktor: Aktor, konto: Rad | undefined): boolean =>
  konto !== undefined
  && konto.status === 'active'
  && ytaFor(konto.role) === aktor.slag
  && (aktor.slag !== 'scout' || konto.role === aktor.roll)
  && konto.epoch === aktor.epok;

const sammaSession = (aktor: Aktor, session: Rad | undefined): boolean =>
  session !== undefined
  && session.account_id === aktor.kontoId
  && session.surface === aktor.slag
  && session.epoch === aktor.epok
  && (session.expires_at as Date).getTime() === aktor.gallerTill.getTime()
  && session.galler === true;

/**
 * Låser kontot och sedan sessionen, båda delat, och jämför allt med första läsningen. Minsta skillnad är ej_inloggad.
 * ensamt låser kontot FOR NO KEY UPDATE, när kommandot skriver i det egna kontot.
 * En pool och en läsande transaktion tar inga lås. Anropas aldrig efter en sparpunkt som kan rullas tillbaka: då släpps
 * låsen, men märket finns kvar.
 */
export async function lasOmAktor(
  db: Tx | Las,
  aktor: Aktor,
  val: { ensamt?: boolean; avbryt?: AbortSignal } = {},
): Promise<void> {
  if (!AKTA.has(aktor)) throw new KontoFel('lagring');
  const skriver = arTransaktion(db) && db.lage === 'skriv';
  const las = async (sql: string, id: string): Promise<Rad | undefined> => {
    val.avbryt?.throwIfAborted();
    const { rows } = await db.query(sql, [id]);
    val.avbryt?.throwIfAborted();
    return rows[0];
  };
  const kontolas = val.ensamt ? 'FOR NO KEY UPDATE' : 'FOR SHARE';
  // Kontots lås köar i tur och ordning. Ett nytt delat radlås går annars före den som väntar på det ensamma.
  if (skriver) await las(`SELECT pg_advisory_xact_lock${val.ensamt ? '' : '_shared'}(8, hashtext($1))`, aktor.kontoId);
  const konto = await las(
    `SELECT role, status, epoch FROM identity.accounts WHERE id = $1 ${skriver ? kontolas : ''}`,
    aktor.kontoId,
  );
  if (!sammaKonto(aktor, konto)) throw new KontoFel('ej_inloggad');
  // Klockan läses utanför den låsta frågan. I samma fråga hade den lästs före väntan på låset.
  const session = await las(
    `WITH rad AS MATERIALIZED (
       SELECT account_id, surface, epoch, expires_at FROM identity.sessions WHERE digest = $1 ${skriver ? 'FOR SHARE' : ''}
     ) SELECT account_id, surface, epoch, expires_at, expires_at > clock_timestamp() AS galler FROM rad`,
    aktor.session,
  );
  if (!sammaSession(aktor, session)) throw new KontoFel('ej_inloggad');
  if (arTransaktion(db)) markera(db, aktor);
}

/** Kastar om aktören inte är läst eller omläst i just den här transaktionen. Det är ett fel i koden, inte hos användaren. */
export function kravOmlast(db: Tx | Las, aktor: Aktor): void {
  if (!OMLASTA.get(db)?.has(aktor)) throw new KontoFel('lagring');
}

/** Spelarens rätt att läsa sina egna pengar. Ordet är det som grund/planbok kräver. Kastar om omläsningen saknas. */
export function egetBevis(tx: Tx, aktor: SpelarAktor): Lasbevis {
  kravOmlast(tx, aktor);
  if (aktor.slag !== 'player') throw new KontoFel('nekad');
  return utfardaLasbevis(tx, { slag: 'spelare', spelarId: aktor.kontoId }, 'egna_pengar.lasa');
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Bara session.ts anropar den. I en läsande transaktion är aktören redan läst i rätt ögonblicksbild. */
export function markeraLast(db: Las, aktor: Aktor): void {
  AKTA.add(aktor);
  if (arTransaktion(db) && db.lage === 'las') markera(db, aktor);
}

/** kravOmlast och scoutHarRatt. */
export function kravScoutratt(db: Tx | Las, aktor: ScoutAktor, ratt: Ratt): void {
  kravOmlast(db, aktor);
  if (!scoutHarRatt(aktor.roll, aktor.vy, ratt)) throw new KontoFel('nekad');
}
