// Reglerna i baccarat (punto banco): kortens poäng, när ett tredje kort tas, vem som vinner och vad det ger.
// Källa: casino 83a6bc8, studion/entre/spel.mjs.
import type { Kort } from '../motor/index.ts';

/** Lekarna i skon. Alla blandas om före varje runda. */
export const LEKAR = 8;

/** Det man satsar på, och samtidigt det som kan hända. Vid lika vinner varken spelaren eller banken. */
export type Val = 'spelare' | 'bank' | 'lika';
export type Utfall = Val;

/** Husets fördel i procent av insatsen. Kända tal för åtta lekar, och provet räknar om dem ur alla händer. */
export const FORDEL: Readonly<Record<Val, number>> = { spelare: 1.24, bank: 1.06, lika: 14.36 };

function varde({ r }: Kort): number {
  if (r === 'A') return 1;
  return r === '10' || r === 'J' || r === 'Q' || r === 'K' ? 0 : Number(r);
}

/** Bara den sista siffran räknas: 7 och 8 är 15, alltså 5. Nio är bäst. */
export function poang(kort: readonly Kort[]): number {
  return kort.reduce((hittills, ett) => hittills + varde(ett), 0) % 10;
}

/** Åtta eller nio på två kort. Då tar ingen fler kort. */
export function arNaturlig(tvaKort: readonly Kort[]): boolean {
  return poang(tvaKort) >= 8;
}

/** Spelaren tar ett tredje kort på 0 till 5 och stannar på 6 och 7. */
export function spelarenTar(spelarens: number): boolean {
  return spelarens <= 5;
}

/** Bankens tabell: för varje poäng banken har, de tredje kort hos spelaren som får banken att ta ett till. */
const BANKEN_TAR_PA: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [0, 1, 2, 3, 4, 5, 6, 7, 9],
  [2, 3, 4, 5, 6, 7],
  [4, 5, 6, 7],
  [6, 7],
  [],
];

/** Utan ett tredje kort hos spelaren följer banken spelarens egen regel. Annars avgör tabellen. */
export function bankenTar(bankens: number, spelarensTredje: Kort | undefined): boolean {
  if (!spelarensTredje) return spelarenTar(bankens);
  return BANKEN_TAR_PA[bankens]!.includes(varde(spelarensTredje));
}

export function avgor(spelare: readonly Kort[], bank: readonly Kort[]): Utfall {
  const skillnad = poang(spelare) - poang(bank);
  if (skillnad === 0) return 'lika';
  return skillnad > 0 ? 'spelare' : 'bank';
}

/** Allt som kommer tillbaka, insatsen medräknad. Banken ger 0,95 till 1, avrundat neråt till hela marker. */
export function utbetalning(val: Val, utfall: Utfall, insats: number): number {
  // Blir det lika får den som satsade på spelaren eller banken tillbaka sin insats.
  if (val !== utfall) return utfall === 'lika' ? insats : 0;
  switch (val) {
    case 'spelare': return insats * 2;
    case 'bank': return insats + Math.floor((insats * 95) / 100);
    case 'lika': return insats * 9;
  }
}
