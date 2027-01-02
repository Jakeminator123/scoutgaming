// Kontraktet mellan webbläsaren och rutterna för klippval och granskning, och raden som går till webbläsaren. Bara typer.
import type { Dealerklipp } from '@scout/innehall-filmklipp/lagring';
import type {
  Aterstalld, Besked, Direktivsvar, Granskning, Klippkort, Klippref, Klippval, Kortrad, Overflytt, Overflyttsvar, Valfalt, Valsvar, Visatforval,
} from '@scout/innehall-rorelsescheman/format';
import type { Jobbsvar } from './jobbrutter.ts';

/**
 * Förvalet som skärmen visade på kortet där klippet hamnar. Null är inget förval. Gäller ett annat nu sparas inget, och svaret är
 * `inaktuell`. Utelämnat prövas det inte, och det gamla förvalet blir variant.
 */
type Medforval = { readonly visatForval?: Visatforval | null };

/**
 * Kroppen till PUT /studio/api/klippval. `revision` är den som stod på skärmen, och null när raden inte finns än.
 *
 * Valet är det färdiga, aldrig ett klick: samma begäran igen ändrar inget. Vad ett klick betyder räknar `nyttVal` i
 * innehall/rorelsescheman/kontroll på skärmen.
 */
export type Klippvalsbegaran = { readonly dealerId: string } & (
  /** Null tar bort valet. Ett utelämnat fält ändras inte. `hurOfta` och `slutord` kan bara fyllas i på en variant. */
  | ({ readonly slag: 'val'; readonly revision: number | null; readonly klipp: Klippref; readonly val: Klippval | null } & Medforval & Partial<Valfalt>)
  /** Klippet läggs på kortet med det valet. Fälten är som i ett val. */
  | ({
      readonly slag: 'flytt'; readonly revision: number | null; readonly klipp: Klippref; readonly kort: Klippkort; readonly val: Klippval;
    } & Medforval & Partial<Valfalt>)
  /**
   * *Ångra*: en eller två rader ur svaret på trycket, som de var före det, med revisionen de fick av det. Alla läggs tillbaka, eller ingen.
   *
   * Är `fore` null hade klippet ingen rad, till exempel första gången ett av listans klipp flyttas. Då skickas `kort` och `val` ur
   * `Klipprad` som den var före trycket, `styrs` falskt och de andra fälten null. Ett ogranskat klipp blir bortvalt, aldrig ogranskat igen.
   */
  | { readonly slag: 'aterstall'; readonly rader: readonly Aterstalld[] }
  /** Hela direktivet för ett kort. Null tömmer texten. */
  | ({ readonly slag: 'direktiv'; readonly revision: number | null } & Omit<Kortrad, 'revision'>)
);

/**
 * *Flytta över valen*, också till PUT /studio/api/klippval. `forslag` är varje förslag som `lasVilande` gav skärmen, med revisionerna.
 * Alla flyttas, eller inget. Har något ändrats sedan dess är svaret `inaktuell`, och då läser skärmen om. Den står för sig, för försöket
 * bakom valen på ett klipp skickar den aldrig.
 */
export type Overflyttsbegaran = { readonly slag: 'flytta-over'; readonly dealerId: string; readonly forslag: readonly Overflytt[] };

/**
 * 200. `andrade` och `andrad` bär raderna som de var och som de blev, till *Ångra*. Efter *Flytta över valen* är `nya` klippen som dealern
 * aldrig har haft ett val på. Skärmen säger det då, för efteråt minns ingen att de är nya.
 */
export type Klippvalssvar = Exclude<Valsvar, { utfall: 'passar_inte' }> | Direktivsvar | Overflyttsvar;

/** 422 när klippet inte passar på kortet. Då är inget sparat. Varje annat nej bär bara `kod` och `begaran`, begärans id. */
export type Passarinte = { readonly kod: 'passar_inte'; readonly besked: readonly Besked[]; readonly begaran: string };

/** Det ägaren har skrivit på ett kort, så som skärmen visar det. Revisionen är null när inget är sparat på kortet än. */
export type Kortdirektiv = Omit<Kortrad, 'revision'> & { readonly revision: number | null };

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
  /** Bara på en variant. Null i text och stämning betyder kortets. */
  readonly variant?: Valfalt;
  /** Bara kartan i steg 3 får den, också för ett ogranskat klipp. Saknas eller är null för dockan, i steg 4 och när filmen inte får visas. */
  readonly film?: Klippfilm | null;
  /**
   * Bara hos en egen docka, när rörelsen inte är färdig för henne. Då går klippet inte att spela, och ett eget går inte att välja.
   * `jobb` är det senaste som skulle göra den, och null när ingen har bett om den.
   */
  readonly ofardig?: { readonly jobb: Jobbsvar['jobb'] | null };
};
/**
 * Vad dealern är för den som vill beställa ett klipp. Standarddockan får inga nya rörelser. `harDocka` är falskt innan en egen docka
 * har lämnats in, och `fardiga` är hur många av hennes rörelser som är färdiga.
 */
export type Kartdocka = { readonly slag: 'standard' } | { readonly slag: 'egen'; readonly harDocka: boolean; readonly fardiga: number };
export type Kartdealer = { readonly id: string; readonly namn: string; readonly slag: 'docka' | 'film' };
/** Raderna går till webbläsaren, ett kort i taget. */
export type Dealerkarta = { readonly dealer: Kartdealer; readonly rader: readonly Klipprad[] };
/** Ett korts klipp, till den delade komponenten i steg 3 och 4. */
export type Klippvalsprops = { readonly dealerId: string; readonly rader: readonly Klipprad[] };

/** Kroppen till POST /studio/api/klipp/[id]/granska, där id är filmklippets. `sag` är det skärmen visade. Den som svarar kommer ur sessionen. */
export type Granskningsbegaran = { readonly dealerId: string; readonly sag: Granskning; readonly svar: 'godkand' | 'underkand' };
/** 200. Varje nej bär bara `kod` och `begaran`. Är klippet redan som svaret begär är utfallet `oforandrat`. */
export type Granskningssvar = { readonly utfall: 'sparat' | 'oforandrat'; readonly granskning: Granskning };
