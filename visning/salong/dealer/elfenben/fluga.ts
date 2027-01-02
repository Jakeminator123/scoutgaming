// Flugan: två vingar med veck som löper ihop i en knut. Figurens enda färg.
import { Vector3 } from 'three';
import { kulle, kurva, steg } from './rakning.ts';
import { nyttRutnat, raknaNormaler, type Yta } from './yta.ts';

/** Knutens mitt, framför kragens knapp. */
const KNUT = new Vector3(0, 0.2945, -1.6215);

/** En vinge från knuten (0) till spetsen (1): halva höjden och halva tjockleken. */
const HOJD = kurva([0, 0.007], [0.12, 0.0083], [0.4, 0.0131], [0.75, 0.0177], [1, 0.0192]);
const DJUP = kurva([0, 0.0066], [0.16, 0.0086], [0.45, 0.0092], [0.8, 0.0062], [1, 0.0034]);
const LANGD = 0.0425;

/** En vinge. `bakre` är lagret bakom, som är lite längre och pekar lite nedåt. */
function vinge(tathet: number, bakre: boolean): Yta {
  const rader = Math.round(16 * tathet);
  const kolumner = Math.round(26 * tathet);
  const yta = nyttRutnat(rader, kolumner, { sluten: true, vand: true });
  const lut = bakre ? -0.075 : 0.03;
  for (let r = 0; r < rader; r++) {
    const u = Math.min(1, r / (rader - 3));
    // De två sista raderna sluter änden.
    const slut = r <= rader - 3 ? 1 : r === rader - 2 ? 0.8 : 0.02;
    const h = HOJD(u) * (bakre ? 0.97 : 1), djup = DJUP(u);
    const samlat = steg(0, 0.08, u) * steg(0.95, 0.15, u) * (slut === 1 ? 1 : 0);
    for (let k = 0; k < kolumner; k++) {
      const v = (k / kolumner) * Math.PI * 2;
      const c = Math.cos(v), s = Math.sin(v);
      // Nästan rektangulärt snitt med runda hörn.
      const mot = Math.sign(s) * Math.pow(Math.abs(s), 0.7);
      const fram = Math.sign(c) * Math.pow(Math.abs(c), 0.78);
      // Tyget är samlat i knuten: en djup fåra i mitten mellan två ryggar, som slätas ut mot spetsen.
      const veck = (0.3 * kulle(Math.abs(mot) - 0.46, 0.2) - 0.62 * kulle(mot, 0.15)) * samlat;
      const z = (fram + Math.sign(c) * veck * Math.abs(fram)) * djup * slut;
      const x = u * LANGD * (bakre ? 1.1 : 1) + (slut < 1 ? 0.0005 : 0) - 0.0016 * (1 - mot * mot) * steg(0.6, 1, u);
      const y = mot * h * (slut < 1 ? 0.94 + slut * 0.06 : 1);
      const px = 0.003 + x * Math.cos(lut) - y * Math.sin(lut) * u;
      const i = (r * kolumner + k) * 3;
      yta.lagen[i] = px;
      yta.lagen[i + 1] = KNUT.y + y + x * Math.sin(lut);
      // Vingarna böjer sig bakåt runt halsen, och lutar som bröstet de ligger mot.
      yta.lagen[i + 2] = KNUT.z + z - 3.4 * px * px - y * 0.3 - (bakre ? 0.0066 : 0);
    }
  }
  raknaNormaler(yta);
  return yta;
}

function knut(tathet: number): Yta {
  const rader = Math.round(13 * tathet);
  const kolumner = Math.round(22 * tathet);
  const yta = nyttRutnat(rader, kolumner, { sluten: true, vand: true });
  for (let r = 0; r < rader; r++) {
    const lat = ((r / (rader - 1)) * 2 - 1) * 1.5;
    for (let k = 0; k < kolumner; k++) {
      const v = (k / kolumner) * Math.PI * 2;
      const cy = Math.sin(lat), ring = Math.cos(lat);
      const c = Math.cos(v) * ring, s = -Math.sin(v) * ring;
      const rund = (x: number, e: number): number => Math.sign(x) * Math.pow(Math.abs(x), e);
      const i = (r * kolumner + k) * 3;
      const y = rund(cy, 0.72), x = rund(s, 0.74);
      yta.lagen[i] = x * (0.0098 - 0.0014 * (1 - y * y));
      yta.lagen[i + 1] = KNUT.y + y * 0.0108;
      // Två veck löper uppifrån och ner i knuten.
      yta.lagen[i + 2] = KNUT.z + 0.0014 - y * 0.0032 + rund(c, 0.76) * (0.0102 - (0.0011 * kulle(x - 0.22, 0.16) + 0.0008 * kulle(x + 0.4, 0.15)) * (1 - y * y));
    }
  }
  raknaNormaler(yta);
  return yta;
}

/** Flugans delar på figurens vänstra sida, och knuten i mitten. */
export function byggFluga(tathet: number): { sida: Yta[]; mitt: Yta } {
  return { sida: [vinge(tathet, false), vinge(tathet, true)], mitt: knut(tathet) };
}
