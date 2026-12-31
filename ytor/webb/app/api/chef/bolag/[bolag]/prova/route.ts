import { BolagsFel } from '@scout/grund-bolag';
import { skyddad, svar } from '@scout/grund-konton';
import { provaBolagsborttagning } from '@scout/grund-publicering';
import { formSist, medBolagHosChefen } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import type { Provsvar } from '../../../../../chef/borttagning.ts';
import { lasBolagshinder } from '../../../../../chef/bolag/hinder.ts';
import { lasBolagsprov } from '../../../../bolagskroppar.ts';

// Skriver inget. Transaktionen är skrivande för att kvittot och hindret ska läsas under bolagets lås.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.tabort', indata: formSist(lasBolagsprov) },
  async ({ tx, aktor, delar, indata }) =>
    medBolagHosChefen('bolag.tabort', async ({ bolag }) => {
      indata.las();
      const { namn, tillaten, paverkar, kvitto } = await provaBolagsborttagning(tx, aktor, bolag.id);
      // Scouts eget bolag. ta-bort säger också nej, så ingen ska få ett kvitto till det.
      if (!tillaten) throw new BolagsFel('nekad');
      const { hinder, kvar } = await lasBolagshinder(tx, aktor, bolag);
      return svar(200, { namn, oppet: bolag.lage === 'active', spelen: paverkar, hinder, kvar, kvitto } satisfies Provsvar);
    })(tx, aktor, { delar }),
);
