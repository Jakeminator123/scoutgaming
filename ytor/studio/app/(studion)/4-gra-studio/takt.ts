// Bilder per sekund på sidan. Mät bara medan något rör sig: annars säger talet inget om dockan.

/** Så länge räknas bilderna innan ett tal lämnas, i ms. */
const MATTID = 1000;

/** Det som mätningen använder av fönstret. */
export type Bildklocka = Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>;

/** Ett nytt tal ungefär varje sekund, avrundat. Svaret avslutar. `klocka` är till för provet. */
export function matTakten(vidTakt: (bilder: number) => void, klocka: Bildklocka = window): () => void {
  let fran: number | null = null;
  let bilder = 0;
  const visad = (nu: number): void => {
    nasta = klocka.requestAnimationFrame(visad);
    if (fran === null) fran = nu;
    else bilder++;
    if (nu - fran < MATTID) return;
    vidTakt(Math.round((bilder * 1000) / (nu - fran)));
    [fran, bilder] = [nu, 0];
  };
  let nasta = klocka.requestAnimationFrame(visad);
  return () => klocka.cancelAnimationFrame(nasta);
}
