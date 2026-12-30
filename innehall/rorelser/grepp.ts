// Vilken hand som bär kortet i varje ruta, och hur fri varje arm och blicken är att flytta. Intern: används bara av justera.ts.
//
// En fast ruta är källans. Runt den växer friheten mjukt, så att handen inte rycker.
import type { Bordsmatt } from '@scout/innehall-bord/format';
import type { Sida } from './flytt.ts';
import type { Rorelse, Sak, Spelkort } from './format.ts';
import { mjuk } from './omvag.ts';

/** En hand rör en sak när någon av dess punkter är så här nära, i meter. Skattat. */
const ROR = 0.015;
/** Så många sekunder från en fast ruta är handen helt fri. Skattat. */
const TILL_FRI = 0.25;

type Vektor = readonly number[];
type Bar = { readonly sida: Sida; readonly fran: number; readonly till: number };

export type Grepp = {
  /** Om handen bär kortet i rutan. Då följer kortet med när handen flyttas. Ett kort som inte syns bär ingen. */
  bar(sida: Sida, n: number): boolean;
  /** Per ruta, från 0 där källan gäller till 1 där det går att flytta helt. */
  readonly fri: Readonly<Record<Sida | 'blick', readonly number[]>>;
};

const enhet = (v: Vektor): Vektor => v.map((x) => x / Math.hypot(...v));
const langs = (d: Vektor, axel: Vektor): number => Math.abs(d[0]! * axel[0]! + d[1]! * axel[1]! + d[2]! * axel[2]!);
const utanfor = (...over: readonly number[]): number => Math.hypot(...over.map((x) => Math.max(0, x)));

/** Hur långt en punkt är från kortet, räknat i kortets egna axlar. */
function tillKort(p: Vektor, { c, l, n }: Pick<Spelkort, 'c' | 'l' | 'n'>, { kort }: Bordsmatt, tjocklek = kort.tjocklek): number {
  const [a, b] = [enhet(l), enhet(n)];
  const tvars = [b[1]! * a[2]! - b[2]! * a[1]!, b[2]! * a[0]! - b[0]! * a[2]!, b[0]! * a[1]! - b[1]! * a[0]!];
  const d = p.map((x, i) => x - c[i]!);
  return utanfor(langs(d, tvars) - kort.bredd / 2, langs(d, a) - kort.hojd / 2, langs(d, b) - tjocklek / 2);
}

/** Hur långt en punkt är från en sak på bordet. En bunt kort är ett tjockt kort, och allt annat en stapel marker. */
function tillSak(p: Vektor, { slag, c, antal, yaw = 0 }: Sak, matt: Bordsmatt): number {
  if (slag === 'kortbunt') {
    const hojd = antal * matt.kort.tjocklek;
    return tillKort(p, { c: [c[0]!, c[1]! + hojd / 2, c[2]!], l: [Math.sin(yaw), 0, Math.cos(yaw)], n: [0, 1, 0] }, matt, hojd);
  }
  const over = p[1]! - c[1]!;
  return utanfor(Math.hypot(p[0]! - c[0]!, p[2]! - c[2]!) - matt.marker.radie, over - antal * matt.marker.hojd, -over);
}

/** Vem som bär kortet, från och till vilken ruta. Kort som ligger i skon eller på bordet bärs inte. */
function barandet({ kort, landning, handbyte, spar: { frames, leavesShoe: ur } }: Rorelse): readonly Bar[] {
  const sist = frames.length - 1;
  const bar: Bar[] = [];
  if (landning !== null && kort !== null) {
    const forst = ur !== undefined && ur < landning ? ur : null;
    if (handbyte !== null) {
      bar.push({ sida: 'L', fran: forst !== null && forst < handbyte ? forst : 0, till: handbyte }, { sida: 'R', fran: handbyte, till: landning });
    } else if (forst !== null) bar.push({ sida: 'L', fran: forst, till: landning });
    else bar.push({ sida: 'R', fran: 0, till: landning });
  }
  // Nästa kort ur skon, eller ett kort som dras utan att läggas.
  if (ur !== undefined && (landning === null || ur >= landning)) bar.push({ sida: 'L', fran: ur, till: sist });
  return bar;
}

export function greppen(rorelse: Rorelse, matt: Bordsmatt): Grepp {
  const { kort, landning, handbyte, bilderPerSekund, spar } = rorelse;
  const { frames, synligt } = spar;
  const bararna = barandet(rorelse);
  // Ett kort som spåret säger inte syns räknas som borta, också när rutan har kvar det.
  const syns = (n: number): boolean => synligt?.[n] !== false;
  const kortet = (n: number): Spelkort | null | undefined => (syns(n) ? frames[n]!.card : null);
  const bar = (sida: Sida, n: number): boolean => syns(n) && bararna.some((b) => b.sida === sida && n >= b.fran && n <= b.till);
  const lagt = kort !== null && landning !== null ? kortet(landning) : null;
  const alltid = (n: number): boolean => n === 0 || n === frames.length - 1 || n === handbyte;

  const ror = (sida: Sida, n: number, sak: Spelkort | null | undefined): boolean =>
    !!sak && frames[n]![sida].p.some((p) => tillKort(p, sak, matt) <= ROR);
  const fastArm = (sida: Sida) => (n: number): boolean => {
    const annan = sida === 'R' ? 'L' : 'R';
    if (alltid(n) || bararna.some((b) => b.sida === sida && (n === b.fran || n === b.till))) return true;
    const { bord = [], [sida]: arm } = frames[n]!;
    // Den som bär kortet är fri, om inte den andra handen också rör det.
    if (ror(bar(sida, n) ? annan : sida, n, kortet(n))) return true;
    // Det lagda kortet ligger kvar också när spåret har gått över till nästa kort.
    if (landning !== null && n > landning && ror(sida, n, lagt)) return true;
    return bord.some((sak) => arm.p.some((p) => tillSak(p, sak, matt) <= ROR));
  };

  const tona = TILL_FRI * bilderPerSekund;
  const frihet = (fast: (n: number) => boolean): readonly number[] => {
    const fasta = frames.map((_, n) => fast(n));
    // Första och sista rutan är alltid fasta, så det finns en åt varje håll.
    return fasta.map((_, n) => mjuk(n - fasta.lastIndexOf(true, n), 0, tona) * mjuk(fasta.indexOf(true, n) - n, 0, tona));
  };
  return { bar, fri: { R: frihet(fastArm('R')), L: frihet(fastArm('L')), blick: frihet(alltid) } };
}
