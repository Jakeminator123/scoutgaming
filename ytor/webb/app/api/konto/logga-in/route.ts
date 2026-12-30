import { loggaIn, oppen } from '@scout/grund-konton';
import { app } from '../../../../miljo.ts';
import { lasInloggning, STORST, YTOR } from '../indata.ts';

// Fel namn, fel lösenord och ett stängt konto ger samma svar. Taken för försök räknas i grund/konton.
export const POST = oppen(app(), { slag: 'skriv', indata: lasInloggning, storst: STORST }, async ({ indata, begaran }) =>
  loggaIn(app(), { ...indata, ytor: YTOR, begaran }));
