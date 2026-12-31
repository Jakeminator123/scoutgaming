import { skrivJournal } from '@scout/grund-bolag';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { borjaRadera } from '@scout/innehall-personer/lagring';
import { ruttapp } from '../../../../../miljo.ts';
import type { Raderingssvar } from '../../../../../personrutter.ts';
import { lasRadering } from '../../indata.ts';

// Trycket på Radera för gott. Det går inte att ångra. Samma fråga igen ger samma jobb och ingen ny rad i journalen.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'person.radera', indata: lasRadering },
  async ({ tx, aktor, delar, indata: { namn, kvitto }, nu, begaran }) => {
    const personId = (delar.id ?? '').toLowerCase();
    // Tar själv personens och dealrarnas lås, före kontots.
    const { jobbId, ny } = await borjaRadera(tx, { personId, namn, kvitto, kontoId: aktor.kontoId, nu });
    await lasOmAktor(tx, aktor);
    if (ny) {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'person.erasure_started', slag: 'person', id: personId, fore: null, efter: null,
        detalj: { jobbId }, requestId: begaran,
      });
    }
    return svar(200, { jobb: { id: jobbId } } satisfies Raderingssvar);
  },
);
