import type { Dealer } from './catalog.mjs';
export type Portrait = Dealer & { image: string; clips: readonly string[] };
export const portraitBackdrop: string;
export function portraitFor(dealer: Dealer): Portrait | undefined;
