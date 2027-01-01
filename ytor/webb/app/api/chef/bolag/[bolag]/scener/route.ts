import { skyddad, svar } from '@scout/grund-konton';
import { aterkallaScen } from '@scout/grund-publicering';
import { formSist, medBolagHosChefen } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { lasScenborttag } from '../../../../bolagskroppar.ts';

// Bara Ta bort: en scen når ett bolag genom studions Lägg ut. En gång till ger 200 och ändrar inget. Scenen prövas inte, för en
// som har spärrats ska gå att ta bort.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'scen.tilldela', indata: formSist(lasScenborttag) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('scen.tilldela', async ({ bolag }) => {
      await aterkallaScen(tx, aktor, { operatorId: bolag.id, sceneId: indata.las().scen, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
