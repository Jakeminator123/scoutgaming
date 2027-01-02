// Örat: ett rutnät i polära koordinater, från hålet mitt i, ut över ribborna till den rullade kanten och tillbaka in mot huvudet.
// Millimeter från huvudets mitt, för figurens vänstra öra.
import { Quaternion, Vector3 } from 'three';
import { kulle, kurva, steg } from './rakning.ts';
import { nyttRutnat, raknaNormaler, type Rutnat } from './yta.ts';

/** Örats mitt på huvudet, och hur det står ut: bakkanten ut från skallen och toppen lite bakåt. */
const MITT = new Vector3(73.5, -13, -13);
const VRIDNING = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.16)
  .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.4))
  .premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.1));

// Ytterkanten runt örat. Vinkeln är 0 rakt bakåt, 90 uppåt, 180 mot ansiktet och 270 vid örsnibben.
const KANT = kurva([-90, 31], [-50, 24.5], [-10, 20], [30, 24], [62, 30.5], [95, 31], [130, 23], [165, 14.5], [200, 12.5], [235, 20], [270, 31], [310, 24.5], [350, 20]);

/** Halva örats höjd ut från sitt plan, vid `s` från mitten (0) till kanten (1) i riktningen `v`. */
function relief(v: number, s: number): number {
  const uppe = steg(200, 120, v) * steg(-60, 5, v);
  const nere = steg(215, 262, v) + steg(-28, -72, v);
  const fram = steg(138, 168, v) * steg(228, 200, v);
  // Skålen i mitten, den inre ribban, fåran och den yttre ribban.
  let h = -8.5 * steg(0.5, 0.16, s);
  h += (2.6 * kulle(s - 0.56, 0.13) - 1.2 * kulle(s - 0.75, 0.1)) * uppe;
  h += 3.4 * kulle(s - 0.93, 0.1) * Math.max(uppe, 0.25 * (1 - nere));
  h += 2.2 * kulle(s - 0.6, 0.2) * steg(-62, -38, v) * steg(0, -25, v);
  // Örsnibben är len och tjock, och broskfliken framför hålet lutar bakåt över det.
  h += 1.6 * nere * steg(0.3, 0.7, s);
  h += 6 * kulle(s - 0.62, 0.3) * fram;
  return h;
}

export function byggOra(tathet: number): Rutnat {
  const kolumner = Math.round(42 * tathet);
  const inre = Math.round(14 * tathet);
  const rader = inre + 5;
  const yta = nyttRutnat(rader, kolumner, { sluten: true, vand: true });
  const p = new Vector3();
  for (let r = 0; r < rader; r++) {
    for (let k = 0; k < kolumner; k++) {
      const v = (k / kolumner) * 360 - 90;
      const rad = (v * Math.PI) / 180;
      const kant = KANT(v);
      const fram = steg(138, 168, v) * steg(228, 200, v);
      let s: number, h: number;
      if (r < inre) {
        s = Math.pow(r / (inre - 1), 0.85);
        h = relief(v, s);
      } else {
        // Runt kanten och in på baksidan, som smalnar av mot skallen.
        const t = (r - inre + 1) / (rader - inre);
        s = 1 + 0.045 * Math.sin(Math.PI * Math.min(1, t * 1.6)) - 0.42 * steg(0.25, 1, t);
        h = relief(v, 1) - 3.4 * Math.sin(Math.min(1, t * 1.7) * Math.PI * 0.5) - 15 * steg(0.3, 1, t);
      }
      // Framkanten sjunker in i kinden i stället för att stå ut.
      h -= 7 * fram * steg(0.75, 1, s);
      p.set(h, Math.sin(rad) * kant * s, -Math.cos(rad) * kant * s);
      p.applyQuaternion(VRIDNING).add(MITT).toArray(yta.lagen, (r * kolumner + k) * 3);
    }
  }
  raknaNormaler(yta);
  // Alla punkter i den första raden sitter mitt i hålet och har ingen egen lutning. De får örats riktning.
  p.set(1, 0, 0).applyQuaternion(VRIDNING);
  for (let k = 0; k < kolumner; k++) p.toArray(yta.normaler, k * 3);
  return yta;
}
