// Filmens delar och tider. Utan three, så att sidan kan rita tidslinjen innan 3D-rummet har hämtats.

export type Filmdelsnamn = 'foto' | 'skanning' | 'natet' | 'modell' | 'giv' | 'bordet';
export type Filmdel = { readonly id: Filmdelsnamn; readonly start: number };

/** Sekunder från filmens början. */
export const FILMDELAR: readonly Filmdel[] = [
  { id: 'foto', start: 0 },
  { id: 'skanning', start: 1.8 },
  { id: 'natet', start: 5.6 },
  { id: 'modell', start: 8.2 },
  { id: 'giv', start: 12.6 },
  { id: 'bordet', start: 16.4 },
];
export const FILMSLUT = 19;

/** Numret på delen som visas vid tiden. */
export function filmdelVid(tid: number): number {
  let nr = 0;
  for (const [i, del] of FILMDELAR.entries()) if (tid >= del.start) nr = i;
  return nr;
}
