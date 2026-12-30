// Spelarens visningsnamn och språk. Båda ligger på kontot. Saldot läser ytan ur plånboken.
import type { Las, Tx } from '@scout/grund-databas';
import { kravOmlast, lasOmAktor } from './aktor.ts';
import { KontoFel } from './fel.ts';
import { lasProfil } from './regler.ts';
import type { Profil, SpelarAktor } from './typer.ts';

/** namn är inloggningsnamnet. */
export async function lasEgenProfil(db: Las, aktor: SpelarAktor): Promise<{ namn: string } & Profil> {
  kravOmlast(db, aktor);
  const { rows } = await db.query<{ namn: string } & Profil>(
    `SELECT coalesce(min(l.name_key) FILTER (WHERE l.kind = 'name'), min(l.name_key), '') AS namn,
       a.display_name AS visningsnamn, coalesce(a.locale, 'sv') AS sprak
     FROM identity.accounts a LEFT JOIN identity.account_logins l ON l.account_id = a.id
     WHERE a.id = $1 GROUP BY a.id`,
    [aktor.kontoId],
  );
  const profil = rows[0];
  if (!profil) throw new KontoFel('ej_inloggad');
  return profil;
}

/** Kontot låses ensamt från början. Två sparningar samtidigt hade annars väntat på varandras delade lås. */
export async function sparaProfil(tx: Tx, aktor: SpelarAktor, u: Profil): Promise<void> {
  const profil = lasProfil(u);
  if (!profil) throw new KontoFel('ogiltigt');
  await lasOmAktor(tx, aktor, { ensamt: true });
  await tx.query('UPDATE identity.accounts SET display_name = $2, locale = $3 WHERE id = $1', [
    aktor.kontoId, profil.visningsnamn, profil.sprak,
  ]);
}
