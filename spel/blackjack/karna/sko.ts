// Skons regler och reserven mellan rundor.

export type Skoregler = { readonly decks: number; readonly cutAfter: number; readonly total: number; readonly burn: number };
/** JSON-texten är en del av varje åtagande: {"decks":8,"cutAfter":312,"total":416,"burn":1} */
export const SHOE_RULES: Skoregler = Object.freeze({ decks: 8, cutAfter: 312, total: 416, burn: 1 });

/** Regeln för när skon byts mellan två rundor. Den beror aldrig på vilka kort som är kvar. Ändras regeln får den ett nytt namn. */
export const SHOE_RESERVE_POLICY = 'blackjack-shoe-reserve/1';

/** Så många kort en runda med så här många platser som mest kan dra. Kastar RangeError utanför 1 till 7. */
export function roundCardReserve(boxes: number): number {
  if (!Number.isInteger(boxes) || boxes < 1 || boxes > 7) throw new RangeError('Expected 1-7 funded boxes');
  // Högst fyra händer per plats. Med ess som ett har en hand högst 20 poäng före sitt sista kort (+10),
  // och dealern, som stannar på 17, högst 16 + 10. De lägsta korten i åtta lekar sätter taket, utan att
  // någon tittar i skon. Talet räcker alltid, men är inte det minsta möjliga.
  let points = boxes * 4 * 30 + 26, cards = 0;
  for (let value = 1; value <= 10; value++) {
    const count = value === 10 ? 128 : 32;
    const take = Math.min(count, Math.floor(points / value));
    cards += take; points -= take * value;
    if (take < count) break;
  }
  return cards;
}
