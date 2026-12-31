// Ett nytt kort ur samma film: kortspåret till ett annat mål, och hur långt handen ska flyttas i varje ruta. Bara räkning.
//
// Förlagorna är casino 27cce132d, filmen/efterarbete/kortfoljd.ts, och games dbeffa6, studio/server/filmplan.ts. Fingret läses
// ur rörelsen och inte ur bilden, så varken hudfärg eller bildstorlek spelar någon roll.
import type { Bordsmatt, Fyrhorning, Punkt } from '@scout/innehall-bord/format';
import { tillBild } from '@scout/innehall-bord/geometri';
import type { Rorelse, Ruta } from '@scout/innehall-rorelser/format';
import { flyttaKort, type Kortmal } from '@scout/innehall-rorelser/harled';
import type { Filmklipp, Kortspar } from './format.ts';
import { kortsparUrKnutar, type Knutled } from './kortspar.ts';
import { rorelserutaVid } from './tagning.ts';

export type Bildpunkt = readonly [x: number, y: number];

/** Högra handen i en ruta av klippet, i filmens punkter: där den är i källan, och hur långt den ska flyttas. */
export type Handlage = {
  /** Handens 21 punkter, handleden först. */
  readonly hand: readonly Bildpunkt[];
  readonly armbage: Bildpunkt;
  readonly flytt: Bildpunkt;
};

export type Kortfilm = {
  readonly rorelse: Rorelse;
  readonly spar: Kortspar;
  /** En per ruta i klippet. */
  readonly hand: readonly Handlage[];
  /** Den längsta flytten, i kamerans punkter. */
  readonly langst: number;
};

/** Tummens och fingrarnas toppar bland handens punkter. */
const TOPPAR = [4, 8, 12, 16, 20] as const;

/** Fingertoppen som är närmast kortets mitt. */
function narmastKortet({ R, card }: Ruta): number {
  const avstand = (topp: number): number => Math.hypot(...R.p[topp]!.map((x, i) => x - card!.c[i]!));
  return TOPPAR.reduce((a, b) => (avstand(b) < avstand(a) ? b : a));
}

/** Kortet som syns i en ruta av klippet. Två kort syns aldrig samtidigt i ett spår. */
const kortet = ({ drag }: Kortspar, ruta: number): Fyrhorning | null => drag.find(({ rutor }) => rutor[ruta])?.rutor[ruta] ?? null;

/**
 * `kalla` är rörelsen som filmen följer, och knutarnas rörelserutor räknas i den. Kastar en mening när målet behöver egen film.
 * Källan ändras aldrig. Handen är flyttad 0 i källans ändar. Delas given medan handen är flyttad slutar det ena ledet och börjar
 * det andra med samma flytt.
 */
export function kortUrFilm(
  kalla: Rorelse,
  mal: Kortmal,
  led: Knutled,
  klipp: Pick<Filmklipp, 'bild' | 'utsnitt' | 'bilderPerSekund'>,
  krav: { readonly matt: Bordsmatt; readonly langstaFlytt: number },
): Kortfilm {
  const { matt, langstaFlytt } = krav;
  const { bild, utsnitt, bilderPerSekund } = klipp;
  const rorelse = flyttaKort(kalla, mal, matt);
  const spar = kortsparUrKnutar(rorelse.spar, led, bilderPerSekund);
  const kallspar = kortsparUrKnutar(kalla.spar, led, bilderPerSekund);
  // Visar ledet landningen utan en knut där vet ingen vilken filmruta som visar släppet.
  const landning = kalla.landning!;
  const visarLandningen = led.knutar[0]!.rorelseruta <= landning && led.knutar.at(-1)!.rorelseruta >= landning;
  if (visarLandningen && !led.knutar.some(({ rorelseruta }) => rorelseruta === landning)) {
    throw new Error(`Ledet har ingen knut i rutan där kortet i ${kalla.namn} landar.`);
  }

  const kamerapunkt = (p: readonly number[]): Bildpunkt => {
    const punkt = tillBild([p[0]!, p[1]!, p[2]!] satisfies Punkt, matt.kamera);
    if (!punkt) throw new Error(`${mal.namn} hamnar bakom kameran.`);
    return [punkt.x, punkt.y];
  };
  // Punkterna räknas från mitten av den första, så bildens kant ligger en halv punkt utanför. Samma räkning som i filmytan.
  const filmpunkt = ([x, y]: Bildpunkt): Bildpunkt => [
    ((x - (utsnitt.x - 0.5)) * bild.bredd) / utsnitt.bredd - 0.5,
    ((y - (utsnitt.y - 0.5)) * bild.hojd) / utsnitt.hojd - 0.5,
  ];
  const iBilden = ([x, y]: Bildpunkt): boolean => x >= -0.5 && x <= bild.bredd - 0.5 && y >= -0.5 && y <= bild.hojd - 0.5;

  const topp = narmastKortet(kalla.spar.frames[landning]!);
  let langst = 0;
  const hand = Array.from({ length: led.sista - led.forsta + 1 }, (_, n): Handlage => {
    const ruta = rorelserutaVid(led.knutar, led.forsta + n)!;
    const [fore, efter] = [Math.floor(ruta), Math.ceil(ruta)];
    /** En punkt på högra armen mellan två av rörelsens rutor, i kamerans bild. */
    const armpunkt = ({ spar: { frames } }: Rorelse, las: (arm: Ruta['R']) => readonly number[]): Bildpunkt => {
      const [a, b] = [las(frames[fore]!.R), las(frames[efter]!.R)];
      return kamerapunkt(a.map((x, i) => x + (b[i]! - x) * (ruta - fore)));
    };
    const [fran, till] = [kalla, rorelse].map((en) => armpunkt(en, ({ p }) => p[topp]!)) as [Bildpunkt, Bildpunkt];
    const [dx, dy] = [till[0] - fran[0], till[1] - fran[1]];
    langst = Math.max(langst, Math.hypot(dx, dy));
    return {
      hand: kalla.spar.frames[fore]!.R.p.map((_punkt, i) => filmpunkt(armpunkt(kalla, ({ p }) => p[i]!))),
      armbage: filmpunkt(armpunkt(kalla, ({ e }) => e)),
      flytt: [(dx * bild.bredd) / utsnitt.bredd, (dy * bild.hojd) / utsnitt.hojd],
    };
  });
  if (!(langst <= langstaFlytt)) {
    throw new Error(`${mal.namn} ligger för långt från kortet i ${kalla.namn}: handen flyttas ${langst.toFixed(0)} punkter, och högst ${langstaFlytt} går.`);
  }

  for (const [n, { hand: punkter, flytt }] of hand.entries()) {
    // Det som ligger där källan har det syns redan i filmen, till exempel nästa kort i skon.
    const [horn, fore] = [kortet(spar, n), kortet(kallspar, n)];
    const flyttat = horn?.some((h, i) => h.some((x, j) => x !== fore?.[i]?.[j]));
    if (flyttat && !horn!.every((h) => iBilden(filmpunkt(kamerapunkt(h))))) throw new Error(`${mal.namn}: kortet hamnar utanför filmens bild.`);
    if (flytt[0] === 0 && flytt[1] === 0) continue;
    // En hand som källan inte har hel i bilden går inte heller att flytta in.
    if (!punkter.every((p) => iBilden(p) && iBilden([p[0] + flytt[0], p[1] + flytt[1]]))) {
      throw new Error(`${mal.namn}: handen hamnar utanför filmens bild.`);
    }
  }
  return { rorelse, spar, hand, langst };
}
