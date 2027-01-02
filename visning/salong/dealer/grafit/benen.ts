// Benen som näten hänger på, uppställda i bindningen: kroppen och armarna i vila, och fingrarna raka.
import { Bone, Group, Matrix4, Quaternion, Skeleton, Vector3 } from 'three';
import type { Bit } from './bit.ts';
import { VILOLAGE } from './grepp.ts';
import { HANDENS_BEN } from './hand.ts';
import { ARMBEN, BEN, KROPPSBEN, LEDER, SIDANS_BEN, losArm, nyttArmlage, sidansStart } from './skelett.ts';

/** Vänster arm när handen vilar. Ärmen byggs runt den. */
export const VILOARM = (() => {
  const lage = nyttArmlage();
  losArm(LEDER.arm, VILOLAGE.handled, lage);
  return lage;
})();
/** Så långt ut på underarmen sitter benet som följer handens vridning. */
export const VRIDPLATS = 0.62;

/** Speglar en vridning i x = 0. */
export const speglaVridning = (q: Quaternion): Quaternion => q.set(q.x, -q.y, -q.z, q.w);
/** Benet på andra sidan. Kroppens ben svarar mot sig själva. */
export const andraSidan = (ben: number): number => (ben < KROPPSBEN ? ben : ben < KROPPSBEN + SIDANS_BEN ? ben + SIDANS_BEN : ben - SIDANS_BEN);

/** Alla ben i ordning. Armens ben ligger löst under roten, för de räknas ut var för sig, och fingrarna hänger i handen. */
export function skapaBen(): { readonly rot: Group; readonly ben: readonly Bone[]; readonly skelett: Skeleton } {
  const rot = new Group(), ben = Array.from({ length: KROPPSBEN + 2 * SIDANS_BEN }, () => new Bone());
  const { bal, brost, hals, huvud } = LEDER;
  const ogonen = new Vector3(0, 0.4744, -1.6126);
  const kedja = [[BEN.bal, bal, null], [BEN.brost, brost, bal], [BEN.hals, hals, brost], [BEN.huvud, huvud, hals], [BEN.lock, ogonen, huvud]] as const;
  for (const [nr, lage, fran] of kedja) {
    ben[nr]!.position.copy(lage);
    if (fran) ben[nr]!.position.sub(fran);
    (nr === BEN.bal ? rot : ben[nr - 1]!).add(ben[nr]!);
  }
  const { armbage, handled } = VILOARM;
  for (const vanster of [true, false]) {
    const start = sidansStart(vanster);
    const stall = (nr: number, lage: Vector3): void => { ben[start + nr]!.position.set(vanster ? lage.x : -lage.x, lage.y, lage.z); rot.add(ben[start + nr]!); };
    stall(ARMBEN.axel, LEDER.axel);
    stall(ARMBEN.over, LEDER.arm);
    stall(ARMBEN.armbage, armbage);
    stall(ARMBEN.under, armbage);
    stall(ARMBEN.vrid, armbage.clone().lerp(handled, VRIDPLATS));
    stall(ARMBEN.hand, handled);
    const hand = ben[start + ARMBEN.hand]!;
    hand.quaternion.copy(VILOLAGE.vridning);
    for (const [nr, { foralder, lage, vridning }] of HANDENS_BEN.entries()) {
      if (foralder < 0) continue;
      const mitt = ben[start + ARMBEN.hand + nr]!, over = HANDENS_BEN[foralder]!, bak = over.vridning.clone().invert();
      mitt.position.copy(lage).sub(over.lage).applyQuaternion(bak).multiplyScalar(0.001);
      mitt.quaternion.copy(bak).multiply(vridning);
      if (!vanster) {
        mitt.position.x *= -1;
        speglaVridning(mitt.quaternion);
      }
      ben[start + ARMBEN.hand + foralder]!.add(mitt);
    }
    if (!vanster) speglaVridning(hand.quaternion);
  }
  rot.updateMatrixWorld(true);
  return { rot, ben, skelett: new Skeleton(ben) };
}

const m = new Matrix4(), samlad = new Matrix4(), v = new Vector3();
/** Punkternas lägen och normaler när benen står som de gör nu. Det som grafikkortet annars räknar, för ljusbadet och punktmolnet. */
export function iLage(bit: Pick<Bit, 'antal' | 'lagen' | 'normaler' | 'ben' | 'vikter'>, skelett: Skeleton): { lagen: Float32Array; normaler: Float32Array } {
  const lagen = new Float32Array(bit.antal * 3), normaler = new Float32Array(bit.antal * 3);
  const matriser = skelett.bones.map((ben, i) => m.multiplyMatrices(ben.matrixWorld, skelett.boneInverses[i]!).clone());
  for (let i = 0; i < bit.antal; i++) {
    samlad.elements.fill(0);
    for (let k = 0; k < 4; k++) {
      const vikt = bit.vikter[i * 4 + k]!;
      if (vikt === 0) continue;
      const { elements } = matriser[bit.ben[i * 4 + k]!]!;
      for (let t = 0; t < 16; t++) samlad.elements[t]! += elements[t]! * vikt;
    }
    v.fromArray(bit.lagen, i * 3).applyMatrix4(samlad).toArray(lagen, i * 3);
    v.fromArray(bit.normaler, i * 3).transformDirection(samlad).toArray(normaler, i * 3);
  }
  return { lagen, normaler };
}
