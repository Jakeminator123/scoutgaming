// Kontraktet mellan rutten för dealrar och webbläsaren. Ren kod. Dealerns namn står aldrig i ett svar.

/** Kroppen till POST /studio/api/dealrar. Webbläsaren gör id:t, ett uuid i gemener. Samma fråga igen ger samma dealer. */
export type Nydealerfraga = { id: string; namn: string; slag: 'film' };

export type Dealersvar = { dealer: { id: string } };
