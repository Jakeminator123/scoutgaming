// Hur handen hålls i varje grepp: fingrarnas vinklar och hur mycket handen lutar. En ny hållning läggs till här.
import { Quaternion, Vector3 } from 'three';
import type { Grepp } from '../../typer.ts';
import { HANDBEN, fingertopp, handvridningar, toppradie, type Handpose } from './hand.ts';

const GRAD = Math.PI / 180;

/** `lut` är hur mycket fingrarna pekar nedåt, och `roll` hur mycket handflatan vrids in mot mitten. Grader. */
export type Hallning = Handpose & { readonly lut: number; readonly roll: number };

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), q = new Quaternion();
/** Handens vridning: först riktningen på bordet, sedan lutningen och rullningen. */
export function handens(riktning: number, lut: number, roll: number, ut: Quaternion): Quaternion {
  ut.setFromAxisAngle(Y, riktning * GRAD);
  ut.multiply(q.setFromAxisAngle(X, lut * GRAD));
  return ut.multiply(q.setFromAxisAngle(Z, roll * GRAD));
}

const andra = new Vector3();
/** Punkten som ska till målet, i meter från handleden: undersidan av pekfingrets och långfingrets toppar. */
export function topparna(vridningar: readonly Quaternion[], ut: Vector3): Vector3 {
  fingertopp(0, vridningar, ut).add(fingertopp(1, vridningar, andra)).multiplyScalar(0.0005);
  ut.y -= toppradie(0) / 1000;
  return ut;
}

/** Böjer varje finger i första leden tills toppen når filten, så att inget finger svävar eller sjunker ned i bordet. */
function laggNed(hallning: Hallning): Hallning {
  const fingrar = hallning.fingrar.map((f) => [...f]) as [number, number, number, number][], tumme = [...hallning.tumme] as [number, number, number, number, number];
  const vridningar = nyaVridningar(), vrid = handens(0, hallning.lut, hallning.roll, new Quaternion()), p = new Vector3();
  const hojd = (finger: number, vinkel: number): number => {
    (finger < fingrar.length ? fingrar[finger]! : tumme)[0] = vinkel;
    handvridningar({ fingrar, tumme }, vridningar);
    return fingertopp(finger, vridningar, p).applyQuaternion(vrid).y - toppradie(finger);
  };
  const filt = hojd(1, fingrar[1]![0]);
  for (const finger of [0, 2, 3, 4]) {
    // Ju mer fingret böjs, desto lägre hamnar toppen.
    let [fran, till] = finger === 4 ? [-30, 30] : [-20, 70];
    for (let varv = 0; varv < 14; varv++) {
      const mitt = (fran + till) / 2;
      if (hojd(finger, mitt) > filt) fran = mitt;
      else till = mitt;
    }
  }
  return { ...hallning, fingrar, tumme };
}

export const GREPPEN: Readonly<Record<Grepp, Hallning>> = {
  vila: laggNed({ fingrar: [[13, 13, 4, -2], [17, 16, 5, 0], [21, 19, 7, 1], [23, 21, 8, 4]], tumme: [6, 4, 6, 10, 0], lut: -3, roll: -3 }),
  // Uträknat så att tummens dyna möter pek- och långfingret från andra sidan kortet.
  nyp: { fingrar: [[62, 59, 27.5, 1], [59, 66.5, 32, -1], [52, 52, 25, 0], [45, 46, 22, 2]], tumme: [29.5, -15.5, 28.5, 40, 7], lut: -2, roll: 0 },
  platt: laggNed({ fingrar: [[9, 9, 4, 2], [11, 10, 4, 0], [13, 12, 5, -1], [16, 14, 6, -2]], tumme: [2, 0, 4, 4, 0], lut: -1, roll: 0 }),
  oppen: { fingrar: [[4, 11, 6, 3], [8, 15, 8, 0], [13, 19, 10, -2], [17, 21, 11, -5]], tumme: [-4, 8, 4, 8, 0], lut: 6, roll: -138 },
  // Tummen ligger längs pekfingrets sida.
  knuten: { fingrar: [[62, 82, 38, 1], [66, 84, 40, 0], [69, 84, 40, -1], [71, 80, 38, -3]], tumme: [-6, 0.5, 43, 8, 13], lut: 6, roll: -4 },
};

/** Där vänster hand vilar: fingertopparna på filten, lite inåt. Höger hand ligger lite längre fram och mer vriden, för en hållning som är helt lika på båda sidor ser stel ut. */
export const VILA = { punkt: new Vector3(0.204, 0, -1.413), riktning: -13 } as const;
export const VILA_HOGER = { punkt: new Vector3(0.188, 0, -1.4), riktning: -23 } as const;
export function nyaVridningar(): Quaternion[] {
  return Array.from({ length: HANDBEN }, () => new Quaternion());
}
/** Handleden och handens vridning när handen vilar. */
export const VILOLAGE = (() => {
  const vridningar = nyaVridningar(), { lut, roll } = GREPPEN.vila;
  handvridningar(GREPPEN.vila, vridningar);
  const vridning = handens(VILA.riktning, lut, roll, new Quaternion());
  const handled = VILA.punkt.clone().sub(topparna(vridningar, new Vector3()).applyQuaternion(vridning));
  return { handled, vridning, vridningar };
})();

/** Riktningen som en hand får av sig själv, i grader: rakt ut från en punkt strax bakom armbågen. Gäller vänster sida. */
export const naturligRiktning = (punkt: Vector3): number => Math.max(-38, Math.min(26, Math.atan2(punkt.x - 0.31, punkt.z + 1.82) / GRAD));
