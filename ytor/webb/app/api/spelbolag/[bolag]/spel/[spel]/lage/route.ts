import { skyddad, svar } from '@scout/grund-konton';
import { formSist, medBolag } from '../../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../../miljo.ts';
import { bytLage } from '../../../../../../spelbolag/publicera.ts';
import { lasSpellage } from '../../../../../bolagskroppar.ts';

// Kroppen prövas före spelet, som i rutten bredvid.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'operator', indata: formSist(lasSpellage) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolag('spel.lage', async (p) => {
      await bytLage(p, { ...indata.las(), begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
