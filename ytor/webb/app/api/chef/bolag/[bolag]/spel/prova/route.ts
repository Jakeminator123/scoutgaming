import { skyddad, svar } from '@scout/grund-konton';
import { provaBorttagning } from '@scout/grund-publicering';
import { formSist, medBolagHosChefen } from '../../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../../miljo.ts';
import type { Provsvar } from '../../../../../../chef/borttagning.ts';
import { lasSpelprov } from '../../../../../bolagskroppar.ts';

// Skriver inget. Transaktionen är skrivande för att kvittot ska läsas under bolagets lås.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'spel.tabort', indata: formSist(lasSpelprov) },
  async ({ tx, aktor, delar, indata }) =>
    medBolagHosChefen('spel.tabort', async ({ bolag }) => {
      const { namn, paverkar, kvitto } = await provaBorttagning(tx, aktor, { operatorId: bolag.id, gameId: indata.las().spel });
      return svar(200, { namn, oppet: paverkar.includes('oppet'), spelen: [], hinder: null, kvar: null, kvitto } satisfies Provsvar);
    })(tx, aktor, { delar }),
);
