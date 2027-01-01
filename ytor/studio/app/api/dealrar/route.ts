import { skrivJournal } from '@scout/grund-bolag';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { skapaDealer } from '@scout/innehall-dockor/lagring';
import type { Dealersvar } from '../../../dealerrutter.ts';
import { ruttapp } from '../../../miljo.ts';
import { lasNyDealer } from './indata.ts';

// En ny filmdealer utan person och med tom karta. Samma fråga igen ger samma dealer och ingen ny rad i journalen. Namnet står
// bara i dealerns egen rad. Heter en person i listan så blir svaret personens_namn, och inget sparas.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasNyDealer },
  async ({ tx, aktor, indata: { id, namn, slag }, begaran }) => {
    // Dealern före kontots lås, som i de andra rutterna. Är id:t en dockas blir svaret inaktuell.
    const { utfall } = await skapaDealer(tx, { id, namn, slag, person: null, agare: 'scout' });
    await lasOmAktor(tx, aktor);
    if (utfall === 'ny') {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'dealer.created', slag: 'dealer', id, fore: null, efter: null, detalj: {}, requestId: begaran,
      });
    }
    return svar(200, { dealer: { id } } satisfies Dealersvar);
  },
);
