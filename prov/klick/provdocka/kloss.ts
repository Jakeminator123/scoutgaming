// Klossar till dockan och bordet: en låda mellan två punkter, med platta sidor.
import type { Yta } from './glb.ts';
import type { Punkt } from './typer.ts';
import { enhet, ganger, kryss, minus, plus } from './vektor.ts';

/** En ände av klossen: mitten, och halva måttet åt sidan och uppåt. */
export type Ande = { mitt: Punkt; sida: number; upp: number };

/** Lägger klossen i ytan. Ger för varje nytt hörn vilken ände det hör till: 0 eller 1. */
export function laggKloss(yta: Yta, fran: Ande, till: Ande): number[] {
  const langs = enhet(minus(till.mitt, fran.mitt));
  const sidled = enhet(kryss(Math.abs(langs[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], langs));
  const uppat = kryss(langs, sidled);
  const horn = [fran, till].flatMap((a) =>
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, u]) => plus(a.mitt, plus(ganger(sidled, s! * a.sida), ganger(uppat, u! * a.upp)))),
  );
  const andar: number[] = [];
  // Varje sida moturs sedd utifrån.
  for (const sida of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
    const [a, b, c, d] = sida.map((i) => horn[i]!) as [Punkt, Punkt, Punkt, Punkt];
    const normal = enhet(kryss(minus(c, a), minus(d, b)));
    const n = yta.platser.length;
    yta.platser.push(a, b, c, d);
    yta.normaler.push(normal, normal, normal, normal);
    yta.trianglar.push(n, n + 1, n + 2, n, n + 2, n + 3);
    andar.push(...sida.map((i) => (i < 4 ? 0 : 1)));
  }
  return andar;
}
