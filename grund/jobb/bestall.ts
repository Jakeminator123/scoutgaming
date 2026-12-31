// Beställningen: en rad per nyckel, så att två klick ger samma beställning.
import { innehallshash, type Rad, saktDatabasfel, type Tx } from '@scout/grund-databas';
import { JobbFel, type JobbFelKod } from './fel.ts';
import { provaKoder } from './koder.ts';
import { BESTALLNINGSKOLUMNER, kravId } from './las.ts';
import { kravPersonbevis, type Personbevis } from './personbevis.ts';
import { type Bestallning, type Koder, SATT, type Satt } from './typer.ts';

/** Samma tal som spärren på orders.note. */
const LANGSTA_NOTERING = 500;

/** Databasens nej som anroparen kan göra något åt. */
const NEJ: Readonly<Record<string, JobbFelKod>> = {
  orders_dealer_id_fkey: 'saknas',
  jobs_order_id_fkey: 'saknas',
  jobs_after_job_id_fkey: 'saknas',
  job_person_follows_dealer: 'fel_person',
  order_person_follows_dealer: 'fel_person',
  purchase_person_follows_dealer: 'fel_person',
  purchase_follows_job: 'fel_person',
  only_active_person: 'person_raderas',
};

/**
 * En INSERT som ger raden, eller null när en rad redan stod i vägen. Ett annat nej ur databasen blir ett Lagringsfel:
 * drivrutinens eget fel bär hela raden, också noteringen.
 */
export async function laggIn<R extends Rad>(tx: Tx, sql: string, varden: readonly unknown[]): Promise<R | null> {
  try {
    return (await tx.query<R>(sql, varden)).rows[0] ?? null;
  } catch (fel) {
    const regel = (fel as { constraint?: unknown } | null)?.constraint;
    if (typeof regel === 'string' && Object.hasOwn(NEJ, regel)) throw new JobbFel(NEJ[regel]!, { orsak: fel });
    throw saktDatabasfel(fel);
  }
}

function provaNotering(varde: string | null): string | null {
  if (varde === null) return null;
  const langd = typeof varde === 'string' && varde.isWellFormed() && !varde.includes('\0') ? [...varde].length : 0;
  if (langd < 1 || langd > LANGSTA_NOTERING) throw new JobbFel('felformad', { falt: 'notering' });
  return varde;
}

export type Bestallningsval = {
  /** Sidan får nyckeln när rutan öppnas och skickar den med varje klick. */
  readonly nyckel: string;
  readonly dealerId: string;
  readonly metod: Satt;
  readonly recept: Koder;
  readonly notering: string | null;
  /** null säger att dealern inte har någon person. Databasen prövar det, se bestall. */
  readonly person: Personbevis | null;
  readonly skapadAv: string;
  readonly nu: Date;
};

/**
 * Samma nyckel med samma innehåll ger raden som redan finns. Annat innehåll, en annan notering eller ett annat konto ger
 * annan_bestallning. Avtrycket bär aldrig noteringen: det kan inte tömmas, och ett namn går att gissa ur det.
 *
 * Beviset ska gälla dealerns person. Mappen läser aldrig dealern: databasen prövar det när raden skrivs, och fel eller
 * glömd person ger fel_person. Inget sparas då. Raden går inte att rätta efteråt. Raderas personen, eller är den raderad,
 * blir det person_raderas, också för en nyckel som redan har en beställning.
 */
export async function bestall(tx: Tx, val: Bestallningsval): Promise<{ bestallning: Bestallning; ny: boolean }> {
  const { nyckel, dealerId, metod, person, skapadAv, nu } = val;
  kravId(nyckel, 'nyckel');
  kravId(dealerId, 'dealerId');
  kravId(skapadAv, 'skapadAv');
  if (!SATT.includes(metod)) throw new JobbFel('felformad', { falt: 'metod' });
  const recept = provaKoder(val.recept, 'recept');
  const notering = provaNotering(val.notering);
  const personId = kravPersonbevis(tx, person, 'bygga');
  const avtryck = innehallshash({ dealerId, metod, recept });

  // Skriver någon annan samma nyckel just nu väntar satsen tills den raden är sparad eller borta.
  const ny = await laggIn<Bestallning>(
    tx,
    `INSERT INTO studio.orders AS o (request_key, dealer_id, person_id, method, recipe, note, plan_hash, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (request_key) DO NOTHING RETURNING ${BESTALLNINGSKOLUMNER}`,
    [nyckel, dealerId, personId, metod, JSON.stringify(recept), notering, avtryck, skapadAv, nu],
  );
  if (ny) return { bestallning: ny, ny: true };

  const { rows } = await tx.query<Bestallning & { samma: boolean }>(
    `SELECT ${BESTALLNINGSKOLUMNER}, o.plan_hash = $2 AND o.note IS NOT DISTINCT FROM $3 AND o.created_by = $4 AS samma
     FROM studio.orders o WHERE o.request_key = $1`,
    [nyckel, avtryck, notering, skapadAv],
  );
  // En beställning raderas aldrig, så raden som stod i vägen finns.
  const { samma, ...bestallning } = rows[0]!;
  if (!samma) throw new JobbFel('annan_bestallning');
  return { bestallning, ny: false };
}
