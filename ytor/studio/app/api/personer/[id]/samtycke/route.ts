import { skrivJournal } from '@scout/grund-bolag';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lamnaSamtycke, taPersonlas } from '@scout/innehall-personer/lagring';
import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { ruttapp } from '../../../../../miljo.ts';
import type { Samtyckessvar } from '../../../../../personrutter.ts';
import { lasSamtycke } from '../../indata.ts';

/** Så lämnades ja:et: personen läste texten på sidan. */
const SATT = 'last-pa-skarmen';

// Personens första ja, till att bygga och visa. Versionen, sättet och ändamålet är kodens egna. Beviset kommer med filen.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasSamtycke },
  async ({ tx, aktor, delar, indata, nu, begaran }) => {
    const { version: textversion } = SAMTYCKESTEXT;
    // Personen läste en annan text än den som gäller nu.
    if (indata.textversion !== textversion) throw new KontoFel('inaktuell');
    const personId = (delar.id ?? '').toLowerCase();
    // Ensamt från början, för lamnaSamtycke tar det så.
    await taPersonlas(tx, personId, 'ensamt');
    await lasOmAktor(tx, aktor);
    const { samtyckeId, ny } = await lamnaSamtycke(tx, {
      personId, samtycke: 'bygga-och-visa', textversion, satt: SATT, bevisFilId: null, kontoId: aktor.kontoId, nu,
    });
    if (ny) {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'person.consented', slag: 'person', id: personId, fore: null, efter: null,
        detalj: { samtyckeId }, requestId: begaran,
      });
    }
    return svar(200, { samtycke: { id: samtyckeId } } satisfies Samtyckessvar);
  },
);
