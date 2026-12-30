// Kortets böjning under tummen, och avståndet till papperet.
// Speglad ur games (rorelser/rigg/dockan/kropp/korttumboj.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {CARD} from './bordet.ts';

const mjukt = (v: number) => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
const avtoning = (v: number) => (Math.abs(v) < 1 ? (1 + Math.cos(Math.PI * v)) / 2 : 0);

export function tumbojensDjup(tumfas?: number): number {
  if (tumfas === undefined) return 0;
  const t = 11 * tumfas;
  return 0.0014 * mjukt((t - 2) / 1.9) * mjukt((6.3 - t) / 1.5);
}

export function kortkantshojd(x: number, z: number, tumfas?: number): number {
  return -tumbojensDjup(tumfas) * avtoning((x + 0.02) / 0.011) * avtoning((z + CARD.height / 2) / 0.016);
}

export function pappretsHojd(x: number, z: number, tumfas?: number, b?: readonly number[]) {
  return kortkantshojd(x, z, tumfas) - (b?.[0] ?? 0) * (2 * x / CARD.width) ** 2 - (b?.[1] ?? 0) * (2 * z / CARD.height) ** 2;
}

export function punktPaKortet(x: number, z: number): [number, number] {
  const r = CARD.corner, w = CARD.width / 2 - r, h = CARD.height / 2 - r;
  const u = Math.max(-w, Math.min(w, x)), v = Math.max(-h, Math.min(h, z));
  const d = Math.hypot(x - u, z - v);
  return d > r ? [u + (x - u) * r / d, v + (z - v) * r / d] : [x, z];
}

export function avstandTillPappret(px: number, y: number, pz: number, tumfas?: number, b?: readonly number[], langsida?: -1 | 1) {
  const projicera = langsida === undefined ? punktPaKortet : (_x: number, z: number): [number, number] =>
    [langsida * CARD.width / 2, Math.max(-CARD.height / 2 + CARD.corner, Math.min(CARD.height / 2 - CARD.corner, z))];
  let [u, v] = projicera(px, pz);
  const avstand = (x: number, z: number) =>
    Math.hypot(x - px, z - pz, Math.max(0, Math.abs(y - pappretsHojd(x, z, tumfas, b)) - CARD.thickness / 2));
  let minst = avstand(u, v);
  const bojt = !!(b?.[0] || b?.[1]);
  if (minst > 0 && (bojt || (tumbojensDjup(tumfas) && Math.abs(u + 0.020) < 0.015 && v < -CARD.height / 2 + 0.020))) {
    for (let steg = bojt ? CARD.height / 4 : 0.002; steg >= 0.00001; steg /= 2) {
      const mittX = u, mittZ = v;
      for (const dx of [-steg, 0, steg]) for (const dz of [-steg, 0, steg]) {
        const [q, r] = projicera(mittX + dx, mittZ + dz);
        const a = avstand(q, r);
        if (a < minst) { minst = a; u = q; v = r; }
      }
    }
  }
  return {sida: y - pappretsHojd(u, v, tumfas, b), avstand: minst};
}
