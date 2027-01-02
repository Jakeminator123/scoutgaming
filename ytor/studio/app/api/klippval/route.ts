import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasFilmuppgift } from '@scout/innehall-filmklipp/lagring';
import { aterstallKlippval, sparaDirektiv, sparaKlippval } from '@scout/innehall-rorelsescheman/lagring';
import type { Klippvalssvar, Passarinte } from '../../../klippvalsrutter.ts';
import { ruttapp } from '../../../miljo.ts';
import { lasKlippvalsbegaran } from './indata.ts';

// Ägarens val, flytt, återställning eller direktiv hos en dealer. Ingen rad i journalen: valen är utkast tills de läggs ut.
export const PUT = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasKlippvalsbegaran },
  async ({ tx, aktor, indata, begaran }) => {
    // Lagringen låser personen och dealern. Kontots lås kommer efter dem, som i de andra rutterna.
    const utfall = indata.slag === 'direktiv' ? await sparaDirektiv(tx, indata)
      : indata.slag === 'aterstall' ? await aterstallKlippval(tx, indata, lasFilmuppgift)
      : await sparaKlippval(tx, indata, lasFilmuppgift);
    await lasOmAktor(tx, aktor);
    // Ett svar från 400 och uppåt rullar tillbaka.
    if (utfall.utfall === 'passar_inte') return svar(422, { kod: utfall.utfall, besked: utfall.besked, begaran } satisfies Passarinte);
    return svar(200, utfall satisfies Klippvalssvar);
  },
);
