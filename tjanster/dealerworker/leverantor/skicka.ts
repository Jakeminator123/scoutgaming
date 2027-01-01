// Den enda vägen från en jobbkod till en leverantör. Personens ja och filerna prövas här varje gång, så ingen jobbkod kan
// glömma det.
import type { Tx } from '@scout/grund-databas';
import { FilFel, lasFil } from '@scout/grund-filer';
import { JobbFel, skickaKop } from '@scout/grund-jobb';
import { PersonFel } from '@scout/innehall-personer/fel';
import { dealerbevis, lasFilensPersonlage } from '@scout/innehall-personer/lagring';
import { personfilerOppna } from '../miljo.ts';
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
 * Bara privata filer som finns, och bara köpets person. En fil utan märke kan ändå vara någons, genom underlaget, samtycket eller
 * en dealer, och ingen har sagt ja till att skicka den.
 *
 * Inget av slaget personer skickas. Där ligger beviset för personens ja, med namn och underskrift eller röst, och ja:et gäller
 * aldrig det. Beviset går inte att skilja från personens bilder förrän innehall/personer svarar på det, se LAS-MIG.md.
 */
async function kravFiler(tx: Tx, filer: readonly string[], personId: string | null): Promise<void> {
  for (const id of filer) {
    const fil = await lasFil(tx, id).catch((fel: unknown) => {
      throw fel instanceof FilFel ? new Jobbstopp('underlag') : fel;
    });
    if (fil.store !== 'blob') throw new Jobbstopp('underlag');
    const duger = fil.personId === null ? (await lasFilensPersonlage(tx, id)) === null : fil.personId === personId;
    if (!duger || fil.slag === 'personer') throw new Jobbstopp('samtycke');
  }
}

/**
 * Gör jobbets godkända köp och ger leverantörens nummer på det. Högst ett anrop: säger leverantören nej, eller går det inte
 * att veta om köpet gick fram, är jobbet slut. Köpet säger vilken leverantör det gäller, inte jobbkoden.
 *
 * Har köpet en person ska grinden vara öppen och personen ha sagt ja. Varje fil prövas också. Allt i samma transaktion som
 * sparar köpet. Grinden läses ur processens miljö, och ingen som anropar kan ge ett eget svar.
 *
 * Ett stopp innan köpet är sparat som skickat skickar inget. Ett stopp efter det bryter inte anropet: köpet är kanske betalt, och
 * numret behövs för att hämta det. Numret sparas då, och jobbet slutar som efter ett vanligt stopp.
 */
export async function skickaTillLeverantor(
  { db, hamtat, avbryt }: Pick<Parameters<Jobbkod>[0], 'db' | 'hamtat' | 'avbryt'>,
  leverantorer: Leverantorer,
  nu: () => Date = () => new Date(),
): Promise<string> {
  let vald: { readonly leverantor: Leverantor; readonly referens: string } | undefined;
  const svar = await skickaKop(db, hamtat, {
    prova: async (tx, { id, dealerId, personId, leverantor: namn }) => {
      const leverantor = Object.hasOwn(leverantorer, namn) ? leverantorer[namn] : undefined;
      if (!leverantor || (personId !== null && !personfilerOppna())) throw new Jobbstopp('leverantor');
      const bevis = await dealerbevis(tx, { dealerId, andamal: 'leverantor', nu: nu() });
      await kravFiler(tx, leverantor.filer(hamtat.payload), personId);
      vald = { leverantor, referens: id };
      return bevis;
    },
    // skickaKop anropar prova först, och bara när den gick bra. Referensen är köpets id, så att ett tappat svar går att leta efter.
    skicka: (signal) => vald!.leverantor.skicka(hamtat.payload, signal, vald!.referens),
    avbryt,
    nu,
  }).catch((fel: unknown) => {
    throw somStopp(fel);
  });
  if (svar.lage !== 'skickat') throw new Jobbstopp('leverantor');
  return svar.uppgift;
}
