// Små påhittade spår till proven, räknade fram i kod: en hel giv, ett överlapp och en marker ut. Inget är hämtat ur ett
// riktigt spår. Armarna har fasta längder, handen har 21 punkter, och händerna rör sig ungefär lika fort som i en riktig giv.
import type { HandNr, KortId, Kortlage, Plats, Punkt } from '@scout/innehall-bord/format';
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Ankare, Arm, Rorelse, Ruta, Sak, Spelkort } from '../format.ts';

/** Vilket kort källan delar ut, och var det landar. */
export type Kallkort = { readonly plats: Plats | null; readonly hand: HandNr | null; readonly kort: number; readonly lage: Kortlage };

/** Den hela givens rutor. Kortet lämnar skon, byter hand, landar, och handen går hem till skon. */
const GIV = { ur: 8, byte: 22, landar: 44, sista: 70 } as const;
/** Överlappet räknat från handbytet: kortet landar, nästa kort tar över, det lämnar skon, och rörelsen slutar i nästa handbyte. */
const OVER = { landar: GIV.landar - GIV.byte, nasta: 26, ur: 32, sista: 46 } as const;
/** Markern lyfts ur facket, landar, och handen går hem. */
const MARKER = { lyfts: 14, landar: 46, sista: 72 } as const;

const AXEL: Readonly<Record<'R' | 'L', Punkt>> = { R: [-0.12, 0.3, -1.65], L: [0.21, 0.36, -1.71] };
const OVERARM = 0.27;
const UNDERARM = 0.262;
/** Når handen längre än så här från axeln följer båda axlarna med. */
const RACKVIDD = 0.5;
/** Handledens läge vid vila, vid skon, och räknat från det handen håller i. */
const VILA: Readonly<Record<'R' | 'L', Punkt>> = { R: [-0.11, 0.05, -1.49], L: [0.19, 0.05, -1.49] };
const VID_SKON: Punkt = [0.48, 0.13, -1.54];
const GREPP: Readonly<Record<'R' | 'L', Punkt>> = { R: [-0.1, 0.045, -0.06], L: [0.13, 0.05, -0.1] };
/** Här möts händerna i handbytet. */
const BYTET: Punkt = [0.1, 0.07, -1.32];
const FACKET: Punkt = [0.27, -0.046, -1.65];
const HUVUD: Punkt = [0.06, 0.49, -1.59];

const plus = (a: Punkt, b: Punkt, langd = 1): Punkt => [a[0] + b[0] * langd, a[1] + b[1] * langd, a[2] + b[2] * langd];
const minus = (a: Punkt, b: Punkt): Punkt => plus(a, b, -1);
const langd = (a: Punkt): number => Math.hypot(...a);
const skalar = (a: Punkt, b: Punkt): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mellan = (a: Punkt, b: Punkt, u: number): Punkt => plus(a, minus(b, a), u);
/** Från 0 vid `fran` till 1 vid `till`, mjukt i båda ändar. */
function mjuk(n: number, fran: number, till: number): number {
  const u = Math.min(1, Math.max(0, (n - fran) / (till - fran)));
  return u * u * (3 - 2 * u);
}
/** Hela mikrometer, och aldrig -0, så att proven kan jämföra rutor exakt. */
const tal = (p: readonly number[]): number[] => p.map((x) => Math.round(x * 1e6) / 1e6 + 0);

function arm(sida: 'R' | 'L', axel: Punkt, handled: Punkt): Arm {
  const linje = minus(handled, axel);
  const d = langd(linje);
  const langs = (OVERARM ** 2 - UNDERARM ** 2 + d ** 2) / (2 * d);
  // Armbågen pekar utåt och lite nedåt.
  const ut: Punkt = [sida === 'R' ? -1 : 1, -0.4, 0];
  const tvars = plus(ut, linje, -skalar(ut, linje) / d ** 2);
  const armbage = plus(plus(axel, linje, langs / d), tvars, Math.sqrt(OVERARM ** 2 - langs ** 2) / langd(tvars));
  const spegel = sida === 'R' ? 1 : -1;
  // Handleden, och sedan fyra punkter var för tummen och de fyra fingrarna, från roten till toppen.
  const punkter: Punkt[] = [handled];
  for (let finger = 0; finger < 5; finger++) {
    for (let led = 1; led <= 4; led++) {
      punkter.push(plus(handled, [spegel * (0.045 + 0.016 * led - 0.013 * finger), 0.012 - 0.013 * led, 0.012 + 0.009 * led + 0.016 * finger]));
    }
  }
  return { s: tal(axel), e: tal(armbage), w: tal(handled), p: punkter.map(tal) };
}

