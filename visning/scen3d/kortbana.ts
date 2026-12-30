// Ren räkning: kortets fyra hörn under en vändning, och alla kort under insamlingen. Varken three eller tid. Den som spelar
// räknar tiden och skickar in andelen, som går från 0 till 1. Hörnen är kortets undersida.
import type { Fyrhorning, Kortlage, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Bordskort, Insamling, Vandning } from './typer.ts';

const inom = (andel: number): number => Math.min(1, Math.max(0, andel));
const mellan = (a: number, b: number, andel: number): number => a + (b - a) * andel;
/** Mjuk start och mjukt slut. */
const mjukt = (andel: number): number => andel * andel * (3 - 2 * andel);
const hornen = (lage: Kortlage): Fyrhorning => kortHorn(lage) as Fyrhorning;

/** Kortet vänds runt linjen mitt på kortet, längs långsidan. Den lägsta långsidan rör filten hela vägen. */
export const vandning: Vandning = (lage, andel) => {
  const nu = inom(andel);
  const [nv, nh, bh, bv] = hornen(lage);
  // Båda lägena räknas från sitt eget håll, så att kortet ligger exakt på filten i början och i slutet.
  const lyft = Math.sin(Math.PI * Math.min(nu, 1 - nu)) * MATT.kort.bredd * lage.skala;
  const framat = (1 - Math.cos(Math.PI * nu)) / 2;
  // Varje hörn går från kortets andra långsida till sin egen.
  const horn = (fran: Punkt, till: Punkt, hojd: number): Punkt => [
    fran[0] * (1 - framat) + till[0] * framat,
    till[1] + hojd,
    fran[2] * (1 - framat) + till[2] * framat,
  ];
  return [horn(nh, nv, lyft), horn(nv, nh, 0), horn(bv, bh, 0), horn(bh, bv, lyft)];
};

/** Platserna i den ordning dealern samlar in dem. */
const ORDNING = ['P7', 'P6', 'P5', 'P4', 'P3', 'P2', 'P1', 'D'] as const;
/** Så stor del av platsens tid tar det att dra ihop korten till en bunt. Resten är vägen till slasken. */
const IHOP = 0.35;
/** Så högt över filten går bunten på halva vägen, så att den går fri från korten som ligger kvar. */
const HOJD = 0.03;

/** En plats kort på väg till slasken. De dras ihop där platsens första kort ligger. */
function bunten(kort: readonly Bordskort[], andel: number): NonNullable<ReturnType<Insamling>['losa']> {
  const slask = slaskmitt(MATT);
  const ihop = mjukt(inom(andel / IHOP));
  const vagen = mjukt(inom((andel - IHOP) / (1 - IHOP)));
  const lagen = kort.map(({ id }) => kortplats(id));
  const [forsta] = lagen;
  if (!forsta) return [];
  return kort.map(({ motiv }, i) => {
    const { mitt, vridning, skala } = lagen[i]!;
    const plats = (axel: 0 | 2): number => mellan(mellan(mitt[axel], forsta.mitt[axel], ihop), slask.mitt[axel], vagen);
    const y = i * MATT.kort.tjocklek + HOJD * Math.sin(Math.PI * vagen);
    return { horn: hornen({ mitt: [plats(0), y, plats(2)], vridning: mellan(vridning, slask.vridning, vagen), skala }), motiv };
  });
}

/** Platserna samlas in en i taget. En plats som är framme i slasken syns inte mer. */
export const insamling: Insamling = (kort, andel) => {
  const platsen = ({ id }: Bordskort): string => (id.startsWith('D') ? 'D' : id.slice(0, 2));
  const kvar = ORDNING.filter((plats) => kort.some((ett) => platsen(ett) === plats));
  const nu = inom(andel) * kvar.length;
  const klara = Math.floor(nu);
  if (nu === klara) {
    const borta = new Set<string>(kvar.slice(0, klara));
    return { kort: kort.filter((ett) => !borta.has(platsen(ett))) };
  }
  const borta = new Set<string>(kvar.slice(0, klara + 1));
  return {
    kort: kort.filter((ett) => !borta.has(platsen(ett))),
    losa: bunten(kort.filter((ett) => platsen(ett) === kvar[klara]), nu - klara),
  };
};
