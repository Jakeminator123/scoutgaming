// Munnens förval i det privata lagret. Filen bygger på mätningar av verkliga personer, så den ligger varken i Git eller i avbilden, och
// innehållet skrivs aldrig ut. Id:t räknas ur avtrycket i python/kvitto.ts, så ingen rad behöver peka på filen. Andra kan räkna ut det
// också: studions rutt nekar den, för JSON av slaget rorelser lämnas aldrig ut. Kommandot som lägger in filen är lagg-in-forval.ts.
import { type Fil, filsokvag, lasFil } from '@scout/grund-filer';
import type { Forval } from '../python/kor.ts';
import { KVITTO } from '../python/kvitto.ts';
import { arFilensFel, hamtaTill, type Val } from './filer.ts';
import { idUr } from './startinnehall/id.ts';

/** Det enda avtrycket som duger. Nya förval är en ny rad i kvittot, och då en ny fil med ett annat id. */
export const FORVALENS_AVTRYCK: string = KVITTO.utanforGit['forval.json']!.efter;

const TYP = 'application/json';
const forvalsId = (sha256: string): string => idUr(`scout/munnens-forval/${sha256}`);

/** Filens rad. Den har ingen person: den gäller varje docka, och raderas inte med någon. */
export function forvalsfil(sha256: string, bytes: number): Fil & { readonly store: 'blob' } {
  const id = forvalsId(sha256);
  return { id, slag: 'rorelser', store: 'blob', path: filsokvag('rorelser', id, sha256, TYP), sha256, bytes, contentType: TYP, personId: null };
}

/** Förvalen som en fil i jobbets mapp, som töms med jobbet. null när de inte finns eller är fel. Svarar inte lagret kastas felet. */
export type Forvalskalla = (val: Val) => Promise<Forval | null>;

/** Bara proven säger ett annat avtryck. Kedjan prövar filen en gång till mot kvittots. */
export const skapaForvalskalla = (sha256: string = FORVALENS_AVTRYCK): Forvalskalla => async (val) => {
  try {
    const fil = await lasFil(val.db, forvalsId(sha256));
    const ratt = forvalsfil(sha256, fil.bytes);
    if (fil.store !== 'blob' || fil.slag !== ratt.slag || fil.contentType !== TYP || fil.sha256 !== sha256 || fil.personId !== null) return null;
    return await hamtaTill(val, ratt, 'forval/forval.json');
  } catch (fel) {
    if (arFilensFel(fel)) return null;
    throw fel;
  }
};
