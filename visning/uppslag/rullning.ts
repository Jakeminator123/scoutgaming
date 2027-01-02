// Var mellan två platser besökaren har rullat. Ren räkning: kameran står still medan man läser, och flyger när man rullar vidare.

/** En plats på sidan: var den börjar och hur hög den är, i CSS-punkter från sidans topp. */
export type Strack = { readonly topp: number; readonly hojd: number };
/** Från plats `fran` till plats `till`, och hur långt: 0 är framme vid den första och 1 vid den andra. */
export type Lage = { readonly fran: number; readonly till: number; readonly t: number };

/** Flygningen tar så stor del av skärmhöjden på var sida om gränsen mellan två platser. Resten av vägen står kameran still. */
const FLYGSTRACKA = 0.36;

export function lageVid(strack: readonly Strack[], rullat: number, skarm: number): Lage {
  const mitt = rullat + skarm / 2;
  let har = 0;
  for (const [i, { topp }] of strack.entries()) if (topp <= mitt) har = i;
  const flyg = FLYGSTRACKA * skarm;
  const gransen = (nr: number): number => 0.5 + (mitt - strack[nr]!.topp) / (2 * flyg);
  if (har > 0 && gransen(har) < 1) return { fran: har - 1, till: har, t: gransen(har) };
  if (har + 1 < strack.length && gransen(har + 1) > 0) return { fran: har, till: har + 1, t: gransen(har + 1) };
  return { fran: har, till: har, t: 0 };
}

/** Platsen som gäller: den som kameran är närmast. */
export const narmast = ({ fran, till, t }: Lage): number => (t < 0.5 ? fran : till);
