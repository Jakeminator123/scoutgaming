// Ärmen: den växer ut ur kavajens armhål, går runt den böjda armbågen och slutar i en uppvikt kant, och innanför sitter skjortans
// manschett. Allt byggs i armens viloläge. Meter, för vänster sida.
import { Vector3, type Quaternion } from 'three';
import { nyBur, punkt, rutnat, vandUtat, vecka, type Bur } from './bur.ts';
import type { Armlage } from './skelett.ts';

/** Kavajens kanaler efter läget: hur långt ned på ärmen (0 i axelsömmen, 1 vid armbågen, 2 vid handleden) och var runt den (cosinus och sinus). */
export const ARMKANAL = { langs: 3, cos: 4, sin: 5 } as const;
/** Millimeter per steg av `langs` på överarmen. */
export const ARMSKALA = 280;
/** Längden på ärmen ritas in i samma kanal som avståndet till en söm, och börjar här så att den aldrig är noll. */
export const ARMSTART = 45;
/** Punkter runt ärmen. Armhålet i bålen har lika många. */
export const ARMRUNT = 16;

/**
 * Ärmens ringar: hur långt ned de sitter, hur långt de når åt armbågens håll (bak), mot armvecket (fram), utåt och in mot kroppen, och
 * hur snett de är skurna. De första är sneda för att ta upp vinkeln mellan axelsömmen och armen.
 */
const RINGAR: readonly (readonly [langs: number, bak: number, fram: number, ut: number, inat: number, snitt: number])[] = [
  [0.15, 0.051, 0.05, 0.0385, 0.05, 0.022],
  [0.32, 0.049, 0.048, 0.0435, 0.046, 0.008],
  [0.52, 0.047, 0.046, 0.0445, 0.0445, 0],
  [0.7, 0.046, 0.044, 0.0445, 0.044, 0],
  [0.85, 0.0455, 0.031, 0.0445, 0.044, 0],
  [1, 0.048, 0.007, 0.0435, 0.0435, 0],
  [1.15, 0.0435, 0.026, 0.0425, 0.0425, 0],
  [1.3, 0.0405, 0.038, 0.041, 0.041, 0],
  [1.5, 0.038, 0.0375, 0.0385, 0.0385, 0],
  [1.72, 0.0358, 0.0355, 0.0364, 0.0364, 0],
  [1.885, 0.0343, 0.0343, 0.0352, 0.0352, 0],
  [1.9, 0.0335, 0.0335, 0.0345, 0.0345, 0],
];
/** Där ärmen slutar, i samma mått som `langs`. */
export const ARMKANT = 1.9;

/** Låter ärmen växa ut ur ett hål med lika många punkter. Första punkten i hålet sitter rakt bakåt, och sedan går de över axelns topp och ned framtill. */
export function vaxArm(bur: Bur, hal: readonly number[], lage: Armlage): void {
  const { skuldra: s, armbage: e, handled: h, normal: n } = lage;
  const over = e.clone().sub(s).normalize(), under = h.clone().sub(e).normalize();
  /** Rakt ut från armvecket, vinkelrätt mot benet. */
  const utat = (fran: Vector3, mot: Vector3, langs: Vector3): Vector3 => {
    const v = fran.clone().sub(mot);
    return v.addScaledVector(langs, -v.dot(langs)).normalize();
  };
  const uteOver = utat(s, h, over), uteUnder = utat(h, s, under), uteArmbage = over.clone().sub(under).normalize();
  const rader: number[][] = [[...hal]], inat: number[] = [];
  for (const [langs, bak, fram, ut, inne, snitt] of RINGAR) {
    const pa = langs <= 1 ? s.clone().lerp(e, langs) : e.clone().lerp(h, langs - 1);
    const ute = langs === 1 ? uteArmbage : langs < 1 ? uteOver : uteUnder;
    rader.push(Array.from({ length: ARMRUNT }, (_, k) => {
      const v = (k / ARMRUNT) * 2 * Math.PI, c = Math.cos(v), q = Math.sin(v);
      const p = pa.clone().addScaledVector(ute, c * (c > 0 ? bak : fram)).addScaledVector(n, q * (q > 0 ? ut : inne)).addScaledVector(over, -q * snitt);
      if (langs === ARMKANT) {
        // Kanten viks in en bit, så att ärmen har en insida.
        const inre = pa.clone().addScaledVector(under, -0.026).addScaledVector(ute, c * 0.0322).addScaledVector(n, q * 0.0332);
        inat.push(punkt(bur, inre.x, inre.y, inre.z, ARMKANT - 0.06, c, q));
      }
      return punkt(bur, p.x, p.y, p.z, langs, c, q);
    }));
  }
  const kant = rader.at(-1)!;
  rader.push(inat);
  rutnat(bur, rader, { runt: true });
  vecka(bur, [...kant, kant[0]!], 1.4);
}

/** Skjortans manschett, som sticker ut en bit ur ärmen. Den är oval som handleden. Kanalen är avståndet i millimeter från kanten. */
export function manschettbur({ armbage: e, handled: h }: Armlage, hand: Quaternion): Bur {
  const bur = nyBur(4);
  const under = h.clone().sub(e).normalize(), bred = new Vector3(1, 0, 0).applyQuaternion(hand);
  bred.addScaledVector(under, -bred.dot(under)).normalize();
  const hog = under.clone().cross(bred);
  // Från ärmens insida ut till kanten, och in igen en bit mot handleden.
  const rader = [[-0.05, 0.0298, 42], [-0.02, 0.0298, 14], [-0.0035, 0.0296, 1.5], [-0.002, 0.0289, 0], [-0.0035, 0.0277, -1.5], [-0.024, 0.0262, -22]].map(([langs, radie, mm]) => {
    const rad: number[] = [];
    for (let k = 0; k < 14; k++) {
      const v = (k / 14) * 2 * Math.PI;
      const p = h.clone().addScaledVector(under, langs!).addScaledVector(bred, Math.cos(v) * radie!).addScaledVector(hog, Math.sin(v) * radie! * 0.84);
      rad.push(punkt(bur, p.x, p.y, p.z, mm!));
    }
    return rad;
  });
  rutnat(bur, rader, { runt: true });
  vandUtat(bur, [h.x - under.x * 0.03, h.y - under.y * 0.03, h.z - under.z * 0.03]);
  return bur;
}
