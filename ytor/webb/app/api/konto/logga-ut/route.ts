import { loggaUt, oppen } from '@scout/grund-konton';
import { app } from '../../../../miljo.ts';
import { lasUtloggning, STORST } from '../indata.ts';

// Bara den valda ytans kaka tas bort. Svaret är detsamma när sessionen redan är slut.
export const POST = oppen(app(), { slag: 'skriv', indata: lasUtloggning, storst: STORST }, async ({ indata, begaran }) =>
  loggaUt(app(), { ...indata, begaran }));
