import { andraBolag } from '@scout/grund-bolag';
import { skyddad, svar } from '@scout/grund-konton';
import { formSist, medBolagHosChefen } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { lasBolagsnamn } from '../../../../bolagskroppar.ts';

// Byter bolagets namn. Adressen är kvar, så lobbyn och alla länkar är desamma. Går också i ett avstängt bolag.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.andra', indata: formSist(lasBolagsnamn) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('bolag.andra', async ({ bolag }) => {
      const { namn, revision } = indata.las();
      await andraBolag(tx, aktor, { operatorId: bolag.id, namn, expectedRevision: revision, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
