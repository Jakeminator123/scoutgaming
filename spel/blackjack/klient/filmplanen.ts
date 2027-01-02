// Planen för en dealer på film: klippen som rader för valet av rörelser, spåret till ett klipp, och leden från och med nu. Ren kod.
//
// Filmen visar bara handen. Korten läggs av klockan på de tider som bordet har, så ett klipp som saknas eller inte hinner ändrar
// aldrig ett kort.
import type { Kortspar, Scenklipp } from '@scout/innehall-filmklipp/format';
import { provaKortspar } from '@scout/innehall-filmklipp/kontroll';
import type { Scenrorelse } from '@scout/innehall-scener/format';
import { HANDLINGAR, type Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Bordsbild, Bordskort } from '@scout/visning-klippvaljare';
import type { Filmdealerled, Filmrorelse } from '@scout/visning-scen3d';
import { RUTOR_PER_SEKUND, VAGEN_DIT } from './scenplanen.ts';
import type { Steg } from './valj-rorelse.ts';

/** Så långt fram måste ett klipp börja för att hinna ställas fram, i ms. */
const FRAM_MS = 300;
/** Så sent får ett klipp utan kort börja, i ms. Annars syns något som redan har hänt. */
const SEN_MS = 500;
/** Så lite får ett klipp skära in i nästa utan att räknas som avhugget, i ms. Filmens kö låter den sista rutan synas så länge. */
const SKARV_MS = 100;
/** Mot avrundningen när en tid räknas från nu i stället för från planens början, i ms. */
const HARSMAN = 1e-3;

const arHandling = (handling: string): handling is Handling => Object.hasOwn(HANDLINGAR, handling);

/** En rad per klipp, som dockans rader. `fil` är filmens adress. Ett klipp med en handling som spelet inte känner till är inte med. */
export const filmrader = (klippen: readonly Scenklipp[]): readonly Scenrorelse[] =>
  klippen.flatMap(({ handling, plats, hand, franHand, kort, riktning, fran, till, rutor, bilderPerSekund, val, hurOfta, slutord, stamning, styrs, film }): Scenrorelse[] => {
    if (!arHandling(handling)) return [];
    // Ett mål som saknas är inte samma sak som null för valet.
    const mal = {
      ...(plats === null ? {} : { plats }), ...(hand === null ? {} : { hand }), ...(kort === null ? {} : { kort }), ...(riktning === null ? {} : { riktning }),
      ...(franHand && { franHand }),
    };
    // Valet räknar varje rörelse i bilder om 1/30 sekund.
    return [{
      handling, mal, fran, till, kravs: HANDLINGAR[handling].kravs, rutor: Math.round((rutor * RUTOR_PER_SEKUND) / bilderPerSekund),
      val, hurOfta, slutord, stamning, styrs, fil: film,
    }];
  });

/** Klippet så som filmdealern vill ha det. `sparfil` är det som stod i kortspårets fil. Null när spåret inte hör till klippet. */
export function filmrorelsen(klippet: Scenklipp, sparfil: unknown): Filmrorelse | null {
  if (klippet.spar !== null && provaKortspar(sparfil, klippet).length > 0) return null;
  const drag = klippet.spar === null ? [] : (sparfil as Kortspar).drag;
  const { film, bilderPerSekund, bild, utsnitt, genomskinlighet, rutor, slappruta } = klippet;
  return {
    klipp: { adress: film, bilderPerSekund, bild, utsnitt, genomskinlighet }, rutor, slappruta,
    // Dragen är ett kort var, och i en ruta syns bara ett av dem.
    spar: Array.from({ length: rutor }, (_, ruta) => drag.find((ett) => ett.rutor[ruta])?.rutor[ruta] ?? null),
  };
}

/** Ett steg med sin film. `borjar` är ms från planens början, och `film` blir null när klippet inte hinner. */
type Filmsteg = { readonly steg: Steg<Scenrorelse>; film: Filmrorelse | null; readonly langd: number; readonly landar: number; borjar: number };

/**
 * Leden från och med `nu`, i ms från planens början. `bord` är korten vars tid har gått, och ledens tider räknas från nu.
 *
 * Ett klipp börjar så att dess släppruta infaller när kortet ska synas, och vägen till skon precis före kortet. Hinner det inte, eller
 * har kortet före inte landat då, läggs kortet utan film på sin tid. Ett klipp utan kort får börja lite sent om det ryms helt.
 */
export function filmleden(
  { bord, steg }: { readonly bord: Bordsbild; readonly steg: readonly Steg<Scenrorelse>[] }, rorelsen: (fil: string) => Filmrorelse | null, nu: number,
): { readonly bord: Bordsbild; readonly led: readonly Filmdealerled[] } {
  const alla = steg.map((ett): Filmsteg => {
    const film = ett.klipp && rorelsen(ett.klipp.fil);
    const ms = film ? 1000 / film.klipp.bilderPerSekund : 0, sista = film ? film.rutor - 1 : 0;
    return { steg: ett, film, langd: sista * ms, landar: Math.min(film?.slappruta ?? sista, sista) * ms, borjar: ett.tidigast };
  });

  // Bakifrån: ett kort börjar exakt i tid, och vägen dit slutar där kortet börjar.
  let nasta = Infinity;
  for (const ett of alla.toReversed()) {
    if (!ett.film) continue;
    const { steg: { syns, tidigast, moment }, langd, landar } = ett, sist = nasta - langd;
    const vagenDit = moment.every(({ handling }) => VAGEN_DIT.has(handling)) && sist < Infinity;
    nasta = ett.borjar = syns !== null ? syns - landar : vagenDit ? sist : Math.min(tidigast, sist);
  }

  // Framifrån: `ledig` är när handen är klar med klippet före, och `landat` när dess kort ligger.
  let [ledig, landat] = [-Infinity, -Infinity];
  for (const [nr, ett] of alla.entries()) {
    if (!ett.film) continue;
    const { steg: { syns }, langd } = ett;
    if (syns !== null) {
      if (ett.borjar < Math.max(nu + FRAM_MS, landat) - HARSMAN) ett.film = null;
      else [ledig, landat] = [ett.borjar + langd, syns];
      continue;
    }
    const efter = alla.slice(nr + 1).find(({ film }) => film)?.borjar ?? Infinity;
    const itid = Math.max(ett.borjar, ledig), borjar = Math.max(itid, nu + FRAM_MS);
    const ryms = borjar + langd <= efter + SKARV_MS, sent = borjar - itid;
    if (sent > SEN_MS || (sent > 0 && !ryms) || borjar >= efter) ett.film = null;
    else [ett.borjar, ledig] = [borjar, borjar + langd];
  }

  let ligger: readonly Bordskort[] = bord.kort;
  const led: Filmdealerled[] = [];
  for (const { steg: { lagger, tar, syns, tidigast }, film, borjar, langd } of alla) {
    const utan = (): readonly Bordskort[] => [...ligger.filter(({ id }) => !tar.includes(id)), ...(lagger ? [lagger] : [])];
    // Bara ett givet eller vänt kort har en egen tid. En delad hand syns direkt, som på bordet.
    const nar = syns ?? (lagger ? -Infinity : film ? borjar + langd : tidigast);
    if (film) led.push({ film, lagger: syns === null ? null : lagger, tar: lagger && syns === null ? [] : tar, tidigast: borjar - nu });
    else if (nar > nu + HARSMAN && (lagger || tar.length > 0)) led.push({ film, lagger, tar, tidigast: nar - nu });
    if (nar <= nu + HARSMAN) ligger = utan();
  }
  return { bord: { kort: ligger }, led };
}
