import { skrivJournal } from '@scout/grund-bolag';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { raderaDealer } from '@scout/innehall-dockor/lagring';
import type { Dealerraderingssvar } from '../../../../../dealerrutter.ts';
import { ruttapp } from '../../../../../miljo.ts';
import { kravDealerId, lasTomKropp } from '../../indata.ts';

// Ja i rutan Radera dealern. Det går inte att ångra. Samma fråga igen ger samma ja och ingen ny rad i journalen. En dealer som hör till
// en person nekas här: den raderas med allt annat om personen.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'person.radera', indata: lasTomKropp },
  async ({ tx, aktor, delar, begaran }) => {
    const id = kravDealerId(delar);
    // Tar själv dealerns lås, före kontots.
    const gjort = await raderaDealer(tx, { dealerId: id });
    await lasOmAktor(tx, aktor);
    // Scenernas namn stannar här. Sidan läses om och visar dem för den som får se dem.
    if (gjort.utfall === 'anvands') return svar(409, { kod: gjort.utfall, begaran });
    if (gjort.utfall === 'redan') return svar(200, { raderad: true, filer: 0 } satisfies Dealerraderingssvar);
    await skrivJournal(tx, {
      operatorId: null, aktor, handling: 'dealer.removed', slag: 'dealer', id, fore: null, efter: null, detalj: { antal: gjort.filer }, requestId: begaran,
    });
    return svar(200, { raderad: true, filer: gjort.filer } satisfies Dealerraderingssvar);
  },
);
