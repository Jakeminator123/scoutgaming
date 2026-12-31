import { sattMedlemslage } from '@scout/grund-bolag';
import { skyddad, svar } from '@scout/grund-konton';
import { formSist, medBolagHosChefen } from '../../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../../miljo.ts';
import { lasMedlemsandring } from '../../../../../bolagskroppar.ts';

// Stäng av, släpp in, och dra tillbaka en öppen inbjudan. Revisionen är den som sidan visade.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'team.lage', indata: formSist(lasMedlemsandring) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('team.lage', async ({ bolag }) => {
      const { konto: kontoId, revision: expectedRevision, lage } = indata.las();
      await sattMedlemslage(tx, aktor, { operatorId: bolag.id, kontoId, expectedRevision, lage, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
