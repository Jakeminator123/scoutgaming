// Jobbet som gör en tagnings led till klipp: uppgiften och målet. Ren kod: rutten köar jobbet, sidan letar upp det och dealerworkern
// läser uppgiften. Vad klippen blir står i tagningen och snittet, aldrig i uppgiften.
import { arPost } from '@scout/innehall-bord/kontroll';

export type Kapjobb = {
  /** Dealerns id. */
  readonly dealer: string;
  /** Tagningens id. */
  readonly tagning: string;
  /** Snittversionen som klippen kapas ur. Ett senare snitt är ett annat jobb. */
  readonly version: number;
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
/** Databasens största heltal. */
const STORST = 2_147_483_647;
const arVersion = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= STORST;

/** Uppgiften ur jobbets payload, eller null. Ett fält för mycket är också fel, så att inget annat följer med i kön. */
export function lasKapjobb(payload: unknown): Kapjobb | null {
  if (!arPost(payload)) return null;
  const { dealer, tagning, version, ...resten } = payload;
  if (Object.keys(resten).length > 0 || !arId(dealer) || !arId(tagning) || !arVersion(version)) return null;
  return { dealer, tagning, version };
}

/**
 * Jobbets mål i kön. Dealern står först, så att raderingen av en person hittar jobbet. Snittversionen står inte med: en tagning har
 * ett jobb i taget, och ett annat snitt får vänta tills det är slut.
 */
export const kapmal = ({ dealer, tagning }: Pick<Kapjobb, 'dealer' | 'tagning'>): string => `dealer/${dealer}/tagning/${tagning}`;
