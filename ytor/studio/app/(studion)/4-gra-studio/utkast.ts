// Regeln för krocken, utan React: vad som gäller när två flikar har ändrat samma scen. Här skickas inget.
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Sparadscen } from '@scout/innehall-scener/format';
import { type Scenval, VALEN } from '../../../valen.ts';

/** Det man ser i steg 4: scenens namn så som det står i fältet, och valen. */
export type Utkast = { readonly namn: string; readonly val: Scenval };
/** Valen hålls ihop i en del. Annars hade den enas bord hamnat i den andras rum utan att någon hade valt det. */
export type Del = 'namn' | 'utseende';
export type Valda = Partial<Record<Del, 'mitt' | 'sparat'>>;

/** Namnet rensas när det sparas, så ett blanksteg i kanten är ingen skillnad. */
const stadat = (namn: string): string => renatNamn(namn) ?? namn.trim();

const LIKA: Readonly<Record<Del, (a: Utkast, b: Utkast) => boolean>> = {
  namn: (a, b) => stadat(a.namn) === stadat(b.namn),
  utseende: (a, b) => VALEN.every((namn) => a.val[namn] === b.val[namn]),
};

export const samma = (a: Utkast, b: Utkast): boolean => LIKA.namn(a, b) && LIKA.utseende(a, b);

/** Det sparade. En scen som låstes utanför studion har inga val, och då gäller `annars`. */
export const urSparad = ({ namn, utkast }: Sparadscen, annars: Scenval): Utkast => ({ namn, val: utkast ?? annars });

/**
 * Lägger ihop mitt och det sparade. `bas` är det som mitt bygger på, och null när det är okänt: då är varje skillnad en krock.
 * Bara det som båda har ändrat är en krock, och samma ändring är ingen. `kvar` är krockarna som ingen har valt i än. Så länge
 * något är kvar får `utkast` inte användas.
 */
export function jamka(bas: Utkast | null, mitt: Utkast, sparat: Utkast, val: Valda = {}): { utkast: Utkast; krockar: readonly Del[]; kvar: readonly Del[] } {
  const krockar: Del[] = [];
  const valj = (del: Del): Utkast => {
    const lika = LIKA[del];
    if (lika(mitt, sparat) || (bas && lika(bas, mitt))) return sparat;
    if (bas && lika(bas, sparat)) return mitt;
    krockar.push(del);
    return val[del] === 'sparat' ? sparat : mitt;
  };
  const utkast = { namn: valj('namn').namn, val: valj('utseende').val };
  return { utkast, krockar, kvar: krockar.filter((del) => val[del] === undefined) };
}
