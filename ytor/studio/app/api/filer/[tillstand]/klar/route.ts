import { skrivJournal } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { type Fil, FilFel, lasFil, lasTillstand, provaUppladdning, slutforUppladdning } from '@scout/grund-filer';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { personfilerOppna } from '../../../../../grind.ts';
import { pool, ruttapp } from '../../../../../miljo.ts';
import { klarsvar, kravFilensPerson, kravGrind, kravLager, kravPersonfil } from '../../../filregler.ts';
import { lasKlarfraga } from './indata.ts';

const saknas = (fel: unknown): null => {
  if (fel instanceof FilFel && fel.kod === 'saknas') return null;
  throw fel;
};

/** Filen är beviset. Hör den inte till någon, eller är den av ett annat slag, är svaret saknas. */
async function sparaBeviset(tx: Tx, fil: Fil, kontoId: string, nu: Date): Promise<{ personId: string; samtyckeId: string; ny: boolean }> {
  const { id: bevisFilId, personId, contentType } = fil;
  if (personId === null) throw new FilFel('saknas');
  kravGrind(personId);
  const sparat = await lamnaSamtycke(tx, {
    personId, samtycke: 'bygga-och-visa', textversion: SAMTYCKESTEXT.version, satt: contentType.startsWith('video/') ? 'inspelning' : 'papper',
    bevisFilId, kontoId, nu,
  });
  return { personId, ...sparat };
}

// Slutanropet: filen är uppe. Servern läser den hel och räknar avtrycket, och först då finns den i registret. Med ett bevis sparas
// också personens ja, i samma transaktion. Kontot i frågan är alltid det egna, så någon annans tillstånd ger saknas.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasKlarfraga,
    // Den som inte fick svaret frågar igen och får samma fil. Tillståndets id är filens id.
    redan: async ({ tx, aktor, delar, indata: { bevis }, nu }) => {
      // Ett bevis har alltid en person, så här räcker grinden för sig.
      if (bevis && !personfilerOppna()) throw new KontoFel('nekad');
      // Personen läste en annan text än den som gäller nu.
      if (bevis && bevis.textversion !== SAMTYCKESTEXT.version) throw new KontoFel('inaktuell');
      const { id } = await lasTillstand(tx, { tillstandId: delar.tillstand ?? '', skapadAv: aktor.kontoId, nu });
      const fil = await lasFil(tx, id).catch(saknas);
      if (fil === null) return null;
      kravGrind(fil.personId);
      await kravFilensPerson(tx, fil.id);
      // Att filen finns säger inte att ja:et gör det. Det avgörs under personens lås.
      return bevis ? null : svar(200, klarsvar(fil));
    },
    // Filen kan ta minuter att läsa. gor använder samma nu, så att ett tillstånd inte går ut under tiden.
    forarbete: async ({ aktor, delar, nu }) => {
      const { privat } = kravLager();
      const rad = await lasTillstand(pool(), { tillstandId: delar.tillstand ?? '', skapadAv: aktor.kontoId, nu });
      return { varde: { prov: await provaUppladdning(privat, rad), nu }, stada: null };
    },
  },
  async ({ tx, aktor, delar, indata: { bevis }, begaran, forarbetat: { prov, nu } }) => {
    // Först här syns vems filen är. Ett nej rullar tillbaka registreringen. Filen städas sedan som en utan rad.
    const fil = await slutforUppladdning(tx, { tillstandId: delar.tillstand ?? '', skapadAv: aktor.kontoId, prov, nu });
    const ja = bevis ? await sparaBeviset(tx, fil, aktor.kontoId, nu) : null;
    if (ja === null) await kravPersonfil(tx, fil.personId, nu);
    await lasOmAktor(tx, aktor);
    if (ja?.ny) {
      await skrivJournal(tx, {
        operatorId: null, aktor, handling: 'person.consented', slag: 'person', id: ja.personId, fore: null, efter: null,
        detalj: { samtyckeId: ja.samtyckeId }, requestId: begaran,
      });
    }
    return svar(200, klarsvar(fil));
  },
);
