import { JobbFel, lasJobb } from '@scout/grund-jobb';
import { type Anrop, skyddad, svar } from '@scout/grund-konton';
import { jobbuppgift } from '../../../../delar/jobblage.ts';
import type { Jobbsvar } from '../../../../jobbrutter.ts';
import { ruttapp } from '../../../../miljo.ts';

// jobbuppgift väljer fälten ett och ett: jobbets mål, person och konto lämnas aldrig ut.
const visaJobbet = async ({ tx, delar }: Pick<Anrop<unknown, undefined>, 'tx' | 'delar'>) => {
  const [jobb] = await lasJobb(tx, { id: delar.id ?? '' });
  if (!jobb) throw new JobbFel('saknas');
  return svar(200, { jobb: jobbuppgift(jobb) } satisfies Jobbsvar);
};

export const GET = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, visaJobbet);
export const HEAD = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, visaJobbet);
