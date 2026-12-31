// Kontraktet mellan rutterna för personer och webbläsaren. Ren kod. Personens namn står aldrig i ett eget fält i ett svar.
import type { Raderingsfoljd, Raderingsspel } from '@scout/innehall-personer/format';

/** Kroppen till POST /studio/api/personer. Webbläsaren gör id:t, ett uuid i gemener. Samma fråga igen ger samma person. */
export type NyPersonfraga = { id: string; namn: string };

export type Personsvar = { person: { id: string } };

/**
 * Kroppen till POST /studio/api/personer/[id]/samtycke: versionen av texten som stod på skärmen. Den jämförs bara, och är den en
 * annan än serverns blir svaret inaktuell. Det som sparas är serverns egen version.
 */
export type Samtyckesfraga = { textversion: string };

export type Samtyckessvar = { samtycke: { id: string } };

/**
 * Svaret från GET /studio/api/personer/[id]/foljd: det som rutan visar före en radering. spel bär andra bolags spelnamn, och i dem
 * kan personens namn stå. Därför får bara den som har rätten person.radera svaret.
 */
export type Foljdsvar = { foljd: Raderingsfoljd; spel: Raderingsspel };

/**
 * Kroppen till POST /studio/api/personer/[id]/radera. namn är personens namn, som någon har skrivit för hand. kvitto är
 * foljd.kvitto, oläst. Har något ändrats sedan rutan lästes blir svaret andrad_plan, och inget är raderat.
 */
export type Raderingsfraga = { namn: string; kvitto: string };

/** Jobbet som raderar. Samma fråga igen ger samma jobb. Det går inte att avbryta. */
export type Raderingssvar = { jobb: { id: string } };
