import type { Exempelscen } from '../../../texter/visning/exempel.ts';

/** Bolagets hela val. Dealer, bord och bakgrund följer med scenen och väljs aldrig här. */
export type Spelval = { scen: string; namn: string; sprak: 'sv' | 'en'; grans: 'lag' | 'mellan' | 'hog' };

/** Minsta och största insats i hela kronor. */
export const GRANSER: Record<Spelval['grans'], { minst: number; mest: number }> = {
  lag: { minst: 1, mest: 500 },
  mellan: { minst: 5, mest: 2_000 },
  hog: { minst: 100, mest: 25_000 },
};

export function forval([forsta]: readonly [Exempelscen, ...Exempelscen[]]): Spelval {
  return { scen: forsta.id, namn: forsta.namn, sprak: 'sv', grans: 'mellan' };
}

/** Namnet följer med scenen tills man har skrivit ett eget. Ett tomt namn är inget eget namn. */
export function bytScen(val: Spelval, till: Exempelscen, scener: readonly Exempelscen[]): Spelval {
  const namn = val.namn.trim();
  const eget = namn !== '' && namn !== scener.find(({ id }) => id === val.scen)?.namn;
  return { ...val, scen: till.id, namn: eget ? val.namn : till.namn };
}

export function namnfel(namn: string): 'saknas' | null {
  return namn.trim() === '' ? 'saknas' : null;
}

/** Om något skulle gå förlorat. Sparat är förvalen, eller det som senast publicerades. */
export function andrat(val: Spelval, sparat: Spelval): boolean {
  return val.scen !== sparat.scen || val.namn.trim() !== sparat.namn.trim() || val.sprak !== sparat.sprak || val.grans !== sparat.grans;
}
