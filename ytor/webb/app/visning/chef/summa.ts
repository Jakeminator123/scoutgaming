import type { Exempelbolag } from '../../../texter/visning/exempel.ts';

/** Bolagens tal ihop, i hela kronor. Resultatet är det som är kvar av insatserna när vinsterna är betalda. */
export function summa(bolag: readonly Exempelbolag[]): { insats: number; utbetalning: number; resultat: number; rundor: number } {
  const lagg = (falt: 'insats' | 'utbetalning' | 'rundor') => bolag.reduce((hittills, ett) => hittills + ett[falt], 0);
  const insats = lagg('insats');
  const utbetalning = lagg('utbetalning');
  return { insats, utbetalning, resultat: insats - utbetalning, rundor: lagg('rundor') };
}
