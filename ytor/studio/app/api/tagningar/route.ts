import { FilFel, lasFil } from '@scout/grund-filer';
import { koa } from '@scout/grund-jobb';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { lasTagningForFilm } from '@scout/innehall-filmklipp/lagring';
import { tagningsmal } from '@scout/innehall-filmklipp/tagningsjobb';
import { dealerbevis, lasFilensPersonlage } from '@scout/innehall-personer/lagring';
import { ruttapp } from '../../../miljo.ts';
import type { Tagningssvar } from '../../../tagningsrutter.ts';
import { kravGrind } from '../filregler.ts';
import { lasTagningsfraga } from './indata.ts';

// Köar läsningen av en film som redan är uppladdad. Dubbla tryck ger samma jobb, och är filmen redan läst kommer tagningen.
// En film av fel slag, med en annan person eller hos en annan dealer ger samma saknas som ett okänt id.
// Ingen rad i journalen: jobbet och tagningen bär kontot.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasTagningsfraga },
  async ({ tx, aktor, indata, nu }) => {
    const { dealer, fil } = indata;
    if (!(await lasFilmdealrar(tx)).some(({ id }) => id === dealer)) throw new FilFel('saknas');
    // Låser personen och dealern till transaktionens slut, så att varken personen eller hennes ja ändras under tiden.
    const bevis = await dealerbevis(tx, { dealerId: dealer, andamal: 'bygga', nu });
    // Grinden frågar bara om dealern är en verklig person, inte vem.
    kravGrind(bevis === null ? null : dealer);

    const { slag, store, personId } = await lasFil(tx, fil);
    // Också en omärkt film i någons underlag är den personens.
    const visarPerson = (await lasFilensPersonlage(tx, fil)) !== null;
    const tagning = await lasTagningForFilm(tx, fil);
    if (slag !== 'filmklipp' || store !== 'blob' || visarPerson !== (bevis !== null) || (tagning && tagning.dealerId !== dealer)) throw new FilFel('saknas');
    if (tagning) {
      await lasOmAktor(tx, aktor);
      return svar(200, { tagning: tagning.id } satisfies Tagningssvar);
    }

    const { jobb } = await koa(tx, {
      typ: 'las-tagning', payload: indata, bestallning: null, mal: tagningsmal(indata), person: bevis, efter: null, skapadAv: aktor.kontoId, nu,
    });
    // Beviset säger inte vem det gäller, men det gör jobbet. Ett nej här rullar tillbaka köandet.
    if (jobb.personId !== personId) throw new FilFel('saknas');
    await lasOmAktor(tx, aktor);
    return svar(200, { jobb: jobb.id } satisfies Tagningssvar);
  },
);
