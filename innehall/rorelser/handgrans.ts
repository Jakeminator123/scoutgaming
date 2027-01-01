// Prövar en flyttad ruta mot källans: filten, skon, den andra handen, insatsringarna, axlarna och armbågen. Intern:
// används bara av justera.ts.
//
// Går källan själv närmare än gränsen gäller källans värde: en ändring får aldrig göra det värre. Ett kort som spåret säger
// inte syns räknas som borta, också när rutan har kvar det.
import type { Bordsmatt } from '@scout/innehall-bord/format';
import { avstand, mellan, plus, type Tre } from './flytt.ts';
import type { Arm, Ruta, Spar } from './format.ts';
import { FRAN_SKON, MELLAN_HANDERNA, franSkon, mellanHanderna, utanforSkon } from './hemvag.ts';
import { MARGINAL, OVER_INSATSEN, franForm, skugga } from './omvag.ts';

/** Handens punkter går inte närmare filten än så här, i meter. Punkterna ligger mitt i fingrarna. Skattat. */
const FRAN_FILTEN = 0.006;
/** Axlarna följer med högst så här långt, i meter. Skattat. */
export const AXELN = 0.08;
/** Armbågen böjs högst så här, i grader från rak arm. Samma tal som i casinos editor. */
const BOJD = 150;
/** Armbågen går aldrig närmare linjen från axeln till handleden än så här stor del av källans avstånd. Samma del som i casinos editor. */
const FRAN_LINJEN = 0.5;
/** Så mycket får ett tal brista av avrundning. */
const AVRUNDNING = 1e-6;

type Vektor = readonly number[];
const skalar = (a: Vektor, b: Vektor): number => a.reduce((summa, x, i) => summa + x * b[i]!, 0);
const ARMAR = ['R', 'L'] as const;

function bojd({ s, e, w }: Arm): number {
  const [over, under] = [mellan(s, e), mellan(e, w)];
  const lika = skalar(over, under) / (Math.hypot(...over) * Math.hypot(...under) || 1);
  return (Math.acos(Math.min(1, Math.max(-1, lika))) * 180) / Math.PI;
}

/** Vägen till armbågen från linjen mellan axeln och handleden, vinkelrätt ut. Figurmodellen läser bara åt vilket håll den går. */
function franLinjen({ s, e, w }: Arm): Tre {
  const [linje, till] = [mellan(s, w), mellan(s, e)];
  const andel = skalar(till, linje) / (skalar(linje, linje) || 1);
  return plus(till, linje, -andel);
}

/**
 * Hur nära linjen armbågen kommer på vägen från källans läge till det nya, som en del av källans avstånd. Hela vägen räknas:
 * ändringen tonas in, så en armbåge som hamnar på andra sidan passerar linjen och slår runt på en ruta.
 */
function sammaSida(kallans: Arm, ny: Arm): number {
  const fran = franLinjen(kallans);
  const vag = mellan(fran, franLinjen(ny));
  const narmast = Math.min(1, Math.max(0, -skalar(fran, vag) / (skalar(vag, vag) || 1)));
  return Math.hypot(...plus(fran, vag, narmast)) / (Math.hypot(...fran) || 1);
}

const langst = (p: readonly Vektor[]): number => Math.max(...p.map((q) => avstand(p[0]!, q)));
/** Som `mellanHanderna`, men utan att räkna när händerna säkert är långt isär. */
function isar(R: readonly Vektor[], L: readonly Vektor[]): number {
  const minst = avstand(R[0]!, L[0]!) - langst(R) - langst(L);
  return minst > MELLAN_HANDERNA ? minst : mellanHanderna(R, L);
}

/** `egen` är ringen, räknat från 0, som rutans kort aldrig får gå över. Svaret prövar en flyttad ruta `n`. */
export function handgrans({ frames, synligt }: Spar, egen: (n: number) => number | null, matt: Bordsmatt): (n: number, ny: Ruta) => boolean {
  const utanfor = utanforSkon(matt);
  const { mitt, radie, bakkant } = matt.filt;
  const overFilten = ([x, , z]: Vektor): boolean => z! >= bakkant && Math.hypot(x! - mitt[0], z! - mitt[2]) <= radie;
  const { friRadie, mitt: ringar } = matt.ringar;
  const gransen = [
    ...ARMAR.flatMap(() => [FRAN_FILTEN, FRAN_SKON, -BOJD, -AXELN, FRAN_LINJEN]),
    MELLAN_HANDERNA,
    0,
    ...ringar.map(() => friRadie - MARGINAL),
  ];

  /** Rutans mått i samma ordning som gränserna. Större är alltid bättre. */
  const mat = (ruta: Ruta, n: number): readonly number[] => {
    const { R, L } = ruta;
    const card = synligt?.[n] === false ? null : ruta.card;
    const skuggan = card ? skugga(card, 1, matt) : null;
    return [
      ...ARMAR.flatMap((sida) => {
        const arm = ruta[sida];
        const hojder = arm.p.filter(overFilten).map((p) => p[1]!);
        const kallans = frames[n]![sida];
        return [Math.min(...hojder), franSkon(arm.p, utanfor), -bojd(arm), -avstand(arm.s, kallans.s), sammaSida(kallans, arm)];
      }),
      isar(R.p, L.p),
      // Kortet går aldrig ned i filten.
      card && skuggan && overFilten(card.c) ? skuggan.lagst : Infinity,
      ...ringar.map((ring, i) => (skuggan && (i === egen(n) || skuggan.lagst < OVER_INSATSEN) ? franForm(ring[0], ring[2], skuggan.horn) : Infinity)),
    ];
  };

  const krav: (readonly number[])[] = [];
  return (n, ny) => {
    krav[n] ??= mat(frames[n]!, n).map((kallans, i) => Math.min(kallans, gransen[i]!) - AVRUNDNING);
    return mat(ny, n).every((matt, i) => matt >= krav[n]![i]!);
  };
}
