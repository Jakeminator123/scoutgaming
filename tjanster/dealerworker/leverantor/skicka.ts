// Den enda vägen från en jobbkod till en leverantör. Personens ja och filerna prövas här varje gång, så ingen jobbkod kan
// glömma det.
import type { Tx } from '@scout/grund-databas';
import { FilFel, lasFil } from '@scout/grund-filer';
import { JobbFel, type Koder, type Kop, skickaKop } from '@scout/grund-jobb';
import { lasBygge } from '@scout/innehall-dockor/lagring';
import { PersonFel } from '@scout/innehall-personer/fel';
import { dealerbevis, lasFilensPersonlage } from '@scout/innehall-personer/lagring';
import { personfilerOppna } from '../miljo.ts';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import type { Leverantor } from './typer.ts';

/** Nyckeln är leverantörens namn på köpet. */
export type Leverantorer = Readonly<Record<string, Leverantor>>;

/**
 * Sant när filen är beviset för någons ja, också ett återkallat. Svaret ska komma ur innehall/personer, och den dörren finns inte än.
 * Bara proven har en.
 */
export type Bevisprov = (tx: Tx, filId: string) => Promise<boolean>;

/** Koden som jobbet slutar med när inget skickades. Andra fel går ut som de är. */
function somStopp(fel: unknown): unknown {
  const kod = fel instanceof JobbFel ? fel.kod : null;
  // Ja:et saknas, eller så fick dealern sin person efter köpet.
  if (fel instanceof PersonFel || kod === 'fel_person') return new Jobbstopp('samtycke');
  // Taket är borttaget eller sänkt sedan köpet godkändes.
  return kod === 'kop_avstangt' || kod === 'over_taket' ? new Jobbstopp('leverantor') : fel;
}

/**
 * De valda vyerna i bygget som payloaden pekar ut. Inga när det är stängt eller hör till en annan dealer än köpets. Läses i
 * transaktionen som sparar köpet: valet kan ha ändrats sedan jobbet läste det.
 */
async function valdaVyer(tx: Tx, { bygge: id }: Koder, dealerId: string): Promise<ReadonlySet<string>> {
  const bygge = typeof id === 'string' ? await lasBygge(tx, id) : null;
  if (bygge?.stangt !== null || bygge.dealerId !== dealerId) return new Set();
  return new Set(bygge.filer.filter(({ slag, vald }) => slag === 'vy' && vald).map(({ filId }) => filId));
}

/**
 * Bara privata filer som finns, och bara köpets person. En fil utan märke kan ändå vara någons, genom underlaget, samtycket eller
 * en dealer, och ingen har sagt ja till att skicka den.
 *
 * Av slaget personer går bara en vald vy i köpets eget bygge, för en människa har godkänt den. Allt annat av slaget nekas. Där ligger
 * beviset för personens ja, med namn och underskrift eller röst, och ja:et gäller aldrig det. Någon kan ha valt beviset som en vy,
 * så arBevis frågas också. Saknas den går ingen fil av slaget.
 */
async function kravFiler(
  tx: Tx, filer: readonly string[], payload: Koder, { dealerId, personId }: Kop, arBevis: Bevisprov | undefined,
): Promise<void> {
  const vyer = await valdaVyer(tx, payload, dealerId);
  for (const id of filer) {
    const fil = await lasFil(tx, id).catch((fel: unknown) => {
      throw fel instanceof FilFel ? new Jobbstopp('underlag') : fel;
    });
    if (fil.store !== 'blob') throw new Jobbstopp('underlag');
    const duger = fil.personId === null ? (await lasFilensPersonlage(tx, id)) === null : fil.personId === personId;
    if (!duger) throw new Jobbstopp('samtycke');
    if (fil.slag === 'personer' && (!vyer.has(id) || !arBevis || (await arBevis(tx, id)))) throw new Jobbstopp('samtycke');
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
  { arBevis, nu = () => new Date() }: { readonly arBevis?: Bevisprov; readonly nu?: () => Date } = {},
): Promise<string> {
  let vald: { readonly leverantor: Leverantor; readonly referens: string } | undefined;
  const svar = await skickaKop(db, hamtat, {
    prova: async (tx, kop) => {
      const { id, dealerId, personId, leverantor: namn } = kop;
      const leverantor = Object.hasOwn(leverantorer, namn) ? leverantorer[namn] : undefined;
      if (!leverantor || (personId !== null && !personfilerOppna())) throw new Jobbstopp('leverantor');
      const bevis = await dealerbevis(tx, { dealerId, andamal: 'leverantor', nu: nu() });
      await kravFiler(tx, leverantor.filer(hamtat.payload), hamtat.payload, kop, arBevis);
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
