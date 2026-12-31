import { SakertFel } from '@scout/grund-databas';
import { skyddad, svar } from '@scout/grund-konton';
import { taBortBolagMedSpel } from '@scout/grund-publicering';
import { formSist, medBolagHosChefen } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { lasBolagshinder } from '../../../../../chef/bolag/hinder.ts';
import { lasBolagsborttag } from '../../../../bolagskroppar.ts';

// Tar bolagets alla spel med sig. Hindret prövas igen här, under samma lås som borttagningen: grund/ stoppar det inte, och
// kvittot gäller bara bolaget och spelen, inte spelarna.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.tabort', indata: formSist(lasBolagsborttag) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('bolag.tabort', async ({ bolag }) => {
      const { namn, kvitto } = indata.las();
      const { hinder } = await lasBolagshinder(tx, aktor, bolag);
      if (hinder !== null) throw new SakertFel(hinder, 409);
      await taBortBolagMedSpel(tx, aktor, { operatorId: bolag.id, namn, kvitto, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
