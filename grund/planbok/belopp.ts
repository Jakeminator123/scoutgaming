// Belopp är hela ören. Ett bråk betyder nästan alltid att någon räknar i kronor, och då är felet hundra gånger.
import type { Oren } from './typer.ts';

const arHelt = (varde: unknown, minst: number): varde is Oren => Number.isSafeInteger(varde) && (varde as number) >= minst;

/** Helt och minst 1, annars TypeError. */
export function kravBelopp(varde: unknown): Oren {
  if (!arHelt(varde, 1)) throw new TypeError('Beloppet är inte hela ören över 0.');
  return varde;
}

/** Helt och minst 0, annars TypeError. */
export function kravBeloppEllerNoll(varde: unknown): Oren {
  if (!arHelt(varde, 0)) throw new TypeError('Beloppet är inte hela ören från 0.');
  return varde;
}

/** RangeError när svaret inte är ett säkert heltal. Om pengarna räcker prövas av den som drar. */
export function nyttSaldo(saldo: Oren, andring: Oren): Oren {
  const nytt = saldo + andring;
  if (!Number.isSafeInteger(nytt)) throw new RangeError('Saldot går inte att räkna exakt.');
  return nytt;
}
