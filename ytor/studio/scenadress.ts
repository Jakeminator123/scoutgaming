// Scenens plats i adressen till steg 4: scen=<id>.<revision>. Ren kod: den når webbläsaren.
//
// Revisionen är sparningen som valen i adressen bygger på. Utan den hade en omladdning av en gammal flik skrivit över det nya.
// Adressen bär aldrig scenens namn.
import { type Scenval, skrivValen } from './valen.ts';

export type Scenpekare = { readonly id: string; readonly revision: number };

/** Frågans namn i adressen. */
export const SCENFRAGA = 'scen';

const PEKARE = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([1-9]\d{0,15})$/;

/** Null när adressen inte pekar på någon scen, och när pekaren är trasig eller står två gånger. */
export function lasPekaren(fraga: URLSearchParams): Scenpekare | null {
  const [varde, ...fler] = fraga.getAll(SCENFRAGA);
  const delar = fler.length === 0 && varde !== undefined ? PEKARE.exec(varde) : null;
  const revision = Number(delar?.[2]);
  return delar && Number.isSafeInteger(revision) ? { id: delar[1]!, revision } : null;
}

/** Frågan i adressen, med ? först: valen, och scenen sist. Utan pekare är valen en ny scen. */
export const scenlank = (val: Scenval, pekare: Scenpekare | null): string =>
  skrivValen(val) + (pekare ? `&${SCENFRAGA}=${pekare.id}.${pekare.revision}` : '');
