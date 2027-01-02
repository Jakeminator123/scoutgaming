// Ren kod: vart dealern ser medan någon loggar in. Lägen på skärmen är i bildpunkter, och lägen i rummet i meter: höger, upp, mot kameran.
import type { Punkt } from '@scout/visning-salong/typer';

type Skarmpunkt = { readonly x: number; readonly y: number };

export type Synfalt = {
  /** Mitten av huvudet i rummet. */
  readonly huvud: Punkt;
  /** Där huvudet syns på skärmen. null när det inte syns. */
  readonly ansikte: Skarmpunkt | null;
  /** Den senaste platsen för musen eller fingret. null innan något har rört sig. */
  readonly pekare: Skarmpunkt | null;
  readonly skarm: { readonly bredd: number; readonly hojd: number };
  /** Ett fält för lösenord har fokus. */
  readonly hemligt: boolean;
};

/** Så långt framför ansiktet ligger punkten som dealern ser på. Ju längre bort, desto lugnare rör sig huvudet. */
const FRAMFOR = 0.8;
/** Så långt åt sidan, och upp och ned, den som mest hamnar: ungefär 25 och 12 grader. */
const AT_SIDAN = 0.38;
const UPP_OCH_NED = 0.17;
/** Bort från formuläret och lite uppåt. Det står till vänster om dealern på en dator, och under på en telefon. */
const BORT: Punkt = [0.5, 0.13, FRAMFOR];

const inom = (tal: number): number => Math.max(-1, Math.min(1, tal));

/** Punkten som dealern ska se på. null är rakt fram, mot den som sitter vid skärmen. */
export function blicken({ huvud: [x, y, z], ansikte, pekare, skarm, hemligt }: Synfalt): Punkt | null {
  if (hemligt) return [x + BORT[0], y + BORT[1], z + BORT[2]];
  if (!ansikte || !pekare) return null;
  const hoger = inom((pekare.x - ansikte.x) / skarm.bredd);
  const ned = inom((pekare.y - ansikte.y) / skarm.hojd);
  return [x + hoger * AT_SIDAN, y - ned * UPP_OCH_NED, z + FRAMFOR];
}
