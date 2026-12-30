// Räkningen bakom Gammalt och nytt: avståndet mellan hand och kort, samma ruta på båda sidor och samma skala i två kameror.
// Bara räkning på spåren. Bilden mäts aldrig.
import { kameraram, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Givpar, Givruta, Givsida, Matning } from '../kontrakt.ts';
import type { Punkt } from '../provdocka/typer.ts';

/** Fingertopparna bland handens 21 punkter, tummen först. */
const TOPPAR = [4, 8, 12, 16, 20];

const skalar = (a: Punkt, b: Punkt): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const langs = (a: Punkt, b: Punkt, langd: number): Punkt => [a[0] + b[0] * langd, a[1] + b[1] * langd, a[2] + b[2] * langd];
const tvars = (a: Punkt, b: Punkt): Punkt => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const enhet = (a: Punkt): Punkt => langs([0, 0, 0], a, 1 / Math.hypot(...a));
const mellan = (a: Punkt, b: Punkt): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const inom = (tal: number, grans: number): number => Math.min(grans, Math.max(-grans, tal));

type Kortet = NonNullable<Givruta['kort']>;
/** Kortets två riktningar längs ytan, med längden 1. */
const axlar = ({ lang, fram }: Kortet): { langd: Punkt; bredd: Punkt } => ({ langd: enhet(lang), bredd: enhet(tvars(lang, fram)) });

/** Punkten på kortets yta som är närmast `p`. */
function paKortet(p: Punkt, kort: Kortet): Punkt {
  const { mitt } = kort;
  const { langd, bredd } = axlar(kort);
  const fran = langs(p, mitt, -1);
  const langsKortet = inom(skalar(fran, langd), MATT.kort.hojd / 2);
  return langs(langs(mitt, langd, langsKortet), bredd, inom(skalar(fran, bredd), MATT.kort.bredd / 2));
}

/** Spåret byter till nästa kort när det här har landat. Från landningen gäller därför kortet där det ligger. */
function kortet({ rutor, landning }: Givsida, ruta: number): Kortet {
  const kort = rutor.slice(Math.min(ruta, landning), landning + 1).find((en) => en.kort)?.kort;
  if (!kort) throw new Error('Given har inget kort att mäta mot.');
  return kort;
}

/** Hörnen på kortet som det mäts mot, i ordning runt det. */
export function kortetsHorn(sida: Givsida, ruta: number): readonly Punkt[] {
  const kort = kortet(sida, ruta);
  const { langd, bredd } = axlar(kort);
  const horn = ([a, b]: readonly [number, number]): Punkt =>
    langs(langs(kort.mitt, langd, (a * MATT.kort.hojd) / 2), bredd, (b * MATT.kort.bredd) / 2);
  return ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).map(horn);
}

/** Den närmaste fingertoppen och punkten på kortet som den är närmast. */
export function narmast(sida: Givsida, ruta: number): Matning & { readonly finger: Punkt; readonly kort: Punkt } {
  const rutan = sida.rutor[ruta];
  if (!rutan) throw new RangeError(`Rutan ${ruta} finns inte i given.`);
  const kort = kortet(sida, ruta);
  const alla = ([['höger', rutan.hoger], ['vänster', rutan.vanster]] as const).flatMap(([hand, punkter]) =>
    TOPPAR.map((nr) => {
      const finger = punkter[nr]!;
      const pa = paKortet(finger, kort);
      return { mm: mellan(finger, pa) * 1000, hand, finger, kort: pa };
    }),
  );
  return alla.reduce((a, b) => (b.mm < a.mm ? b : a));
}

export function mat(sida: Givsida, ruta: number): Matning {
  const { mm, hand } = narmast(sida, ruta);
  return { mm, hand };
}

/** Hur långt händerna är från varandra, i mm: den av de 42 punkterna som skiljer mest. */
export function skiljer(a: Givruta, b: Givruta): number {
  const par = [...a.hoger.map((p, i) => [p, b.hoger[i]!] as const), ...a.vanster.map((p, i) => [p, b.vanster[i]!] as const)];
  return Math.max(...par.map(([p, q]) => mellan(p, q))) * 1000;
}

/** Var en ruta på sidan finns: i vilken film, vilken av filmens rutor, och vilken av givens. */
export type Lage = { readonly led: number; readonly iFilmen: number; readonly iGiven: number };

