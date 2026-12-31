import { skyddad, svar } from '@scout/grund-konton';
import { aterkallaScen, PubliceringsFel, tilldelaScen } from '@scout/grund-publicering';
import { lasScenval } from '@scout/innehall-scener/lagring';
import { formSist, medBolagHosChefen } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { lasScenandring } from '../../../../bolagskroppar.ts';

// Samma läge en gång till ger 200 och ändrar inget. tilldelaScen prövar bara att scenen finns, så den godkända versionen och
// rättigheten prövas här. Ta bort prövar dem inte: en scen som har spärrats ska gå att ta bort.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'scen.tilldela', indata: formSist(lasScenandring) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('scen.tilldela', async ({ bolag }) => {
      const { scen: sceneId, far } = indata.las();
      if (far) {
        const [godkand] = await lasScenval(tx, [sceneId], () => null);
        if (!godkand || godkand.rattighet === 'blocked') throw new PubliceringsFel('scen_ej_godkand');
        await tilldelaScen(tx, aktor, { operatorIds: [bolag.id], sceneId, requestId: begaran });
      } else {
        await aterkallaScen(tx, aktor, { operatorId: bolag.id, sceneId, requestId: begaran });
      }
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
