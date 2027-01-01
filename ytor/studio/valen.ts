// Valen i steg 4 och deras plats i adressen. Ren kod: den når webbläsaren.
//
// Adressen bär bara id:n och korta koder, aldrig ett namn. Därför ger en skickad länk samma scen, utan att något är sparat.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Utbud } from './utbud.ts';

/** dealer är ett slag ur dealerslag.ts, eller id:t på en filmdealer. */
export type Scenval = { dealer: string; bakgrund: string; bord: string; sko: string; slask: string };

/** Frågorna i adressen, i den ordning de skrivs. */
export const VALEN = ['dealer', 'bakgrund', 'bord', 'sko', 'slask'] as const satisfies readonly (keyof Scenval)[];

const EGEN = /^farg-([0-9a-f]{6})$/;

/** Koden för en egen färg. Färgen kommer ur webbläsarens färgfält, alltid som #rrggbb. */
export const fargkod = (farg: string): string => `farg-${farg.slice(1).toLowerCase()}`;

/** Den egna färgen som #rrggbb, eller null när bakgrunden är en rad i listan. */
export function egenFarg(bakgrund: string): string | null {
  const tecken = EGEN.exec(bakgrund)?.[1];
  return tecken === undefined ? null : `#${tecken}`;
}

/** Det som ska ritas bakom bordet. Null när raden inte finns eller inte går att visa här. */
export function visningen(bakgrund: string, utbud: Pick<Utbud, 'bakgrunder'>): Bakgrundsvisning | null {
  const farg = egenFarg(bakgrund);
  return farg === null ? (utbud.bakgrunder.find(({ id }) => id === bakgrund)?.visning ?? null) : { slag: 'farg', farg };
}

/**
 * Ett värde som inte går att använda ger förvalet, som är det första i listan. `okant` säger bara att det hände: ett id som inte
 * finns och ett som inte går att visa får samma svar.
 */
export function lasValen(fraga: URLSearchParams, utbud: Utbud): { val: Scenval; okant: boolean } {
  let okant = false;
  const las = (namn: keyof Scenval, duger: (varde: string) => boolean, forval: string): string => {
    const [varde, ...fler] = fraga.getAll(namn);
    if (varde === undefined) return forval;
    if (fler.length === 0 && duger(varde)) return varde;
    okant = true;
    return forval;
  };
  const urLista = (namn: keyof Scenval, lista: readonly { readonly id: string }[]): string =>
    las(namn, (varde) => lista.some(({ id }) => id === varde), lista[0]!.id);
  const val: Scenval = {
    dealer: urLista('dealer', [...utbud.dealers, ...utbud.filmdealrar]),
    bakgrund: las('bakgrund', (varde) => visningen(varde, utbud) !== null, utbud.bakgrunder[0]!.id),
    bord: urLista('bord', utbud.bord),
    sko: urLista('sko', utbud.skor),
    slask: urLista('slask', utbud.slaskar),
  };
  return { val, okant };
}

/** Falskt när adressen inte säger något om scenen, också när ett annat program har lagt till en egen fråga. */
export const harVal = (fraga: URLSearchParams): boolean => VALEN.some((namn) => fraga.has(namn));

/** Frågan i adressen, med ? först. Alltid alla val, så att länken visar samma scen också när ett förval byts. */
export const skrivValen = ({ dealer, bakgrund, bord, sko, slask }: Scenval): string =>
  `?${new URLSearchParams({ dealer, bakgrund, bord, sko, slask })}`;
