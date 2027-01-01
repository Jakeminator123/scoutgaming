import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { granskaFilmklipp } from '@scout/innehall-filmklipp/lagring';
import type { Granskningssvar } from '../../../../../klippvalsrutter.ts';
import { ruttapp } from '../../../../../miljo.ts';
import { kravKlippId, lasGranskning } from './indata.ts';

// Ägarens ja eller nej till ett filmklipp. Ingen rad i journalen: vem och när står på klippet. Det som är utlagt ändras inte.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasGranskning },
  async ({ tx, aktor, delar, indata }) => {
    // Lagringen låser personen och dealern. Kontots lås kommer efter dem, som i de andra rutterna.
    const utfall = await granskaFilmklipp(tx, { ...indata, klippId: kravKlippId(delar), av: aktor.kontoId });
    await lasOmAktor(tx, aktor);
    return svar(200, utfall satisfies Granskningssvar);
  },
);