function ruta(handled: Readonly<Record<'R' | 'L', Punkt>>, card: Spelkort, blick: Punkt, bord?: Sak[]): Ruta {
  const strackt = minus(handled.R, AXEL.R);
  const lutar = Math.max(0, langd(strackt) - RACKVIDD) / langd(strackt);
  const [R, L] = (['R', 'L'] as const).map((sida) => arm(sida, plus(AXEL[sida], strackt, lutar), handled[sida]));
  return { R: R!, L: L!, h: tal(HUVUD), g: tal(blick), hv: tal(plus(blick, [0, -0.1, 0.2])), a: {}, card, ...(bord ? { bord } : {}) };
}

const SKO = skomynning(MATT);
const GRAD = Math.PI / 180;

/** Kortet på väg från skon till sin plats. `vridet` går från 0 i skon till 1 när det ligger rätt med framsidan upp. */
function spelkort(mitt: Punkt, vridning: number, vridet: number): Spelkort {
  const start = Math.atan2(SKO.lang[0], SKO.lang[2]);
  const v = start + (vridning * GRAD - start) * vridet;
  // Vinkeln från "framsidan upp". I skon pekar framsidan in i leken.
  const lutning = Math.atan2(SKO.ut[0] * SKO.lang[2] - SKO.ut[2] * SKO.lang[0], -SKO.ut[1]) * (1 - vridet);
  return {
    c: tal(mitt),
    l: tal([Math.sin(v), 0, Math.cos(v)]),
    n: tal([-Math.cos(v) * Math.sin(lutning), Math.cos(lutning), Math.sin(v) * Math.sin(lutning)]),
  };
}

/** Kortets mitt i den hela givens ruta `n`. */
function kortetsVag(n: number, mal: Punkt): Punkt {
  if (n <= GIV.byte) return mellan(SKO.mitt, BYTET, mjuk(n, GIV.ur, GIV.byte));
  const [x, , z] = mellan(BYTET, mal, mjuk(n, GIV.byte, GIV.landar));
  return [x, BYTET[1] + (mal[1] - BYTET[1]) * mjuk(n, GIV.landar - 10, GIV.landar), z];
}

/** Rutan i den hela given. Efter landningen är höger hand och blicken på väg någon annanstans, och kommer i `efter`. */
function givruta(n: number, { lage }: Kallkort, efter?: { R: Punkt; blick: Punkt }): Ruta {
  const mitt = kortetsVag(n, lage.mitt);
  const moter = mellan(VILA.R, plus(BYTET, GREPP.R), mjuk(n, 0, GIV.byte));
  const drar = mellan(VID_SKON, plus(SKO.mitt, GREPP.L), mjuk(n, 0, GIV.ur));
  const vanster = mellan(plus(BYTET, GREPP.L), VID_SKON, mjuk(n, GIV.byte, GIV.landar - 6));
  return ruta(
    {
      R: efter?.R ?? (n <= GIV.byte ? moter : plus(mitt, GREPP.R)),
      L: n <= GIV.ur ? drar : n <= GIV.byte ? plus(mitt, GREPP.L) : vanster,
    },
    // Kortet är rätt vridet strax före landningen och glider plant den sista biten.
    spelkort(mitt, lage.vridning, mjuk(n, GIV.ur, GIV.landar - 4)),
    efter?.blick ?? mitt,
  );
}

/** Handen hem från det lagda, i en låg båge. */
const hem = (fran: Punkt, till: Punkt, u: number): Punkt => plus(mellan(fran, till, u), [0, 0.03 * Math.sin(Math.PI * u), 0]);

const ankare = (namn: string): Ankare => ({ namn, version: `${namn.toLowerCase()}-prov` });
const GEMENSAMT = { version: 1, bordsform: MATT.form, bilderPerSekund: 30, gjordUr: null } as const;
const hoft = (): number[] => [0.04, -0.1, -1.74];
const rutor = (sista: number, en: (n: number) => Ruta): Ruta[] => Array.from({ length: sista + 1 }, (_, n) => en(n));

/**
 * Ett kort ur `platser.ts` som källa, till exempel `P2H1C1`. Källan landar `bredvid` meter från kortets plats, åt handbytet
 * till, som i ett riktigt spår: där ligger kort 1 upp till 61 mm fel. Noll lägger det exakt.
 */
export function kallkort(id: KortId, bredvid = 0.03): Kallkort {
  const [, plats, hand, kort] = /^(?:P(\d)H(\d)|D)C(\d+)$/.exec(id)!;
  const lage = kortplats(id);
  const mot = minus([BYTET[0], 0, BYTET[2]], lage.mitt);
  const [x = 0, y = 0, z = 0] = tal(plus(lage.mitt, mot, bredvid / langd(mot)));
  return {
    plats: plats ? (Number(plats) as Plats) : null,
    hand: hand ? (Number(hand) as HandNr) : null,
    kort: Number(kort),
    lage: { ...lage, mitt: [x, y, z] },
  };
}

