// Valet i lobbyn. Det ligger i adressen, så att en länk och bakåtknappen fungerar. Ren kod.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { lobbyadress, type Sidvag } from '../../sidor.ts';

/**
 * Raden som adressen pekar på. begard är null när adressen inte säger något: då är en ensam rad förvald.
 * trasig: adressen pekar på något som inte finns. Då väljs inget i stället.
 */
export function valj<T>(rader: readonly T[], begard: string | null, nyckel: (rad: T) => string): { valt: T | null; trasig: boolean } {
  if (begard === null) return { valt: rader.length === 1 ? rader[0]! : null, trasig: false };
  const valt = rader.find((rad) => nyckel(rad) === begard) ?? null;
  return { valt, trasig: valt === null };
}

const LOBBY = '/lobby' satisfies Sidvag;

/** Scouts lobby med valet. Bara bolag och bord följer med, och ett bord aldrig utan sitt bolag. */
export function lobbyvag({ bolag, bord }: { bolag?: string; bord?: string } = {}): string {
  return bolag === undefined ? LOBBY : medSok(LOBBY, { bolag, bord });
}

/** Bolagets egen lobby med valet. */
export function egenvag(bolag: string, bord?: string): string {
  return medSok(lobbyadress(bolag), { bord });
}

/**
 * Hemmet i en lobby, dit märket i huvudet och Logga ut leder: i bolagets egen lobby är man kvar där, annars startsidan.
 * bolag är det som servern läste. egen är ledet i adressen till bolagets egen lobby, för sidan där bolaget inte gick att läsa:
 * det prövas här, och bara ett led med ett bolags form ger bolagets adress. Aldrig något som webbläsaren skickar med.
 */
export function efterUtloggning(bolag?: { slug: string }, egen?: string): string {
  if (bolag) return lobbyadress(bolag.slug);
  return arBolagsslug(egen) ? lobbyadress(egen) : '/';
}

/** Lobbyn för en sida under ett bolag, när bara adressen är känd. Har det första ledet inte ett bolags form är det Scouts lobby. */
export function lobbynUr(adress: string): string {
  const [, led] = adress.split(/[/?]/);
  return arBolagsslug(led) ? lobbyadress(led) : LOBBY;
}

function medSok(vag: string, val: Readonly<Record<string, string | undefined>>): string {
  const sok = new URLSearchParams(Object.entries(val).flatMap(([namn, varde]) => (varde === undefined ? [] : [[namn, varde]])));
  return sok.size > 0 ? `${vag}?${sok}` : vag;
}
