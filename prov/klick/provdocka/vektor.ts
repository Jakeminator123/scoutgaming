// Räkning med punkter och vridningar. Vridningar är kvaternioner i ordningen x, y, z, w, som i glTF.
import type { Punkt, Vridning } from './typer.ts';

export const INGEN: Vridning = [0, 0, 0, 1];

export const plus = (a: Punkt, b: Punkt): Punkt => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const minus = (a: Punkt, b: Punkt): Punkt => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const ganger = (a: Punkt, k: number): Punkt => [a[0] * k, a[1] * k, a[2] * k];
export const prick = (a: Punkt, b: Punkt): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const kryss = (a: Punkt, b: Punkt): Punkt => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const langd = (a: Punkt): number => Math.hypot(a[0], a[1], a[2]);
export const enhet = (a: Punkt): Punkt => ganger(a, 1 / langd(a));

/** Vrid runt en axel med längden ett, i radianer. */
export function runt(axel: Punkt, vinkel: number): Vridning {
  const s = Math.sin(vinkel / 2);
  return [axel[0] * s, axel[1] * s, axel[2] * s, Math.cos(vinkel / 2)];
}

/** Först b, sedan a. */
export const ihop = (a: Vridning, b: Vridning): Vridning => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

export const bakat = (q: Vridning): Vridning => [-q[0], -q[1], -q[2], q[3]];

export function vrid(q: Vridning, p: Punkt): Punkt {
  const v: Punkt = [q[0], q[1], q[2]];
  const t = ganger(kryss(v, p), 2);
  return plus(plus(p, ganger(t, q[3])), kryss(v, t));
}

/** Kortaste vridningen från en riktning till en annan. Riktningarna har längden ett och är inte motsatta. */
function mellan(a: Punkt, b: Punkt): Vridning {
  const k = kryss(a, b);
  const w = 1 + prick(a, b);
  const l = Math.hypot(langd(k), w);
  return [k[0] / l, k[1] / l, k[2] / l, w / l];
}

/** Vridningen som för `fram` till `nyFram` och världens uppåt till `nyUpp`. Paren är vinkelräta. */
export function rikta(fram: Punkt, nyFram: Punkt, nyUpp: Punkt): Vridning {
  const forst = mellan(fram, nyFram);
  const upp = vrid(forst, [0, 1, 0]);
  return ihop(runt(nyFram, Math.atan2(prick(kryss(upp, nyUpp), nyFram), prick(upp, nyUpp))), forst);
}
