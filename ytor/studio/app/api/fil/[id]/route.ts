import { type Anrop, filsvar, skyddad } from '@scout/grund-konton';
import { ruttapp } from '../../../../miljo.ts';
import { kravLager, lasUtlamnad } from '../../filregler.ts';
import { filbegaran } from './filbegaran.ts';

/** Filen läses ur lagret först när transaktionen är stängd. */
const lamnaUt = (metod: 'GET' | 'HEAD') => async ({ tx, delar }: Pick<Anrop<unknown, undefined>, 'tx' | 'delar'>) => {
  const { privat } = kravLager();
  const fil = await lasUtlamnad(tx, delar.id ?? '');
  return async () => filsvar(await privat.lamnaUt(fil, await filbegaran(metod)));
};

export const GET = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, lamnaUt('GET'));
// Annars svarar Next på HEAD genom GET och läser aldrig kroppen, och då står filen kvar öppen.
export const HEAD = skyddad(ruttapp(), { slag: 'las', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' }, lamnaUt('HEAD'));
