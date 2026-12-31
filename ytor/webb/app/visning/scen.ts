import type { Bakgrund, Bordsfarg } from '../../delar/scenbild.tsx';
import { exempel } from '../../texter/visning/exempel.ts';
import { studio } from '../../texter/visning/studio.ts';

/** Det som väljs i studions steg 4. Dealern är alltid dockan från steg 2. */
export type Scenval = { bakgrund: Bakgrund; bord: Bordsfarg };

const [forstaScen] = exempel.scener;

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
