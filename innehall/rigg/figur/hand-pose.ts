// Handens egna riktningar ur dess 21 punkter.
// Speglad ur games (rorelser/rigg/dockan/kropp/hand-pose.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {cross, dot, mul, sub, unit, type Vec3} from './bordet.ts';
export {fingerkedjor as FINGERS} from './hand.ts';
export type Axes = {forward: Vec3; palm: Vec3; across: Vec3};
export const axesOf = (p: Vec3[], sign: number): Axes => { const forward = unit(sub(p[9]!, p[0]!)), raw = mul(unit(cross(sub(p[5]!, p[0]!), sub(p[17]!, p[0]!))), sign), palm = unit(sub(raw, mul(forward, dot(raw, forward)))); return {forward, palm, across: cross(palm, forward)}; };
export const local = (p: Vec3[], a: Axes): Vec3[] => p.map(q => { const d = sub(q, p[0]!); return [dot(d, a.forward), dot(d, a.palm), dot(d, a.across)]; });
