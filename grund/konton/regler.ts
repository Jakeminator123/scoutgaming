// Dörren @scout/grund-konton/regler. Ren kod: samma regler på sidan och på servern.
import type { Sprak } from './roller.ts';
import { visningsnamn } from './visningsnamn.ts';

export type { Ratt, Roll, Sprak, Vy, Yta } from './roller.ts';
export { RATTER, scoutHarRatt, vyerFor, ytaFor } from './roller.ts';
export { visningsnamn } from './visningsnamn.ts';

/** Gäller när någon väljer ett lösenord. Inloggningen tar 1 till 256 tecken. */
export const LOSENORD = { player: { min: 12, max: 128 }, personal: { min: 8, max: 128 } } as const;

const SPELARNAMN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const EPOST = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const LANGSTA_EPOST = 254;
/** Styrtecken, osynliga formattecken och halva teckenpar. */
const OSYNLIGT = /[\p{Cc}\p{Cf}\p{Cs}]/u;

/** Så ser ett inloggningsnamn ut i databasen, också när det är en e-postadress. Allt som inte är text blir tomt. */
export function normaliseraNamn(varde: unknown): string {
  return typeof varde === 'string' ? varde.trim().toLowerCase().normalize('NFC') : '';
}

/** null: uppgifterna duger till ett nytt spelarkonto. Annars fältet som inte duger. Namnet ska vara normaliserat. */
export function kontobrist(namn: string, losenord: string): 'namn' | 'losenord' | null {
  if (typeof namn !== 'string' || !SPELARNAMN.test(namn)) return 'namn';
  return losenordDuger(losenord, 'player') ? null : 'losenord';
}

export function losenordDuger(losenord: unknown, slag: keyof typeof LOSENORD): boolean {
  const { min, max } = LOSENORD[slag];
  return typeof losenord === 'string' && losenord.length >= min && losenord.length <= max && !/\p{Cc}/u.test(losenord);
}

/** Samma form som normaliseraNamn ger, så att den som loggar in med sin e-post hittar kontot. */
export function normaliseraEpost(varde: unknown): string | null {
  const epost = normaliseraNamn(varde);
  return epost.length <= LANGSTA_EPOST && EPOST.test(epost) && !OSYNLIGT.test(epost) ? epost : null;
}

/** a***@exempel.test, till journalen. */
export function maskeraEpost(epost: string): string {
  const [forsta = ''] = epost;
  const snabela = epost.lastIndexOf('@');
  return snabela > 0 ? `${forsta}***${epost.slice(snabela)}` : '***';
}

/** Formen är exakt visningsnamn och språk. Allt annat är null. */
export function lasProfil(varde: unknown): { visningsnamn: string; sprak: Sprak } | null {
  if (typeof varde !== 'object' || varde === null || Array.isArray(varde)) return null;
  if (Object.keys(varde).sort().join() !== 'sprak,visningsnamn') return null;
  const { visningsnamn: onskat, sprak } = varde as Record<string, unknown>;
  const namn = visningsnamn(onskat);
  return namn !== null && (sprak === 'sv' || sprak === 'en') ? { visningsnamn: namn, sprak } : null;
}
