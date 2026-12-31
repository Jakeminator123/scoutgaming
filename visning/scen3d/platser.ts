// Ren räkning mellan bordet och skärmen: hur mycket av kamerans bild som ryms på en yta, och var en punkt på bordet hamnar.
// Varken three eller webbläsaren, så att sidan kan lägga knappar över ringarna med samma tal som scenen ritas med.
import type { Kamera, Punkt } from '@scout/innehall-bord/format';
import { kameraram, kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { HANDER, radkort } from '@scout/innehall-bord/platser';
import type { Skarmpunkt } from './typer.ts';

/** Ytans mått i CSS-punkter. */
export type Ytmatt = { readonly bredd: number; readonly hojd: number };

/** Upp till den här bredden räknas ytan som en telefon, i CSS-punkter. */
const TELEFON = 600;

/** Så mycket luft får det yttersta på bordet till ytans kant på en smal yta, i andel av bredden. */
const LUFT = 0.01;

/** Alla kort en spelare kan få. Från det elfte ligger de på varandra. */
const SPELARENS_KORT = Array.from({ length: 11 }, (_, i) => i + 1);

/** Räknas en gång per kamera, eftersom det är över tusen hörn och svaret alltid är detsamma. */
const bredder = new WeakMap<Kamera, number>();

/** Hur bred del av kamerans bild som måste synas för att alla ringar och alla händers kort ska synas hela, i bildens punkter. */
function bordetsBredd(k: Kamera): number {
  const kand = bredder.get(k);
  if (kand !== undefined) return kand;
  const { friRadie, mitt } = MATT.ringar;
  const punkter = [
    ...mitt.flatMap(([x, y, z]): Punkt[] => [[x - friRadie, y, z], [x + friRadie, y, z]]),
    ...Object.values(HANDER).flatMap((rad) => SPELARENS_KORT.flatMap((nr) => kortHorn(radkort(rad, nr)))),
  ];
  const utat = punkter.map((punkt) => Math.abs((tillBild(punkt, k)?.x ?? k.mitt.x) - k.mitt.x));
  const bredd = Math.min(k.bild.bredd, 2 * Math.max(...utat) * (1 + LUFT));
  bredder.set(k, bredd);
  return bredd;
}

/**
 * Hur kamerans bild läggs på ytan. Bildens mitt hamnar i ytans mitt. På en telefon fyller de sju platserna bredden,
 * med korten i alla fyra händer, och bildens sidor beskärs. På en bredare yta är bordet minst så stort som på den bredaste telefonen, och mer av sidorna syns
 * tills hela bilden ryms. Bilden är aldrig högre än ytan, och är den lägre syns mer av rummet över och under.
 *
 * Ytans form avgör ingenting, bara måtten. Därför byter bordet aldrig storlek i ett steg när ytan ändras lite.
 *
 * `synfalt` är kamerans synfält på höjden i grader, och `skala` är antalet CSS-punkter per punkt i bilden.
 */
export function utsnitt({ bredd, hojd }: Ytmatt, k: Kamera): { synfalt: number; skala: number } {
  const franBredden = Math.max(bredd / k.bild.bredd, Math.min(bredd, TELEFON) / bordetsBredd(k));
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

/** Som `tillSkarm`, och hur lång en CSS-punkt är i meter där punkten är. Så räknas ett drag på skärmen om till en flytt. */
export function skarmpunkt(p: Punkt, yta: Ytmatt, k: Kamera): Skarmpunkt | null {
  const plats = tillSkarm(p, yta, k);
  if (!plats) return null;
  const { lage, fram } = kameraram(k);
  const djup = fram.reduce((summa, x, i) => summa + x * (p[i]! - lage[i]!), 0);
  return { ...plats, meter: djup / (k.brannvidd * utsnitt(yta, k).skala) };
}
