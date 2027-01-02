// Figurens stomme i vila: var lederna sitter, i meter i bordets koordinater. Plaggen och huden byggs runt den, och rörelserna utgår
// från den. Vänster arm är figurens vänstra, alltså på positiva x till höger i bilden. Höger arm är dess spegelbild.
import { Vector3 } from 'three';

export const AXEL = new Vector3(0.172, 0.262, -1.7);
export const OVERARM = 0.28;
export const UNDERARM = 0.25;
/** Huvudets mitt, och leden det vrids kring. */
export const HUVUD = new Vector3(0, 0.475, -1.665);
export const NACKLED = new Vector3(0, 0.415, -1.69);
export const HALSROT = new Vector3(0, 0.285, -1.712);
/** Bröstet lutar kring svanken, som ligger dold under bordet. */
export const SVANK = new Vector3(0, -0.28, -1.715);

/** Åt vilket håll vänster armbåge helst pekar: utåt och bakåt, lite nedåt. */
export const ARMBAGSHALL = new Vector3(0.64, -0.1, -0.77).normalize();

const langs = new Vector3();
const tvars = new Vector3();

/**
 * Två ben som räcker från axeln till handleden. Skriver armbågens läge i `ut` och flyttar `handled` närmare om armen inte räcker.
 */
export function bojArm(axel: Vector3, handled: Vector3, hall: Vector3, ut: Vector3): Vector3 {
  langs.subVectors(handled, axel);
  const mest = (OVERARM + UNDERARM) * 0.995;
  let d = langs.length();
  if (d > mest) {
    langs.multiplyScalar(mest / d);
    handled.copy(axel).add(langs);
    d = mest;
  }
  langs.divideScalar(Math.max(d, 1e-6));
  const fram = (OVERARM * OVERARM + d * d - UNDERARM * UNDERARM) / (2 * Math.max(d, 1e-6));
  const hojd = Math.sqrt(Math.max(OVERARM * OVERARM - fram * fram, 0));
  tvars.copy(hall).addScaledVector(langs, -hall.dot(langs)).normalize();
  return ut.copy(axel).addScaledVector(langs, fram).addScaledVector(tvars, hojd);
}
