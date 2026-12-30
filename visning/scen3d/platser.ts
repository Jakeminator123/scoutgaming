// Ren räkning mellan bordet och skärmen: hur mycket av kamerans bild som ryms på en yta, och var en punkt på bordet hamnar.
// Varken three eller webbläsaren, så att sidan kan lägga knappar över ringarna med samma tal som scenen ritas med.
import type { Kamera, Punkt } from '@scout/innehall-bord/format';
import { tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';

/** Ytans mått i CSS-punkter. */
export type Ytmatt = { readonly bredd: number; readonly hojd: number };

/** Upp till den här bredden räknas ytan som en telefon, i CSS-punkter. */
const TELEFON = 600;

/** Så mycket luft får de yttersta ringarna till ytans kant på en smal yta, i andel av bredden mellan dem. */
const LUFT = 0.04;

/** Hur bred del av kamerans bild som måste synas för att alla ringar ska synas hela, i bildens punkter. */
function ringarnasBredd(k: Kamera): number {
  const { friRadie, mitt } = MATT.ringar;
  const utat = mitt.flatMap(([x, y, z]) =>
    [-friRadie, friRadie].map((steg) => Math.abs((tillBild([x + steg, y, z], k)?.x ?? k.mitt.x) - k.mitt.x)),
  );
  return Math.min(k.bild.bredd, 2 * Math.max(...utat) * (1 + LUFT));
}

/**
 * Hur kamerans bild läggs på ytan. Bildens mitt hamnar i ytans mitt. På en telefon fyller de sju ringarna bredden, och
 * bildens sidor beskärs. På en bredare yta är bordet minst så stort som på den bredaste telefonen, och mer av sidorna syns
 * tills hela bilden ryms. Bilden är aldrig högre än ytan, och är den lägre syns mer av rummet över och under.
 *
 * Ytans form avgör ingenting, bara måtten. Därför byter bordet aldrig storlek i ett steg när ytan ändras lite.
 *
 * `synfalt` är kamerans synfält på höjden i grader, och `skala` är antalet CSS-punkter per punkt i bilden.
 */
export function utsnitt({ bredd, hojd }: Ytmatt, k: Kamera): { synfalt: number; skala: number } {
  const franBredden = Math.max(bredd / k.bild.bredd, Math.min(bredd, TELEFON) / ringarnasBredd(k));
  const skala = Math.min(hojd / k.bild.hojd, franBredden);
  return { synfalt: (2 * Math.atan(hojd / 2 / (skala * k.brannvidd)) * 180) / Math.PI, skala };
}

/** Var på ytan en punkt syns, i CSS-punkter från övre vänstra hörnet. `null` om punkten ligger bakom kameran. */
export function tillSkarm(p: Punkt, yta: Ytmatt, k: Kamera): { x: number; y: number } | null {
  const bild = tillBild(p, k);
  if (!bild) return null;
  const { skala } = utsnitt(yta, k);
  return { x: yta.bredd / 2 + (bild.x - k.mitt.x) * skala, y: yta.hojd / 2 + (bild.y - k.mitt.y) * skala };
}
