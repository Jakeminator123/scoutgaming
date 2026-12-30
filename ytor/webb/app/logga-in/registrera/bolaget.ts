// Bolaget som ett nytt konto hör till. Sidan och rutten läser det här, så att de alltid säger samma sak.
import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import { type Las, SakertFel } from '@scout/grund-databas';

export type Registreringsbolag = Pick<Bolag, 'id' | 'slug' | 'namn' | 'hus'>;

/**
 * slug null är Scout, och bara null: en tom text är ett felskrivet bolag.
 * Okänt, pausat, borttaget och felskrivet ger samma null, och det blir aldrig ett konto hos Scout i stället. Kontots bolag går inte att byta.
 */
export async function lasRegistreringsbolag(db: Las, slug: string | null): Promise<Registreringsbolag | null> {
  const bolag = await hittaBolag(db, slug === null ? { hus: true } : { slug });
  if (bolag?.lage !== 'active') return null;
  const { id, namn, hus } = bolag;
  return { id, slug: bolag.slug, namn, hus };
}

/**
 * Till sidan. Kastar aldrig: fel betyder att det inte gick att läsa. Annars skriver Next ut drivrutinens fel, med databasens värdnamn.
 * Loggen får bara felets kod.
 */
export async function lasTillSidan(db: () => Promise<Las>, slug: string | null): Promise<{ bolag: Registreringsbolag | null } | 'fel'> {
  try {
    return { bolag: await lasRegistreringsbolag(await db(), slug) };
  } catch (fel) {
    console.error(`Registreringen kunde inte läsas: ${fel instanceof SakertFel ? fel.kod : 'okant'}`);
    return 'fel';
  }
}
