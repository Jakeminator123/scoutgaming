// Kanonisk JSON: samma innehåll ger alltid samma text och samma hash, oavsett nycklarnas ordning.
import { createHash } from 'node:crypto';
import { Lagringsfel } from './fel.ts';

const MAX_BYTE = 1024 * 1024;
const MAX_DJUP = 24;
/** En kopia av något som kommer utifrån. */
const MAX_NODER = 20_000;
/** Text och hash av något som redan är sparat. Rymmer noderna i ett innehåll på 1 MiB. */
const MAX_NODER_KANONISK = 100_000;
const FARLIGA_NYCKLAR = new Set(['__proto__', 'constructor', 'prototype']);

const ogiltig = () => new Lagringsfel('ogiltig_data');

function klona(varde: unknown, maxNoder: number): unknown {
  const pagar = new Set<object>();
  let antal = 0;

  function kopia(del: unknown, djup: number): unknown {
    if (++antal > maxNoder || djup > MAX_DJUP) throw ogiltig();
    if (typeof del === 'string') {
      if (del.includes('\0') || !del.isWellFormed()) throw ogiltig();
      return del;
    }
    if (del === null || typeof del === 'boolean') return del;
    if (typeof del === 'number' && Number.isFinite(del)) return del;
    if (typeof del !== 'object' || pagar.has(del)) throw ogiltig();

    const lista = Array.isArray(del);
    const prototyp: unknown = Object.getPrototypeOf(del);
    if (lista ? prototyp !== Array.prototype : prototyp !== Object.prototype && prototyp !== null) throw ogiltig();
    pagar.add(del);
    const nycklar = Object.keys(del);
    // Symboler, dolda fält och hål i en lista hade annars försvunnit tyst.
    if (
      Object.getOwnPropertySymbols(del).length > 0 ||
      Object.getOwnPropertyNames(del).length !== nycklar.length + (lista ? 1 : 0) ||
      (lista && (nycklar.length !== del.length || nycklar.some((nyckel, plats) => nyckel !== String(plats))))
    ) {
      throw ogiltig();
    }

    const ut: Record<string, unknown> | unknown[] = lista ? [] : {};
    for (const nyckel of nycklar.sort()) {
      const falt = Object.getOwnPropertyDescriptor(del, nyckel);
      if (!falt || !Object.hasOwn(falt, 'value') || FARLIGA_NYCKLAR.has(nyckel) || nyckel.length > 128 || nyckel.includes('\0')) {
        throw ogiltig();
      }
      (ut as Record<string, unknown>)[nyckel] = kopia(falt.value, djup + 1);
    }
    pagar.delete(del);
    return ut;
  }

  const resultat = kopia(varde, 0);
  if (Buffer.byteLength(JSON.stringify(resultat), 'utf8') > MAX_BYTE) throw ogiltig();
  return resultat;
}

/** En kopia med sorterade nycklar. Högst 1 MiB, 24 nivåer djup och 20 000 värden. */
export const klonaJson = <T>(varde: T): T => klona(varde, MAX_NODER) as T;

/** Samma text för samma innehåll. Högst 1 MiB, 24 nivåer djup och 100 000 värden. */
export const kanoniskJson = (varde: unknown): string => JSON.stringify(klona(varde, MAX_NODER_KANONISK));

/** sha256 i hex av den kanoniska texten. */
export const innehallshash = (varde: unknown): string => createHash('sha256').update(kanoniskJson(varde)).digest('hex');

/** Ett heltal från 1, annars Lagringsfel med koden ogiltig_data. */
export function provaRevision(varde: unknown): number {
  if (typeof varde !== 'number' || !Number.isSafeInteger(varde) || varde < 1) throw ogiltig();
  return varde;
}
