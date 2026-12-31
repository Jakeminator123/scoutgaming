import { skyddad, svar } from '@scout/grund-konton';
import { formSist, medBolag } from '../../../../../delar/med-bolag.ts';
import { app } from '../../../../../miljo.ts';
import { publiceraNytt } from '../../../../spelbolag/publicera.ts';
import { lasNyttSpel } from '../../../bolagskroppar.ts';

// Nyckeln i kroppen är formulärets, så att ett nytt försök efter ett oklart svar ger samma spel och aldrig två.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'operator', indata: formSist(lasNyttSpel) },
  async ({ tx, aktor, delar, indata }) =>
    medBolag('spel.skapa', async (p) => svar(200, await publiceraNytt(p, indata.las())))(tx, aktor, { delar }),
);
