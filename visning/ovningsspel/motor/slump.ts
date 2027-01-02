// Slumpen i övningsspelen: webbläsarens egen för besökaren, och en med frö för proven.
// De riktiga spelen läser aldrig den här filen. Där avgör servern, med kvitto på varje dragning.
import type { Slump } from './typer.ts';

/** Webbläsarens säkra slump. Varje tal har 53 slumpade bitar, som är allt som får plats i ett vanligt tal. */
export function webbslump(): Slump {
  const ord = new Uint32Array(2);
  return () => {
    globalThis.crypto.getRandomValues(ord);
    // 27 bitar ur det första ordet och 26 ur det andra.
    const hoga = ord[0]! >>> 5;
    const laga = ord[1]! >>> 6;
    return (hoga * 2 ** 26 + laga) / 2 ** 53;
  };
}

/** Samma frö ger alltid samma tal i samma ordning (mulberry32). Bara för prov och för en visning som ska bli likadan varje gång. */
export function froslump(fro: number): Slump {
  let lage = fro >>> 0;
  return () => {
    lage = (lage + 0x6d2b79f5) >>> 0;
    let tal = Math.imul(lage ^ (lage >>> 15), lage | 1);
    tal ^= tal + Math.imul(tal ^ (tal >>> 7), tal | 61);
    return ((tal ^ (tal >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Ett heltal från 0 upp till men aldrig `antal`. Alla är lika troliga. Kastar om slumpen ger något annat än den ska. */
export function heltal(slump: Slump, antal: number): number {
  const tal = slump();
  // Också för NaN och undefined, som en lista med tal ger när den tar slut. Annars hade det blivit ett tomt kort i skon.
  if (!(tal >= 0 && tal < 1)) throw new Error(`Slumpen ska ge ett tal från 0 upp till men aldrig 1, inte ${tal}.`);
  return Math.floor(tal * antal);
}
