// Dörren för den som spelar upp en plan: klippet för varje moment, och tidslinjen. Ren kod, och samma svar för docka och film.
//
// Bilden avgör aldrig något. Kort, turer och utfall syns efter klocka.ts, vad som än händer här. Kastar valjRorelser, eller
// används svaret inte alls, går rundan ändå klart. Valet görs alltid för hela planen från början: den som kommer sent får samma
// klipp som de andra och ställs på rätt ruta.
import type { KortId } from '@scout/innehall-bord/format';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Onskan } from '@scout/spel-blackjack/kontrakt/onskan';
import { KORT_MED_OVERLAPP_MS, RORELSETIDER } from '@scout/spel-blackjack/kontrakt/tider';
import {
  type Bordsbild, type Bordskort, KAST_MS, type Klipprad, type Slump, trappsteg, type Trappsteg, type Valt, valjKlipp,
} from '@scout/visning-klippvaljare';
import type { Moment } from './index.ts';
import { HANDBYTET, kedjan, type Momentrad, type Sak, sakerUr } from './moment.ts';
import { slumpUr } from './vilosignal.ts';

export { momentUr } from './moment.ts';
export { vilosignal, type Vilosignal, viloslump } from './vilosignal.ts';

/**
 * Ett led i det dealern gör. Med filen som `bakning` är det ett led för dockan. `tidigast` är ms från planens början, och `syns`
 * är när kortet i `lagger` ska ligga: då ändras bordets summa. Den är null när kortet inte har någon egen tid. Ett steg utan
 * klipp, kort och `tar` ändrar inget på bordet.
 */
export type Steg<R extends Klipprad> = {
  readonly moment: readonly Moment[]; readonly klipp: R | null; readonly satt: Trappsteg;
  readonly lagger: Bordskort | null; readonly tar: readonly KortId[]; readonly kast: boolean; readonly tidigast: number; readonly fart: number;
  readonly syns: number | null;
};
export type Rorelseval<R extends Klipprad> = {
  readonly presentation: Presentation; readonly lage: Bordslage;
  /** Den låsta scenversionens rader. */
  readonly rader: readonly R[];
  /** Korten på bordet. Behövs bara när ett insatsfönster öppnas, för läget bär dem inte då. */
  readonly ligger?: readonly Bordskort[];
  readonly slump?: Slump;
  /** Ett färdigt värde eller inget. Utan den slumpas varianten. */
  readonly onskan?: Onskan | null;
};

/** Listans filmer har 30 bilder i sekunden. */
const RUTA_MS = 1000 / 30;
/** Fortare än så spelas aldrig en rörelse. */
const HOGSTA_FART = 1.5;
/** Så mycket oftare kommer en variant med stämningen som önskas. */
const ONSKAD = 4;

/** Raderna är momenten som klippet täcker. Utan klipp och utan sak är ledet en väg som saknar film. */
type Klippt<R extends Klipprad> = { readonly rader: readonly Momentrad[]; readonly valt: Valt<R> };

/** Klippen i planens ordning, med det som görs utan att dealern rör sig som egna led emellan. */
function medKlipp<R extends Klipprad>(rader: readonly Momentrad[], valj: (moment: readonly Moment[]) => readonly Valt<R>[]): readonly Klippt<R>[] {
  // Väljaren kan lägga till ett drag när ett överlapp uteblev. Det har samma nummer som kortets moment men ingen egen rad.
  const raden = (ett: Valt<R>['moment'][number]): Momentrad => {
    const rad = rader[ett.nr];
    return rad?.moment.handling === ett.handling ? rad : { moment: ett as Moment, sak: null, still: false };
  };
  const leden = valj(rader.filter(({ still }) => !still).map(({ moment }) => moment)).map((valt): Klippt<R> => ({ rader: valt.moment.map(raden), valt }));
  const stilla = rader.filter(({ still }) => still).map((rad): Klippt<R> => ({ rader: [rad], valt: { moment: [rad.moment], klipp: null, variant: false } }));
  return [...leden, ...stilla].sort((a, b) => a.rader[0]!.moment.nr - b.rader[0]!.moment.nr);
}

