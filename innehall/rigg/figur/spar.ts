// Ett rörelsespårs form.
// Speglad ur games (rorelser/spar.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import type {poseOfFrame} from './figure-model.ts';
export type Spar = {
  hip: number[];
  frames: Parameters<typeof poseOfFrame>[0][];
  rests?: number;
  leavesShoe?: number;
  synligt?: boolean[];
};
