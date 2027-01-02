// Kontraktet mellan webbläsaren och rutterna för klippval och granskning, och raden som går till webbläsaren. Bara typer.
import type { Dealerklipp } from '@scout/innehall-filmklipp/lagring';
import type {
  Besked, Direktivsvar, Granskning, Klippkort, Klippref, Klippval, Kortrad, Valfalt, Valsvar,
} from '@scout/innehall-rorelsescheman/format';

/**
 * Kroppen till PUT /studio/api/klippval. `revision` är den som stod på skärmen, och null när raden inte finns än.
 *
 * Valet är det färdiga, aldrig ett klick: samma begäran igen ändrar inget. Vad ett klick betyder räknar `nyttVal` i
 * innehall/rorelsescheman/kontroll på skärmen.
 */
export type Klippvalsbegaran = { readonly dealerId: string; readonly revision: number | null } & (
  /** Null tar bort valet. Ett utelämnat fält ändras inte. `hurOfta` och `slutord` kan bara fyllas i på en variant. */
  | ({
      readonly slag: 'val'; readonly klipp: Klippref; readonly val: Klippval | null;
      /** Sant: valet får inte ta platsen från ett annat förval som spelas. Då sparas inget, och svaret är `inaktuell`. Annars blir det gamla förvalet variant. */
      readonly baraLedigt?: boolean;
    } & Partial<Valfalt>)
  /** Klippet läggs på kortet med det valet. Fälten är som i ett val, så att en flytt går att ångra med en begäran per rad i svaret. */
  | ({ readonly slag: 'flytt'; readonly klipp: Klippref; readonly kort: Klippkort; readonly val: Klippval } & Partial<Valfalt>)
  /** Hela direktivet för ett kort. Null tömmer texten. */
  | ({ readonly slag: 'direktiv' } & Omit<Kortrad, 'revision'>)
);

/** 200. `andrade` och `andrad` bär raderna som de var och som de blev, till *Ångra*. */
export type Klippvalssvar = Exclude<Valsvar, { utfall: 'passar_inte' }> | Direktivsvar;

/** 422 när klippet inte passar på kortet. Då är inget sparat. Varje annat nej bär bara `kod` och `begaran`, begärans id. */
export type Passarinte = { readonly kod: 'passar_inte'; readonly besked: readonly Besked[]; readonly begaran: string };

/**
 * Filmen till ett filmklipp: måtten, och `film` och `spar` som vägar i det publika lagret. `tagning` är tagningen som klippet är kapat
 * ur, och null för ett klipp som har kommit på ett annat sätt.
 */
export type Klippfilm = Omit<Dealerklipp, 'dealer'> & { readonly tagning: string | null };

/** Ett klipp hos en dealer, så som servern har det. Aldrig avtryck eller underlag. Bara `film` bär en väg, och bara i steg 3. */
export type Klipprad = {
  readonly klipp: Klippref;
  /** Kortet som klippet ligger på nu, också när det är flyttat. */
  readonly kort: Klippkort;
  /** Skiljer kortets klipp åt, till exempel Klipp 2. Samma namn hur valen än ändras. */
  readonly namn: string;
  /** En dockas rörelse som är bortvald är underkänd här, men går att välja igen. Ett underkänt filmklipp går bara att godkänna. */
  readonly granskning: Granskning;
  /** Det som gäller nu. Ett klipp som aldrig spelas är bortvalt. */
  readonly val: Klippval;
  /** Null när klippet inte står i dealerns lista. */
  readonly listans: Klippval | null;
  /** Falskt är "inte valt än": ingen har valt bort klippet, det har bara inte fått något val. */
  readonly valt: boolean;
  /** Till nästa ändring. Null när raden inte finns än. */
  readonly revision: number | null;
  /** Namnet på dockans bakade fil. Null går inte att spela här än. */
  readonly fil: string | null;
  /** Bara kartan i steg 3 får den, också för ett ogranskat klipp. Saknas eller är null för dockan, i steg 4 och när filmen inte får visas. */
  readonly film?: Klippfilm | null;
};
export type Kartdealer = { readonly id: string; readonly namn: string; readonly slag: 'docka' | 'film' };
/** Raderna går till webbläsaren, ett kort i taget. */
export type Dealerkarta = { readonly dealer: Kartdealer; readonly rader: readonly Klipprad[] };
/** Ett korts klipp, till den delade komponenten i steg 3 och 4. */
export type Klippvalsprops = { readonly dealerId: string; readonly rader: readonly Klipprad[] };

/** Kroppen till POST /studio/api/klipp/[id]/granska, där id är filmklippets. `sag` är det skärmen visade. Den som svarar kommer ur sessionen. */
export type Granskningsbegaran = { readonly dealerId: string; readonly sag: Granskning; readonly svar: 'godkand' | 'underkand' };
/** 200. Varje nej bär bara `kod` och `begaran`. Är klippet redan som svaret begär är utfallet `oforandrat`. */
export type Granskningssvar = { readonly utfall: 'sparat' | 'oforandrat'; readonly granskning: Granskning };
