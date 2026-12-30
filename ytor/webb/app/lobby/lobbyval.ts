// Valet i lobbyn. Det ligger i adressen, så att en länk och bakåtknappen fungerar. Ren kod.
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

/** Dit Logga ut går: i bolagets egen lobby är man kvar där, annars startsidan. bolag är det som servern läste, aldrig adressen i begäran. */
export function efterUtloggning(bolag?: { slug: string }): string {
  return bolag ? lobbyadress(bolag.slug) : '/';
}

function medSok(vag: string, val: Readonly<Record<string, string | undefined>>): string {
  const sok = new URLSearchParams(Object.entries(val).flatMap(([namn, varde]) => (varde === undefined ? [] : [[namn, varde]])));
  return sok.size > 0 ? `${vag}?${sok}` : vag;
}