const sakenI = <R extends Klipprad>({ rader }: Klippt<R>): Sak | null => rader.find(({ sak }) => sak)?.sak ?? null;
const arKort = (sak: Sak | null): boolean => sak?.handling === 'ge-kort';
/** Så länge tar ledet, i ms. Farten ändrar bara filmen, aldrig ett kast. */
const film = <R extends Klipprad>({ valt }: Klippt<R>): number => (valt.klipp?.rutor ?? 0) * RUTA_MS;
const kast = <R extends Klipprad>(led: Klippt<R>): number => (!led.valt.klipp && arKort(sakenI(led)) ? KAST_MS : 0);

/** Leden fram till och med `till` har samma fart. */
type Stracka = { readonly till: number; readonly fart: number };
/** Den lägsta farten som gör att varje led hinner klart till sin tid i `senast`, sträcka för sträcka. Aldrig under 1. */
function strackorna<R extends Klipprad>(leden: readonly Klippt<R>[], senast: (led: Klippt<R>) => number): readonly Stracka[] {
  const ut: Stracka[] = [];
  let [fran, nu] = [0, 0];
  while (fran < leden.length) {
    let [till, fart, filmad, kastad] = [leden.length - 1, 1, 0, 0];
    for (const [i, led] of leden.entries()) {
      if (i < fran) continue;
      filmad += film(led);
      kastad += kast(led);
      const kravs = filmad === 0 ? 0 : filmad / Math.max(senast(led) - nu - kastad, 0);
      if (kravs > fart) [till, fart] = [i, kravs];
    }
    ut.push({ till, fart });
    [fran, nu] = [till + 1, senast(leden[till]!)];
  }
  return ut;
}

/** Ett svep som har egen film. Utan den tar det vägen till skon, och då finns inget att korta. */
const arSvep = <R extends Klipprad>({ rader, valt }: Klippt<R>): boolean => rader[0]!.moment.handling === 'svep' && valt.klipp?.handling === 'svep';
/**
 * Det som utgår när tiden inte räcker: först det längsta som en runda går att spela utan, sedan det längsta kortet, sist
 * vändningen. Vägarna emellan försvinner med korten.
 */
function utgar<R extends Klipprad>(leden: readonly Klippt<R>[]): Klippt<R> | null {
  const langst = leden.filter((led) => led.valt.klipp && (sakenI(led) || arSvep(led))).sort((a, b) => film(b) - film(a));
  return langst.find((led) => !led.valt.klipp!.kravs) ?? langst.find((led) => arKort(sakenI(led))) ?? langst[0] ?? null;
}

