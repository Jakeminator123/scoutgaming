// Kortets fyra hörn i varje ruta av filmen, räknade ur rörelsen som filmen följer. Bara räkning. Förlagan är casino 27cce132d,
// filmen/efterarbete/kortlager.ts (kortlagretsTakt).
import type { Fyrhorning } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import type { Spelkort } from '@scout/innehall-rorelser/format';
import type { Kortspar } from './format.ts';

/** En ruta i filmen och rutan i rörelsen som den visar. Båda räknas från 0. */
export type Stodpunkt = { readonly filmruta: number; readonly rorelseruta: number };

/** Hoppar kortet längre än så här mellan två rutor är det nästa kort ur skon, i meter. Samma gräns som i dockspelaren. */
const ANNAT_KORT = 0.15;

type Vektor = readonly [number, number, number];
const vektor = (v: readonly number[]): Vektor => [v[0]!, v[1]!, v[2]!];
const kryss = (a: Vektor, b: Vektor): Vektor => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const enhet = (v: Vektor): Vektor => {
  const langd = Math.hypot(...v) || 1;
  return [v[0] / langd, v[1] / langd, v[2] / langd];
};
const mellan = (a: readonly number[], b: readonly number[], andel: number): number[] => a.map((x, i) => x + (b[i]! - x) * andel);

/**
 * Hörnen i kortHorn:s ordning, sett på framsidan. Samma räkning som `hornen` i visning/scen3d/dockspelare.ts: ändras den ena
 * ändras den andra. `at` är 1 när långsidan `l` pekar mot kortets överkant, annars -1.
 */
function hornen(kort: Spelkort, at: 1 | -1): Fyrhorning {
  const { bredd, hojd, tjocklek } = MATT.kort;
  const mitt = vektor(kort.c);
  const langs = enhet(vektor(kort.l));
  const tvars = enhet(kryss(langs, vektor(kort.n)));
  const horn = (sida: number, langd: number): [number, number, number] => {
    const axel = (i: 0 | 1 | 2): number => mitt[i] + (at * (sida * bredd * tvars[i] + langd * hojd * langs[i])) / 2;
    // Spåret har kortets mitt, och hörnen är dess undersida.
    return [axel(0), axel(1) - tjocklek / 2, axel(2)];
  };
  const alla = [horn(-1, -1), horn(1, -1), horn(1, 1), horn(-1, 1)] as const;
  // Kortet är stelt, så är ett hörn under filten lyfts hela kortet.
  const upp = Math.max(0, -Math.min(...alla.map(([, y]) => y)));
  for (const ett of alla) ett[1] += upp;
  return alla;
}

type Dragning = { readonly at: 1 | -1 };

/** Vilket kort varje ruta i rörelsen visar. Ett kort som varit borta och är kvar på samma ställe är samma kort. */
function delaIKort(kort: readonly (Spelkort | null)[]): readonly (Dragning | null)[] {
  const grupper: Spelkort[][] = [];
  let forra: Spelkort | null = null;
  const nr = kort.map((ett) => {
    if (!ett) return null;
    if (!forra || Math.hypot(...ett.c.map((x, i) => x - forra!.c[i]!)) > ANNAT_KORT) grupper.push([]);
    forra = ett;
    grupper.at(-1)!.push(ett);
    return grupper.length - 1;
  });
  // På bordet pekar kortets överkant bort från spelarna, var det än ligger. Hållet läses där kortet är som lägst.
  const dragningar = grupper.map((grupp): Dragning => {
    const lagst = grupp.reduce((a, b) => (b.c[1]! <= a.c[1]! ? b : a));
    return { at: lagst.l[2]! < 0 ? 1 : -1 };
  });
  return nr.map((n) => (n === null ? null : dragningar[n]!));
}

/**
 * `kort` är kortet i varje ruta av rörelsen, och `takt` säger vilken filmruta som visar vilken ruta av den, rakt emellan. Filmens
 * och rörelsens bilder per sekund behöver alltså inte vara lika. Utanför stödpunkterna och rörelsen finns inget kort.
 */
export function kortsparUr(
  kort: readonly (Spelkort | null)[],
  takt: readonly [Stodpunkt, Stodpunkt],
  film: { readonly rutor: number; readonly bilderPerSekund: number },
): Kortspar {
  const [a, b] = takt;
  if (!(b.filmruta > a.filmruta)) throw new Error('Den andra stödpunkten ska ligga senare i filmen än den första.');
  const dragningar = delaIKort(kort);
  const vid = (filmruta: number): { readonly dragning: Dragning; readonly horn: Fyrhorning } | null => {
    if (filmruta < a.filmruta || filmruta > b.filmruta) return null;
    const ruta = a.rorelseruta + ((b.rorelseruta - a.rorelseruta) * (filmruta - a.filmruta)) / (b.filmruta - a.filmruta);
    const [fore, efter] = [Math.floor(ruta), Math.ceil(ruta)];
    const narmast = Math.round(ruta);
    const dragning = dragningar[narmast];
    const kortet = kort[narmast];
    if (!dragning || !kortet) return null;
    // Mellan två olika kort, eller ett kort och inget, gäller den närmaste rutan.
    if (dragningar[fore] !== dragningar[efter]) return { dragning, horn: hornen(kortet, dragning.at) };
    const [fran, till] = [kort[fore]!, kort[efter]!];
    const andel = ruta - fore;
    const lage = { c: mellan(fran.c, till.c, andel), l: mellan(fran.l, till.l, andel), n: mellan(fran.n, till.n, andel) };
    return { dragning, horn: hornen(lage, dragning.at) };
  };
  const rutor = Array.from({ length: film.rutor }, (_, n) => vid(n));
  const synliga = [...new Set(rutor.flatMap((ruta) => ruta?.dragning ?? []))];
  return {
    form: 1,
    bilderPerSekund: film.bilderPerSekund,
    drag: synliga.map((dragning, i) => ({ nr: i + 1, rutor: rutor.map((ruta) => (ruta?.dragning === dragning ? ruta.horn : null)) })),
  };
}

/** Hörnen för kort nummer `nr` i en ruta av filmen. Null när kortet inte syns där, och utanför klippet. */
export function kortIRuta(spar: Kortspar, nr: number, ruta: number): Fyrhorning | null {
  return spar.drag.find((ett) => ett.nr === nr)?.rutor[ruta] ?? null;
}