/**
 * Lägger de två givarna i takt. Varje led börjar samtidigt på båda sidor, och ett kortare led väntar i sin sista ruta.
 * Skiljer takten räknas rutan om i tid, efter den högre. Rutan där två led möts hör till det senare.
 */
export function samkor({ gammal, ny }: Givpar): {
  rutor: number;
  takt: number;
  plats(ruta: number): { readonly gammal: Lage; readonly ny: Lage };
} {
  if (gammal.led.length !== ny.led.length || ny.led.length === 0) throw new Error('Givarna har olika många filmer och går inte att jämföra.');
  const takt = Math.max(gammal.bilderPerSekund, ny.bilderPerSekund);
  const sista = (sida: Givsida, led: number): number => sida.led[led]!.rutor - 1;
  const langder = ny.led.map((_, led) => Math.max(...[gammal, ny].map((sida) => Math.ceil((sista(sida, led) * takt) / sida.bilderPerSekund - 1e-9))));
  const rutor = langder.reduce((a, b) => a + b, 0) + 1;
  const lage = (sida: Givsida, led: number, iLedet: number): Lage => {
    const iFilmen = Math.min(sista(sida, led), Math.floor((iLedet * sida.bilderPerSekund) / takt + 1e-9));
    const fore = sida.led.slice(0, led).reduce((summa, ett) => summa + ett.rutor - 1, 0);
    return { led, iFilmen, iGiven: fore + iFilmen };
  };
  return {
    rutor,
    takt,
    plats(ruta) {
      if (!Number.isInteger(ruta) || ruta < 0 || ruta >= rutor) throw new RangeError(`Rutan ${ruta} finns inte. Sista rutan är ${rutor - 1}.`);
      let led = 0;
      let iLedet = ruta;
      while (led < langder.length - 1 && iLedet >= langder[led]!) iLedet -= langder[led++]!;
      return { gammal: lage(gammal, led, iLedet), ny: lage(ny, led, iLedet) };
    },
  };
}

/** Att flytta kameran bakåt är samma sak som att flytta allt den ser lika långt framåt. */
const forKameran = (kamera: Givsida['kamera'], punkt: Punkt): Punkt => langs(punkt, kameraram(kamera).fram, kamera.bakat);

/** Var i filmens bild en punkt syns, i kamerans punkter. */
export function iBilden(kamera: Givsida['kamera'], punkt: Punkt): { x: number; y: number } {
  const bild = tillBild(forKameran(kamera, punkt), kamera);
  if (!bild) throw new Error('Punkten ligger bakom kameran.');
  return bild;
}

/**
 * Den del av bilden som är `meter` bred på samma avstånd från kameran som `mitt`, med `mitt` i mitten. `form` är höjden delad
 * med bredden. Delen flyttas in i bilden när den ryms där, och är annars mitt i den.
 */
export function utsnitt(
  kamera: Givsida['kamera'],
  mitt: Punkt,
  meter: number,
  form = kamera.bild.hojd / kamera.bild.bredd,
): { x: number; y: number; bredd: number; hojd: number } {
  const { lage, fram } = kameraram(kamera);
  const djup = skalar(langs(forKameran(kamera, mitt), lage, -1), fram);
  const bredd = (meter * kamera.brannvidd) / djup;
  const hojd = bredd * form;
  const punkt = iBilden(kamera, mitt);
  const borjan = (mitten: number, langd: number, hela: number): number =>
    langd >= hela ? (hela - langd) / 2 : Math.min(hela - langd, Math.max(0, mitten - langd / 2));
  return { x: borjan(punkt.x, bredd, kamera.bild.bredd), y: borjan(punkt.y, hojd, kamera.bild.hojd), bredd, hojd };
}

/** Det en bild visar: `meter` av bordet på samma avstånd från kameran som `mitt`. */
export type Vy = { readonly mitt: Punkt; readonly meter: number };

/** Kamerans hela bild. Skalan gäller mitt på filten, där korten ligger, så att de är lika stora också i en annan kamera. */
export function helaBordet(kamera: Givsida['kamera']): Vy {
  const { mitt, bakkant, framkant } = MATT.filt;
  const { lage, fram } = kameraram(kamera);
  const djup = skalar(langs([mitt[0], 0, (bakkant + framkant) / 2], lage, -1), fram);
  return { mitt: langs(lage, fram, djup), meter: (kamera.bild.bredd * (djup + kamera.bakat)) / kamera.brannvidd };
}
