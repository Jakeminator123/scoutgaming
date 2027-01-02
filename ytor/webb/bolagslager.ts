// Mellanlagringen av bolagens adresser, till Skapa konto: vilket öppet bolag som finns på en adress. Bara den översättningen, och
// aldrig ett nej. Webben går i flera processer som inte delar minne, och ingen av dem får veta när ett bolag skapas eller öppnas. Ett
// sparat nej hade gömt bolaget tills tiden gått, i en process och inte i nästa. Bolagets lobby läser därför alltid databasen, och
// rutten som skapar kontot likaså. Nexts egen räcker inte: unstable_cache lämnar ut en för gammal uppgift en gång till medan den
// hämtar en ny, och 'use cache' kräver ett läge där varje sida börjar med 200, också en som inte finns.
import { type Bolag, hittaBolag } from '@scout/grund-bolag';
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { pool } from './miljo.ts';

/** Så länge kan ett bolag som har stängts, bytt namn eller tagits bort ligga kvar, räknat från att frågan ställdes. */
export const LAGRINGSTID_MS = 10_000;
/** Är lagret fullt går den äldsta adressen. */
export const MAX_ADRESSER = 1_000;

export type Oppetbolag = Pick<Bolag, 'id' | 'slug' | 'namn' | 'hus'>;

/** Okänt, pausat och borttaget är samma nej. */
export function oppet(bolag: Bolag | null): Oppetbolag | null {
  if (bolag?.lage !== 'active') return null;
  const { id, slug, namn, hus } = bolag;
  return { id, slug, namn, hus };
}

export type Bolagslager = {
  /**
   * Det öppna bolaget på adressen. Bara ett öppet bolag sparas. En adress utan öppet bolag frågar databasen varje gång, så ett
   * bolag som skapas eller öppnas syns vid nästa fråga, i varje process.
   */
  hitta(slug: string): Promise<Oppetbolag | null>;
};

/**
 * Nyckeln är hela adressen, i den enda form som en adress får ha. Fel form frågar aldrig databasen.
 * En läsning som går sönder kastar, och lämnar inget efter sig.
 */
export function skapaBolagslager(
  hitta: (slug: string) => Promise<Bolag | null>,
  klocka: () => number = () => Date.now(),
): Bolagslager {
  const sparade = new Map<string, { bolag: Oppetbolag; fran: number }>();
  /** Det sparade bolaget, om det gäller än. En klocka som har ställts tillbaka får inte förlänga tiden. */
  const sparat = (slug: string, nu: number): Oppetbolag | undefined => {
    const ett = sparade.get(slug);
    if (ett && nu >= ett.fran && nu - ett.fran < LAGRINGSTID_MS) return ett.bolag;
    sparade.delete(slug);
    return undefined;
  };
  const spara = (slug: string, bolag: Oppetbolag, fran: number): void => {
    // Bort först, så att adressen hamnar sist i ordningen.
    sparade.delete(slug);
    const [aldst] = sparade.keys();
    if (aldst !== undefined && sparade.size >= MAX_ADRESSER) sparade.delete(aldst);
    sparade.set(slug, { bolag, fran });
  };
  return {
    async hitta(slug) {
      if (!arBolagsslug(slug)) return null;
      const fran = klocka();
      const redan = sparat(slug, fran);
      if (redan) return redan;
      const hittat = await hitta(slug);
      if (hittat && hittat.slug !== slug) throw new Error('Svaret gäller ett annat bolag');
      const bolag = oppet(hittat);
      if (bolag) spara(slug, bolag, fran);
      return bolag;
    },
  };
}

/** Webbens eget lager, ett per process. Att ett bolag har stängts eller bytt namn syns där när tiden har gått. */
export const bolagslagret = skapaBolagslager(async (slug) => hittaBolag(await pool(), { slug }));
