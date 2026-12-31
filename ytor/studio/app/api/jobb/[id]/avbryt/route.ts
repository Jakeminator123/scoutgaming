import { begarAvbrott } from '@scout/grund-jobb';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import type { Avbrottssvar } from '../../../../../jobbrutter.ts';
import { ruttapp } from '../../../../../miljo.ts';

// Ber jobbet sluta. Kön avgör om det går: aldrig för en radering, och aldrig för ett köp som är skickat. Vem som bad står på jobbet.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva',
    indata: (ra: unknown) => (Object.keys(ra as object).length === 0 ? true : null),
  },
  async ({ tx, aktor, delar, nu }) => {
    const utfall = await begarAvbrott(tx, { jobbId: delar.id ?? '', kontoId: aktor.kontoId, nu });
    await lasOmAktor(tx, aktor);
    return svar(200, { utfall } satisfies Avbrottssvar);
  },
);
