// Ett rörelsespårs form.

import type {poseOfFrame} from './figure-model.ts';
export type Spar = {
  hip: number[];
  frames: Parameters<typeof poseOfFrame>[0][];
  rests?: number;
  leavesShoe?: number;
  synligt?: boolean[];
};
