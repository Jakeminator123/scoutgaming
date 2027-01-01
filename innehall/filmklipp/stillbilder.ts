// Vilka rutor i en tagning som blir stillbilder: remsan över hela filmen, och rutorna runt varje snitt. Bara räkning.
import type { Snitt } from './tagning.ts';

/** Så många bilder har remsan, jämnt fördelade från den första rutan till den sista. */
export const I_REMSAN = 24;
/** Så många bilder får en tagning. Den längsta listan med led ger fler snitt än så, och då faller de sista bort. */
export const FLEST_BILDER = 500;

/** Rutornas nummer från 0, i ordning och utan dubbletter. En film med färre rutor än remsan ger alla. */
export function valjStillbilder(rutor: number, snitt: Snitt | null): readonly number[] {
  const antal = Math.min(I_REMSAN, rutor);
  const remsan = Array.from({ length: antal }, (_, i) => (antal === 1 ? 0 : Math.round((i * (rutor - 1)) / (antal - 1))));
  const runtSnitten = (snitt?.led ?? []).flatMap(({ forsta, sista }) => [forsta, sista]).flatMap((ruta) => [ruta - 1, ruta, ruta + 1]);
  // Remsan går först: taket ska aldrig ta en bild ur den.
  const valda = new Set<number>(remsan);
  for (const ruta of runtSnitten) {
    if (valda.size === FLEST_BILDER) break;
    if (ruta >= 0 && ruta < rutor) valda.add(ruta);
  }
  return [...valda].sort((a, b) => a - b);
}
