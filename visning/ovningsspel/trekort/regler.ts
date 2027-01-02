// Reglerna i trekortspoker: vad handen är, vilken som är bäst, när dealern är med och vad det ger.
import type { Kort } from '../motor/index.ts';

/** En enda lek, och den blandas om före varje runda. */
export const LEKAR = 1;
/**
 * Husets fördel i procent av anten, för den som spelar med dam, sexa, fyra eller bättre och annars lägger sig. Bättre går inte att
 * spela. Provet räknar om talet genom att möta alla händer med alla händer.
 */
export const FORDEL = 3.37;

/** Händerna från sämst till bäst. Med bara tre kort är en stege ovanligare än en färg, och därför bättre. */
const STYRKA = ['hogt', 'par', 'farg', 'stege', 'triss', 'fargstege'] as const;
export type Slag = (typeof STYRKA)[number];
/** `ordning` avgör mellan två händer av samma slag: det första talet som skiljer sig. Ess är 14, utom i ess-tvåa-trea. */
export type Rang = { readonly slag: Slag; readonly ordning: readonly number[] };

/** `okvalificerad`: dealern har sämre än dam hög. `lagd`: spelaren la sig. */
export type Utfall = 'vinst' | 'okvalificerad' | 'lika' | 'forlust' | 'lagd';

const HOGA: Readonly<Partial<Record<Kort['r'], number>>> = { J: 11, Q: 12, K: 13, A: 14 };

function varde({ r }: Kort): number {
  return HOGA[r] ?? Number(r);
}

/** Vad tre kort är värda. */
export function rang(kort: readonly Kort[]): Rang {
  if (kort.length !== 3) throw new Error(`En hand är tre kort, inte ${kort.length}.`);
  const varden = kort.map(varde).sort((a, b) => b - a);
  const [hogst, mellan, lagst] = varden as [number, number, number];
  const sammaFarg = kort.every(({ s }) => s === kort[0]!.s);
  const essTvaTre = hogst === 14 && mellan === 3 && lagst === 2;
  const iFoljd = hogst === mellan + 1 && mellan === lagst + 1;

  if (hogst === lagst) return { slag: 'triss', ordning: [hogst] };
  if (iFoljd || essTvaTre) return { slag: sammaFarg ? 'fargstege' : 'stege', ordning: [essTvaTre ? 3 : hogst] };
  if (sammaFarg) return { slag: 'farg', ordning: varden };
  // I ett par är kortet i mitten alltid med.
  if (hogst === mellan) return { slag: 'par', ordning: [mellan, lagst] };
  if (mellan === lagst) return { slag: 'par', ordning: [mellan, hogst] };
  return { slag: 'hogt', ordning: varden };
}

/** Över noll när a är bättre, under noll när b är bättre, och noll när de är lika. */
export function jamfor(a: Rang, b: Rang): number {
  if (a.slag !== b.slag) return STYRKA.indexOf(a.slag) - STYRKA.indexOf(b.slag);
  const skiljer = a.ordning.findIndex((tal, nr) => tal !== b.ordning[nr]);
  return skiljer < 0 ? 0 : a.ordning[skiljer]! - b.ordning[skiljer]!;
}

/** Dealern är bara med på dam hög eller bättre. */
export function kvalificerar(dealer: Rang): boolean {
  return dealer.slag !== 'hogt' || dealer.ordning[0]! >= 12;
}

export function avgor(spelare: Rang, dealer: Rang): Utfall {
  if (!kvalificerar(dealer)) return 'okvalificerad';
  const skillnad = jamfor(spelare, dealer);
  if (skillnad === 0) return 'lika';
  return skillnad > 0 ? 'vinst' : 'forlust';
}

/** Antebonusen, i antal antar. Den som spelar får den också när dealern vinner. */
export function antebonus({ slag }: Rang): number {
  if (slag === 'fargstege') return 5;
  if (slag === 'triss') return 4;
  return slag === 'stege' ? 1 : 0;
}

/** Allt som kommer tillbaka: anten, den andra insatsen som är lika stor, och bonusen. */
export function utbetalning(utfall: Utfall, ante: number, spelare: Rang): number {
  const bonus = antebonus(spelare) * ante;
  switch (utfall) {
    case 'vinst': return ante * 4 + bonus;
    // Anten betalas 1 till 1, och den andra insatsen kommer tillbaka som den är.
    case 'okvalificerad': return ante * 3 + bonus;
    case 'lika': return ante * 2 + bonus;
    case 'forlust': return bonus;
    case 'lagd': return 0;
  }
}
