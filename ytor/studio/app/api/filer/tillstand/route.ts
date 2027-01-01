import { bestallTillstand } from '@scout/grund-filer';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { ruttapp } from '../../../../miljo.ts';
import { kravBevisperson, kravGrind, kravLager, kravPersonfil } from '../../filregler.ts';
import { lasTillstandsfraga } from './indata.ts';

// Tillståndet att ladda upp en fil. Raden är sparad innan adressen lämnas ut.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasTillstandsfraga },
  async ({ tx, aktor, indata: { slag, person: personId, sha256, bytes, typ: contentType }, nu }) => {
    // Grinden före lagret: nejet är detsamma vare sig ett lager finns eller inte.
    kravGrind(personId);
    const lager = kravLager();
    // Beviset är personens ja och kommer därför före det. Utan ett bevis i slutanropet gäller den vanliga regeln, och filen nekas.
    if (slag === 'bevis') await kravBevisperson(tx, personId);
    else await kravPersonfil(tx, personId, nu);
    await lasOmAktor(tx, aktor);
    const rad = await bestallTillstand(tx, { slag: slag === 'bevis' ? 'personer' : slag, personId, sha256, bytes, contentType, skapadAv: aktor.kontoId, nu });
    return async () => svar(200, await lager.tillstand(rad));
  },
);
