// Höft, hållning och armbågar efter den enskilda kroppen.
// Speglad ur games (rorelser/rigg/individuell.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import { MathUtils, Vector3 } from "three";
import { LIVE } from './bordet.ts';
import type { FigurePose } from './figure-model.ts';

export type Riggroll = "staende-dealer" | "sittande-dealer" | "sittande-spelare" | "neutral";
type Ben = { thigh: number; shin: number; sole: number; hipOffset: Vector3; under: number };
export const vilokna = [10, 14] as const;

export function armbagsvinkel(axel: readonly number[], armbage: readonly number[],
  handled: readonly number[], flytt: readonly number[]) {
  const v = (p: readonly number[]) => new Vector3().fromArray(p);
  const linje = v(handled).sub(v(axel)).normalize();
  const fran = v(armbage).sub(v(axel)).projectOnPlane(linje);
  const till = fran.clone().add(v(flytt)).projectOnPlane(linje);
  if (!linje.lengthSq() || Math.min(fran.lengthSq(), till.lengthSq()) < 1e-12) return 0;
  return Math.atan2(linje.dot(new Vector3().crossVectors(fran, till)), fran.dot(till));
}

export function friHandled(w:Vector3){
  const {felt,rail}=LIVE;
  if(Math.abs(w.x-felt.centre[0])>felt.widthAtEdge/2)return;
  const z=Math.abs(w.z-felt.edgeZ);
  if(z>=rail.width)return;
  const vikt=1-MathUtils.smoothstep(z,rail.width/3,rail.width);
  w.y=Math.max(w.y,(rail.above+.014)*vikt);
}

export function fotplan(roll: Riggroll, plattformCm = 0) {
  const golv = -LIVE.floor.feltOverFloor;
  if (roll !== "staende-dealer") return golv;
  if (!Number.isFinite(plattformCm) || plattformCm < 0 || plattformCm / 100 >= LIVE.floor.feltOverFloor)
    throw Error("Fotplattformen måste ligga mellan golv och filt.");
  return golv + plattformCm / 100;
}

export function grundhoft(roll: Riggroll, hip: Vector3, ben: Ben[], arm: number, golv: number) {
  const sits = roll === "sittande-dealer" || roll === "sittande-spelare";
  const y = sits
    ? golv + LIVE.floor.seatOverFloor + Math.max(...ben.map(b => b.under - b.hipOffset.y))
    : golv + Math.min(...ben.map((b, i) => {
        const kna = MathUtils.degToRad(vilokna[i]!);
        const langd2 = b.thigh ** 2 + b.shin ** 2 + 2 * b.thigh * b.shin * Math.cos(kna);
        return b.sole + Math.sqrt(Math.max(0, langd2 - 0.095 ** 2)) - b.hipOffset.y;
      }));
  const bak = roll === "neutral" ? 0.19 : roll === "sittande-spelare" ? 0.085 : sits ? 0.025 : 0.062;
  const avstand = MathUtils.clamp((arm - 0.51) * 0.6, 0, 0.07);
  return new Vector3(hip.x, y, hip.z - bak - avstand);
}

export function hallning(roll: Riggroll, hoft: Vector3, mitt: Vector3, vila: Vector3, rygg: number, rackvidd: number) {
  const delta = mitt.clone().sub(vila);
  const lutning = MathUtils.smoothstep(rackvidd, 0.10, 0.27);
  const fram = roll === "neutral" ? 0 : roll === "staende-dealer" ? 0.04 + lutning * 0.083 : 0.04 + lutning * 0.045;
  const x = delta.x, z = fram + delta.z;
  const y = Math.sqrt(Math.max(0, rygg ** 2 - x ** 2 - z ** 2)) + delta.y * 0.35;
  const step = new Vector3(x, y, z).add(hoft).sub(mitt);
  return { seat: hoft, step };
}

export function armbagsriktning(
  out: Vector3, dir: Vector3, fot: Vector3, radie: number, axel: Vector3, handled: Vector3,
  sida: number, hand: FigurePose["hands"][number], kon: number, overarm: number,
) {
  if (radie < 1e-6) return;
  const tecken = sida ? 1 : -1;
  if (out.lengthSq() < 1e-8) {
    out.set(tecken, 0, -1).projectOnPlane(dir).normalize();
    if (!out.lengthSq()) out.set(0, -1, 0);
  }
  const punkter = hand?.points;
  const fram = punkter?.length === 21
    ? new Vector3(...punkter[9]!).sub(new Vector3(...punkter[0]!)).normalize()
    : hand ? new Vector3(...hand.forward).normalize() : null;
  const tangent = dir.clone().cross(out);
  const e = new Vector3(), under = new Vector3();
  const kostnader: number[] = [];
  const atSidan=tecken*(handled.x-axel.x);
  const overBordet=MathUtils.smoothstep(handled.z-LIVE.felt.edgeZ,.08,.20);
  const utstrackt=MathUtils.smoothstep(atSidan,.45*overarm,.85*overarm)*overBordet;
  const vridmarginal=MathUtils.lerp(1.15,.45,utstrackt);
  const utat=MathUtils.smoothstep(atSidan,0,.35*overarm)*overBordet;
  const steg = Math.PI / 90, antal = 45;
  let min = Infinity;
  for (let j = -antal; j <= antal; j++) {
    const vinkel = j * steg;
    e.copy(fot).addScaledVector(out, radie * Math.cos(vinkel)).addScaledVector(tangent, radie * Math.sin(vinkel));
    const ut = tecken * (e.x - axel.x);
    const ned = axel.y - e.y;
    const handledsvinkel = fram ? under.copy(handled).sub(e).angleTo(fram) : 0;
    const sarg = LIVE.rail.above + 0.052;
    const kostnad =
      ((ut - 0.23 * overarm) / 0.09) ** 2 +
      ((ned - 0.86 * overarm) / 0.10) ** 2 +
      (vinkel / vridmarginal) ** 2 +
      (Math.min(0, ut - 0.02) / 0.025) ** 2 +
      utat * (Math.min(0, tecken*(e.x-fot.x) - .02) / .04) ** 2 +
      (Math.min(0, e.y - sarg) / 0.009) ** 2 +
      (Math.max(0, handledsvinkel - kon + 0.04) / 0.035) ** 2;
    kostnader.push(kostnad);
    min = Math.min(min, kostnad);
  }
  let vikt = 0, vinkel = 0;
  kostnader.forEach((k, j) => {
    const w = Math.exp((min - k) / 0.18);
    vikt += w;
    vinkel += w * (j - antal) * steg;
  });
  out.applyAxisAngle(dir, vinkel / vikt);
}
