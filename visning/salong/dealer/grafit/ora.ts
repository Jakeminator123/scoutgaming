// Örat: ringar från ytterkanten och in mot hörselgången. Kanten, rännan innanför, åsen, gropen och snibben, och inget mer. Måtten är
// millimeter från huvudets mitt, för dealerns vänstra öra.
import { nyBur, punkt, rutnat, vandUtat, yta, type Bur } from './bur.ts';

/** Ytterkanten runt, från roten vid tinningen över toppen och ned till snibben: bakåt, uppåt, hur långt ut från huden den står, och hur djup rännan innanför är. */
const KANT: readonly (readonly [bak: number, upp: number, ut: number, ranna: number])[] = [
  [-2, 14, 2, 0.1], [4, 25, 5.5, 0.7], [13, 30, 8.5, 1], [22, 27, 10.5, 1], [27.5, 17, 11.5, 1], [27.5, 4, 11, 0.9],
  [23.5, -8, 9.5, 0.5], [17.5, -18, 7.5, 0.1], [9.5, -25, 5.5, 0], [2, -23.5, 3.5, 0], [-3, -13, 2, 0], [-4.5, 0, 3.5, 0],
];
/** Mitten som ringarna krymper mot, och örats plats på huvudet. Huden lutar inåt nedåt, och örat följer med. */
const GROP = [8, -2] as const, PLATS = [73.2, -17, -3] as const, LUTNING = 0.11;
/** Ringarna utifrån och in: storlek, hur stor del av utståendet, och lyftet där rännan är som djupast och där den saknas. */
const RINGAR: readonly (readonly [storlek: number, andel: number, medRanna: number, utan: number])[] = [
  [0.84, 0, -7, -7], [1, 0.9, -2.6, -2.4], [0.97, 1, 0, 0], [0.86, 1, 0.4, 0.9], [0.74, 0.95, -3.2, 1.3], [0.56, 0.95, 0.6, 1], [0.4, 0.5, -0.6, 0.4], [0.2, 0.15, 0.4, 0.4],
];

export function orabur(): Bur {
  const bur = nyBur(3);
  const rader = RINGAR.map(([storlek, andel, med, utan]) => KANT.map(([bak, upp, ut, ranna]) => {
    const a = GROP[0] + (bak - GROP[0]) * storlek, b = GROP[1] + (upp - GROP[1]) * storlek;
    return punkt(bur, PLATS[0] + b * LUTNING + ut * andel + med * ranna + utan * (1 - ranna), PLATS[1] + b, PLATS[2] - a - b * 0.18);
  }));
  rutnat(bur, rader, { runt: true });
  yta(bur, rader.at(-1)!);
  vandUtat(bur, [PLATS[0] - 6, PLATS[1], PLATS[2] - 10]);
  return bur;
}
