// Uppslag på konton: id, inloggningsnamn, namnlistor och spelarsökning.
import { kravLasbevis, type Las, type Lasbevis, saktDatabasfel, type Tx } from '@scout/grund-databas';
import { kravScoutratt } from './aktor.ts';
import { KontoFel } from './fel.ts';
import { normaliseraNamn } from './regler.ts';
import type { Inloggningskonto, Konto, ScoutAktor } from './typer.ts';

/** Ett annat värde hade gett ett databasfel, och det fäller anroparens transaktion. */
export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Visningsnamnet på ett inbjudet konto tills personen har valt ett eget. Databasen kräver 2 till 40 tecken. */
export const NAMNLOS = 'Inbjuden';
/** Vad account_logins tar emot. Ett annat namn kan inte finnas där. */
// eslint-disable-next-line no-control-regex
const NAMN = /^[^\s\u0000-\u001f\u007f-\u009f]{1,254}$/;

/** Bara för grund/bolag. */
export async function hittaKonto(db: Las, sok: { id: string } | { namn: string }): Promise<Konto | null> {
  const [nyckel, villkor] = 'id' in sok
    ? [UUID.test(sok.id) ? sok.id : null, 'a.id = $1']
    : [giltigtNamn(sok.namn), 'a.id = (SELECT l.account_id FROM identity.account_logins l WHERE l.name_key = $1)'];
  if (nyckel === null) return null;
  const { rows } = await db.query<Konto>(
    `SELECT a.id, a.role AS roll, a.status, a.display_name AS visningsnamn, a.password_hash IS NOT NULL AS klart
     FROM identity.accounts a WHERE ${villkor}`,
    [nyckel],
  );
  return rows[0] ?? null;
}

/**
 * Tar beviset med rätten spelare.lasa, team.lasa eller journal.lasa. Ytan skickar bara id:n som den nyss läst med samma
 * bevis. namn är inloggningsnamnet, och null när kontot bara har en e-postadress: den visas aldrig i en lista.
 */
export async function kontonamn(
  tx: Tx,
  bevis: Lasbevis,
  ids: readonly string[],
): Promise<ReadonlyMap<string, { visningsnamn: string; namn: string | null }>> {
  const omfang = kravLasbevis(tx, bevis, ['spelare.lasa', 'team.lasa', 'journal.lasa']);
  if (omfang.slag === 'spelare') throw new KontoFel('nekad');
  const { rows } = await tx.query<{ id: string; visningsnamn: string; namn: string | null }>(
    `SELECT a.id, a.display_name AS visningsnamn, (
       SELECT min(l.name_key) FROM identity.account_logins l
       WHERE l.account_id = a.id AND l.kind = 'name' AND l.name_key NOT LIKE '%@%'
     ) AS namn
     FROM identity.accounts a WHERE a.id = ANY($1::uuid[])`,
    [ids.filter((id) => UUID.test(id))],
  );
  return new Map(rows.map(({ id, visningsnamn, namn }) => [id, { visningsnamn, namn }]));
}

const STORSTA_ANTAL = 100;

/** Ger spelarnas id:n, sorterade på visningsnamn. Texten söks i visningsnamnet och inloggningsnamnet. */
export async function sokSpelare(
  db: Las,
  aktor: ScoutAktor,
  u: { text: string; antal: number },
): Promise<readonly string[]> {
  kravScoutratt(db, aktor, 'spelare.lasa');
  const text = u.text.trim();
  // eslint-disable-next-line no-control-regex
  if (text.length > 254 || /[\u0000-\u001f\u007f-\u009f]/.test(text) || !Number.isInteger(u.antal) || u.antal < 1) {
    throw new KontoFel('ogiltigt');
  }
  const { rows } = await db.query<{ id: string }>(
    `SELECT a.id FROM identity.accounts a
     WHERE a.role = 'player' AND (a.display_name ILIKE $1 OR EXISTS (
       SELECT FROM identity.account_logins l WHERE l.account_id = a.id AND l.name_key ILIKE $1
     )) ORDER BY a.display_name, a.id LIMIT $2`,
    [`%${text.replace(/[\\%_]/g, '\\$&')}%`, Math.min(u.antal, STORSTA_ANTAL)],
  );
  return rows.map(({ id }) => id);
}

// Inre -----------------------------------------------------------------------------------------------------------

/** null: namnet kan inte finnas i account_logins. */
function giltigtNamn(namn: string): string | null {
  const nyckel = normaliseraNamn(namn);
  return NAMN.test(nyckel) ? nyckel : null;
}

const INLOGGNING = 'a.id, a.role AS roll, a.status, a.password_salt AS salt, a.password_hash AS hash';
type Inloggningsrad = Omit<Inloggningskonto, 'sparat'> & { salt: string | null; hash: string | null };

function somInloggning(rad: Inloggningsrad | undefined): Inloggningskonto | null {
  if (!rad) return null;
  const { salt, hash, ...konto } = rad;
  return { ...konto, sparat: salt === null || hash === null ? null : { salt, hash } };
}

export async function hittaInloggning(db: Las, namn: string): Promise<Inloggningskonto | null> {
  const nyckel = giltigtNamn(namn);
  if (nyckel === null) return null;
  const { rows } = await db.query<Inloggningsrad>(
    `SELECT ${INLOGGNING} FROM identity.account_logins l JOIN identity.accounts a ON a.id = l.account_id WHERE l.name_key = $1`,
    [nyckel],
  );
  return somInloggning(rows[0]);
}

/** Kontots lås och sedan FOR NO KEY UPDATE på raden. */
export async function lasKontoEnsamt(tx: Tx, kontoId: string): Promise<Inloggningskonto | null> {
  if (!UUID.test(kontoId)) return null;
  await tx.query('SELECT pg_advisory_xact_lock(8, hashtext($1))', [kontoId.toLowerCase()]);
  const { rows } = await tx.query<Inloggningsrad>(
    `SELECT ${INLOGGNING} FROM identity.accounts a WHERE a.id = $1 FOR NO KEY UPDATE`,
    [kontoId],
  );
  return somInloggning(rows[0]);
}

/** null: kontot har bara ett namn, som det första Scoutkontot. */
export async function kontotsEpost(db: Las, kontoId: string): Promise<string | null> {
  const { rows } = await db.query<{ epost: string | null }>(
    "SELECT min(name_key) AS epost FROM identity.account_logins WHERE account_id = $1 AND kind = 'email'",
    [kontoId],
  );
  return rows[0]?.epost ?? null;
}

/**
 * KontoFel upptaget när felet är ett upptaget inloggningsnamn (account_logins_pkey), annars felet självt. Tar också
 * emot felet när någon annan redan har gjort det säkert.
 */
export function namnkrock(fel: unknown): unknown {
  const { kod, regel } = saktDatabasfel(fel);
  return kod === 'konflikt' && regel === 'account_logins_pkey' ? new KontoFel('upptaget', { orsak: fel }) : fel;
}
