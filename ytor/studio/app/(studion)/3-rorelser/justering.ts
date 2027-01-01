// Reglerna för Justera: vem som får läget, dragen som är gjorda, och när ett drag stoppas. Ren räkning utan webbläsare.
//
// Källan ändras aldrig. Varje drag ger ett nytt läge i historiken, så Ångra är att gå tillbaka till det förra.
import { kameraram } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Samre, Utfall } from '@scout/innehall-rigg/matjustering';
import type { Andring, Rorelse, Ruta } from '@scout/innehall-rorelser/format';
import { type frihet, justera, strackt } from '@scout/innehall-rorelser/justera';
import type { Klipp } from './karta.ts';

export type Tre = readonly [number, number, number];
export type Del = 'hand' | 'blick';
/** `sida` är null för blicken. `tid` är sekunder in i rörelsen och `flytt` meter i bordets riktningar. */
export type Drag = { readonly del: Del; readonly sida: 'R' | 'L' | null; readonly tid: number; readonly flytt: Tre; readonly huvud: boolean };
/**
 * `kallan`: inget är ändrat. `blev`: draget gick, och `cm` är så långt från källan det blev av `begart`. `nar-inte`: mindre än
 * hälften av draget blev av, för armen eller blicken räcker inte. `tar-emot`: samma sak, men armen är inte sträckt: filten, skon eller
 * något annat tar emot. `stoppat`: draget las inte på, och `regel` säger vad som hade blivit sämre. `last`: handen eller blicken får
 * inte flyttas vid den här tiden. `del` är det draget gällde, och null utan drag.
 */
export type Besked = {
  readonly slag: 'kallan' | 'blev' | 'nar-inte' | 'tar-emot' | 'stoppat' | 'last'; readonly cm: number; readonly begart: number;
  readonly regel: Samre['regel'] | null; readonly del: Del | null;
};

/** Ett läge: dragen, rörelsen med dem på, och vad som blev av vart och ett, i samma ordning. Utan drag är rörelsen källan själv. */
export type Justering = { readonly drag: readonly Drag[]; readonly rorelse: Rorelse; readonly utfall: readonly Utfall[]; readonly besked: Besked };
/** Källan först, och sedan ett läge per drag. Aldrig tom. */
export type Historik = readonly [Justering, ...Justering[]];
export type Frihet = ReturnType<typeof frihet>;

/** Så länge tonas ett drag in, och lika länge ut, i sekunder. */
const VARAR = 0.3;
/** Mindre än så här, i meter, är inget drag. */
const INGET = 0.0001;
/** Blir det mindre än så här av ett drag når det inte. Samma gräns som i mätningen på dockan. */
const RACKER = 0.5;
/** Så fri ska handen vara. Är den bara nästan fri ser det ut som att armen tar emot, fast det är rutan bredvid som ligger fast. */
const FRI = 0.99;

const KALLAN: Besked = { slag: 'kallan', cm: 0, begart: 0, regel: null, del: null };
export const LAST: Besked = { ...KALLAN, slag: 'last' };

const plus = (a: Tre, b: Tre, andel = 1): Tre => [a[0] + b[0] * andel, a[1] + b[1] * andel, a[2] + b[2] * andel];
const langd = (a: Tre): number => Math.hypot(...a);

/** Ett hål har inget klipp att skicka in, och får 'nej'. */
export function farJusteras(klipp: Klipp | null): 'ja' | 'film' | 'nej' {
  if (!klipp || klipp.val === 'bortvald') return 'nej';
  return klipp.metod === 'film' ? 'film' : 'ja';
}

export const kanFlyttas = (fri: Frihet, sida: Drag['sida'], nr: number): boolean => (fri[sida ?? 'blick'][nr] ?? 0) >= FRI;

/** Rutan närmast `nr` där handen eller blicken går att flytta. Null när den är låst i hela rörelsen. */
export function narmastFria(fri: Frihet, sida: Drag['sida'], nr: number): number | null {
  const fria = [...fri[sida ?? 'blick'].keys()].filter((n) => kanFlyttas(fri, sida, n));
  return fria.toSorted((a, b) => Math.abs(a - nr) - Math.abs(b - nr))[0] ?? null;
}

/** Rutan som läget öppnas på: mitt i den längsta biten där höger hand går att flytta. Annars vänster, sedan blicken, och sist början. */
export function forstaRutan(fri: Frihet): number {
  for (const sida of ['R', 'L', null] as const) {
    let bast = { fran: 0, antal: 0 };
    let fran = 0;
    for (const nr of fri[sida ?? 'blick'].keys()) {
      if (!kanFlyttas(fri, sida, nr)) fran = nr + 1;
      else if (nr + 1 - fran > bast.antal) bast = { fran, antal: nr + 1 - fran };
    }
    if (bast.antal > 0) return bast.fran + Math.floor(bast.antal / 2);
  }
  return 0;
}

