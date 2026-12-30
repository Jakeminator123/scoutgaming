// Söker den minsta omvägen runt insatsringarna för ett kort på väg till sin plats. Intern: används av harled.ts,
// och kortets skugga, ringarnas gräns och den mjuka kurvan också av justeringen.
//
// Omvägen räknas ur bordets mått. Games har den som utskrivna tal per plats, och de följer inte med när platserna ändras.
import type { Bordsmatt, Punkt } from '@scout/innehall-bord/format';
import type { Spelkort } from './format.ts';

/** Kortets plats är avrundad till en tiondels millimeter. Så här mycket får den brista. */
export const MARGINAL = 0.0005;
/** Ett kort som är högre upp än så här går över en annan plats insats. */
export const OVER_INSATSEN = 0.01;
const RIKTNINGAR = 24;
const STEG = 0.004;
const STORST = 0.16;
/** Så många rutor före landningen är omvägen som störst. Med färre än fyra hinner handen inte bromsa in mot målet. */
const TOPPAR = [4, 5, 6, 7];
/** Omvägen börjar vid handbytet eller så här många rutor senare. */
const STARTER = [0, 4];

/** En ruta fram till landningen: kortet och handleden, redan flyttade mot målet. */
export type Vagruta = { readonly kort: Spelkort | null | undefined; readonly handled: readonly number[] };

/** Hur långt åt sidan kortet går i en ruta, i filtens plan. */
export type Avvikelse = readonly [x: number, z: number];

export type Vagkrav = {
  /** Handbytets ruta. Före den och i den är omvägen noll. */
  readonly start: number;
  /** Målets storlek: 1 är ett kort i full storlek. */
  readonly skala: number;
  /** Den egna ringen räknat från 0, som kortet aldrig får gå över. Null för dealerns kort. */
  readonly egen: number | null;
  readonly matt: Bordsmatt;
};

/** Från 0 vid `fran` till 1 vid `till`, mjukt i båda ändar. */
export function mjuk(n: number, fran: number, till: number): number {
  const u = Math.min(1, Math.max(0, (n - fran) / (till - fran)));
  return u * u * (3 - 2 * u);
}

/** Kortets fyra hörn i ordning, sedda rakt uppifrån, och hur högt dess lägsta punkt är. */
export function skugga({ c, l, n }: Spelkort, skala: number, { kort }: Bordsmatt): { horn: Avvikelse[]; lagst: number } {
  const [lx, ly, lz] = l as [number, number, number];
  const [nx, ny, nz] = n as [number, number, number];
  const kors: Punkt = [ny * lz - nz * ly, nz * lx - nx * lz, nx * ly - ny * lx];
  const langs = (kort.hojd * skala) / 2 / Math.hypot(lx, ly, lz);
  const tvars = (kort.bredd * skala) / 2 / Math.hypot(...kors);
  const horn = (a: number, b: number): Avvikelse => [
    c[0]! + kors[0] * tvars * a + lx * langs * b,
    c[2]! + kors[2] * tvars * a + lz * langs * b,
  ];
  return {
    horn: [horn(-1, -1), horn(1, -1), horn(1, 1), horn(-1, 1)],
    lagst: c[1]! - Math.abs(kors[1] * tvars) - Math.abs(ly * langs) - kort.tjocklek / 2,
  };
}

/** Kortaste vägen i filtens plan från en punkt till en form utan inbuktningar. Noll när punkten är i formen. */
export function franForm(x: number, z: number, horn: readonly Avvikelse[]): number {
  let narmast = Infinity;
  let vanster = 0;
  let hoger = 0;
  for (const [i, [ax, az]] of horn.entries()) {
    const [bx, bz] = horn[(i + 1) % horn.length]!;
    const [kx, kz, px, pz] = [bx - ax, bz - az, x - ax, z - az];
    const kors = kx * pz - kz * px;
    if (kors > 0) vanster++;
    if (kors < 0) hoger++;
    const u = Math.min(1, Math.max(0, (px * kx + pz * kz) / (kx * kx + kz * kz || 1)));
    narmast = Math.min(narmast, Math.hypot(px - kx * u, pz - kz * u));
  }
  return vanster === horn.length || hoger === horn.length ? 0 : narmast;
}

/**
 * Den minsta omvägen som håller kortet fritt från ringarna, en avvikelse per ruta. Bland lika stora väljs den där handen
 * rör sig långsammast. Den sista rutan i `bana` är landningen. Null när ingen omväg räcker.
 */
export function sokOmvag(bana: readonly Vagruta[], { start, skala, egen, matt }: Vagkrav): readonly Avvikelse[] | null {
  const landning = bana.length - 1;
  const { friRadie, mitt: ringar } = matt.ringar;
  // Varje ruta med ett kort, och de ringar som kortet måste gå fritt från där.
  const hinder = bana.flatMap(({ kort }, n) => {
    if (!kort) return [];
    const { horn, lagst } = skugga(kort, skala, matt);
    const mota = ringar.filter((_, i) => i === egen || lagst < OVER_INSATSEN);
    return [{ n, horn, mota }];
  });
  const friRuta = ({ horn, mota }: (typeof hinder)[number], [dx, dz]: Avvikelse): boolean =>
    mota.every((ring) => franForm(ring[0] - dx, ring[2] - dz, horn) >= friRadie - MARGINAL);
  const fri = (omvag: readonly Avvikelse[]): boolean => hinder.every((h) => friRuta(h, omvag[h.n]!));

  const ingen = bana.map((): Avvikelse => [0, 0]);
  if (fri(ingen)) return ingen;
  // Landningen och rutorna till och med handbytet ligger fast. Brister det där hjälper ingen omväg.
  if (hinder.some((h) => (h.n <= start || h.n === landning) && !friRuta(h, [0, 0]))) return null;

  const former = STARTER.flatMap((sen) =>
    TOPPAR.filter((fore) => landning - fore > start + sen).map((fore) =>
      bana.map((_, n) => mjuk(n, start + sen, landning - fore) * mjuk(landning - n, 0, fore)),
    ),
  );
  const fart = (omvag: readonly Avvikelse[]): number => {
    let mest = 0;
    for (let n = start + 1; n <= landning; n++) {
      const [a, b] = [bana[n - 1]!.handled, bana[n]!.handled];
      const [[ax, az], [bx, bz]] = [omvag[n - 1]!, omvag[n]!];
      mest = Math.max(mest, Math.hypot(b[0]! + bx - a[0]! - ax, b[1]! - a[1]!, b[2]! + bz - a[2]! - az));
    }
    return mest;
  };
  for (let nr = 1; nr <= Math.round(STORST / STEG); nr++) {
    let bast: { omvag: readonly Avvikelse[]; fart: number } | null = null;
    for (const form of former) {
      for (let i = 0; i < RIKTNINGAR; i++) {
        const v = (i / RIKTNINGAR) * 2 * Math.PI;
        const omvag = form.map((vikt): Avvikelse => [Math.sin(v) * vikt * nr * STEG, Math.cos(v) * vikt * nr * STEG]);
        if (!fri(omvag)) continue;
        const denna = fart(omvag);
        if (!bast || denna < bast.fart) bast = { omvag, fart: denna };
      }
    }
    if (bast) return bast.omvag;
  }
  return null;
}
