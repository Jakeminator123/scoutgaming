import { type Anrop, KontoFel, skyddad, svar } from '@scout/grund-konton';
import { lasScenposter } from '@scout/innehall-scener/lagring';
import { ruttapp } from '../../../../../miljo.ts';
import type { Scensvar } from '../../../../../scenrutter.ts';
import { kravScenId } from '../../indata.ts';

// Scenen som den är sparad, till steg 4. En undanlagd går att läsa. En okänd och en raderad får samma svar.
const visaSparad = async ({ tx, delar }: Pick<Anrop<unknown, undefined>, 'tx' | 'delar'>) => {
  const [post] = await lasScenposter(tx, [kravScenId(delar)]);
  if (!post) throw new KontoFel('saknas');
  const { id, namn, utkast, revision } = post;
  return svar(200, { scen: { id, namn, utkast, revision } } satisfies Scensvar);
};

export const GET = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, visaSparad);
export const HEAD = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, visaSparad);