/** Ett drag på skärmen som en flytt i kamerans plan. `meter` är en CSS-punkts längd där handen är, ur uppspelarens `punkt`. */
export function franSkarmen(dx: number, dy: number, meter: number): Tre {
  const { hoger, upp } = kameraram(MATT.kamera);
  return plus(plus([0, 0, 0], hoger, dx * meter), upp, -dy * meter);
}

export const borjan = (kalla: Rorelse): Historik => [{ drag: [], rorelse: kalla, utfall: [], besked: KALLAN }];
export const nuet = (historik: Historik): Justering => historik.at(-1)!;
/** Utan det senaste draget. Källan är alltid kvar. */
export function angra(historik: Historik): Historik {
  const [kallan, ...lagen] = historik;
  return [kallan, ...lagen.slice(0, -1)];
}

const sammaStalle = (a: Drag, b: Drag): boolean => a.del === b.del && a.sida === b.sida && a.tid === b.tid && a.huvud === b.huvud;

/** Ett nytt drag på samma ställe slås ihop med det förra och börjar från det som blev. Det läggs sist, så att de andra står kvar. */
function medDraget({ drag, utfall }: Justering, nytt: Drag): readonly Drag[] {
  const plats = drag.findIndex((ett) => sammaStalle(ett, nytt));
  const forra = drag[plats];
  const flytt = forra ? plus(nytt.flytt, forra.flytt, utfall[plats]!.andel) : nytt.flytt;
  return [...drag.filter((ett) => ett !== forra), ...(langd(flytt) < INGET ? [] : [{ ...nytt, flytt }])];
}

const andringen = ({ del, sida, tid, flytt, huvud }: Drag): Andring => ({ del, sida, tid, varar: VARAR, flytt, huvud });

/** Läget med draget på, innan något är mätt. Så ser det ut medan man drar. Samma räkning gäller sedan draget släpps. */
export function prova(kalla: Rorelse, historik: Historik, nytt: Drag): Pick<Justering, 'drag' | 'rorelse'> {
  const drag = medDraget(nuet(historik), nytt);
  const rorelse = justera(kalla, drag.map(andringen), { id: 'justerad', version: 1, namn: kalla.namn }, MATT);
  return { drag: rorelse === kalla ? [] : drag, rorelse };
}

/** Hur stor del av just det här draget som syns i spåret, mot läget före. */
function kom({ del, sida, tid, flytt }: Drag, fore: Rorelse, efter: Rorelse): { readonly andel: number; readonly langt: number } {
  const nr = Math.round(tid * fore.bilderPerSekund);
  const punkt = ({ [sida ?? 'R']: arm, g }: Ruta): readonly number[] => (del === 'hand' ? arm.w : g);
  const [a, b] = [fore, efter].map(({ spar }) => punkt(spar.frames[nr]!)) as [readonly number[], readonly number[]];
  const d: Tre = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  return { andel: (d[0] * flytt[0] + d[1] * flytt[1] + d[2] * flytt[2]) / langd(flytt) ** 2, langt: langd(d) };
}

/**
 * Lägger på ett drag som är släppt. `mat` mäter på dockan. Gör draget en hand sämre än i källan, eller rör det ingenting, är
 * historiken densamma som förut, och beskedet säger varför.
 */
export function laggPa(
  kalla: Rorelse,
  historik: Historik,
  nytt: Drag,
  mat: (fore: Rorelse, efter: Rorelse) => readonly Utfall[],
): { readonly historik: Historik; readonly besked: Besked } {
  const fore = nuet(historik);
  if (langd(nytt.flytt) < INGET) return { historik, besked: fore.besked };
  const ny = prova(kalla, historik, nytt);
  const utfall = ny.rorelse === kalla ? [] : mat(kalla, ny.rorelse);
  const samre = utfall.flatMap((ett) => ett.samre)[0];
  if (samre) return { historik, besked: { ...KALLAN, slag: 'stoppat', regel: samre.regel, del: nytt.del } };

  const mitt = utfall[ny.drag.findIndex((ett) => sammaStalle(ett, nytt))];
  const { andel, langt } = kom(nytt, fore.rorelse, ny.rorelse);
  const gick = andel >= RACKER;
  // Gick draget i spåret men inte på dockan är det hennes arm som är för kort.
  const armen = gick || nytt.sida === null || strackt(kalla, ny.rorelse, nytt.sida);
  const nar = gick && (mitt?.racker ?? true);
  const slag = !nar ? (armen ? 'nar-inte' : 'tar-emot') : ny.drag.length === 0 ? 'kallan' : 'blev';
  const besked: Besked = { slag, cm: mitt ? langd(mitt.blev) * 100 : 0, begart: slag === 'kallan' ? 0 : langd(mitt?.begart ?? nytt.flytt) * 100, regel: null, del: nytt.del };
  return { historik: langt < INGET ? historik : [...historik, { ...ny, utfall, besked }], besked };
}
