// När dealern vilar, varför, och slumpen i vilan. Ren kod. `nu` är serverns tid, klockans nu(). Vilken vila som passar vid
// signalen avgör den som spelar upp. Inget här får hålla kvar en knapp eller ett kort.
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Slump } from '@scout/visning-klippvaljare';
import { turOppen, utfallSyns } from './klocka.ts';

/** Mellan rundor, marker på bordet, någon väljer, rundan är klar, och en lång väntan mellan rundor. */
export type Vilosignal = 'ledig' | 'insats' | 'val' | 'slut' | 'lang';

/** Så länge utan något nytt från servern är en lång väntan. */
const LANG_MS = 30_000;
/** Så länge gäller samma slump i vilan. */
const LUCKA_MS = 10_000;

/** null medan dealern har något att göra: ett kort är på väg, eller så har valet stängt och nästa plan inte kommit. */
export function vilosignal(lage: Bordslage, nu: number): Vilosignal | null {
  if (lage.phase === 'round') return turOppen(lage, nu) ? 'val' : null;
  if (lage.phase === 'settled') return utfallSyns(lage, nu) ? 'slut' : null;
  if (lage.bets.some(({ main }) => main > 0)) return 'insats';
  return nu - lage.serverNow >= LANG_MS ? 'lang' : 'ledig';
}

/**
 * Tal ur en nyckel. Samma nyckel ger samma tal hos alla, så två skärmar vid samma bord ser samma klipp. Det väljer bara mellan
 * klipp och är ingen hemlighet: lägg aldrig ett kort, ett belopp, ett saldo eller ett namn i nyckeln.
 */
export const slumpUr = (...nyckel: readonly (string | number)[]): Slump => (nr) => {
  let h = 0x811c9dc5;
  for (const tecken of JSON.stringify([...nyckel, nr])) h = Math.imul(h ^ tecken.codePointAt(0)!, 0x01000193);
  // Utan omrörningen ger två nycklar som bara skiljer sig i sista tecknet nästan samma tal.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
};

/** Ur insatsfönstret och en tidslucka på serverns klocka, aldrig ur när den som tittar anslöt. */
export const viloslump = ({ windowId }: Bordslage, nu: number): Slump => slumpUr('vila', windowId, Math.floor(nu / LUCKA_MS));
