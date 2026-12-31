import { skyddad } from '@scout/grund-konton';
import { app } from '../../../../miljo.ts';
import { bjudInPersonal } from '../../../chef/konton/personal/personalen.ts';
import { lasPersoninbjudan } from '../../bolagskroppar.ts';

// Kroppen har bara adressen. Rollen väljs i bjudInPersonal, och en roll i kroppen är ett nej.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.bjud_in', tak: 'inbjudan', indata: lasPersoninbjudan },
  async ({ tx, aktor, indata: { epost } }) => bjudInPersonal({ tx, aktor }, epost),
);
