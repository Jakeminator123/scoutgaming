import { SakertFel } from '@scout/grund-databas';
import { koa } from '@scout/grund-jobb';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { type Kapjobb, kapmal } from '@scout/innehall-filmklipp/kapjobb';
import { lasSnitt, lasTagning } from '@scout/innehall-filmklipp/lagring';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import { ruttapp } from '../../../../../miljo.ts';
import { lasKapning } from '../../../../../tagningen.ts';
import type { Klippsvar } from '../../../../../tagningsrutter.ts';
import { kravGrind } from '../../../filregler.ts';
import { kravTagningsId, lasKlippfraga } from '../../indata.ts';

// Köar jobbet som gör tagningens delar till klipp. Dubbla tryck ger samma jobb, och är klippen redan gjorda görs inget nytt.
// Ingen rad i journalen: jobbet bär kontot.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasKlippfraga },
  async ({ tx, aktor, delar, indata: { dealer, sedd }, nu }) => {
    const tagningId = kravTagningsId(delar);
    if (!(await lasFilmdealrar(tx)).some(({ id }) => id === dealer)) throw new KontoFel('saknas');
    // Som i PUT /api/tagningar/[id]/snitt: låset på personen och dealern först, sedan grinden.
    const bevis = await dealerbevis(tx, { dealerId: dealer, andamal: 'bygga', nu });
    kravGrind(bevis === null ? null : dealer);
    // En okänd, en borttagen och en annan dealers ger samma saknas. Låset håller tagningen kvar till transaktionens slut.
    const tagning = await lasTagning(tx, { id: tagningId, dealerId: dealer });
    if (tagning === null || tagning.borttagen !== null) throw new KontoFel('saknas');

    const snitt = await lasSnitt(tx, { tagningId });
    const { hinder, klart } = await lasKapning(tx, tagning, snitt?.version ?? null);
    if (hinder !== null) throw new SakertFel('ogiltig_data', 422);
    // Klippen görs alltid ur strecken som den som tryckte såg.
    if (snitt?.version !== sedd) throw new KontoFel('inaktuell');
    if (klart) {
      await lasOmAktor(tx, aktor);
      return svar(200, { klart: true } satisfies Klippsvar);
    }

    const uppgift: Kapjobb = { dealer, tagning: tagningId, version: sedd };
    const { jobb } = await koa(tx, {
      typ: 'kapa-tagning', payload: uppgift, bestallning: null, mal: kapmal(uppgift), person: bevis, efter: null, skapadAv: aktor.kontoId, nu,
    });
    await lasOmAktor(tx, aktor);
    return svar(200, { jobb: jobb.id } satisfies Klippsvar);
  },
);
