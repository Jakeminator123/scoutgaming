// Kontraktet mellan rutterna för dealrar och webbläsaren. Ren kod. Dealerns namn står aldrig i ett svar.

/** Kroppen till POST /studio/api/dealrar. Webbläsaren gör id:t, ett uuid i gemener. Samma fråga igen ger samma dealer. */
export type Nydealerfraga = { id: string; namn: string; slag: 'film' };

export type Dealersvar = { dealer: { id: string } };

/** Kroppen till POST /studio/api/dealrar/[id]/lage, och svaret: läget som gäller nu. Samma fråga igen ändrar inget. */
export type Dealerlagesfraga = { urListan: boolean };

/**
 * Svaret från POST /studio/api/dealrar/[id]/radera, med kroppen {}. `filer` är antalet som begärdes bort nu. En som redan är raderad ger
 * samma ja med filer 0. Varje nej bär bara `kod` och `begaran`: `anvands` när en låst scen har dealern, `har_person` och `jobb_pagar`.
 */
export type Dealerraderingssvar = { raderad: true; filer: number };
