// Kontraktet mellan rutterna för en egen docka och webbläsaren. Ren kod. Ett namn står aldrig i ett svar.
import type { Dockdel, Handprofil } from '@scout/innehall-dockor/format';

/**
 * Kroppen till POST /studio/api/dockor. Webbläsaren gör dealerns id, ett uuid i gemener. fil är den uppladdade dockan. person är
 * null bara när ingen verklig person syns. bilder är noll till tre bilder av personen och kräver en person. handprofil är null
 * tills någon har valt storlek. Samma fråga igen ger samma dealer och samma jobb.
 */
export type Dockfraga = { id: string; namn: string; fil: string; person: string | null; bilder: readonly string[]; handprofil: Handprofil | null };

/** Jobbet som prövar dockan. Dess sista framsteg bär svaret, ett Docksvar. */
export type Docksvaret = { dealer: { id: string }; jobb: { id: string } };

/** Kroppen till POST /studio/api/dealrar/[id]/person. Svaret är Dealersvar. Samma fråga igen ändrar inget. */
export type Knytfraga = { person: string };

/**
 * Svaret från POST /studio/api/dealrar/[id]/gor-klara, med kroppen {}. Jobbet gör alla rörelser för dockans senaste version. Två
 * tryck ger samma jobb.
 */
export type Gorklarsvar = { jobb: { id: string } };

/**
 * Kroppen till POST /studio/api/dockor/[id]/granska, där [id] är dealerns. version är den som sidan visar: är den inte den senaste
 * blir svaret ett nej. filer är filernas id:n i provet som visades, i spelordning: har en av dem bytts blir svaret också ett nej, och
 * bocken sparas inte. Samma fråga igen ändrar inget. En bock och ett beslut går inte att ta tillbaka.
 */
export type Granskafraga =
  | { version: number; gor: 'bocka'; del: Dockdel; filer: readonly string[] }
  | { version: number; gor: 'godkann' } | { version: number; gor: 'godkann-inte' };
/** Säger bara att det är sparat. Bockarna och läget läses om från servern. */
export type Granskasvar = { dealer: { id: string }; version: number };
