// Vad en sekund film kostar, som en uppgift på tagningsplanen. Inget här går att köpa för, och köpspärren läser det aldrig.
import type { Sekundpris } from '@scout/innehall-filmklipp/tagningspris';

/**
 * Listpriset, läst den dag som står i `last`: film i 1080p med dockans film som förlaga. Bilder och omtagningar är inte med.
 * En kredit är en cent. Minst tre sekunder per tagning är tagningsplanens regel, inte prisets.
 */
export const FILMPRIS: Sekundpris = { krediterPerTioSekunder: 282, centPerKredit: 1, valuta: 'USD', last: '2026-11-27' };
