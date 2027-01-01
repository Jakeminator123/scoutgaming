// En ritad ruta blir en ruta i en film med mask: bilden på svart överst och masken under. Bara räkning.
import { maskkurvan } from './maskkurva.ts';

/**
 * `rgba` har färgen gånger täckningen och den översta raden först, som en ritad bild utan bakgrund. Svaret är `rgb24` och dubbelt
 * så högt. Masken går genom ytans kurva baklänges, och färgen blir aldrig ljusare än täckningen: då ser ytan samma kant.
 */
export function maskbild(rgba: Uint8Array, { bredd, hojd }: { readonly bredd: number; readonly hojd: number }): Uint8Array {
  const punkter = bredd * hojd;
  if (rgba.length !== punkter * 4) throw new Error(`Rutan har ${rgba.length} byte och inte ${punkter * 4}.`);
  const { mask, tak } = maskkurvan();
  const ut = new Uint8Array(punkter * 6);
  for (let i = 0; i < punkter; i++) {
    const tackning = rgba[i * 4 + 3]!;
    // Nästan hela bilden är tom, och ut är redan svart.
    if (tackning === 0) continue;
    const [fran, till, under] = [i * 4, i * 3, (punkter + i) * 3];
    const hogst = tak[tackning]!;
    for (let k = 0; k < 3; k++) {
      ut[till + k] = Math.min(rgba[fran + k]!, hogst);
      ut[under + k] = mask[tackning]!;
    }
  }
  return ut;
}
