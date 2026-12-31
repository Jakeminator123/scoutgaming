import { skrivJournal } from '@scout/grund-bolag';
import { skyddad, svar, taBortScout } from '@scout/grund-konton';
import { app } from '../../../../../miljo.ts';
import { lasPersonborttag } from '../../../bolagskroppar.ts';

// taBortScout nekar det egna kontot, den sista administratören och ett konto som inte är Scouts.
export const POST = skyddad(
  app(),
  { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.tabort', indata: lasPersonborttag },
  async ({ tx, aktor, indata: { konto } }) => {
    await taBortScout(tx, aktor, { kontoId: konto }, skrivJournal);
    return svar(200, { ok: true });
  },
);
