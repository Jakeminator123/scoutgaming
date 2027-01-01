// Mellanlagringen av bolagens adresser: vilket öppet bolag som finns på en adress. Bara den översättningen. Spelen, kontot och rätten
// läses ur databasen vid varje förfrågan. Nexts egen räcker inte: unstable_cache lämnar ut en för gammal uppgift en gång till
// medan den hämtar en ny, och 'use cache' kräver ett läge där varje sida börjar med 200, också en som inte finns.
import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { pool } from './miljo.ts';

/** Så länge kan ett bolag som har stängts, bytt namn eller tagits bort ligga kvar, räknat från att frågan ställdes. */
export const LAGRINGSTID_MS = 10_000;
/** Vem som helst kan hitta på adresser. Är lagret fullt går den äldsta. */
export const MAX_ADRESSER = 1_000;

export type Oppetbolag = Pick<Bolag, 'id' | 'slug' | 'namn' | 'hus'>;

/** Okänt, pausat och borttaget är samma nej. */
export function oppet(bolag: Bolag | null): Oppetbolag | null {
  if (bolag?.lage !== 'active') return null;
  const { id, slug, namn, hus } = bolag;
  return { id, slug, namn, hus };
}

/**
 * Nyckeln är hela adressen, i den enda form som en adress får ha. Fel form frågar aldrig databasen.
 * Ett uppslag som går sönder kastar, och lämnar inget efter sig. Ett bolag som finns men inte är öppet sparas inte heller: då syns det
 * direkt när det öppnas.
 */
export function skapaBolagslager(
  hitta: (slug: string) => Promise<Bolag | null>,
  klocka: () => number = Date.now,
): (slug: string) => Promise<Oppetbolag | null> {
  const sparade = new Map<string, { bolag: Oppetbolag | null; fran: number }>();
  return async (slug) => {
    if (!arBolagsslug(slug)) return null;
    const fran = klocka();
    const sparat = sparade.get(slug);
    // En klocka som har ställts tillbaka får inte förlänga tiden.
    if (sparat && fran >= sparat.fran && fran - sparat.fran < LAGRINGSTID_MS) return sparat.bolag;
    sparade.delete(slug);

    const hittat = await hitta(slug);
    if (hittat && hittat.slug !== slug) throw new Error('Svaret gäller ett annat bolag');
    const bolag = oppet(hittat);
    if (hittat && !bolag) return null;
    const [aldst] = sparade.keys();
    if (aldst !== undefined && sparade.size >= MAX_ADRESSER) sparade.delete(aldst);
    sparade.set(slug, { bolag, fran });
    return bolag;
  };
}

/** Webbens eget lager, ett per process. En ändring i en annan process syns när tiden har gått. */
export const bolagPaAdressen = skapaBolagslager(async (slug) => hittaBolag(await pool(), { slug }));
