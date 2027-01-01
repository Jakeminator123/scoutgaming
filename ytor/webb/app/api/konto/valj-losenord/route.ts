import { valjLosenord } from '@scout/grund-bolag';
import { oppen } from '@scout/grund-konton';
import { app } from '../../../../miljo.ts';
import { lasLosenordsval, STORST } from '../indata.ts';

// Koden i kroppen säger vilket konto det gäller, så ingen behöver vara inne. En använd, utgången och påhittad länk ger samma svar.
export const POST = oppen(app(), { slag: 'skriv', indata: lasLosenordsval, storst: STORST }, async ({ indata, begaran }) =>
  valjLosenord(app(), { ...indata, begaran }));