/** Klippen för hela planen, när var och ett börjar och hur fort det spelas. `bord` är korten som låg före planen. */
export function valjRorelser<R extends Klipprad>(val: Rorelseval<R>): { readonly bord: Bordsbild; readonly steg: readonly Steg<R>[] } {
  const { presentation, lage, rader, ligger = [], onskan = null } = val;
  const { startAt, endAt, configVersion, ver, windowId, events } = presentation;
  const slump = val.slump ?? slumpUr(configVersion, lage.roundId ?? windowId, ver);
  const vikt = (rad: R): number => (onskan && rad.styrs && rad.stamning === onskan.stamning ? ONSKAD : 1);
  const { bord, saker } = sakerUr(presentation, lage, ligger);

  // När insatserna är öppna väntar ingen på dealern.
  const slutet = endAt > startAt ? endAt - startAt : Infinity;
  const senast = (led: Klippt<R>): number => {
    const syns = sakenI(led)?.syns;
    return syns === undefined ? slutet : syns - startAt;
  };
  /** Ett led som gör att farten blir för hög, eller null när allt ryms. */
  const trangst = (leden: readonly Klippt<R>[]): Klippt<R> | null => {
    let fran = 0;
    for (const { till, fart } of strackorna(leden, senast)) {
      const bort = fart > HOGSTA_FART ? utgar(leden.slice(fran, till + 1)) : null;
      if (bort) return bort;
      fran = till + 1;
    }
    return null;
  };

  // Utan klipp står dealern still, och vägarna räknas om. Då går hon aldrig till skon för ett kort som hon inte kan ge, och
  // utan svep går hon den vanliga vägen till skon. Varje varv tar bort minst en sak eller svepet, så det tar alltid slut.
  const still = new Set<Sak>();
  let svep = true;
  for (;;) {
    const leden = medKlipp<R>(kedjan(saker, presentation, still, svep), (moment) => valjKlipp(moment, rader, slump, vikt));
    const utan = leden.filter(({ rader: har, valt }) => !valt.klipp && !har[0]!.still && (har.some(({ sak }) => sak) || har[0]!.moment.handling === 'svep'));
    const lang = utan.length > 0 ? null : trangst(leden);
    if (utan.length === 0 && !lang) return { bord: { kort: bord }, steg: tidslinjen(leden) };
    for (const led of lang ? [lang] : utan) {
      const sak = sakenI(led);
      if (sak) still.add(sak);
      else svep = false;
    }
  }

  function tidslinjen(leden: readonly Klippt<R>[]): readonly Steg<R>[] {
    // Bordets egna tider följer inte med i läget, så planens längd delas i samma förhållande som i korttider.
    const { leadMs, cardMs } = RORELSETIDER;
    const skala = (endAt - startAt) / (leadMs + events.filter(({ type }) => type === 'deal').length * cardMs);
    const strackor = strackorna(leden, senast);
    const fart = leden.map(({ valt }, i) => (valt.klipp ? Math.min(HOGSTA_FART, strackor.find(({ till }) => i <= till)!.fart) : 1));
    const langd = leden.map((led, i) => film(led) / fart[i]! + kast(led));

    // Bakifrån: `sist` är när ledet måste börja för att det och allt efter det ska hinna klart, och `helst` när det bör börja.
    const plan: { readonly sist: number; readonly helst: number }[] = [];
    for (const [i, led] of [...leden.entries()].reverse()) {
      const efter = plan[0] ?? { sist: Infinity, helst: 0 };
      const sist = Math.min(senast(led), efter.sist) - langd[i]!;
      const fonster = (led.valt.klipp?.till.namn === HANDBYTET ? KORT_MED_OVERLAPP_MS : cardMs) * skala;
      const vagenDit = led.rader.every(({ moment }) => moment.handling === 'till-skon' || moment.handling === 'dra-kort');
      // Ett kort börjar i sitt eget fönster och vägen dit precis före kortet. Allt annat börjar direkt.
      const helst = arKort(sakenI(led)) ? senast(led) - fonster : vagenDit ? efter.helst - langd[i]! : 0;
      plan.unshift({ sist, helst: Math.min(helst, sist) });
    }

    let nu = 0;
    return leden.map((led, i): Steg<R> => {
      const { klipp } = led.valt;
      const sak = sakenI(led);
      const { sist, helst } = plan[i]!;
      const satt = trappsteg(led.valt, kast(led) ? senast(led) - Math.max(nu, helst) : 0);
      const direkt = satt === 'direkt';
      // Ett kort som läggs direkt, eller vänds utan film, ligger så nära sin tid som möjligt.
      const tidigast = Math.max(nu, direkt && sak?.syns !== undefined ? Math.min(senast(led), sist + kast(led)) : helst);
      nu = tidigast + (direkt ? 0 : langd[i]!);
      // En titt som inte syns ändrar inget på bordet.
      const kort = klipp || sak?.handling !== 'titta' ? sak : null;
      return {
        moment: led.rader.map(({ moment }) => moment), klipp, satt, lagger: kort?.lagger ?? null, tar: kort?.tar ?? [], kast: satt === 'kast',
        tidigast: Math.floor(tidigast), fart: fart[i]!, syns: kort?.lagger && kort.syns !== undefined ? kort.syns - startAt : null,
      };
    });
  }
}
