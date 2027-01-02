// Påsen med låtsasmarker: det spelaren har kvar, och det som ligger på bordet.
// En påse ändras aldrig på plats. Varje funktion ger en ny, eller samma påse tillbaka när inget hände.
import type { Korthandelse } from './kort.ts';

/** `marker` ligger hos spelaren och `insats` på bordet. Hela marker, aldrig under noll. */
export type Pase = { readonly marker: number; readonly insats: number };

/** Så mycket börjar alla med. */
export const START = 5000;
/** Markerna som går att lägga, den minsta först. */
export const VALORER = [25, 100, 500] as const;

/** Kastar om beloppet inte är hela marker. */
export function provaBelopp(belopp: number, minst = 1): void {
  if (!Number.isSafeInteger(belopp) || belopp < minst) throw new Error(`Det ska vara hela marker och minst ${minst}, inte ${belopp}.`);
}

export function nyPase(): Pase {
  return { marker: START, insats: 0 };
}

/** Flyttar marker från spelaren till bordet. Räcker de inte kommer samma påse tillbaka. */
export function lagg(pase: Pase, varde: number): Pase {
  provaBelopp(varde);
  if (varde > pase.marker) return pase;
  return { marker: pase.marker - varde, insats: pase.insats + varde };
}

/** Allt på bordet tas tillbaka. För den som ångrar sig, och för en runda som aldrig blev klar. */
export function angra(pase: Pase): Pase {
  if (pase.insats === 0) return pase;
  return { marker: pase.marker + pase.insats, insats: 0 };
}

/**
 * Rundan är slut. Det som låg på bordet är förbrukat, och det som betalades ut kommer in. Ligger inget på bordet är rundan redan
 * betald eller insatsen tagen tillbaka, och då kommer samma påse tillbaka. Annars hade ett dubbeltryck gett marker ur intet.
 */
export function betala(pase: Pase, utbetalt: number): Pase {
  provaBelopp(utbetalt, 0);
  if (pase.insats === 0) return pase;
  return { marker: pase.marker + utbetalt, insats: 0 };
}

/**
 * Påsen följer med medan ett kortspel spelas upp: en höjning flyttar marker till bordet, och utfallet betalar ut. Ett kort ändrar
 * inget, och ligger det inget på bordet gör ingen händelse det. Kastar om spelaren höjer med mer än hon har. Det händer aldrig den
 * som först frågar `mojliga(lage, pase.marker)`.
 */
export function bokfor(pase: Pase, handelse: Korthandelse): Pase {
  if (handelse.slag === 'utfall') return betala(pase, handelse.utbetalt);
  if (handelse.slag !== 'hojning' || pase.insats === 0 || handelse.insats === pase.insats) return pase;
  const mer = handelse.insats - pase.insats;
  if (mer > pase.marker) throw new Error(`Höjningen kostar ${mer} marker, men spelaren har bara ${pase.marker}.`);
  return lagg(pase, mer);
}

/** Inget på bordet, och för lite kvar till den minsta markern. */
export function arTom(pase: Pase): boolean {
  return pase.insats === 0 && pase.marker < VALORER[0];
}

/** En ny påse till den som har spelat bort allt. Annars samma påse tillbaka. */
export function fyllPa(pase: Pase): Pase {
  return arTom(pase) ? nyPase() : pase;
}
