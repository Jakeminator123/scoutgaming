import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { bestallKlipp, forbered } from '../../../bestall-klipp.ts';
import type { Bestallsvar } from '../../../bestallningsrutter.ts';
import { lagret } from '../../../lager.ts';
import { pool, ruttapp } from '../../../miljo.ts';
import { lasBestallfraga } from './indata.ts';

// Beställer ett klipp från kartan: Gör klar för en rörelse som finns, eller Räkna fram för ett kort som saknar en. Två tryck med
// samma nyckel ger samma beställning och samma jobb. Förarbetet sparar den framräknade rörelsens fil, och transaktionen sparar
// beställningen, rörelsen och jobbet tillsammans. Ingen rad i journalen: beställningen bär kontot.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasBestallfraga,
    // Beställningens egen nyckel gör omförsöket ofarligt, så här finns inget svar att leta efter.
    redan: null,
    forarbete: async ({ indata, nu }) => ({ varde: await forbered({ pool: pool(), lager: lagret()?.privat ?? null }, indata, nu), stada: null }),
  },
  async ({ tx, aktor, indata, nu, forarbetat: egen }) => {
    const svaret = await bestallKlipp(tx, { fraga: indata, egen, kontoId: aktor.kontoId, nu });
    await lasOmAktor(tx, aktor);
    return svar(200, svaret satisfies Bestallsvar);
  },
);
