// Den enda vägen från en jobbkod till en leverantör. Personens ja prövas här varje gång, så ingen jobbkod kan glömma det.
import { JobbFel, skickaKop } from '@scout/grund-jobb';
import { PersonFel } from '@scout/innehall-personer/fel';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import type { Leverantor } from './typer.ts';

/** Nyckeln är leverantörens namn på köpet. */
export type Leverantorer = Readonly<Record<string, Leverantor>>;

/** Koden som jobbet slutar med när inget skickades. Andra fel går ut som de är. */
function somStopp(fel: unknown): unknown {
  const kod = fel instanceof JobbFel ? fel.kod : null;
  // Ja:et saknas, eller så fick dealern sin person efter köpet.
  if (fel instanceof PersonFel || kod === 'fel_person') return new Jobbstopp('samtycke');
  // Taket är borttaget eller sänkt sedan köpet godkändes.
  return kod === 'kop_avstangt' || kod === 'over_taket' ? new Jobbstopp('leverantor') : fel;
}

/**
 * Gör jobbets godkända köp och ger leverantörens nummer på det. Högst ett anrop: säger leverantören nej, eller går det inte
 * att veta om köpet gick fram, är jobbet slut. Köpet säger vilken leverantör det gäller, inte jobbkoden.
 *
 * Ett stopp innan köpet är sparat som skickat skickar inget. Ett stopp efter det bryter inte anropet: köpet är kanske betalt, och
 * numret behövs för att hämta det. Numret sparas då, och jobbet slutar som efter ett vanligt stopp.
 */
export async function skickaTillLeverantor(
  { db, hamtat, avbryt }: Pick<Parameters<Jobbkod>[0], 'db' | 'hamtat' | 'avbryt'>,
  leverantorer: Leverantorer,
  nu: () => Date = () => new Date(),
): Promise<string> {
  let vald: Leverantor | undefined;
  const svar = await skickaKop(db, hamtat, {
    prova: async (tx, { dealerId, leverantor }) => {
      vald = Object.hasOwn(leverantorer, leverantor) ? leverantorer[leverantor] : undefined;
      if (!vald) throw new Jobbstopp('leverantor');
      return dealerbevis(tx, { dealerId, andamal: 'leverantor', nu: nu() });
    },
    // skickaKop anropar prova först, och bara när den gick bra.
    skicka: (signal) => vald!.skicka(hamtat.payload, signal),
    avbryt,
    nu,
  }).catch((fel: unknown) => {
    throw somStopp(fel);
  });
  if (svar.lage !== 'skickat') throw new Jobbstopp('leverantor');
  return svar.uppgift;
}
