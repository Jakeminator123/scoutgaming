import { sattBolagslage } from '@scout/grund-bolag';
import { skyddad, svar } from '@scout/grund-konton';
import { formSist, medBolagHosChefen } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { lasBolagslage } from '../../../../bolagskroppar.ts';

// Stänger och öppnar bolaget. Det går att ångra, så spelare med saldo är inget hinder. Scouts eget bolag ger nekad.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.lage', indata: formSist(lasBolagslage) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('bolag.lage', async ({ bolag }) => {
      const { revision, lage } = indata.las();
      await sattBolagslage(tx, aktor, { operatorId: bolag.id, lage, expectedRevision: revision, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }),
);
