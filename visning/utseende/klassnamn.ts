import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// Utan listan tror tailwind-merge att text-sidrubrik är en färg och tar bort den när text-skrift kommer efter. Detsamma gäller
// skuggorna, och av två rörelser på samma yta ska bara den sista gälla.
const slaIhop = extendTailwindMerge({
  extend: {
    theme: {
      text: ['nyckeltal', 'sidrubrik', 'storrubrik'],
      shadow: ['djup', 'sken'],
      ease: ['ut', 'studs'],
      blur: ['glas'],
      animate: ['tona-in', 'fram', 'upp-in', 'poppa-in', 'sida-in', 'studs-in', 'skaka', 'puls', 'skimmer', 'svep'],
    },
  },
});

/** Sätter ihop klasser. Krockar två vinner den sista. */
export function klassnamn(...klasser: ClassValue[]): string {
  return slaIhop(clsx(klasser));
}
