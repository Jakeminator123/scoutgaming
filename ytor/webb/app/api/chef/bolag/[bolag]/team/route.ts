import { skyddad } from '@scout/grund-konton';
import { bjudInEnGang } from '../../../../../../delar/inbjudan.ts';
import { formSist, medBolagHosChefen } from '../../../../../../delar/med-bolag.ts';
import { app } from '../../../../../../miljo.ts';
import { lasChefsinbjudan } from '../../../../bolagskroppar.ts';

// Chefen väljer rollen, också administratör. Därför är det den rätten som krävs, och inte bara team.bjud_in.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'team.administrator', tak: 'inbjudan', indata: formSist(lasChefsinbjudan) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('team.administrator', ({ bolag }) => bjudInEnGang({ tx, aktor, bolag, begaran }, indata.las()))(tx, aktor, { delar }),
);
