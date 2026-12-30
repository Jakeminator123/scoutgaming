import { type Scenval, scenfraga } from '../scen.ts';

export const STEG = [
  { id: '1-input', nr: 1, avdelning: 'skapa-dealer' },
  { id: '2-docka', nr: 2, avdelning: 'skapa-dealer' },
  { id: '3-rorelser', nr: 3, avdelning: 'studion' },
  { id: '4-gra-studio', nr: 4, avdelning: 'studion' },
  { id: '5-lagg-ut', nr: 5, avdelning: 'studion' },
] as const;

export type Stegid = (typeof STEG)[number]['id'];

/** Adressen till ett steg. Med en scen följer den med, också när man går fram och tillbaka i menyn. */
export const stegadress = (id: Stegid, scen?: Scenval) => `/visning/studio/${id}${scen ? scenfraga(scen) : ''}`;

/** Stegen i sina två avdelningar, så som menyn och studions första sida visar dem. */
export const avdelningar = (['skapa-dealer', 'studion'] as const).map((id) => ({
  id,
  steg: STEG.filter((steg) => steg.avdelning === id),
}));
