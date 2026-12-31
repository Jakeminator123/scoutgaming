// Kontraktet mellan rutterna för jobb och webbläsaren. Ren kod: den läser bara typerna i grund/jobb/typer.
import type { Felkod, Framsteg, Jobblage } from '@scout/grund-jobb/typer';

/**
 * Svaret från GET /studio/api/jobb/[id]. Jobbets mål, person och konto lämnas aldrig ut. typ är string: raden kan vara skriven av
 * en nyare version. Tiderna är ISO.
 */
export type Jobbsvar = {
  jobb: {
    id: string;
    typ: string;
    lage: Jobblage;
    framsteg: Framsteg | null;
    fel: Felkod | null;
    /** Någon har bett jobbet sluta. Läget är cancelled först när det har gjort det. */
    avbryts: boolean;
    skapad: string;
    slut: string | null;
  };
};

/**
 * Svaret från POST /studio/api/jobb/[id]/avbryt, med kroppen {}. begart: jobbet slutar så snart det kan. gar_inte: en radering, eller
 * ett köp som redan är skickat.
 */
export type Avbrottssvar = { utfall: 'begart' | 'redan_klart' | 'gar_inte' };
