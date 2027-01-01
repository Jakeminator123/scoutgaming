// Mellanlagringen av bolagens adresser: vilket öppet bolag som finns på en adress, eller att inget gör det. Bara den översättningen.
// Spelen, kontot och rätten läses ur databasen vid varje förfrågan. Nexts egen räcker inte: unstable_cache lämnar ut en för gammal
// uppgift en gång till medan den hämtar en ny, och 'use cache' kräver ett läge där varje sida börjar med 200, också en som inte finns.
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

export type Bolagslager = {
  /** Det öppna bolaget på adressen. Ett bolag som finns men inte är öppet sparas inte: då syns det direkt när det öppnas. */
  hitta(slug: string): Promise<Oppetbolag | null>;
  /**
   * Till den som läser mer än bolaget, som lobbyn. fraga svarar null när inget öppet bolag har adressen, och bara det sparas. Så
   * länge ställs frågan inte igen. Den skiljer inte ett stängt bolag från ett som saknas.
   */
  las<T>(slug: string, fraga: () => Promise<T | null>): Promise<T | null>;
};

/**
 * Nyckeln är hela adressen, i den enda form som en adress får ha. Fel form frågar aldrig databasen.
 * En läsning som går sönder kastar, och lämnar inget efter sig.
 */
export function skapaBolagslager(
  hitta: (slug: string) => Promise<Bolag | null>,
  klocka: () => number = () => Date.now(),
): Bolagslager {
  const sparade = new Map<string, { bolag: Oppetbolag | null; fran: number }>();
  /** Det sparade svaret, om det gäller än. En klocka som har ställts tillbaka får inte förlänga tiden. */
  const sparat = (slug: string, nu: number): { bolag: Oppetbolag | null } | undefined => {
    const ett = sparade.get(slug);
    if (ett && nu >= ett.fran && nu - ett.fran < LAGRINGSTID_MS) return ett;
    sparade.delete(slug);
    return undefined;
  };
  const spara = (slug: string, bolag: Oppetbolag | null, fran: number): void => {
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
      if (redan) return redan.bolag;
      const hittat = await hitta(slug);
      if (hittat && hittat.slug !== slug) throw new Error('Svaret gäller ett annat bolag');
      const bolag = oppet(hittat);
      if (bolag || !hittat) spara(slug, bolag, fran);
      return bolag;
    },
    async las(slug, fraga) {
      if (!arBolagsslug(slug)) return null;
      const fran = klocka();
      if (sparat(slug, fran)?.bolag === null) return null;
      const svar = await fraga();
      if (svar === null) spara(slug, null, fran);
      return svar;
    },
  };
}

/** Webbens eget lager, ett per process. En ändring i en annan process syns när tiden har gått. */
export const bolagslagret = skapaBolagslager(async (slug) => hittaBolag(await pool(), { slug }));
