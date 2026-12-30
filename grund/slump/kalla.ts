// Porten i drift. Läses av spelservern och av prov, aldrig av ren kod.
// Generatorn ligger i generator.ts, som spelservern inte får läsa. Härifrån går det bara att nå läget secure.
import { randomBytes, randomUUID } from 'node:crypto';
import { createRng } from './generator.ts';
import type { RandomPort } from './kvitto.ts';

/** Porten i drift. Tar inga val: varje argument är ett fel. Nonce och id är inga utfall och kommer direkt ur node:crypto. */
export function secureRandom(options?: undefined): RandomPort {
  if (options !== undefined) throw new TypeError('The production random port takes no seed or options');
  return Object.freeze<RandomPort>({
    rng(settings = {}) {
      const { journal = null, recordSamples = false, ...other } = settings ?? {};
      if (Object.keys(other).length) throw new TypeError('The production generator takes only journal and recordSamples');
      return createRng({ mode: 'secure', journal, recordSamples });
    },
    nonce() {
      return randomBytes(32).toString('hex');
    },
    uuid() {
      return randomUUID();
    },
  });
}
