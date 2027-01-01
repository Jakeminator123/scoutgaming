// Kontraktet mellan rutten för klippval och webbläsaren. Bara typer.
import type {
  Besked, Direktivsvar, Klippkort, Klippref, Klippval, Kortrad, Valfalt, Valsvar,
} from '@scout/innehall-rorelsescheman/format';

/**
 * Kroppen till PUT /studio/api/klippval. `revision` är den som stod på skärmen, och null när raden inte finns än.
 *
 * Valet är det färdiga, aldrig ett klick: samma begäran igen ändrar inget. Vad ett klick betyder räknar `nyttVal` i
 * innehall/rorelsescheman/kontroll på skärmen.
 */
export type Klippvalsbegaran = { readonly dealerId: string; readonly revision: number | null } & (
  /** Null tar bort valet. Ett utelämnat fält ändras inte. `hurOfta` och `slutord` kan bara fyllas i på en variant. */
  | ({ readonly slag: 'val'; readonly klipp: Klippref; readonly val: Klippval | null } & Partial<Valfalt>)
  /** Klippet läggs på kortet med det valet. Fälten är som i ett val, så att en flytt går att ångra med en begäran per rad i svaret. */
  | ({ readonly slag: 'flytt'; readonly klipp: Klippref; readonly kort: Klippkort; readonly val: Klippval } & Partial<Valfalt>)
  /** Hela direktivet för ett kort. Null tömmer texten. */
  | ({ readonly slag: 'direktiv' } & Omit<Kortrad, 'revision'>)
);

/** 200. `andrade` och `andrad` bär raderna som de var och som de blev, till *Ångra*. */
export type Klippvalssvar = Exclude<Valsvar, { utfall: 'passar_inte' }> | Direktivsvar;

/** 422 när klippet inte passar på kortet. Då är inget sparat. Varje annat nej bär bara `kod` och `begaran`, begärans id. */
export type Passarinte = { readonly kod: 'passar_inte'; readonly besked: readonly Besked[]; readonly begaran: string };
