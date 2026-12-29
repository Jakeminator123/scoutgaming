// Provdockans leder. Måtten är egna och runda och kommer inte från någon riktig docka.
import type { Provled, Punkt, Vridning } from './typer.ts';
import { ihop, INGEN, minus, plus, vrid } from './vektor.ts';

export type Sida = 'Left' | 'Right';
export const SIDOR = ['Left', 'Right'] as const;
/** Dealerns vänstra sida är +x. */
export const TECKEN = { Left: 1, Right: -1 } as const;

/** Leden vid handen och fingrets tre leder och spets, i meter från handleden: utåt längs armen och framåt. */
const FINGRAR = {
  Thumb: [[0.03, 0.03], [0.055, 0.055], [0.075, 0.075], [0.09, 0.09]],
  Index: [[0.09, 0.03], [0.13, 0.03], [0.155, 0.03], [0.175, 0.03]],
  Middle: [[0.095, 0.01], [0.14, 0.01], [0.17, 0.01], [0.19, 0.01]],
  Ring: [[0.09, -0.01], [0.13, -0.01], [0.16, -0.01], [0.18, -0.01]],
  Pinky: [[0.08, -0.03], [0.11, -0.03], [0.13, -0.03], [0.15, -0.03]],
} as const;
export type Finger = keyof typeof FINGRAR;
/** I samma ordning som handens 21 punkter. */
export const FINGERNAMN = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const satisfies readonly Finger[];

const leder: Provled[] = [];
const nummer = new Map<string, number>();

function led(namn: string, foralder: string | null, plats: Punkt): void {
  nummer.set(namn, leder.length);
  leder.push({ namn, foralder: foralder === null ? -1 : lednummer(foralder), plats });
}

export function lednummer(namn: string): number {
  const nr = nummer.get(namn);
  if (nr === undefined) throw new Error(`Provdockan har ingen led ${namn}.`);
  return nr;
}

const Z = -1.75;
led('Hips', null, [0, -0.1, Z]);
led('Spine', 'Hips', [0, 0, Z]);
led('Spine1', 'Spine', [0, 0.12, Z]);
led('Spine2', 'Spine1', [0, 0.24, Z]);
led('neck', 'Spine2', [0, 0.42, Z]);
led('Head', 'neck', [0, 0.5, Z]);
led('eye.L', 'Head', [0.035, 0.6, Z + 0.09]);
led('eye.R', 'Head', [-0.035, 0.6, Z + 0.09]);

/** Fingertopparna i grundläget, per sida och finger. De är punkter och inte leder. */
export const TOPPAR = { Left: {}, Right: {} } as Record<Sida, Record<Finger, Punkt>>;

for (const sida of SIDOR) {
  const x = TECKEN[sida];
  const hand: Punkt = [x * 0.72, 0.36, Z];
  led(`${sida}Shoulder`, 'Spine2', [x * 0.03, 0.36, Z]);
  led(`${sida}Arm`, `${sida}Shoulder`, [x * 0.18, 0.36, Z]);
  led(`${sida}ForeArm`, `${sida}Arm`, [x * 0.46, 0.36, Z]);
  led(`${sida}ForeArmTwist1`, `${sida}ForeArm`, [x * 0.55, 0.36, Z]);
  led(`${sida}ForeArmTwist2`, `${sida}ForeArm`, [x * 0.64, 0.36, Z]);
  led(`${sida}Hand`, `${sida}ForeArm`, hand);
  for (const finger of FINGERNAMN) {
    const [a, b, c, topp] = FINGRAR[finger].map(([ut, fram]) => plus(hand, [x * ut, 0, fram])) as [Punkt, Punkt, Punkt, Punkt];
    led(`${sida}Hand${finger}1`, `${sida}Hand`, a);
    led(`${sida}Hand${finger}2`, `${sida}Hand${finger}1`, b);
    led(`${sida}Hand${finger}3`, `${sida}Hand${finger}2`, c);
    TOPPAR[sida][finger] = topp;
  }
  led(`${sida}UpLeg`, 'Hips', [x * 0.09, -0.12, Z]);
  led(`${sida}Leg`, `${sida}UpLeg`, [x * 0.09, -0.52, Z]);
  led(`${sida}Foot`, `${sida}Leg`, [x * 0.09, -0.92, Z]);
}

export const PROVLEDER: readonly Provled[] = leder;

/** Ledens plats i grundläget. */
export const plats = (namn: string): Punkt => leder[lednummer(namn)]!.plats;

export type Vridningar = Record<string, Vridning>;
export type Stallning = {
  /** Var en punkt i grundläget hamnar när den sitter fast i leden. */
  punkt(led: string, iGrundlaget?: Punkt): Punkt;
  vridning(led: string): Vridning;
};

/** Räknar framåt genom skelettet: varje leds vridning och plats i världen. En led utan vridning står still. */
export function stallning(vridningar: Readonly<Vridningar>): Stallning {
  const varld: { q: Vridning; p: Punkt }[] = [];
  for (const { namn, foralder, plats: egen } of leder) {
    const over = foralder < 0 ? null : varld[foralder]!;
    const q = vridningar[namn] ?? INGEN;
    varld.push(
      over
        ? { q: ihop(over.q, q), p: plus(over.p, vrid(over.q, minus(egen, leder[foralder]!.plats))) }
        : { q, p: egen },
    );
  }
  return {
    punkt(namn, iGrundlaget = plats(namn)) {
      const { q, p } = varld[lednummer(namn)]!;
      return plus(p, vrid(q, minus(iGrundlaget, plats(namn))));
    },
    vridning: (namn) => varld[lednummer(namn)]!.q,
  };
}
