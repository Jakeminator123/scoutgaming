import { type Anrop, skyddad, svar } from '@scout/grund-konton';
import { lasRaderingsspel, raderingsfoljd } from '@scout/innehall-personer/lagring';
import { ruttapp } from '../../../../../miljo.ts';
import type { Foljdsvar } from '../../../../../personrutter.ts';

// Det som rutan visar före en radering, i en och samma läsning. Svaret bär andra bolags spelnamn. Därför krävs person.radera,
// fast rutten bara läser.
const visaFoljden = async ({ tx, delar }: Pick<Anrop<unknown, undefined>, 'tx' | 'delar'>) => {
  const personId = delar.id ?? '';
  const foljd = await raderingsfoljd(tx, personId);
  return svar(200, { foljd, spel: await lasRaderingsspel(tx, personId) } satisfies Foljdsvar);
};

export const GET = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'person.radera' }, visaFoljden);
export const HEAD = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'person.radera' }, visaFoljden);
