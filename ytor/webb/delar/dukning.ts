// Hur ett spelbord är dukat i rummet bakom sidorna: filten, och vilken platshållare som står bakom det. Ren kod.
import { BORDEN } from '@scout/innehall-bord/filtar';
import { bildton } from './bildton.ts';

export type Dukat = { readonly bord: string; readonly dealer: string };

/** Mot den ljusa filten och den lime texten står grafitdealern bäst, och mot de färgade den i elfenben. */
const DEALERN: Readonly<Record<string, string>> = { grafit: 'grafit', nattbla: 'grafit' };

/** Samma adress ger alltid samma filt, så att bordet man valde i lobbyn är det man sätter sig vid. */
export function dukningen(adress: string): Dukat {
  return dukatMed(BORDEN[Math.floor(bildton(adress) / 7) % BORDEN.length]!.id);
}

/** Bordet som någon har valt. Ett okänt bord ger det som redan står i rummet. */
export const dukatMed = (bord: string): Dukat => ({ bord, dealer: DEALERN[bord] ?? 'elfenben' });
