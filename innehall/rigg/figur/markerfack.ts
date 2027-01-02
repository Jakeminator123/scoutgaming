// Hur djupt handen får nå i brickans två markerfack.
// Speglad ur games (rorelser/rigg/markerfack.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MARKEN} from './bordet.ts';
import {fackMitt, MARKERBRICKA} from './bordet.ts';

export type Provfack = 6 | 7;
export const LEVELS_BOTTEN = -2 * MARKEN.radie - .001;

export function fackgolv(fack: Provfack, sida: number, x: number, z: number) {
  const {z: kant, vagg, djup} = MARKERBRICKA;
  if ((fack !== 6 && fack !== 7) || sida !== fack - 6 || z <= kant + vagg || z >= kant + djup - vagg) return 0;
  const radie = MARKEN.radie + .001, dx = x - fackMitt(fack);
  if (Math.abs(dx) >= radie) return 0;
  return LEVELS_BOTTEN + radie - Math.sqrt(radie ** 2 - dx ** 2);
}
