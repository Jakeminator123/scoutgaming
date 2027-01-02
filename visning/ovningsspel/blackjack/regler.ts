// Reglerna i blackjack: vad korten är värda, vem som vinner och vad det ger. Hur en runda går till står i runda.ts.
import type { Kort } from '../motor/index.ts';

/** Lekarna i skon. Alla blandas om före varje runda. */
export const LEKAR = 6;
/** Dealern tar kort tills hon har så här mycket. Hon stannar också när ett ess räknas som 11. */
export const DEALERN_STANNAR = 17;
/**
 * Husets fördel i procent av insatsen, för en spelare som alltid väljer rätt. Den är uträknad för just de här reglerna, över varje
 * hand som går att få ur sex lekar. Det är mer än vid ett vanligt bord, eftersom det inte går att dela par här.
 */
export const FORDEL = 0.97;

/** Hur rundan slutade för spelaren. `tjock` är mer än 21, och då spelar det ingen roll vad dealern får. */
export type Utfall = 'blackjack' | 'vinst' | 'lika' | 'forlust' | 'tjock';

function varde({ r }: Kort): number {
  if (r === 'A') return 1;
  return r === 'J' || r === 'Q' || r === 'K' ? 10 : Number(r);
}

/** Ett ess är värt 11 så länge handen inte går över 21, och annars 1. `mjuk` är sant när ett ess räknas som 11. */
export function summa(kort: readonly Kort[]): { readonly summa: number; readonly mjuk: boolean } {
  const medEssSomEtt = kort.reduce((hittills, ett) => hittills + varde(ett), 0);
  const mjuk = medEssSomEtt <= 11 && kort.some(({ r }) => r === 'A');
  return { summa: mjuk ? medEssSomEtt + 10 : medEssSomEtt, mjuk };
}

/** 21 på de två första korten. Slår alla andra 21. */
export function arBlackjack(kort: readonly Kort[]): boolean {
  return kort.length === 2 && summa(kort).summa === 21;
}

export function avgor(spelare: readonly Kort[], dealer: readonly Kort[]): Utfall {
  const spelarens = summa(spelare).summa;
  const dealerns = summa(dealer).summa;
  if (spelarens > 21) return 'tjock';
  if (arBlackjack(spelare)) return arBlackjack(dealer) ? 'lika' : 'blackjack';
  if (arBlackjack(dealer)) return 'forlust';
  if (dealerns > 21 || spelarens > dealerns) return 'vinst';
  return spelarens === dealerns ? 'lika' : 'forlust';
}

/** Allt som kommer tillbaka, insatsen medräknad. Blackjack ger 3 till 2, avrundat neråt till hela marker. */
export function utbetalning(utfall: Utfall, insats: number): number {
  switch (utfall) {
    case 'blackjack': return insats + Math.floor((insats * 3) / 2);
    case 'vinst': return insats * 2;
    case 'lika': return insats;
    case 'forlust': return 0;
    case 'tjock': return 0;
  }
}
