// Filmerna att välja bland när ägaren säger vad dealern gör i en uppladdad film, och vägen tillbaka till listans avtryck.
// Bara för servern: filen läser rörelselistan, som bär varje films avtryck, kategori och mapp. Inget av det följer med ut.
import type { Lista, Pos, Rad } from '@scout/innehall-rorelser/paket/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Klippmal } from '@scout/innehall-rorelsescheman/format';
import { klipprad } from './klipprad.ts';
import { snittForHand } from './strecken.ts';
import type { Snitt } from './tagning.ts';

export type Filmval = {
  /** Handlingen, ankarna och målet, som går att läsa. Samma film har samma id så länge den gör samma sak. */
  readonly id: string;
  readonly handling: string;
  readonly mal: Klippmal;
  /** Ankarnas namn. */
  readonly fran: string;
  readonly till: string;
  /**
   * Numren på ställningarna där filmen börjar och slutar. Ett ankare kan ha en ställning för varje plats och kort, så namnen räcker
   * inte: två filmer möts bara när den enas `slutar` är den andras `borjar`.
   */
  readonly borjar: number;
  readonly slutar: number;
};

const stallningen = ({ ankare, version }: Pos): string => `${ankare}/${version}`;
const MALFALT = ['plats', 'hand', 'kort', 'riktning'] as const satisfies readonly (keyof Klippmal)[];

/**
 * En film för varje sak som dealern kan göra, i listans ordning. Gör flera filmer samma sak mellan samma ankare går en med nivå
 * före en parkerad, och sedan den första i listan, precis som i `foreslaSnitt`. En serie har ingen handling och går inte att välja,
 * och inte heller en delning som `klipprad` tar handlingen ur.
 */
function valen({ poser, rader }: Lista): ReadonlyMap<string, { readonly val: Filmval; readonly rad: Rad }> {
  const valda = new Map<string, { readonly val: Filmval; readonly rad: Rad }>();
  // Samma namn och version är samma ställning, precis som i `foreslaSnitt`.
  const stallningar = [...new Set(Object.values(poser).map(stallningen))];
  const nummer = (pos: Pos): number => stallningar.indexOf(stallningen(pos));
  for (const rad of rader.map(klipprad)) {
    const [borjan, slutet] = [poser[rad.fran], poser[rad.till]];
    if (rad.handling === undefined || !borjan || !slutet) continue;
    const [fran, till] = [borjan.ankare, slutet.ankare];
    const { handling, mal = {} } = rad;
    // Ett ankare har aldrig något snedstreck, så två olika val får aldrig samma id.
    const id = [handling, fran, till, ...MALFALT.flatMap((falt) => (mal[falt] === undefined ? [] : [`${falt}-${mal[falt]}`]))].join('/');
    const vald = valda.get(id);
    if (!vald || (vald.rad.niva === undefined && rad.niva !== undefined)) {
      valda.set(id, { val: { id, handling, mal, fran, till, borjar: nummer(borjan), slutar: nummer(slutet) }, rad });
    }
  }
  return valda;
}

export const valbaraFilmer = (lista: Lista = LISTA): readonly Filmval[] => [...valen(lista).values()].map(({ val }) => val);

/** Avtrycken i samma ordning som id:na. Null när ett id inte finns, till exempel för att listan är ny sedan sidan ritades. */
export function avtryckFor(ids: readonly string[], lista: Lista = LISTA): readonly string[] | null {
  const valda = valen(lista);
  const avtryck = ids.flatMap((id) => valda.get(id)?.rad.avtryck ?? []);
  return avtryck.length === ids.length ? avtryck : null;
}

/** Id:na i samma ordning som avtrycken, alltså vägen tillbaka från `avtryckFor`. Null när en film inte längre går att välja. */
export function idFor(avtryck: readonly string[], lista: Lista = LISTA): readonly string[] | null {
  const idn = new Map([...valen(lista)].map(([id, { rad }]) => [rad.avtryck, id]));
  const ids = avtryck.flatMap((ett) => idn.get(ett) ?? []);
  return ids.length === avtryck.length ? ids : null;
}

/** Första snittet, när ägaren säger vad dealern gör. `foljd` är avtryck ur `avtryckFor`. Null när allt inte ryms i filmen. */
export const forstaSnittet = (foljd: readonly string[], rutor: number, lista: Lista = LISTA): Snitt | null => snittForHand(lista, foljd, rutor);
