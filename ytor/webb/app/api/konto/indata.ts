// Kropparna till kontots rutter. Exakt de fält som rutten läser, annars null, och då svarar rutten ogiltigt.
import type { Yta } from '@scout/grund-konton/regler';

/** Alla tre loggar in genom samma formulär. */
export const YTOR: readonly Yta[] = ['scout', 'operator', 'player'];
/** Byte. Räcker till det längsta namnet och lösenordet, också när varje tecken är kodat. */
export const STORST = 4096;

function falt(ra: unknown, namn: readonly string[]): Record<string, unknown> | null {
  if (typeof ra !== 'object' || ra === null || Array.isArray(ra)) return null;
  const finns = Object.keys(ra);
  return finns.length === namn.length && namn.every((ett) => finns.includes(ett)) ? (ra as Record<string, unknown>) : null;
}

export function lasInloggning(ra: unknown): { namn: string; losenord: string } | null {
  const { namn, losenord } = falt(ra, ['namn', 'losenord']) ?? {};
  return typeof namn === 'string' && typeof losenord === 'string' ? { namn, losenord } : null;
}

export function lasUtloggning(ra: unknown): { yta: Yta } | null {
  const vald = falt(ra, ['yta'])?.yta;
  const yta = YTOR.find((en) => en === vald);
  return yta ? { yta } : null;
}

/** Bara namnet. Vem som frågar och vilken yta det gäller får aldrig komma ur kroppen. */
export function lasLankbegaran(ra: unknown): { namn: string } | null {
  const namn = falt(ra, ['namn'])?.namn;
  return typeof namn === 'string' ? { namn } : null;
}

/** nyckel är koden ur länken. Upprepningen stannar på sidan. */
export function lasLosenordsval(ra: unknown): { nyckel: string; losenord: string } | null {
  const { nyckel, losenord } = falt(ra, ['nyckel', 'losenord']) ?? {};
  return typeof nyckel === 'string' && typeof losenord === 'string' ? { nyckel, losenord } : null;
}
