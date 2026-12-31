import { skyddad, svar } from '@scout/grund-konton';
import { sattLage } from '@scout/grund-publicering';
import { formSist, medBolagHosChefen } from '../../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../../miljo.ts';
import { lasChefsspellage } from '../../../../../bolagskroppar.ts';

// Två tryck på samma knapp har samma revision, så det andra ger inaktuell. Bordet spelar klart en given hand av sig självt.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'spel.lage', indata: formSist(lasChefsspellage) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('spel.lage', async ({ bolag }) => {
      const { spel, revision, lage } = indata.las();
      await sattLage(tx, aktor, { operatorId: bolag.id, gameId: spel, lage, expectedRevision: revision, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
