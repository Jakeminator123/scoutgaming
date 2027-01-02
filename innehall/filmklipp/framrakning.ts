// Vilka kort i spelets lista som går att räkna fram ur ett klipp, och hur långt handen då flyttas. Ren kod: skärmen, rutten, jobbet
// och dörren som sparar frågar samma funktion, så att de aldrig säger olika.
import type { Bordsmatt, HandNr, Kortlage, Plats } from '@scout/innehall-bord/format';
import { tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Ankare } from '@scout/innehall-rorelser/format';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import type { Filmklipp } from './format.ts';

/** Ett kort på en spelares plats. Dealerns egna kort har ingen plats, så de är aldrig ett. */
export type Spelarkort = { readonly plats: Plats; readonly hand: HandNr; readonly kort: number };
/** Det i en rad i spelets lista som räkningen läser. */
export type Listrad = Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till'>;
/** Måtten, och var varje kort ligger. `lage` är null för en plats som bordet inte har. */
export type Kortbord = { readonly matt: Bordsmatt; readonly lage: (kort: Spelarkort) => Kortlage | null };
export type Framrakning = {
  readonly mal: Spelarkort;
  /** Kortets flytt på filten från källans kort, i kamerans punkter. */
  readonly langst: number;
  readonly utfall: 'mojligt' | 'for-langt';
  /** Ankarna som det framräknade klippet har. */
  readonly fran: Ankare;
  readonly till: Ankare;
};

/**
 * Längsta flytten, i kamerans punkter. Från kort 1 är det högst 67 punkter till kort 2 till 7 i samma hand, och minst 78 till den
 * andra av platsens två första händer. Ur kort 1 går alltså hela handen att räkna fram, men aldrig hand 2 ur hand 1 eller tvärtom.
 * Hand 3 och 4 ligger tätare intill, så på några platser når ett kort också dit: där avgör måtten. En längre flytt är inte prövad på
 * riktig film. Samma tal ska till `kortUrFilm`, som mäter fingret och kan säga nej när vägen går runt en insats.
 */
export const LANGSTA_FLYTT = 70;
/** Kortet följer källans vridning. Samma tal som i `flyttaKort` i innehall/rorelser, som annars säger nej. */
const MEST_VRIDET = 0.5;

/** Bordets egna mått och kortplatser. */
export const BORDET: Kortbord = {
  matt: MATT,
  lage: ({ plats, hand, kort }) => {
    try {
      return kortplats(`P${plats}H${hand}C${kort}`);
    } catch {
      return null;
    }
  },
};

/** Spelarens kort som raden gäller, eller null när den gäller något annat. */
export const spelarkort = ({ mal: { plats, hand, kort } }: Pick<Listrad, 'mal'>): Spelarkort | null =>
  (plats === undefined || hand === undefined || kort === undefined ? null : { plats: plats as Plats, hand: hand as HandNr, kort });
export const sammaKort = (a: Spelarkort, b: Spelarkort): boolean => a.plats === b.plats && a.hand === b.hand && a.kort === b.kort;
/** Plats, hand och kort i ordning. */
export const iKortordning = (a: Spelarkort, b: Spelarkort): number => a.plats - b.plats || a.hand - b.hand || a.kort - b.kort;

/** Ett kort ser likadant ut efter ett halvt varv. */
function skevt(a: Kortlage, b: Kortlage): number {
  const grader = Math.abs(a.vridning - b.vridning) % 180;
  return Math.min(grader, 180 - grader);
}

/**
 * Det framräknade klippets ankare i en ände, eller null när det inte går att veta. Är ställningen densamma för båda korten, som vid
 * skon, är det klippets eget. Följer den kortet, som handen vid ett lagt kort, är det målets, men bara när klippets eget är det
 * som listan har för källans kort.
 */
function ankaret(klippets: Ankare, malets: Ankare, kallans: readonly Ankare[]): Ankare | null {
  const har = (version: string): boolean => kallans.some((en) => en.version === version);
  if (malets.version === klippets.version || har(malets.version)) return klippets;
  return har(klippets.version) ? malets : null;
}

/**
 * Korten i listan som går att räkna fram ur klippet, den längsta flytten först. Ett mål som inte står här går aldrig: dealerns egna
 * kort, en annan handling eller väg, ett kort som ligger åt ett annat håll och klippets eget kort. `mojligt` säger att kortet
 * ligger nära nog, men jobbet kan ändå säga nej när det har räknat på filmen.
 */
export function framraknade(
  klipp: Pick<Filmklipp, 'handling' | 'plats' | 'hand' | 'kort' | 'riktning' | 'fran' | 'till' | 'bordsform'>,
  lista: readonly Listrad[],
  { matt, lage }: Kortbord = BORDET,
): readonly Framrakning[] {
  const { plats, hand, kort, fran, till } = klipp;
  if (plats === null || hand === null || kort === null || klipp.bordsform !== matt.form) return [];
  const kallan: Spelarkort = { plats, hand, kort };
  const fran0 = lage(kallan);
  const punkt0 = fran0 && tillBild(fran0.mitt, matt.kamera);
  if (!fran0 || !punkt0) return [];

  const vagen = lista.flatMap((rad) => {
    const mal = spelarkort(rad);
    const samma = rad.handling === klipp.handling && (rad.mal.riktning ?? null) === klipp.riktning && rad.fran.namn === fran.namn && rad.till.namn === till.namn;
    return mal && samma ? [{ mal, fran: rad.fran, till: rad.till }] : [];
  });
  const kallans = vagen.filter(({ mal }) => sammaKort(mal, kallan));
  const svar: Framrakning[] = [];
  for (const rad of vagen) {
    if (sammaKort(rad.mal, kallan) || svar.some(({ mal }) => sammaKort(mal, rad.mal))) continue;
    const ligger = lage(rad.mal);
    const punkt = ligger && tillBild(ligger.mitt, matt.kamera);
    if (!punkt || skevt(ligger, fran0) > MEST_VRIDET) continue;
    const [start, slut] = [ankaret(fran, rad.fran, kallans.map((en) => en.fran)), ankaret(till, rad.till, kallans.map((en) => en.till))];
    if (!start || !slut) continue;
    const langst = Math.hypot(punkt.x - punkt0.x, punkt.y - punkt0.y);
    svar.push({ mal: rad.mal, langst, utfall: langst <= LANGSTA_FLYTT ? 'mojligt' : 'for-langt', fran: start, till: slut });
  }
  return svar.sort((a, b) => b.langst - a.langst || iKortordning(a.mal, b.mal));
}
