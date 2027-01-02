// Bilder per sekund som scenen ritar. Mät bara medan något rör sig: annars säger talet inget om dockan.
import type { Niva } from '@scout/visning-scen3d';

/** Så länge räknas bilderna innan ett tal lämnas, i ms. */
const MATTID = 1000;
/** Följer scenens glesning på nivån enkel, GLESAST i visning/scen3d/index.ts. De två talen ska vara lika. */
const GLESAST = 1000 / 30 - 1;

/** Den kortaste tiden mellan två ritade bilder på nivån, i ms. Noll är varje gång som webbläsaren säger till. */
export const glesningen = (niva: Niva): number => (niva === 'enkel' ? GLESAST : 0);

/** Det som mätningen använder av fönstret. */
export type Bildklocka = Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>;

/** Ett nytt tal ungefär varje sekund, avrundat. `glesast` kommer från `glesningen`. Svaret avslutar. `klocka` är till för provet. */
export function matTakten(vidTakt: (bilder: number) => void, glesast: number, klocka: Bildklocka = window): () => void {
  let fran: number | null = null;
  let forra = -Infinity;
  let bilder = 0;
  const visad = (nu: number): void => {
    nasta = klocka.requestAnimationFrame(visad);
    // Som scenens slinga: tiden räknas från den förra ritade bilden, inte från det förra anropet.
    if (nu - forra < glesast) return;
    forra = nu;
    if (fran === null) fran = nu;
    else bilder++;
    if (nu - fran < MATTID) return;
    vidTakt(Math.round((bilder * 1000) / (nu - fran)));
    [fran, bilder] = [nu, 0];
  };
  let nasta = klocka.requestAnimationFrame(visad);
  return () => klocka.cancelAnimationFrame(nasta);
}
