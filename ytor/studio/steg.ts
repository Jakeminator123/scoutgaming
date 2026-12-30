// Ren kod: stegen i ordning, och enda stället som skriver /studio. Den når webbläsaren.

export type Stegid = '1-input' | '2-docka' | '3-rorelser' | '4-gra-studio' | '5-lagg-ut';
export type Avdelning = 'skapa-dealer' | 'studion';

export const STEG: readonly { id: Stegid; nr: number; avdelning: Avdelning }[] = [
  { id: '1-input', nr: 1, avdelning: 'skapa-dealer' },
  { id: '2-docka', nr: 2, avdelning: 'skapa-dealer' },
  { id: '3-rorelser', nr: 3, avdelning: 'studion' },
  { id: '4-gra-studio', nr: 4, avdelning: 'studion' },
  { id: '5-lagg-ut', nr: 5, avdelning: 'studion' },
];

/** Stegen i sina två avdelningar, så som menyn och studions första sida visar dem. */
export const avdelningar: readonly { id: Avdelning; steg: typeof STEG }[] = (['skapa-dealer', 'studion'] as const).map((id) => ({
  id,
  steg: STEG.filter(({ avdelning }) => avdelning === id),
}));

/** Där studion bor på den publika adressen. next.config.ts läser den. */
export const BAS = '/studio';

/**
 * Hela den publika vägen, till en vanlig länk, sidans adress i proxyn, listan till grund/konton och återvägen.
 * Nexts Link och redirect() lägger själva till /studio: där skrivs bara vägen.
 */
export const studioadress = (vag: '/' | `/${string}`): string => (vag === '/' ? BAS : BAS + vag);
