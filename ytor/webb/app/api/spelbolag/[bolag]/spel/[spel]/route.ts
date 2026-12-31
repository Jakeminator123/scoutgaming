import { skyddad, svar } from '@scout/grund-konton';
import { formSist, medBolag } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { andraSpel } from '../../../../../spelbolag/publicera.ts';
import { lasSpelandring } from '../../../../bolagskroppar.ts';

// Kroppen prövas före spelet, så att ett trasigt svar aldrig säger om spelet finns.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'operator', indata: formSist(lasSpelandring) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolag('spel.publicera', async (p) => svar(200, await andraSpel(p, { ...indata.las(), begaran })))(tx, aktor, { delar }),
);
