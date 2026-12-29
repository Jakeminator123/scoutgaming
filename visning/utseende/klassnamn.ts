import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Utan listan tror tailwind-merge att text-sidrubrik är en färg och tar bort den när text-skrift kommer efter.
const slaIhop = extendTailwindMerge({ extend: { theme: { text: ['nyckeltal', 'sidrubrik', 'storrubrik'] } } });

/** Sätter ihop klasser. Krockar två vinner den sista. */
export function klassnamn(...klasser: ClassValue[]): string {
  return slaIhop(clsx(klasser));
}
