// Flytten av ett klipp till ett annat kort, utan React. Var klippet passar räknar servern i underlag.ts, med regeln i
// innehall/rorelsescheman. Här står bara vad sidan gör med svaret: beskedet för en ruta, begäran som flytten ger, och dragets lägen.
// Draget och listan Flytta till … går genom samma två funktioner, så de ger samma begäran.
import type { Besked, Klippkort, Klippval, Visatforval } from '@scout/innehall-rorelsescheman/format';
import type { Klipprad } from '../../../klippvalsrutter.ts';
import { kortnyckel, type Ruta } from './karta.ts';

/**
 * Var ett klipp får ligga. `klipp` är klippets nyckel, och `fran` och `till` namnen på dess egna ankare. `ligger` är rutan det ligger
 * på nu, `passar` rutorna som lyser, och `hinder` beskeden för de rutor som har andra besked än `annars`.
 */
export type Klippflytt = {
  readonly klipp: string; readonly fran: string; readonly till: string; readonly ligger: string | null;
  readonly passar: readonly string[]; readonly hinder: Readonly<Record<string, readonly Besked[]>>; readonly annars: readonly Besked[];
};

/** Varför klippet inte passar på rutan. En tom lista betyder att det passar. Rutan det ligger på har inga besked: där händer inget. */
export const beskeden = ({ ligger, passar, hinder, annars }: Klippflytt, ruta: string): readonly Besked[] =>
  (ruta === ligger || passar.includes(ruta) ? [] : hinder[ruta] ?? annars);

/** Det som skickas när klippet läggs på rutan. */
export type Flyttbegaran = { readonly kort: Klippkort; readonly val: Klippval; readonly visatForval: Visatforval | null };

/**
 * Kortet är rutans handling och mål med klippets egna ankare. Har kortet redan ett förval blir klippet variant, annars förval.
 * Förvalet som skärmen visar följer med, så att ett nyare förval aldrig skrivs över av en gammal skärm.
 */
export function flyttbegaran({ handling, mal, vagar }: Pick<Ruta, 'handling' | 'mal' | 'vagar'>, rad: Pick<Klipprad, 'klipp'>, { fran, till }: Pick<Klippflytt, 'fran' | 'till'>): Flyttbegaran {
  const kort: Klippkort = { handling, mal, fran, till };
  const kortets = vagar.find(({ id }) => id === kortnyckel(kort))?.klipp ?? [];
  const forval = kortets.flatMap((ett) => (ett.rad && ett.val === 'forval' && JSON.stringify(ett.rad.klipp) !== JSON.stringify(rad.klipp) ? [ett.rad] : []))[0];
  return { kort, val: forval ? 'variant' : 'forval', visatForval: forval ? { klipp: forval.klipp, revision: forval.revision } : null };
}

/** Klippet som är lyft. `over` är rutan under pekaren, och null utanför kartan. */
export type Lyft = { readonly klipp: string; readonly over: string | null };
/** Det som ett släpp ger: en flytt, eller skälen till att klippet ligger kvar. */
export type Slappt =
  | { readonly slag: 'flytta'; readonly klipp: string; readonly ruta: string }
  | { readonly slag: 'nekad'; readonly klipp: string; readonly ruta: string; readonly besked: readonly Besked[] };
export type Drag = ReturnType<typeof skapaDrag>;

/**
 * Ett drag i taget. Det som servern räknade för klippet följer med i lyftet, och gäller tills klippet släpps. `slapp` svarar en enda
 * gång per lyft: ett andra släpp, ett släpp efter Escape och ett släpp utanför kartan ger null, och då skickas inget.
 */
export function skapaDrag(vidLage: (lyft: Lyft | null) => void) {
  let lyft: Lyft | null = null;
  let lyftets: Klippflytt | null = null;
  const byt = (nytt: Lyft | null): void => {
    lyft = nytt;
    vidLage(nytt);
  };
  return {
    lage: (): Lyft | null => lyft,
    /** Falskt när ett annat klipp redan är lyft, och när klippet inte går att flytta: då är `flytt` null. */
    lyft(flytt: Klippflytt | null): boolean {
      if (lyft !== null || !flytt) return false;
      lyftets = flytt;
      byt({ klipp: flytt.klipp, over: null });
      return true;
    },
    over(ruta: string | null): void {
      if (lyft !== null && lyft.over !== ruta) byt({ ...lyft, over: ruta });
    },
    slapp(ruta: string | null): Slappt | null {
      if (lyft === null) return null;
      const [{ klipp }, flytt] = [lyft, lyftets];
      byt(null);
      if (ruta === null || !flytt || ruta === flytt.ligger) return null;
      const besked = beskeden(flytt, ruta);
      return besked.length === 0 ? { slag: 'flytta', klipp, ruta } : { slag: 'nekad', klipp, ruta, besked };
    },
    /** Escape, eller ett drag som webbläsaren bröt. */
    avbryt(): void {
      if (lyft !== null) byt(null);
    },
  };
}
