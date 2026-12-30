// Bordets tider i millisekunder. De kopieras till spelversionen vid publicering, så att en pågående runda aldrig byter tid.

/** Spelarens tid: betMs att satsa, actionMs att välja handling eller försäkring. Samma tal som i den gamla koden. */
export const ROOM_GAME_TIMERS = Object.freeze({ betMs: 20000, actionMs: 15000 });

/**
 * Bordet väntar leadMs + antal dragna kort * cardMs.
 * leadMs rymmer det längsta som sker före korten: vägen till skon, vändningen eller delningen, från vilan till skon.
 * cardMs rymmer ett kort från skon till skon, så att en dealer utan överlapp hinner klart.
 *
 * Talen är den längsta kedjan av filmer i rörelsepaketets lista, räknad med grafen och avrundad uppåt till hela hundratal.
 * Räkna om dem när ett nytt paket tas in: kör `node verktyg/prov.ts spel/blackjack` och läs utskriften från prov/tider.test.ts.
 */
export const RORELSETIDER = Object.freeze({ leadMs: 4700, cardMs: 2500 });

/**
 * Tiden per kort när handen drar nästa kort på hemvägen, från handbytet till handbytet. Räknad som talen ovan.
 * Den används först när ordningen (5.1 PR 6a) vet att dealern har överlapp, och fryses inte i spelversionen.
 */
export const KORT_MED_OVERLAPP_MS = 1700;

/** Tiderna som en spelversion fryser, med spelversionens namn. */
export type Speltider = { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number };
export function speltider(): Speltider {
  return { insatsMs: ROOM_GAME_TIMERS.betMs, beslutMs: ROOM_GAME_TIMERS.actionMs, ledMs: RORELSETIDER.leadMs, kortMs: RORELSETIDER.cardMs };
}
