// Handens summa. Kärnan, klienten och den som visar ett läge räknar med samma kod.
import type { Kort } from './lage.ts';

/** Ett ess är 11 så länge handen inte går över 21, annars 1. `soft` är sant när ett ess fortfarande räknas som 11. */
export function handsumma(kort: readonly Kort[]): { total: number; soft: boolean } {
  let total = 0, ess = 0;
  for (const { r } of kort) {
    if (r === 'A') { ess++; total += 11; }
    else total += r === 'J' || r === 'Q' || r === 'K' ? 10 : Number(r);
  }
  while (total > 21 && ess > 0) { total -= 10; ess--; }
  return { total, soft: ess > 0 };
}

/** Två kort och 21. Om handen kommer ur en delning är det en vanlig 21, och det avgör kärnan. */
export function arBlackjack(kort: readonly Kort[]): boolean {
  return kort.length === 2 && handsumma(kort).total === 21;
}
