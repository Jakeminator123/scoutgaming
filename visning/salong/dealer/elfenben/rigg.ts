// Skelettet: 46 ben som håller i huden och tyget. Armarna räknas ut från händerna, så att händerna alltid är där de ska.
import { Bone, Matrix4, Quaternion, Skeleton, Vector3 } from 'three';
import type { Sida } from '../../typer.ts';
import { FINGRAR, GRUNDLAGE, knogvridning, TUMME, tumvridning, type Fingerlage } from './hand.ts';
import { ARMBAGSHALL, AXEL, bojArm, HALSROT, NACKLED, SVANK } from './stomme.ts';

/** Benens nummer. Höger sidas ben kommer `SIDBEN` senare än vänster sidas. */
export const BEN = { rot: 0, brost: 1, hals: 2, huvud: 3, axel: 4, overarm: 5, armbage: 6, underarm: 7, handled: 8, hand: 9, finger: 10, tumme: 22 } as const;
const SIDBEN = 21;
export const ANTAL_BEN = BEN.axel + SIDBEN * 2;
export const tillHoger = (ben: number): number => (ben >= BEN.axel ? ben + SIDBEN : ben);

const GRAD = Math.PI / 180;
const MM = 0.001;

export type Handlage = {
  /** Handledens läge och handens vridning. */
  readonly lage: Vector3;
  readonly vridning: Quaternion;
  /** Fyra fingrar om fyra tal och tummens fyra, samma ordning som i `Fingerlage`. */
  readonly fingrar: Float32Array;
};

export type Hallning = {
  /** Bålens lutning framåt, vridning och lutning åt sidan, i radianer. */
  fram: number; vrid: number; sned: number;
  /** Hur högt bröstet har andats in, i meter. */
  andning: number;
  /** Huvudets nick, vridning och lutning mot axeln, i radianer. */
  nick: number; blick: number; lut: number;
  readonly hander: Readonly<Record<Sida, Handlage>>;
};

export function platta(lage: Fingerlage, ut: Float32Array): Float32Array {
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) ut[i * 4 + k] = lage.fingrar[i]![k]!;
  for (let k = 0; k < 4; k++) ut[16 + k] = lage.tumme[k]!;
  return ut;
}

export type Rigg = ReturnType<typeof skapaRigg>;

