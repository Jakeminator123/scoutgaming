// Bordets tider i millisekunder. De kopieras till spelversionen vid publicering, så att en pågående runda aldrig byter tid.

/** Spelarens tid: betMs att satsa, actionMs att välja handling eller försäkring. Samma tal som i den gamla koden. */
export const ROOM_GAME_TIMERS = Object.freeze({ betMs: 20000, actionMs: 15000 });

/**
 * PROVTAL till etapp 5. Då mäts de ur standard-1 och raden byts.
 * Bordet väntar leadMs + antal dragna kort * cardMs.
 * leadMs rymmer dealerns vändning (3,8 s) och cardMs det längsta givklippet (2,93 s).
 */
export const RORELSETIDER = Object.freeze({ leadMs: 4000, cardMs: 3000 });

/** Tiderna som en spelversion fryser, med spelversionens namn. */
export type Speltider = { insatsMs: number; beslutMs: number; ledMs: number; kortMs: number };
export function speltider(): Speltider {
  return { insatsMs: ROOM_GAME_TIMERS.betMs, beslutMs: ROOM_GAME_TIMERS.actionMs, ledMs: RORELSETIDER.leadMs, kortMs: RORELSETIDER.cardMs };
}
