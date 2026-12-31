import { skyddad } from '@scout/grund-konton';
import { bjudInEnGang } from '../../../../../delar/inbjudan.ts';
import { formSist, medBolag } from '../../../../../delar/med-bolag.ts';
import { app } from '../../../../../miljo.ts';
import { lasInbjudan } from '../../../bolagskroppar.ts';

// Rollen kommer aldrig ur kroppen: den som ett bolag bjuder in blir läsare. Bara Scout utser administratörer.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'operator', tak: 'inbjudan', indata: formSist(lasInbjudan) },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolag('team.bjud_in', ({ bolag }) => bjudInEnGang({ tx, aktor, bolag, begaran }, { ...indata.las(), roll: 'member' }))(tx, aktor, { delar }),
);
