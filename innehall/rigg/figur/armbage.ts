// Armbågens hjälpleder och underarmens vridning.
// Speglad ur games (rorelser/rigg/dockan/kropp/armbage.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import { MathUtils, Quaternion, Vector3 } from 'three';

export type Armbagsband = {halfLength: number; radius?: number; pivotSupport?: number; pivot: number[]; axis: number[]; bindRotation: number[]; helpers: string[]};
const sinc = (t: number) => Math.abs(t) < 1e-9 ? 1 : Math.sin(t) / t;

export function bojaxel(over:Vector3, under:Vector3, egenArm:boolean) {
  const normal=over.clone().cross(under);
  const fram=over.clone().cross(new Vector3(0,0,1));
  const rak=egenArm && over.angleTo(under)<MathUtils.degToRad(20) &&
    fram.lengthSq()>0.5*over.lengthSq();
  if(rak || normal.length()<0.1*over.length()*under.length())return fram.normalize();
  return normal.normalize();
}

export function bandvridning(vinkel:number) {
  const extra=Math.max(0, Math.abs(vinkel)-Math.PI/2);
  return Math.sign(vinkel)*Math.min(extra, Math.PI/3);
}

export function armvridning(vinkel:number,vila:number,overarm:number) {
  const delta=vinkel-vila;
  const total=vila+Math.atan2(Math.sin(delta),Math.cos(delta));
  const motvrid=Math.max(0,-Math.sign(total)*overarm);
  const flytta=Math.sign(total)*Math.min(motvrid,Math.max(0,Math.abs(total)-Math.PI*.75));
  return {flytta,rest:total-flytta};
}

export function armbagslagen(q: Quaternion, band: Armbagsband, forra: number | null = null) {
  const bind = new Quaternion().fromArray(band.bindRotation), delta = q.clone().multiply(bind.clone().conjugate()), axel = new Vector3().fromArray(band.axis), slut = axel.clone().applyQuaternion(delta);
  const kors = new Vector3().crossVectors(axel, slut), theta = Math.atan2(kors.length(), slut.dot(axel)), riktning = kors.lengthSq() > 1e-18 ? kors.normalize() : new Vector3(1, 0, 0);
  const om = (a: Vector3, v: number) => new Quaternion().setFromAxisAngle(a, v), rest = om(riktning, theta).conjugate().multiply(delta); if (rest.w < 0) rest.set(-rest.x, -rest.y, -rest.z, -rest.w);
  let vrid = 2 * Math.atan2(new Vector3(rest.x, rest.y, rest.z).dot(axel), rest.w);
  if (forra !== null) vrid += 2 * Math.PI * Math.round((forra - vrid) / (2 * Math.PI));

  const a = band.halfLength, tvars = new Vector3().crossVectors(riktning, axel), pivot = new Vector3().fromArray(band.pivot);
  const kvot = Math.cos(theta / 2) / sinc(theta / 2);
  const plats = band.radius && band.radius > 0 && theta > 0 ? a / Math.tan(theta / 2) / band.radius - 1 : Infinity;
  const utvidgning = Math.max(0, Math.min(.30, plats, 1 / Math.sqrt(kvot) - 1));
  const stod = band.pivotSupport ? axel.clone().multiplyScalar(Math.sin(theta/2))
    .addScaledVector(tvars,-Math.cos(theta/2)).multiplyScalar(a*Math.tan(theta/4)*band.pivotSupport) : null;
  const leder = band.helpers.map((_, k) => {
    const f = (k + 1) / (band.helpers.length + 1), v = f * theta;
    const langs = 2 * f * kvot * sinc(v) - 1, normal = f * v * kvot * sinc(v / 2) ** 2;
    const skala = 1 + utvidgning * (27 / 4 * f * (1 - f) ** 2) ** 2;
    const del = om(riktning, v).multiply(om(axel, f * (1 + f) / 2 * vrid));
    const lage = pivot.clone().addScaledVector(axel, a * langs).addScaledVector(tvars, a * normal)
      .addScaledVector(axel.clone().applyQuaternion(del), -a * (2 * f - 1) * skala);
    if (stod) lage.addScaledVector(stod, (4*f*(1-f))**2);
    return {lage, vridning: del.multiply(bind), skala};
  });
  return {leder, vrid};
}
