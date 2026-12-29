import type { Bakgrund, Bordsfarg } from '../../delar/scenbild.tsx';
import { type Exempelbolag, type Exempelscen, exempel } from '../../texter/visning/exempel.ts';
import { studio } from '../../texter/visning/studio.ts';

/** Det som väljs i studions steg 4. Dealern är alltid dockan från steg 2. */
export type Scenval = { bakgrund: Bakgrund; bord: Bordsfarg };

const [forstaScen] = exempel.scener;
const [scout] = exempel.bolag;
export const DIN_DEALER = forstaScen.dealer;

const finnsI = <T extends string>(namn: Record<T, string>, varde: string | null): varde is T =>
  varde !== null && Object.hasOwn(namn, varde);

/** Scenen som valdes i steg 4. Är något i adressen okänt blir det den första scenen, aldrig en blandning. */
export function scenUrAdress(fraga: URLSearchParams): Scenval {
  const bakgrund = fraga.get('bakgrund');
  const bord = fraga.get('bord');
  if (finnsI(studio.bakgrunder, bakgrund) && finnsI(studio.bord, bord)) return { bakgrund, bord };
  return { bakgrund: forstaScen.bakgrund, bord: forstaScen.bord };
}

export const scenfraga = ({ bakgrund, bord }: Scenval) => `?${new URLSearchParams({ bakgrund, bord })}`;

/** Scenen heter efter rummet. Bordet nämns bara när rummets vanliga bord är bytt. */
export function scennamn({ bakgrund, bord }: Scenval): string {
  const scen = exempel.scener.find((en) => en.bakgrund === bakgrund);
  const namn = scen?.namn ?? studio.bakgrunder[bakgrund];
  return scen?.bord === bord ? namn : studio.medBord(namn, studio.bord[bord]);
}

/** Det bolaget väljer bland: scenen ur adressen först, sedan exemplen. Har den ett exempels namn tar den dess plats, så att två aldrig heter lika. */
export function scenerUrAdress(fraga: URLSearchParams): readonly [Exempelscen, ...Exempelscen[]] {
  const val = scenUrAdress(fraga);
  const namn = scennamn(val);
  const id = exempel.scener.find((en) => en.namn === namn)?.id ?? 'din-scen';
  return [{ id, namn, dealer: DIN_DEALER, ...val }, ...exempel.scener.filter((en) => en.id !== id)];
}

/** Bolaget som visas efter steg 5: det första utom Scout, om något annat är valt. */
export const visatBolag = (valda: readonly Exempelbolag[]): Exempelbolag => valda.find(({ id }) => id !== scout.id) ?? scout;

export const nyttSpelAdress = (scen: Scenval, bolag: Exempelbolag) => `/visning/nytt-spel${scenfraga(scen)}&bolag=${bolag.id}`;

export const bolagUrAdress = (fraga: URLSearchParams): Exempelbolag =>
  exempel.bolag.find(({ id }) => id === fraga.get('bolag')) ?? visatBolag(exempel.bolag);
