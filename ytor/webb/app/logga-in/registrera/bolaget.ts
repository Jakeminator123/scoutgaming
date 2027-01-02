// Bolaget som ett nytt konto hör till. Sidan och rutten läser det här, med samma regler.
// Sidans svar får vara några sekunder gammalt. Rutten läser alltid databasen, och det är den som avgör.
import { hittaBolag } from '@scout/grund-bolag';
import { begartBolag } from '@scout/grund-bolag/slug';
import { type Las, SakertFel } from '@scout/grund-databas';
import { oppet, type Oppetbolag } from '../../../bolagslager.ts';

/** Det öppna bolaget på en adress. Sidan ger bolagslagret. */
type Uppslag = (slug: string) => Promise<Oppetbolag | null>;

/**
 * varden är alla värden som adressen har för bolag, aldrig bara det första. Inget värde är Scout, och bara det.
 * Två värden, lika eller olika, ett tomt och ett felskrivet är ett nej som aldrig når databasen. Okänt, pausat och borttaget
 * ger samma null. Det blir aldrig ett konto hos Scout i stället: kontots bolag går inte att byta.
 * Utan paAdressen läses bolaget alltid ur databasen, som rutten ska: den skapar kontot.
 */
export async function lasRegistreringsbolag(
  db: () => Promise<Las>,
  varden: readonly string[],
  paAdressen: Uppslag = async (slug) => oppet(await hittaBolag(await db(), { slug })),
): Promise<Oppetbolag | null> {
  const slug = begartBolag(varden);
  if (slug === null) return null;
  return slug === undefined ? oppet(await hittaBolag(await db(), { hus: true })) : paAdressen(slug);
}

/**
 * Till sidan. Kastar aldrig: fel betyder att det inte gick att läsa. Annars skriver Next ut drivrutinens fel, med databasens värdnamn.
 * Loggen får bara felets kod.
 */
export async function lasTillSidan(
  db: () => Promise<Las>,
  varden: readonly string[],
  paAdressen?: Uppslag,
): Promise<{ bolag: Oppetbolag | null } | 'fel'> {
  try {
    return { bolag: await lasRegistreringsbolag(db, varden, paAdressen) };
  } catch (fel) {
    console.error(`Registreringen kunde inte läsas: ${fel instanceof SakertFel ? fel.kod : 'okant'}`);
    return 'fel';
  }
}
