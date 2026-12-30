// Visningsnamnets städning och gränser. Ren kod: samma regel på sidan, på servern och i databasens spärr.

const MINST = 2;
const HOGST = 40;
/** Styrtecken, osynliga formattecken, rad- och styckebrytare och halva teckenpar. */
const FORBJUDET = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u;

/** NFC och ett blanksteg i taget, 2 till 40 tecken. En emoji räknas som ett tecken. null: namnet duger inte. */
export function visningsnamn(varde: unknown): string | null {
  if (typeof varde !== 'string') return null;
  const namn = varde.normalize('NFC');
  if (FORBJUDET.test(namn)) return null;
  const stadat = namn.replace(/\p{White_Space}+/gu, ' ').trim();
  const langd = [...stadat].length;
  return langd >= MINST && langd <= HOGST ? stadat : null;
}
