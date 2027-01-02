// Hur handen hålls i varje grepp: fingrarnas böjning, handens lutning, vilken del av handen som ska till målet och var ett kort sitter.
import { Euler, Quaternion, Vector3 } from 'three';
import type { Grepp } from '../../typer.ts';
import { FINGRAR, knogvridning, TUMME, tumvridning, type Fingerlage } from './hand.ts';

const GRAD = Math.PI / 180;

/** `lyft` är knogarna uppåt från handleden och `roll` är tumsidan uppåt, båda i grader. */
export type Greppform = {
  readonly fingrar: Fingerlage;
  readonly lyft: number;
  readonly roll: number;
  /** Punkten i handen som ska till målet, i millimeter från handleden. */
  readonly spets: Vector3;
  /** Hur långt under målet den lägsta fingertoppen når, i millimeter. */
  readonly under: number;
  /** Kortets mitt i handen, i millimeter, och dess vridning där. */
  readonly kortmitt: Vector3;
  readonly kortvridning: Quaternion;
};

/** Fingertopparnas mitt, pekfingret först och tummen sist. */
export function fingertoppar(lage: Fingerlage): Vector3[] {
  const q = new Quaternion(), steg = new Vector3();
  const folj = (rot: readonly [number, number, number], start: Quaternion, bojar: readonly number[], langder: readonly number[]): Vector3 => {
    const p = new Vector3(...rot);
    q.copy(start);
    for (const [i, langd] of langder.entries()) {
      if (i > 0) q.multiply(new Quaternion().setFromEuler(new Euler(bojar[i - 1]! * GRAD, 0, 0)));
      p.add(steg.set(0, 0, langd).applyQuaternion(q));
    }
    return p;
  };
  const ut = FINGRAR.map((f, i) => folj(f.knoge, knogvridning(i, lage, new Quaternion()), lage.fingrar[i]!.slice(1, 3), f.langd));
  ut.push(folj(TUMME.rot, tumvridning(lage, new Quaternion()), lage.tumme.slice(2), TUMME.langd));
  return ut;
}

const mitten = (...p: readonly Vector3[]): Vector3 => p.reduce((s, x) => s.add(x), new Vector3()).divideScalar(p.length);

/**
 * `slag` säger vad som ska till målet: pek- och långfingrets toppar, de tre längsta fingrarnas, eller undersidan av en knuten hand.
 * Ett kort ligger vågrätt under topparna med baksidan uppåt, långsidan längs fingrarna och mitten `fram` millimeter framför dem.
 */
function form(fingrar: Fingerlage, lyft: number, roll: number, slag: 'tva' | 'tre' | 'knuten', fram: number): Greppform {
  const t = fingertoppar(fingrar) as [Vector3, Vector3, Vector3, Vector3, Vector3];
  const spets = slag === 'tva' ? mitten(t[0], t[1]) : slag === 'tre' ? mitten(t[0], t[1], t[2]) : new Vector3(0, Math.min(...t.map((p) => p.y)) - 1, 96);
  const vriden = new Quaternion().setFromEuler(new Euler(-lyft * GRAD, 0, -roll * GRAD, 'YXZ'));
  const under = Math.max(...t.map((p, i) => (i < 4 ? FINGRAR[i]!.tjock[3] : TUMME.tjock[3]) - p.clone().sub(spets).applyQuaternion(vriden).y));
  const plan = new Quaternion().setFromEuler(new Euler(lyft * GRAD, 0, 0));
  const kortmitt = new Vector3(0, -6.2, fram).applyQuaternion(plan).add(spets);
  return { fingrar, lyft, roll, spets, under, kortmitt, kortvridning: plan.multiply(new Quaternion(0, 0, 1, 0)) };
}

// Vinklarna är uträknade så att varje topp vilar på filten, eller på kortet.
export const GREPP: Readonly<Record<Grepp, Greppform>> = {
  vila: form({ fingrar: [[29, 24, 12, -3], [26, 28, 14, 0], [23.5, 30, 16, 2], [27, 32, 18, 6]], tumme: [8, 12.5, 8, 10] }, 8, 4, 'tre', 16),
  nyp: form({ fingrar: [[25, 46, 14, 2], [19, 48, 14, 0], [20, 50, 16, 1], [37, 52, 17, 2]], tumme: [33, 30, 3, 2] }, -6, 0, 'tva', 13),
  platt: form({ fingrar: [[16, 7, 4, 0], [14, 8, 4, 0], [13, 9, 4, 0], [15, 11, 5, -1]], tumme: [12, 2.2, 4, 4] }, -2, 2, 'tre', 20),
  oppen: form({ fingrar: [[4, 8, 5, -4], [7, 12, 7, 0], [12, 16, 9, 2], [17, 20, 11, 5]], tumme: [-8, -4, 4, 2] }, -9, 158, 'tre', 16),
  knuten: form({ fingrar: [[58, 76, 42, 2], [62, 80, 44, 0], [66, 82, 44, -1], [68, 84, 44, -2]], tumme: [23, 4, 12, 16] }, 4, 14, 'knuten', 40),
};
