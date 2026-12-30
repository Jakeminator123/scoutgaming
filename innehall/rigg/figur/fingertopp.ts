// Fingertoppens mitt och radie, mätta på huden.
// Speglad ur games (rorelser/rigg/dockan/kropp/fingertopp.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {add, dot, length, mul, sub, unit, type Vec3} from './bordet.ts';

const medel = (p: Vec3[]): Vec3 => mul(p.reduce((s, q) => add(s, q), [0, 0, 0] as Vec3), 1 / p.length);
function huvudaxel(moln: Vec3[], ungefar: Vec3): Vec3 {
  const c = medel(moln), C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of moln) { const d = sub(p, c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i]![j]! += d[i]! * d[j]!; }
  let v = unit(ungefar); for (let k = 0; k < 100; k++) v = unit([0, 1, 2].map(i => C[i]![0]! * v[0] + C[i]![1]! * v[1] + C[i]![2]! * v[2]) as Vec3);
  return dot(v, ungefar) < 0 ? mul(v, -1) : v;
}
export function fingertopp(h2: Vec3, h3: Vec3, moln: Vec3[], handflata?: Vec3): {punkt: Vec3; radie: number; vinkel: number; dyna?: number} | null {
  if (moln.length < 20) return null;
  const d = huvudaxel(moln, sub(medel(moln), h3)), s = moln.map(p => dot(sub(p, h3), d)), slut = Math.max(...s);
  const snitt = moln.filter((_, i) => s[i]! > slut - 0.010 && s[i]! < slut - 0.005); if (snitt.length < 6) return null;
  const mitt = medel(snitt), radie = snitt.reduce((x, p) => { const q = sub(p, mitt); return x + length(sub(q, mul(d, dot(q, d)))); }, 0) / snitt.length;
  const punkt = add(mitt, mul(d, slut - radie - dot(sub(mitt, h3), d)));
  const vinkel = Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(punkt, h3)), unit(sub(h3, h2)))))) * 180 / Math.PI;
  if (!handflata) return {punkt, radie, vinkel};
  const ned = unit(sub(handflata, mul(d, dot(handflata, d))));
  return {punkt, radie, vinkel, dyna: Math.max(...moln.map(p => dot(sub(p, punkt), ned)))};
}
