import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { provhand } from '@scout/spel-blackjack/spelbord/provhand';
import { ruttapp } from '../../../miljo.ts';
import type { Provrundssvar } from '../../../provrundsrutter.ts';
import { provrundan } from './indata.ts';

// Ett steg i en provhand, räknat i minnet med spelets regler. Här avgörs utfallet, aldrig på sidan. Inga pengar, inget bord och
// inget som sparas: databasen läses bara för kontot. Svaret är det som en spelare hade sett, så det dolda kortet är inte med.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa', indata: provrundan },
  async ({ tx, aktor, indata: { hand, steg }, nu }) => {
    await lasOmAktor(tx, aktor);
    return svar(200, provhand({ id: hand, steg, startAt: nu.getTime() }) satisfies Provrundssvar);
  },
);
