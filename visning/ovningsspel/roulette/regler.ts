// Reglerna i roulette: hjulet med en nolla, satsningarna på duken, när de träffar och vad de ger.
// Källa: casino 83a6bc8, studion/entre/hjul.mjs.

/** De 37 facken i den ordning de ligger runt hjulet, med början på nollan. */
export const ORDNING: readonly number[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];
const RODA: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

/** Husets fördel i procent av insatsen, lika för alla satsningar: ett fack av 37 är husets. */
export const FORDEL = 2.7;

export type Farg = 'rod' | 'svart' | 'noll';

/**
 * En satsning på duken. `tal` är numret för `nummer`, och 1 till 3 för `dussin` och `kolumn`. `lag` är 1 till 18 och `hog` 19 till 36.
 * Samma form som Satsning i salongens kontrakt, så att fältet som spelaren pekar på i rummet går att skicka rakt in.
 */
export type Satsning =
  | { readonly slag: 'nummer' | 'dussin' | 'kolumn'; readonly tal: number }
  | { readonly slag: 'rod' | 'svart' | 'udda' | 'jamnt' | 'lag' | 'hog' };

export function farg(nummer: number): Farg {
  if (nummer === 0) return 'noll';
  return RODA.has(nummer) ? 'rod' : 'svart';
}

/** Sant när kulan i facket `nummer` ger vinst. Nollan träffar bara den som har satsat på just nollan. */
export function traffar(satsning: Satsning, nummer: number): boolean {
  if (satsning.slag === 'nummer') return satsning.tal === nummer;
  if (nummer === 0) return false;
  switch (satsning.slag) {
    case 'rod':
    case 'svart': return farg(nummer) === satsning.slag;
    case 'udda': return nummer % 2 === 1;
    case 'jamnt': return nummer % 2 === 0;
    case 'lag': return nummer <= 18;
    case 'hog': return nummer >= 19;
    case 'dussin': return Math.ceil(nummer / 12) === satsning.tal;
    // Den första kolumnen är 1, 4, 7 och så vidare till 34.
    case 'kolumn': return ((nummer - 1) % 3) + 1 === satsning.tal;
  }
}

/** Så många gånger insatsen som vinsten är: 35, 2 eller 1. */
export function betalar(satsning: Satsning): number {
  if (satsning.slag === 'nummer') return 35;
  return satsning.slag === 'dussin' || satsning.slag === 'kolumn' ? 2 : 1;
}

/** Fältets tal, och null för ett fält utan tal. Slaget avgör, för en satsning som har bytt slag kan ha kvar sitt gamla tal. */
function talet(satsning: Satsning): number | null {
  switch (satsning.slag) {
    case 'nummer':
    case 'dussin':
    case 'kolumn': return satsning.tal;
    default: return null;
  }
}

/** Satsningen som text, till exempel `rod` eller `nummer-17`. Samma fält ger alltid samma text. */
export function nyckel(satsning: Satsning): string {
  const tal = talet(satsning);
  return tal === null ? satsning.slag : `${satsning.slag}-${tal}`;
}

/** Kastar om fältet inte finns på duken. */
export function provaSatsning(satsning: Satsning): void {
  const tal = talet(satsning);
  if (tal === null) return;
  const [minst, mest] = satsning.slag === 'nummer' ? [0, 36] : [1, 3];
  const finns = Number.isInteger(tal) && tal >= minst && tal <= mest;
  if (!finns) throw new Error(`Fältet ${nyckel(satsning)} finns inte. Talet ska vara ${minst} till ${mest}.`);
}
