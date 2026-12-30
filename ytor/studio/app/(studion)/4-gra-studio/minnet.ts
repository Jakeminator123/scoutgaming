// Fliken minns de senaste valen, så att de är kvar när man går till ett annat steg och tillbaka. Bara id:n, som i adressen.
import type { Utbud } from '../../../utbud.ts';
import { lasValen, type Scenval, skrivValen } from '../../../valen.ts';

const NYCKEL = 'gra-studio';

/** Webbläsaren kan neka lagring. Då är valen bara i adressen. */
export function minns(val: Scenval): void {
  try {
    sessionStorage.setItem(NYCKEL, skrivValen(val));
  } catch {}
}

/** Null när inget är valt i den här fliken, eller när något av det inte går att visa längre. */
export function senastValda(utbud: Utbud): Scenval | null {
  try {
    const fraga = sessionStorage.getItem(NYCKEL);
    if (fraga === null) return null;
    const { val, okant } = lasValen(new URLSearchParams(fraga), utbud);
    return okant ? null : val;
  } catch {
    return null;
  }
}
