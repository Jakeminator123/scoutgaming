// Bolaget som ett nytt konto hör till. Sidan och rutten läser det här, så att de alltid säger samma sak.
import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import { begartBolag } from '@scout/grund-bolag/slug';
import { type Las, SakertFel } from '@scout/grund-databas';

export type Registreringsbolag = Pick<Bolag, 'id' | 'slug' | 'namn' | 'hus'>;

/**
 * varden är alla värden som adressen har för bolag, aldrig bara det första. Inget värde är Scout, och bara det.
 * Två värden, lika eller olika, ett tomt och ett felskrivet är ett nej som aldrig når databasen. Okänt, pausat och borttaget
 * ger samma null. Det blir aldrig ett konto hos Scout i stället: kontots bolag går inte att byta.
 */
export async function lasRegistreringsbolag(db: () => Promise<Las>, varden: readonly string[]): Promise<Registreringsbolag | null> {
  const slug = begartBolag(varden);
  if (slug === null) return null;
  const bolag = await hittaBolag(await db(), slug === undefined ? { hus: true } : { slug });
  if (bolag?.lage !== 'active') return null;
  const { id, namn, hus } = bolag;
  return { id, slug: bolag.slug, namn, hus };
}

/**
 * Till sidan. Kastar aldrig: fel betyder att det inte gick att läsa. Annars skriver Next ut drivrutinens fel, med databasens värdnamn.
 * Loggen får bara felets kod.
 */
export async function lasTillSidan(db: () => Promise<Las>, varden: readonly string[]): Promise<{ bolag: Registreringsbolag | null } | 'fel'> {
  try {
    return { bolag: await lasRegistreringsbolag(db, varden) };
  } catch (fel) {
    console.error(`Registreringen kunde inte läsas: ${fel instanceof SakertFel ? fel.kod : 'okant'}`);
    return 'fel';
  }
}
