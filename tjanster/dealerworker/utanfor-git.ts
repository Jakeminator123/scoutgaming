// Ligger en plats i en arbetskopia? Kommandona som skriver det som aldrig får in i Git frågar här: python/ta-in.ts och
// jobb/lagg-in-forval.ts. Repot är publikt.
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export function arLank(vag: string): boolean {
  try {
    return lstatSync(vag).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Den verkliga platsen, också när de sista delarna inte finns än. En länk på vägen följs, precis som skrivningen följer den: annars
 * hade en länk in i ett repo sett ut att ligga utanför. null när en länk inte leder någonstans.
 */
export function verkligPlats(vag: string): string | null {
  const hel = resolve(vag);
  try {
    return realpathSync(hel);
  } catch {
    if (arLank(hel)) return null;
    if (dirname(hel) === hel) return hel;
    const over = verkligPlats(dirname(hel));
    return over === null ? null : join(over, basename(hel));
  }
}

/** Den här arbetskopian eller en annan, som har .git som en fil. Gäller en plats ur `verkligPlats`. */
export const iGit = (plats: string): boolean => existsSync(join(plats, '.git')) || (dirname(plats) !== plats && iGit(dirname(plats)));
