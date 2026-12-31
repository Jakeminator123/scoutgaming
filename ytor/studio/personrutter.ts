// Kontraktet mellan rutterna för personer och webbläsaren. Ren kod. Namnet står aldrig i ett svar.

/** Kroppen till POST /studio/api/personer. Webbläsaren gör id:t, ett uuid i gemener. Samma fråga igen ger samma person. */
export type NyPersonfraga = { id: string; namn: string };

export type Personsvar = { person: { id: string } };

/**
 * Kroppen till POST /studio/api/personer/[id]/samtycke: versionen av texten som stod på skärmen. Den jämförs bara, och är den en
 * annan än serverns blir svaret inaktuell. Det som sparas är serverns egen version.
 */
export type Samtyckesfraga = { textversion: string };

export type Samtyckessvar = { samtycke: { id: string } };
