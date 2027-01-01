// Ställningen när dockan står stilla bakom bordet. Ren kod. Bara roten flyttas: hon står som i sin 3D-fil, utan bakning.
//
// En docka ur games har fötterna i origo, och en som är gjord för bordet står redan på plats. Därför räknas flytten ur lederna.
import type { Punkt } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import type { Stallning } from '@scout/innehall-rigg/bakfil';

/** Så långt bakom filtens bakkant höften står, i meter. Samma avstånd som figuren i rörelserna har. */
const HOFTEN_BAKOM = 0.2;
/** Fotledens höjd över golvet, i meter. */
const FOTLEDEN = 0.08;

/**
 * punkt ger en leds läge i bordets koordinater medan roten står i origo. Fötterna hamnar på golvet, höften mitt för bordet, och hon
 * är vänd mot spelarna. null: dockan saknar en led som behövs.
 */
export function stillaStallning(punkt: (led: string) => Punkt | null): Stallning | null {
  const [hoft, vanster, hoger] = [punkt('Hips'), punkt('LeftArm'), punkt('RightArm')];
  const fotter = [punkt('LeftFoot'), punkt('RightFoot')].filter((fot) => fot !== null);
  if (!hoft || !vanster || !hoger || fotter.length < 2) return null;
  // Vänd mot spelarna har hon sin vänstra arm åt +x.
  const bakvand = vanster[0] < hoger[0];
  const at = bakvand ? -1 : 1;
  const lage: Punkt = [
    MATT.filt.mitt[0] - at * hoft[0],
    FOTLEDEN - MATT.golv.underFilten - Math.min(...fotter.map((fot) => fot[1])),
    MATT.filt.bakkant - HOFTEN_BAKOM - at * hoft[2],
  ];
  return { leder: { '': { lage: [...lage], vridning: bakvand ? [0, 1, 0, 0] : [0, 0, 0, 1] } }, kort: null, former: {} };
}
