// Rutorna som går att trycka på i steg 4, och namnet på varje väg. Ren kod som når webbläsaren, så här läses aldrig listan.
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import type { Klippmal } from '@scout/innehall-rorelsescheman/format';
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import { forstaVagen } from '../3-rorelser/grannar.ts';
import { dealernsVagar, type Halskal, halskal, harRorelse, type Ruta, type Urval, type Vag } from '../3-rorelser/karta.ts';

export const URVALET: Urval = { bara: 'allt', hogstaNiva: null };

/** Dealerns kort hör till båda. Hand 3 och 4 väntar på ägarens svar (PR 5c). */
export const HANDERNA: readonly [1, 2] = [1, 2];

const iHanderna = (hand: number): boolean => HANDERNA.some((nr) => nr === hand);

/** Det dockan gör med kort. Resten av rundan står på kartan i steg 3. */
const MED: Partial<Record<Handling, (mal: Klippmal) => boolean>> = {
  'ge-kort': ({ hand = 1 }) => iHanderna(hand),
  titta: () => true,
  'vand-kort': () => true,
  dela: ({ hand = 1 }) => iHanderna(hand),
  'samla-in': () => true,
};

/** Rutorna i steg 4: hand 1 och 2 och dealerns, i kartans ordning. Tagningarna skickas inte med. */
export const kortrutor = (rutor: readonly Ruta[]): readonly Ruta[] =>
  rutor.filter(({ handling, mal }) => MED[handling]?.(mal) ?? false).map((ruta) => ({
    ...ruta,
    vagar: ruta.vagar.map((vag) => ({ ...vag, klipp: vag.klipp.map((klipp) => ({ ...klipp, tagning: [] })) })),
  }));

const arHel = ({ fran, till }: Pick<Vag, 'fran' | 'till'>): boolean => fran === SKON && till === SKON;

/** Den hela given, annars den första vägen. Null när rutan inte har någon rörelse. En bortvald hel giv går inte före. */
export const forvaldVag = (ruta: Ruta): Vag | null =>
  ruta.vagar.find((vag) => arHel(vag) && halskal({ ...ruta, vagar: [vag] }, URVALET) === null) ?? forstaVagen(ruta, URVALET);

/** Det som ett tryck på rutan ger: vägen som spelas, eller varför inget spelas. Har dealern egna klipp på rutan gäller bara hennes vägar. */
export type Tryck = { readonly vag: Vag; readonly skal: null } | { readonly vag: null; readonly skal: Halskal | 'ofardig' };
export function trycket(ruta: Ruta): Tryck {
  const hennes = { ...ruta, vagar: dealernsVagar(ruta.vagar) };
  const skal = halskal(hennes, URVALET);
  if (skal !== null) return { vag: null, skal };
  const vag = forvaldVag(hennes);
  return vag && harRorelse(vag) ? { vag, skal: null } : { vag: null, skal: 'ofardig' };
}

/** Ankaret där kortet byter hand. Samma namn som i kontrollen av rörelseschemat. */
const HANDBYTET = 'A2M';

/** `fran` och `till` är ankarnas namn. Orden står i texter/gra-studio.ts. */
export type Vagnamn =
  | { readonly slag: 'hel-giv' | 'overlapp' }
  | { readonly slag: 'mellan'; readonly fran: string; readonly till: string };

export function vagnamn({ handling }: Pick<Ruta, 'handling'>, vag: Pick<Vag, 'fran' | 'till'>): Vagnamn {
  const { fran, till } = vag;
  if (handling === 'ge-kort' && arHel(vag)) return { slag: 'hel-giv' };
  if (handling === 'ge-kort' && fran === HANDBYTET && till === HANDBYTET) return { slag: 'overlapp' };
  return { slag: 'mellan', fran, till };
}

/** En knapp per väg under Korten. `lage` är `spelas` när vägen har en rörelse att visa, och annars skälet till att den inte går att trycka på. */
export type Vagknapp = { readonly vag: Vag; readonly grupp: 'hennes' | 'listans'; readonly lage: 'spelas' | 'bortvald' | 'ofardig' };

/**
 * Rutans vägar som knappar: dealerns egna först, och listans andra i sin egen grupp, som på kartan i steg 3. En väg där allt är
 * bortvalt syns men spelas inte. Utan egna klipp på rutan är alla vägar hennes.
 */
export function vagknappar(ruta: Ruta): readonly Vagknapp[] {
  const hennes = dealernsVagar(ruta.vagar);
  const knapp = (grupp: Vagknapp['grupp']) => (vag: Vag): Vagknapp => {
    if (harRorelse(vag)) return { vag, grupp, lage: 'spelas' };
    return { vag, grupp, lage: halskal({ ...ruta, vagar: [vag] }, URVALET) === 'bortvald' ? 'bortvald' : 'ofardig' };
  };
  return [...hennes.map(knapp('hennes')), ...ruta.vagar.filter((vag) => !hennes.includes(vag)).map(knapp('listans'))];
}
