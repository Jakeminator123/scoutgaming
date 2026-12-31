import { skyddad, svar } from '@scout/grund-konton';
import { taBortSpel } from '@scout/grund-publicering';
import { formSist, medBolagHosChefen } from '../../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../../miljo.ts';
import { lasSpelborttag } from '../../../../../bolagskroppar.ts';

// Går också i ett avstängt bolag. Raden, adressen och versionerna står kvar, så rapporten behåller sina pengar och namn.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'spel.tabort', indata: formSist(lasSpelborttag) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('spel.tabort', async ({ bolag }) => {
      const { spel, namn, kvitto } = indata.las();
      await taBortSpel(tx, aktor, { operatorId: bolag.id, gameId: spel, namn, kvitto, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
