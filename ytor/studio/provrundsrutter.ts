// Kontraktet mellan rutten för provrundan och webbläsaren. Bara typer.
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';

/**
 * Kroppen till POST /studio/api/provrunda. `hand` är ett id ur PROVHANDER. `steg` räknas från 1 till handens `antalSteg`, som i
 * provhand: 1 är given och det sista är när korten samlas in. Samma fråga igen ger samma kort och samma utfall.
 */
export type Provrundsbegaran = { readonly hand: string; readonly steg: number };

/** 200. Det som en spelare med alla platserna hade sett, så det dolda kortet finns inte här före vändningen. Steget börjar nu. */
export type Provrundssvar = { readonly lage: Bordslage; readonly presentation: Presentation };
