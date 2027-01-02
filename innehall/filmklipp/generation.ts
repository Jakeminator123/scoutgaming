// Generationen för klippen som är kapade ur en tagning, räknad på ett enda ställe: jobbet och sidan får alltid samma. Bara för servern.
import { innehallshash } from '@scout/grund-databas';

/** Räknesättets nummer. Höj det när räkningen ändras, eller när containern får en annan FFmpeg: samma klipp får då andra byte. */
export const KAPSATT = 1;

/**
 * Bara klipp i samma generation spelas i följd. Två tagningar delar den aldrig, inte ens hos samma dealer: skarven mellan dem är inte
 * mätt. Högst 40 tecken, och aldrig ett id.
 */
export const kapgeneration = (tagningId: string): string =>
  `kapad-${KAPSATT}-${innehallshash({ tagning: tagningId.toLowerCase(), satt: KAPSATT }).slice(0, 24)}`;
