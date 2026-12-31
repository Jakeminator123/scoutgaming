import { skrivJournal } from '@scout/grund-bolag';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { skapaPerson, taPersonlas } from '@scout/innehall-personer/lagring';
import { ruttapp } from '../../../miljo.ts';
import type { Personsvar } from '../../../personrutter.ts';
import { lasNyPerson } from './indata.ts';

// En ny person. Samma fråga igen ger samma person och ingen ny rad i journalen. Namnet står bara i personens egen rad.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasNyPerson },
  async ({ tx, aktor, indata: { id, namn }, nu, begaran }) => {
    // Personens lås före kontots, som i de andra rutterna.
    await taPersonlas(tx, id, 'delat');
    await lasOmAktor(tx, aktor);
    const { ny } = await skapaPerson(tx, { id, namn, kontoId: aktor.kontoId, nu });
    if (ny) {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'person.created', slag: 'person', id, fore: null, efter: null, detalj: {}, requestId: begaran,
      });
    }
    return svar(200, { person: { id } } satisfies Personsvar);
  },
);
