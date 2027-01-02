// Hur mycket halsen rätar upp sig när bålen fälls framåt.

import {MathUtils} from "three";

export function nackstod(lutning: number, grund: number) {
  const extra = Math.max(0, lutning - grund - MathUtils.degToRad(4));
  const tak = MathUtils.degToRad(8);
  return tak * Math.tanh(.28 * extra / tak) * MathUtils.smoothstep(extra, 0, MathUtils.degToRad(9));
}
