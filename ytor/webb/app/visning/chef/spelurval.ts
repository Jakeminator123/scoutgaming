import type { Exempelspel } from '../../../texter/visning/exempel.ts';

/** Spelen hos ett bolag, i samma ordning. Med alla kommer varje spel med. */
export function spelHos(spel: readonly Exempelspel[], bolag: string | 'alla'): readonly Exempelspel[] {
  return bolag === 'alla' ? spel : spel.filter((ett) => ett.bolag === bolag);
}
