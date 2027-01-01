import { begarNyttLosenord, oppen } from '@scout/grund-konton';
import { jamnTid } from '../../../../delar/jamn-tid.ts';
import { app } from '../../../../miljo.ts';
import { lasLankbegaran, STORST } from '../indata.ts';

// Samma svar för varje namn, och aldrig före en fast tid. Brevet går efter svaret. Taken räknas i grund/konton.
export const POST = oppen(app(), { slag: 'skriv', indata: lasLankbegaran, storst: STORST }, async ({ indata, begaran }) =>
  jamnTid(() => begarNyttLosenord(app(), { ...indata, begaran })));