/** En hel giv, A2.3 till A2.3: från skon, genom handbytet, till bordet och hem till skon. */
export function helGiv(k: Kallkort): Rorelse {
  const { mitt } = k.lage;
  const hemat = (u: number) => ({ R: hem(plus(mitt, GREPP.R), VILA.R, u), blick: mellan(mitt, SKO.mitt, u) });
  return {
    ...GEMENSAMT,
    id: 'prov-hel-giv',
    namn: 'Hel giv',
    handling: 'ge kort',
    plats: k.plats,
    hand: k.hand,
    kort: k.kort,
    riktning: null,
    fran: ankare('A2.3'),
    till: ankare('A2.3'),
    landning: GIV.landar,
    handbyte: GIV.byte,
    spar: {
      hip: hoft(),
      frames: rutor(GIV.sista, (n) => givruta(n, k, n > GIV.landar ? hemat(mjuk(n, GIV.landar, GIV.sista)) : undefined)),
      rests: GIV.landar,
      leavesShoe: GIV.ur,
    },
  };
}

/** Ett överlapp, A2M till A2M: från handbytet till bordet, medan vänster hand drar nästa kort ur skon till nästa handbyte. */
export function overlapp(k: Kallkort): Rorelse {
  const hemat = (u: number) => ({
    R: hem(plus(k.lage.mitt, GREPP.R), plus(BYTET, GREPP.R), u),
    blick: mellan(k.lage.mitt, BYTET, u),
  });
  return {
    ...GEMENSAMT,
    id: 'prov-overlapp',
    namn: 'Överlapp',
    handling: 'ge kort',
    plats: k.plats,
    hand: k.hand,
    kort: k.kort,
    riktning: null,
    fran: ankare('A2M'),
    till: ankare('A2M'),
    landning: OVER.landar,
    handbyte: null,
    spar: {
      hip: hoft(),
      frames: rutor(OVER.sista, (n) => {
        if (n <= OVER.landar) return givruta(GIV.byte + n, k);
        const { R, blick } = hemat(mjuk(n, OVER.landar, OVER.sista));
        if (n < OVER.nasta) return givruta(GIV.byte + n, k, { R, blick });
        // Nästa kort: samma väg ur skon som i en hel giv, så att sista rutan är nästa handbyte.
        const u = mjuk(n, OVER.ur, OVER.sista);
        const mitt = mellan(SKO.mitt, BYTET, u);
        const L = n <= OVER.ur ? mellan(VID_SKON, plus(SKO.mitt, GREPP.L), mjuk(n, OVER.nasta, OVER.ur)) : plus(mitt, GREPP.L);
        const vridet = mjuk(GIV.byte, GIV.ur, GIV.landar - 4) * u;
        return ruta({ R, L }, spelkort(mitt, k.lage.vridning, vridet), blick);
      }),
      rests: OVER.landar,
      leavesShoe: OVER.ur,
    },
  };
}

/** En marker ut, A1 till A1: ur facket, till platsens ring eller `mal`, och hem. Kortet i rutan är nästa kort i skon. */
export function markerUt(plats: Plats, mal: Punkt = MATT.ringar.mitt[plats - 1]!): Rorelse {
  const vag = (n: number): Punkt => {
    const u = mjuk(n, MARKER.lyfts, MARKER.landar);
    return plus(mellan(FACKET, mal, u), [0, 0.08 * Math.sin(Math.PI * u), 0]);
  };
  return {
    ...GEMENSAMT,
    id: 'prov-marker-ut',
    namn: 'Marker ut',
    handling: 'marker',
    plats,
    hand: null,
    kort: null,
    riktning: 'ut',
    fran: ankare('A1'),
    till: ankare('A1'),
    landning: MARKER.landar,
    handbyte: null,
    spar: {
      hip: hoft(),
      frames: rutor(MARKER.sista, (n) => {
        const c = vag(n);
        const R =
          n <= MARKER.lyfts ? mellan(VILA.R, plus(FACKET, GREPP.R), mjuk(n, 0, MARKER.lyfts))
          : n <= MARKER.landar ? plus(c, GREPP.R)
          : hem(plus(mal, GREPP.R), VILA.R, mjuk(n, MARKER.landar, MARKER.sista));
        return ruta({ R, L: VILA.L }, spelkort(SKO.mitt, 0, 0), mellan(HUVUD, mal, 0.8), [{ slag: 'marker', antal: 1, c: tal(c) }]);
      }),
    },
  };
}