/** `vila` är hållningen som huden och tyget är formade i, men med fingrarna i grundläget. */
export function skapaRigg(vila: Hallning) {
  const ben = Array.from({ length: ANTAL_BEN }, () => new Bone());
  const rot = ben[BEN.rot]!;
  // Kroppens ben hänger alla direkt i roten, och fingrarna i sin hand.
  for (let i = 1; i < ANTAL_BEN; i++) {
    const nr = i >= BEN.axel + SIDBEN ? i - SIDBEN : i;
    const forsta = i - nr;
    const led = nr - BEN.finger;
    if (led < 0) rot.add(ben[i]!);
    else ben[led % 3 === 0 ? forsta + BEN.hand : i - 1]!.add(ben[i]!);
  }

  const q1 = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion(), qBrost = new Quaternion(), qHals = new Quaternion();
  const v1 = new Vector3(), v2 = new Vector3(), axel = new Vector3(), armbage = new Vector3(), handled = new Vector3(), hall = new Vector3();
  const xAxel = new Vector3(1, 0, 0), yAxel = new Vector3(0, 1, 0), zAxel = new Vector3(0, 0, 1);
  const bas = new Matrix4(), bx = new Vector3(), by = new Vector3(), bz = new Vector3();
  type Fyra = [number, number, number, number];
  const fingrar: { fingrar: [Fyra, Fyra, Fyra, Fyra]; tumme: Fyra } = { fingrar: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], tumme: [0, 0, 0, 0] };

  /** En ram med z längs benet och x tvärs över armens plan. */
  const ram = (fran: Vector3, till: Vector3, tvars: Vector3, ut: Quaternion): Quaternion => {
    bz.subVectors(till, fran).normalize();
    bx.copy(tvars).addScaledVector(bz, -tvars.dot(bz)).normalize();
    by.crossVectors(bz, bx);
    return ut.setFromRotationMatrix(bas.makeBasis(bx, by, bz));
  };
  const kringSvanken = (punkt: Vector3, ut: Vector3): Vector3 => ut.subVectors(punkt, SVANK).applyQuaternion(qBrost).add(SVANK);

  const sidor = { vanster: { tecken: 1, forst: 0 }, hoger: { tecken: -1, forst: SIDBEN } } as const;
  const viloram = { vanster: { over: new Quaternion(), under: new Quaternion(), hand: new Quaternion() }, hoger: { over: new Quaternion(), under: new Quaternion(), hand: new Quaternion() } };
  let formas = true;

  const stallArm = (h: Hallning, sida: Sida): void => {
    const { tecken, forst } = sidor[sida];
    const hand = h.hander[sida];
    const vilar = viloram[sida];
    v1.copy(AXEL);
    v1.y += h.andning * 0.8;
    v1.x *= tecken;
    kringSvanken(v1, axel);
    handled.copy(hand.lage);
    hall.copy(ARMBAGSHALL);
    hall.x *= tecken;
    bojArm(axel, handled, hall, armbage);
    // Armens plan: armbågens axel pekar uppåt och inåt för båda armarna.
    v1.subVectors(armbage, axel);
    v2.subVectors(handled, armbage);
    hall.crossVectors(v1, v2).normalize();
    const over = ram(axel, armbage, hall, q1);
    if (formas) vilar.over.copy(over).invert();
    const a = ben[forst + BEN.axel]!, o = ben[forst + BEN.overarm]!, m = ben[forst + BEN.armbage]!, u = ben[forst + BEN.underarm]!;
    const l = ben[forst + BEN.handled]!, e = ben[forst + BEN.hand]!;
    o.position.copy(axel);
    o.quaternion.copy(over).multiply(vilar.over);
    a.position.copy(axel);
    a.quaternion.copy(qBrost).slerp(o.quaternion, 0.5);
    const under = ram(armbage, handled, hall, q2);
    if (formas) vilar.under.copy(under).invert();
    u.position.copy(armbage);
    u.quaternion.copy(under).multiply(vilar.under);
    m.position.copy(armbage);
    m.quaternion.copy(o.quaternion).slerp(u.quaternion, 0.5);
    e.position.copy(handled);
    if (formas) vilar.hand.copy(hand.vridning).invert();
    e.quaternion.copy(hand.vridning);
    // Manschetten följer med när handen vrids kring underarmen, men inte när handleden böjs.
    q3.copy(hand.vridning).multiply(vilar.hand);
    bz.subVectors(handled, armbage).normalize();
    q3.multiply(q1.copy(u.quaternion).invert());
    const langs = q3.x * bz.x + q3.y * bz.y + q3.z * bz.z;
    q3.set(bz.x * langs, bz.y * langs, bz.z * langs, q3.w).normalize();
    l.position.copy(handled);
    l.quaternion.identity().slerp(q3, 0.85).multiply(u.quaternion);

    for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) fingrar.fingrar[i]![k] = hand.fingrar[i * 4 + k]!;
    for (let k = 0; k < 4; k++) fingrar.tumme[k] = hand.fingrar[16 + k]!;
    for (let i = 0; i < 5; i++) {
      const tumme = i === 4;
      const rotben = ben[forst + BEN.finger + i * 3]!;
      const knoge = tumme ? TUMME.rot : FINGRAR[i]!.knoge;
      const langd = tumme ? TUMME.langd : FINGRAR[i]!.langd;
      if (tumme) tumvridning(fingrar, q1);
      else knogvridning(i, fingrar, q1);
      rotben.position.set(knoge[0] * MM * tecken, knoge[1] * MM, knoge[2] * MM);
      speglad(rotben.quaternion.copy(q1), tecken);
      for (let k = 1; k < 3; k++) {
        const led = ben[forst + BEN.finger + i * 3 + k]!;
        led.position.set(0, 0, langd[k - 1]! * MM);
        led.quaternion.setFromAxisAngle(xAxel, (tumme ? fingrar.tumme[k + 1]! : fingrar.fingrar[i]![k]!) * GRAD);
      }
    }
  };

  const stall = (h: Hallning): void => {
    rot.position.set(0, 0, 0);
    qBrost.setFromAxisAngle(yAxel, h.vrid).multiply(q1.setFromAxisAngle(xAxel, h.fram)).multiply(q2.setFromAxisAngle(zAxel, h.sned));
    const brost = ben[BEN.brost]!;
    brost.quaternion.copy(qBrost);
    kringSvanken(SVANK, brost.position);
    brost.position.y += h.andning * 0.6;
    // Halsen tar en del av huvudets vridning, och huvudet resten.
    qHals.copy(qBrost).multiply(q1.setFromAxisAngle(yAxel, h.blick * 0.4)).multiply(q2.setFromAxisAngle(xAxel, h.nick * 0.38)).multiply(q3.setFromAxisAngle(zAxel, h.lut * 0.4));
    const hals = ben[BEN.hals]!, huvud = ben[BEN.huvud]!;
    kringSvanken(HALSROT, hals.position);
    hals.position.y += h.andning * 0.7;
    hals.quaternion.copy(qHals);
    huvud.position.subVectors(NACKLED, HALSROT).applyQuaternion(qHals).add(hals.position);
    huvud.quaternion.copy(qHals).multiply(q1.setFromAxisAngle(yAxel, h.blick * 0.6)).multiply(q2.setFromAxisAngle(xAxel, h.nick * 0.62)).multiply(q3.setFromAxisAngle(zAxel, h.lut * 0.6));
    stallArm(h, 'vanster');
    stallArm(h, 'hoger');
    formas = false;
  };

  const grund: Hallning = { ...vila, hander: { vanster: { ...vila.hander.vanster, fingrar: platta(GRUNDLAGE, new Float32Array(20)) }, hoger: { ...vila.hander.hoger, fingrar: platta(GRUNDLAGE, new Float32Array(20)) } } };
  stall(grund);
  rot.updateMatrixWorld(true);
  const skelett = new Skeleton(ben);
  const handgrund = ben[BEN.hand]!.matrixWorld.clone();
  return { ben, rot, skelett, stall, handgrund };
}

/** Spegelbilden i x av en vridning: höger hand gör samma sak som vänster. */
export function speglad(q: Quaternion, tecken: number): Quaternion {
  return tecken > 0 ? q : q.set(q.x, -q.y, -q.z, q.w);
}
