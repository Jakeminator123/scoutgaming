// Det som händer bakom Bjud in och Ta bort, utan React. Filen når webbläsaren, så den läser bara typer ur personalen.ts.
import { felmening } from '../../../../delar/felmening.ts';
import { lasJa } from '../../../../delar/utloggning.ts';
import { personalfel, taBort } from '../../../../texter/chef/personal.ts';
import type { Person } from './personalen.ts';

/** Ingen tar bort sig själv. Servern nekar det också. */
export const kanTasBort = ({ du }: Pick<Person, 'du'>): boolean => !du;

/** Det som frågan före Ta bort säger. */
export const foljder = ({ vantar }: Pick<Person, 'vantar'>, mejlPa: boolean): readonly string[] =>
  taBort[vantar ? 'foljderVantar' : 'foljder'][mejlPa ? 'medMejl' : 'utanMejl'];

export type Gjort = 'skickad' | 'sparad' | 'borttagen';

/** Exakt { ok: true } från Ta bort eller { skickat } från Bjud in. Allt annat är ett oklart svar. */
export function lasSvar(ra: unknown): Gjort | null {
  if (lasJa(ra)) return 'borttagen';
  if (typeof ra !== 'object' || ra === null || Object.keys(ra).length !== 1 || !('skickat' in ra)) return null;
  if (ra.skickat === true) return 'skickad';
  return ra.skickat === false ? 'sparad' : null;
}

export const nejet = felmening(personalfel);
/** Efter de här nejen är listan på skärmen gammal. */
export const arGammal = (kod: string): boolean => kod === 'stangt' || kod === 'saknas';
