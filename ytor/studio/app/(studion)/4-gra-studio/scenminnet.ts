// Scenen som valen i steg 4 hör till. Den står efter valen i adressen, och fliken minns den när man går mellan stegen, som valen
// i minnet.ts. Bara id:t och sparningen, aldrig namnet.
import { lasPekaren, SCENFRAGA, type Scenpekare } from '../../../scenadress.ts';

const NYCKEL = 'gra-studio-scen';

/** Det som står efter scen= i adressen. Tomt när valen är en ny scen. Gäller också när webbläsaren nekar lagring. */
let pekaren = '';

export function minnsScenen(scen: Scenpekare | null): void {
  pekaren = scen ? `${scen.id}.${scen.revision}` : '';
  try {
    if (scen) sessionStorage.setItem(NYCKEL, pekaren);
    else sessionStorage.removeItem(NYCKEL);
  } catch {}
}

/** Null när fliken inte minns någon scen. */
export function senasteScenen(): Scenpekare | null {
  try {
    return lasPekaren(new URLSearchParams({ [SCENFRAGA]: sessionStorage.getItem(NYCKEL) ?? '' }));
  } catch {
    return null;
  }
}

/** Valens adress med scenen sist. En ny scen ger adressen som den är. */
export const medScenen = (adress: string): string => (pekaren ? `${adress}&${SCENFRAGA}=${pekaren}` : adress);
