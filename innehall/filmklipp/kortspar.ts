// Kortets fyra hörn i varje ruta av filmen, räknade ur rörelsen som filmen följer. Bara räkning. Förlagan är casino 27cce132d,
// filmen/efterarbete/kortlager.ts (kortlagretsTakt). Spåret säger var ett kort syns, aldrig valör eller plats: korten på
// bordet kommer ur spelet, med eller utan spår.
import type { Fyrhorning } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import type { Spar, Spelkort } from '@scout/innehall-rorelser/format';
import type { Kortspar } from './format.ts';
import { rorelserutaVid } from './tagning.ts';

/** En ruta i filmen och rutan i rörelsen som den visar. Båda räknas från 0. */
export type Stodpunkt = { readonly filmruta: number; readonly rorelseruta: number };

/** Ledets rutor i tagningen, och knutarna. Ett `Snittled` duger som det är. */
export type Knutled = { readonly forsta: number; readonly sista: number; readonly knutar: readonly Stodpunkt[] };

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

/** `tid` säger vilken ruta av rörelsen en filmruta visar, och får ha decimaler. Null betyder att filmrutan inte har något kort. */
function raknaSpar(
  kort: readonly (Spelkort | null)[],
  tid: (filmruta: number) => number | null,
  film: { readonly rutor: number; readonly bilderPerSekund: number },
): Kortspar {
  const dragningar = delaIKort(kort);
  const vid = (filmruta: number): { readonly dragning: Dragning; readonly horn: Fyrhorning } | null => {
    const ruta = tid(filmruta);
    if (ruta === null) return null;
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
  return raknaSpar(kort, (filmruta) => rorelserutaVid(takt, filmruta), film);
}

/** Tre tal var, och två riktningar som inte är noll och inte pekar längs samma linje. */
function garAttRakna({ c, l, n }: Spelkort): boolean {
  if (![c, l, n].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) return false;
  return Math.hypot(...kryss(enhet(vektor(l)), enhet(vektor(n)))) > 1e-6;
}

function provaKnutar({ forsta, sista, knutar }: Knutled, rutor: number): void {
  const [start, slut] = [knutar[0], knutar.at(-1)];
  if (!start || !slut || knutar.length < 2) throw new Error('Ledet har färre än två knutar. Utan dem finns inget kortspår.');
  if (!knutar.every((knut) => [knut.filmruta, knut.rorelseruta].every((ruta) => Number.isSafeInteger(ruta) && ruta >= 0))) {
    throw new Error('Knutarna ska vara hela rutor, räknade från 0.');
  }
  const okar = knutar.every((knut, i) => {
    const forra = knutar[i - 1];
    return !forra || (knut.filmruta > forra.filmruta && knut.rorelseruta > forra.rorelseruta);
  });
  if (!okar) throw new Error('Knutarna ska öka i både film och rörelse.');
  if (start.filmruta !== forsta || slut.filmruta !== sista) throw new Error('Knutarna ska börja och sluta i ledets ändar.');
  if (slut.rorelseruta >= rutor) throw new Error('Knutarna pekar utanför rörelsen.');
}

/**
 * Kortspåret för klippet som ledet blir. Klippets ruta 0 är ledets första, och knutarnas rörelserutor räknas i `spar`. Ett kort
 * som rörelsen säger är dolt finns inte i spåret. Kastar en mening när något inte stämmer: hellre inget spår än en gissad plats.
 */
export function kortsparUrKnutar(spar: Pick<Spar, 'frames' | 'synligt'>, led: Knutled, bilderPerSekund: number): Kortspar {
  const { frames, synligt } = spar;
  provaKnutar(led, frames.length);
  const kort = frames.map(({ card }, n) => (card && synligt?.[n] !== false ? card : null));
  const fel = kort.findIndex((ett) => ett && !garAttRakna(ett));
  if (fel >= 0) throw new Error(`Kortet i rörelsens ruta ${fel} har ett läge som inte går att räkna med.`);
  const film = { rutor: led.sista - led.forsta + 1, bilderPerSekund };
  return raknaSpar(kort, (ruta) => rorelserutaVid(led.knutar, led.forsta + ruta), film);
}

/** Hörnen för kort nummer `nr` i en ruta av filmen. Null när kortet inte syns där, och utanför klippet. */
export function kortIRuta(spar: Kortspar, nr: number, ruta: number): Fyrhorning | null {
  return spar.drag.find((ett) => ett.nr === nr)?.rutor[ruta] ?? null;
}
