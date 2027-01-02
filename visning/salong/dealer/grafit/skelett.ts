// Kroppens leder i vila, armens två leder och benen som ytan hänger på. Allt räknas för dealerns vänstra sida, den till höger i bilden.
// Den högra sidan är samma sak speglad i x = 0.
import { Matrix4, Quaternion, Vector3 } from 'three';

/** Meter i bordets koordinater. Axeln och armen gäller vänster sida. */
export const LEDER = {
  bal: new Vector3(0, -0.34, -1.775),
  brost: new Vector3(0, 0.05, -1.742),
  hals: new Vector3(0, 0.322, -1.7),
  huvud: new Vector3(0, 0.402, -1.692),
  axel: new Vector3(0.028, 0.285, -1.692),
  arm: new Vector3(0.175, 0.27, -1.7),
} as const;
export const OVERARM = 0.28, UNDERARM = 0.25;
/** Armen blir aldrig helt rak. */
const LANGST = (OVERARM + UNDERARM) * 0.985;

/** Kroppens ben i ordning. Efter dem kommer vänster arm och hand, och sedan höger. */
export const BEN = { bal: 0, brost: 1, hals: 2, huvud: 3, lock: 4 } as const;
export const KROPPSBEN = 5;
/** Armens ben i ordning från armens början. `armbage` ligger mitt i vecket och vrids hälften av varje, så att ärmen inte nyps ihop. */
export const ARMBEN = { axel: 0, over: 1, armbage: 2, under: 3, vrid: 4, hand: 5 } as const;
export const SIDANS_BEN = 5 + 16;
/** Första benet på en sida. */
export const sidansStart = (vanster: boolean): number => KROPPSBEN + (vanster ? 0 : SIDANS_BEN);

/** Armens läge: armbågen, handleden och normalen till planet som armen böjs i. */
export type Armlage = { readonly skuldra: Vector3; readonly armbage: Vector3; readonly handled: Vector3; readonly normal: Vector3 };
export const nyttArmlage = (): Armlage => ({ skuldra: new Vector3(), armbage: new Vector3(), handled: new Vector3(), normal: new Vector3() });

const axel = new Vector3(), pol = new Vector3(), led = new Vector3();

/**
 * Armbågen för en skuldra och en handled. Når armen inte fram stannar handleden så långt ut den kommer. Armbågen pekar utåt och bakåt,
 * och sjunker in mot kroppen när handen går långt fram eller över mitten.
 */
export function losArm(skuldra: Vector3, mal: Vector3, ut: Armlage): void {
  ut.skuldra.copy(skuldra);
  axel.copy(mal).sub(skuldra);
  const langd = Math.min(LANGST, Math.max(0.12, axel.length()));
  axel.normalize();
  ut.handled.copy(skuldra).addScaledVector(axel, langd);
  const langs = (OVERARM ** 2 + langd ** 2 - UNDERARM ** 2) / (2 * langd);
  const tvars = Math.sqrt(Math.max(0, OVERARM ** 2 - langs ** 2));
  const fram = Math.min(1, Math.max(0, (mal.z - skuldra.z - 0.12) / 0.4));
  pol.set(0.42 + 0.08 * fram, -0.25 - 0.35 * fram, -0.87 + 0.47 * fram);
  pol.addScaledVector(axel, -pol.dot(axel)).normalize();
  ut.armbage.copy(skuldra).addScaledVector(axel, langs).addScaledVector(pol, tvars);
  led.copy(ut.armbage).sub(skuldra);
  ut.normal.copy(ut.handled).sub(skuldra).cross(led).normalize();
}

const x = new Vector3(), y = new Vector3(), z = new Vector3(), bas = new Matrix4();
/** Vridningen där z följer `langs` och y ligger i planet vinkelrätt mot `normal`. */
export function langsVridning(langs: Vector3, normal: Vector3, ut: Quaternion): Quaternion {
  z.copy(langs).normalize();
  x.copy(normal).addScaledVector(z, -normal.dot(z)).normalize();
  y.crossVectors(z, x);
  return ut.setFromRotationMatrix(bas.makeBasis(x, y, z));
}
