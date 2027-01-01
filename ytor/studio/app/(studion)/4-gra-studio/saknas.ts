// Det som saknas, räknat ur alla kartans rutor, också hand 3 och 4. Ren kod.
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import { laget, type Ruta } from '../3-rorelser/karta.ts';
import { URVALET } from './kortval.ts';

/** `platser` och `kort` är tomma när målet inte har dem. En grupp är alltid hel: varje plats gånger varje kort saknas. */
export type Saknadgrupp = {
  readonly kravs: boolean; readonly handling: Handling; readonly hand: number | null; readonly riktning: 'ut' | 'in' | null;
  readonly platser: readonly number[]; readonly kort: readonly number[];
};

const stigande = (tal: readonly (number | undefined)[]): readonly number[] =>
  [...new Set(tal.filter((ett) => ett !== undefined))].toSorted((a, b) => a - b);

/** Rutor med olika nyckel hamnar aldrig i samma grupp. Ett mål utan plats är dealerns eller hela bordets, aldrig en plats. */
const nyckeln = ({ kravs, handling, mal: { plats, hand, kort, riktning } }: Ruta): string =>
  [kravs, handling, hand, riktning, plats === undefined, kort === undefined].join(' ');

/** Korten som saknas på precis samma platser hör ihop. Så blir varje grupp hel, och varje hål står i en enda. */
function dela(hal: readonly Ruta[]): Saknadgrupp[] {
  const { kravs, handling, mal: { hand = null, riktning = null } } = hal[0]!;
  const perKort = [...Map.groupBy(hal, ({ mal }) => mal.kort)].map(([kort, rutor]) => ({ kort, platser: stigande(rutor.map(({ mal }) => mal.plats)) }));
  return [...Map.groupBy(perKort, ({ platser }) => platser.join(' ')).values()].map((lika) =>
    ({ kravs, handling, hand, riktning, platser: lika[0]!.platser, kort: stigande(lika.map(({ kort }) => kort)) }));
}

/** Det som en runda kräver står först, sedan resten. Båda i kartans ordning. */
export function detSomSaknas(rutor: readonly Ruta[]): readonly Saknadgrupp[] {
  const halen = rutor.filter((ruta) => laget(ruta, URVALET) !== 'finns');
  return [...Map.groupBy(halen, nyckeln).values()].flatMap(dela).toSorted((a, b) => Number(b.kravs) - Number(a.kravs));
}
