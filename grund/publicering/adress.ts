// Dörren @scout/grund-publicering/adress. Ren kod: speltyperna och spelbordets adress, /{bolag}/{spel}/{spelbord}.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { LANGSTA_ADRESS } from './tak.ts';

export type Speltyp = 'blackjack';
export const SPELTYPER: readonly Speltyp[] = Object.freeze(['blackjack'] as const);

/** Samma form som databasens spärr. */
const FORM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KORTAST = 2;
/** Namn som koden har en egen betydelse för. Databasen känner inte till dem. */
const RESERVERADE: readonly string[] = ['original', 'constructor', 'prototype'];

const LANGSTA_SOKVAG = 200;
const SOKVAG = /^\/([^/]+)\/([^/]+)\/([^/]+)$/;

const arSpeltyp = (varde: unknown): varde is Speltyp => SPELTYPER.some((spel) => spel === varde);

/** Tar alla värden som adressen har för spelet. Inget ger blackjack. Ett okänt eller dubbelt ger null. */
export function lasSpeltyp(varden: readonly string[]): Speltyp | null {
  if (varden.length === 0) return 'blackjack';
  const [spel] = varden;
  return varden.length === 1 && arSpeltyp(spel) ? spel : null;
}

export function arSpeladress(varde: unknown): varde is string {
  return typeof varde === 'string' && varde.length >= KORTAST && varde.length <= LANGSTA_ADRESS && FORM.test(varde)
    && !RESERVERADE.includes(varde);
}

const arDelar = (bolag: unknown, spel: unknown, bord: unknown): boolean =>
  arBolagsslug(bolag) && arSpeltyp(spel) && arSpeladress(bord);

/** Kastar RangeError när en del har fel form. */
export function speladress(del: { bolag: string; spel: Speltyp; bord: string }): string {
  if (!arDelar(del.bolag, del.spel, del.bord)) throw new RangeError('Adressens delar har fel form');
  return `/${del.bolag}/${del.spel}/${del.bord}`;
}

/** Läser sökvägen ordagrant, utan avkodning. Allt annat än exakt tre giltiga delar ger null. */
export function lasSpeladress(sokvag: string): { bolag: string; spel: Speltyp; bord: string } | null {
  if (typeof sokvag !== 'string' || sokvag.length > LANGSTA_SOKVAG) return null;
  const [, bolag, spel, bord] = SOKVAG.exec(sokvag) ?? [];
  if (!arBolagsslug(bolag) || !arSpeltyp(spel) || !arSpeladress(bord)) return null;
  return { bolag, spel, bord };
}
