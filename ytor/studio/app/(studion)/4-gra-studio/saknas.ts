// Det som saknas, räknat ur alla kartans rutor, också hand 3 och 4. Ren kod.
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import { laget, type Ruta } from '../3-rorelser/karta.ts';
import { URVALET } from './kortval.ts';

/** `platser` och `kort` är tomma när målet inte har dem. En grupp är alltid hel: varje plats gånger varje kort saknas. */
export type Saknadgrupp = {
  readonly kravs: boolean; readonly handling: Handling; readonly hand: number | null; readonly riktning: 'ut' | 'in' | null;
  /** Handen som en delning tar kortet från. Null när det är den närmast före, och för allt annat. */
  readonly franHand: number | null;
  readonly platser: readonly number[]; readonly kort: readonly number[];
};

const stigande = (tal: readonly (number | undefined)[]): readonly number[] =>
  [...new Set(tal.filter((ett) => ett !== undefined))].toSorted((a, b) => a - b);

/** En ruta på kartan, eller en filmdealers rad. */
type Rad = Pick<Ruta, 'kravs' | 'handling' | 'mal'>;

/** Rutor med olika nyckel hamnar aldrig i samma grupp. Ett mål utan plats är dealerns eller hela bordets, aldrig en plats. */
const nyckeln = ({ kravs, handling, mal: { plats, hand, kort, riktning, franHand } }: Rad): string =>
  [kravs, handling, hand, riktning, franHand, plats === undefined, kort === undefined].join(' ');

/** Korten på precis samma platser hör ihop. Så blir varje grupp hel, och varje ruta står i en enda. */
function dela(hal: readonly Rad[]): Saknadgrupp[] {
  const { kravs, handling, mal: { hand = null, riktning = null, franHand = null } } = hal[0]!;
  const perKort = [...Map.groupBy(hal, ({ mal }) => mal.kort)].map(([kort, rutor]) => ({ kort, platser: stigande(rutor.map(({ mal }) => mal.plats)) }));
  return [...Map.groupBy(perKort, ({ platser }) => platser.join(' ')).values()].map((lika) =>
    ({ kravs, handling, hand, riktning, franHand, platser: lika[0]!.platser, kort: stigande(lika.map(({ kort }) => kort)) }));
}

/** Rutorna i grupper, i samma ordning. */
export const gruppera = (rutor: readonly Rad[]): readonly Saknadgrupp[] => [...Map.groupBy(rutor, nyckeln).values()].flatMap(dela);

/** Det som en runda kräver står först, sedan resten. Båda i kartans ordning. */
export function detSomSaknas(rutor: readonly Ruta[]): readonly Saknadgrupp[] {
  const halen = rutor.filter((ruta) => laget(ruta, URVALET) !== 'finns');
  return gruppera(halen).toSorted((a, b) => Number(b.kravs) - Number(a.kravs));
}
