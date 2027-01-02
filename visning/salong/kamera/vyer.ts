// Platserna i salongen som kameran kan stå på. En sida säger bara namnet. Källa: casino 83a6bc8, studion/entre/film.mjs (VYER).
import type { Punkt } from '@scout/innehall-bord/format';

/**
 * `bredd`, `upp` och `ned` är motivet: så många meter som ska rymmas på bredden, ovanför och nedanför siktpunkten. Kameran passar in
 * motivet i sidans fönster, så samma vy håller på dator och telefon. `synfalt` gäller när hela skärmen är fönstret.
 */
export type Vy = {
  readonly fran: Punkt;
  readonly mot: Punkt;
  readonly synfalt: number;
  readonly bredd: number;
  readonly upp: number;
  readonly ned: number;
};

const vy = (fran: Punkt, mot: Punkt, synfalt: number, bredd: number, upp: number, ned: number): Vy => ({ fran, mot, synfalt, bredd, upp, ned });

export const VYER = {
  /** Rakt framifrån, som bordets egen kamera. */
  hem: vy([0, 0.6175, 0], [0, 0.1196, -1.5205], 40, 1.08, 0.53, 0.37),
  /** Vid plats fyra, lite från sidan. */
  plats: vy([-0.1, 0.68, -0.04], [0, 0.19, -1.33], 41, 1.3, 0.5, 0.33),
  /** Samma plats, men lite framåtlutad. Medan en hand spelas. */
  hand: vy([-0.05, 0.67, -0.06], [0, 0.165, -1.29], 42, 1.02, 0.5, 0.37),
  /** Nära, när korten ligger. */
  sitt: vy([0, 0.58, -0.08], [0, 0.185, -1.34], 47, 0.68, 0.44, 0.3),
  baccarat: vy([0, 0.72, -0.03], [0, 0.15, -1.3], 48, 0.98, 0.5, 0.32),
  trekort: vy([0.12, 0.66, -0.06], [0, 0.17, -1.32], 43, 1.0, 0.48, 0.33),
  /** Snett från sidan, med bordets båge i förgrunden. */
  sida: vy([-0.62, 0.52, -0.42], [0.04, 0.2, -1.42], 42, 1.15, 0.46, 0.34),
  hjul: vy([2.5, 0.7, -0.04], [2.74, 0.01, -1.1], 40, 1.3, 0.42, 0.36),
  /** Rakt framför duken, så att numren blir stora nog att trycka på och spelbordet bredvid hamnar utanför bilden. */
  roulette: vy([3.5, 1.5, 0.3], [3.44, 0, -1.05], 46, 2.34, 0.5, 0.44),
  /** Ansiktet, för skanningen och inloggningen. */
  ansikte: vy([0.1, 0.5, -0.86], [0.03, 0.5, -1.6], 30, 0.36, 0.17, 0.2),
  portratt: vy([0.06, 0.52, -0.55], [0, 0.44, -1.66], 30, 0.62, 0.24, 0.34),
} as const satisfies Record<string, Vy>;

export type Vynamn = keyof typeof VYER;

/** På en skärm som är smalare än den är hög står kameran lite annorlunda. Saknas vyn här gäller den vanliga. */
export const SMALA: Partial<Record<Vynamn, Vy>> = {
  plats: vy([0, 0.74, 0.02], [0, 0.215, -1.33], 44, 0.98, 0.47, 0.42),
  hand: vy([0, 0.76, 0], [0, 0.19, -1.3], 44, 0.9, 0.5, 0.41),
  trekort: vy([0, 0.74, 0.02], [0, 0.2, -1.33], 44, 0.98, 0.48, 0.42),
  sida: vy([-0.5, 0.6, -0.2], [0.02, 0.2, -1.4], 44, 0.96, 0.44, 0.32),
  hjul: vy([2.75, 0.78, -0.52], [2.75, 0, -1.08], 42, 0.98, 0.4, 0.36),
};

/** Vyn som gäller på skärmen. `smal` är en skärm som är högre än den är bred. */
export const vyFor = (namn: Vynamn, smal: boolean): Vy => (smal && SMALA[namn]) || VYER[namn];
