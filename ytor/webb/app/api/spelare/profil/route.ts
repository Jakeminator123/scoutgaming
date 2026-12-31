import { skyddad, sparaProfil, svar } from '@scout/grund-konton';
import { lasProfil } from '@scout/grund-konton/regler';
import { app } from '../../../../miljo.ts';

// Kontot tas ur sessionen, aldrig ur kroppen. lasProfil tar exakt namnet och språket: ett id eller ett saldo med är ett nej.
export const PUT = skyddad(app(), { slag: 'skriv', yta: 'player', indata: lasProfil }, async ({ tx, aktor, indata }) => {
  await sparaProfil(tx, aktor, indata);
  return svar(200, indata);
});
