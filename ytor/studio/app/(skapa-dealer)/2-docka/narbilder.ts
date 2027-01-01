// Kamerorna i rörelseprovets tre rutor, räknade ur dockans leder för varje bild. Ren kod.
// Måtten kommer från personprovet i games: målet över huvudets led, avståndet, synfältet och handens mitt.
import type { Punkt } from '@scout/innehall-bord/format';
import type { Dockdel } from '@scout/innehall-dockor/format';
import type { Narbild } from '@scout/visning-scen3d';

export type Ruta = Narbild['ruta'];
type Las = (led: string) => Punkt | null;

/** På höjden, i grader. */
const SYNFALT = 36;
/** `over`: huvudets led sitter i nacken, och ansiktets mitt så här långt över den. `hojd` är kamerans, per meter bort. Allt i meter. */
const ANSIKTE = { over: 0.06, avstand: 0.75, hojd: 0.06 } as const;
/** Lite underifrån, för hon ser oftast ner på bordet. `utanLed` är avståndet från huvudets led, som sitter bakom ansiktet. */
const OGON = { avstand: 0.2, utanLed: 0.3, hojd: -0.2 } as const;
/** Kameran står snett ovanför händerna, annars skymmer sargen och skon dem. `luft` är en hand runt sin mitt. */
const HANDER = { lutning: (40 * Math.PI) / 180, minst: 0.6, luft: 0.12 } as const;
/** Handens mitt: så stor del av vägen från handleden till långfingrets knoge. */
const TILL_KNOGEN = 0.9;

const mellan = (a: Punkt, b: Punkt, andel: number): Punkt => [a[0] + (b[0] - a[0]) * andel, a[1] + (b[1] - a[1]) * andel, a[2] + (b[2] - a[2]) * andel];
const TAN = Math.tan((SYNFALT * Math.PI) / 360);

/** Rakt framifrån. I en smal ruta backar kameran, så att lika mycket syns på bredden. */
function framifran(mot: Punkt, avstand: number, hojd: number, ruta: Ruta): Narbild {
  const bort = avstand / Math.min(1, ruta.bredd / ruta.hojd);
  return { ruta, mot, fran: [mot[0], mot[1] + hojd * bort, mot[2] + bort], synfalt: SYNFALT };
}

function ansiktet(las: Las, ruta: Ruta, { avstand, hojd }: { avstand: number; hojd: number } = ANSIKTE): Narbild | null {
  const huvud = las('Head');
  return huvud && framifran([huvud[0], huvud[1] + ANSIKTE.over, huvud[2]], avstand, hojd, ruta);
}

function ogonen(las: Las, ruta: Ruta): Narbild | null {
  const [vanster, hoger] = [las('eye.L'), las('eye.R')];
  return vanster && hoger ? framifran(mellan(vanster, hoger, 0.5), OGON.avstand, OGON.hojd, ruta) : ansiktet(las, ruta, { avstand: OGON.utanLed, hojd: OGON.hojd });
}

function handerna(las: Las, ruta: Ruta): Narbild | null {
  const [hoger, vanster] = (['Right', 'Left'] as const).map((sida) => {
    const handled = las(`${sida}Hand`);
    return handled && mellan(handled, las(`${sida}HandMiddle1`) ?? handled, TILL_KNOGEN);
  });
  if (!hoger || !vanster) return null;
  const mot = mellan(hoger, vanster, 0.5);
  const [sin, cos] = [Math.sin(HANDER.lutning), Math.cos(HANDER.lutning)];
  // Hur långt bort kameran måste stå för att handen ska rymmas, på bredden och på höjden.
  const behovs = [hoger, vanster].flatMap((hand) => {
    const [x, y, z] = [hand[0] - mot[0], hand[1] - mot[1], hand[2] - mot[2]];
    const narmare = y * sin + z * cos;
    return [
      (Math.abs(x) + HANDER.luft) / (TAN * (ruta.bredd / ruta.hojd)) + narmare,
      (Math.abs(y * cos - z * sin) + HANDER.luft) / TAN + narmare,
    ];
  });
  const bort = Math.max(HANDER.minst, ...behovs);
  return { ruta, mot, fran: [mot[0], mot[1] + bort * sin, mot[2] + bort * cos], synfalt: SYNFALT };
}

const DELAR: Readonly<Record<Dockdel, (las: Las, ruta: Ruta) => Narbild | null>> = { ansikte: ansiktet, ogon: ogonen, hander: handerna };

/** `las` ger en leds läge på bordet, som `punkt` på dockan. En del vars leder saknas får ingen bild. */
export const narbilder = (las: Las, rutor: readonly { readonly del: Dockdel; readonly ruta: Ruta }[]): readonly Narbild[] =>
  rutor.flatMap(({ del, ruta }) => DELAR[del](las, ruta) ?? []);
