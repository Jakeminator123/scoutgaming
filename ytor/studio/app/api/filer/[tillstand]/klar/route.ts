import { FilFel, lasFil, lasTillstand, provaUppladdning, slutforUppladdning } from '@scout/grund-filer';
import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { pool, ruttapp } from '../../../../../miljo.ts';
import { klarsvar, kravAktivPerson, kravGrind, kravLager, kravPersonfil } from '../../../filregler.ts';

const saknas = (fel: unknown): null => {
  if (fel instanceof FilFel && fel.kod === 'saknas') return null;
  throw fel;
};

// Slutanropet: filen är uppe. Servern läser den hel och räknar avtrycket, och först då finns den i registret.
// Kontot i frågan är alltid det egna, så någon annans tillstånd ger saknas.
export const POST = skyddad(
  ruttapp(),
  {
    slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva',
    indata: (ra: unknown) => (Object.keys(ra as object).length === 0 ? true : null),
    // Den som inte fick svaret frågar igen och får samma fil. Tillståndets id är filens id.
    redan: async ({ tx, aktor, delar, nu }) => {
      const { id } = await lasTillstand(tx, { tillstandId: delar.tillstand ?? '', skapadAv: aktor.kontoId, nu });
      const fil = await lasFil(tx, id).catch(saknas);
      if (fil === null) return null;
      kravGrind(fil.personId);
      await kravAktivPerson(tx, fil.personId);
      return svar(200, klarsvar(fil));
    },
    // Filen kan ta minuter att läsa. gor använder samma nu, så att ett tillstånd inte går ut under tiden.
    forarbete: async ({ aktor, delar, nu }) => {
      const { privat } = kravLager();
      const rad = await lasTillstand(pool(), { tillstandId: delar.tillstand ?? '', skapadAv: aktor.kontoId, nu });
      return { varde: { prov: await provaUppladdning(privat, rad), nu }, stada: null };
    },
  },
  async ({ tx, aktor, delar, forarbetat: { prov, nu } }) => {
    // Först här syns vems filen är. Ett nej rullar tillbaka registreringen. Filen städas sedan som en utan rad.
    const fil = await slutforUppladdning(tx, { tillstandId: delar.tillstand ?? '', skapadAv: aktor.kontoId, prov, nu });
    await kravPersonfil(tx, fil.personId, nu);
    await lasOmAktor(tx, aktor);
    return svar(200, klarsvar(fil));
  },
);
