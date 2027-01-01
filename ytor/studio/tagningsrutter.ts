// Kontraktet mellan rutten för tagningar och webbläsaren. Ren kod. Svaret bär bara ett id, aldrig ett namn.

/** Kroppen till POST /studio/api/tagningar: en film som redan är uppladdad. Exakt de här fälten. */
export type Tagningsfraga = {
  /** Id:t på en filmdealer i bruk. */
  dealer: string;
  /** Id:t som uppladdningen gav. */
  fil: string;
  /** Om det syns kort i filmen. */
  kort: boolean;
  /** Om filmen är gjord med AI. Räknas bara för en dealer utan en verklig person. */
  genererad: boolean;
  /** Det som dealern gör, i ordning: id ur `valbaraFilmer`. Tom när ägaren inte har valt något. */
  foljd: readonly string[];
};

/**
 * `jobb` när filmen är köad, och `tagning` när den redan är läst. Samma fråga igen ger samma svar. Står filmen i kö med andra svar
 * blir det 409 `pagar_redan`. En film eller dealer som inte finns, inte hör ihop eller är av fel slag ger alltid 404 `saknas`.
 */
export type Tagningssvar = { jobb: string } | { tagning: string };
