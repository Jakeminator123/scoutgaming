import { sattMedlemslage } from '@scout/grund-bolag';
import { skyddad, svar } from '@scout/grund-konton';
import { formSist, medBolag } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { lasMedlemsandring } from '../../../../bolagskroppar.ts';

// grund/bolag avgör vem som får röras: bara läsare, aldrig en administratör och aldrig en själv.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'operator', indata: formSist(lasMedlemsandring) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolag('team.lage', async ({ bolag }) => {
      const { konto: kontoId, revision: expectedRevision, lage } = indata.las();
      await sattMedlemslage(tx, aktor, { operatorId: bolag.id, kontoId, expectedRevision, lage, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
