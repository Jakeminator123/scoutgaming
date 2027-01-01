// Kartan ur standard-1. Bara servern: listan bär varje films avtryck, segment, kategori och mapp, och inget av det skickas
// vidare. Bara page.tsx läser filen, och prov/underlag.test.ts fäller den som gör det från webbläsaren.
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { byggKarta, type Ruta } from './karta.ts';

/** En film som ingen har tolkat än, så den hör inte till någon ruta. */
export type UtanRuta = { readonly fran: string; readonly till: string; readonly ms: number };
export type Kartunderlag = { readonly rutor: readonly Ruta[]; readonly utanRuta: readonly UtanRuta[] };

const { bilderPerSekund, poser, rader } = LISTA;

// Listan ligger i koden, så kartan räknas en gång.
const UNDERLAGET: Kartunderlag = {
  rutor: byggKarta(STANDARD_1, { bilderPerSekund, metod: 'rorelse' }),
  utanRuta: rader.filter(({ handling }) => handling === undefined).map(({ fran, till, rutor }) =>
    ({ fran: poser[fran]!.ankare, till: poser[till]!.ankare, ms: Math.round(rutor * 1000 / bilderPerSekund) })),
};

export const kartunderlag = (): Kartunderlag => UNDERLAGET;
