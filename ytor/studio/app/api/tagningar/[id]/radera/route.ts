import { skrivJournal } from '@scout/grund-bolag';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { taBortTagning } from '@scout/innehall-filmklipp/lagring';
import { ruttapp } from '../../../../../miljo.ts';
import type { Anvandssvar, Tagningsradering } from '../../../../../tagningsrutter.ts';
import { kravTagningsId, lasRadering } from '../../indata.ts';

// Ja i rutan Radera tagningen. Det går inte att ångra. Samma fråga igen ger samma svar och ingen ny rad i journalen.
// Varken grinden, personens ja eller att dealern är i bruk prövas: att ta bort är alltid tillåtet.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasRadering },
  async ({ tx, aktor, delar, indata: { dealer }, begaran }) => {
    const id = kravTagningsId(delar);
    // Tar själv personens och dealerns lås, före kontots.
    const gjort = await taBortTagning(tx, { id, dealerId: dealer, av: aktor.kontoId });
    await lasOmAktor(tx, aktor);
    if (gjort.utfall === 'anvands') return svar(409, { kod: gjort.utfall, klipp: gjort.klipp, begaran } satisfies Anvandssvar);
    if (gjort.utfall === 'borttagen') {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'take.removed', slag: 'take', id, fore: null, efter: null, detalj: { dealerId: dealer }, requestId: begaran,
      });
    }
    return svar(200, { borttagen: true } satisfies Tagningsradering);
  },
);
