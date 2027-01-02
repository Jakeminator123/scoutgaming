// Punktmolnet i filmen: punkter jämnt fördelade över hela figurens yta i vila, med samma färg och skuggor som figuren har.
import { Color, Vector3 } from 'three';
import type { Bit, Slag } from './bit.ts';
import { LAMPOR, type Badare } from './ljusbad.ts';

/** Gyllene snittet i två led: punkterna fyller varje triangel jämnt utan slump. */
const A = 0.7548776662466927, B = 0.5698402909980532;

export function spridPunkter(antal: number, bitar: readonly Bit[], vila: readonly Badare[], farg: (slag: Slag, ton: number, ut: Color) => Color): { lagen: Float32Array; normaler: Float32Array; farger: Float32Array } {
  // Ytan räknas först, så att stora trianglar får fler punkter.
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), kors = new Vector3();
  const summor = bitar.map((bit, nr) => {
    const { lagen } = vila[nr]!, ut = new Float64Array(bit.index.length / 3);
    for (let t = 0; t < ut.length; t++) {
      a.fromArray(lagen, bit.index[t * 3]! * 3);
      b.fromArray(lagen, bit.index[t * 3 + 1]! * 3).sub(a);
      c.fromArray(lagen, bit.index[t * 3 + 2]! * 3).sub(a);
      ut[t] = (t > 0 ? ut[t - 1]! : 0) + kors.crossVectors(b, c).length() / 2;
    }
    return ut;
  });
  const hela = summor.reduce((s, ut) => s + (ut.at(-1) ?? 0), 0);
  const lagen = new Float32Array(antal * 3), normaler = new Float32Array(antal * 3), farger = new Float32Array(antal * 3);
  const ton = new Color();
  let nr = 0, fore = 0, triangel = 0;
  for (let n = 0; n < antal; n++) {
    const mal = ((n + 0.5) / antal) * hela;
    while (nr < bitar.length - 1 && mal > fore + summor[nr]!.at(-1)!) {
      fore += summor[nr++]!.at(-1)!;
      triangel = 0;
    }
    const ytan = summor[nr]!, bit = bitar[nr]!, rad = vila[nr]!;
    while (triangel < ytan.length - 1 && mal > fore + ytan[triangel]!) triangel++;
    let u = (n * A) % 1, v = (n * B) % 1;
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const vikter = [1 - u - v, u, v];
    let skugga = 0, nyckel = 0, blandning = 0;
    for (const [k, vikt] of vikter.entries()) {
      const i = bit.index[triangel * 3 + k]!;
      for (let t = 0; t < 3; t++) {
        lagen[n * 3 + t]! += rad.lagen[i * 3 + t]! * vikt;
        normaler[n * 3 + t]! += rad.normaler[i * 3 + t]! * vikt;
      }
      skugga += bit.ljus[i * 4]! * vikt;
      nyckel += bit.ljus[i * 4 + 1]! * vikt;
      blandning += bit.ton[i * 2]! * vikt;
    }
    a.fromArray(normaler, n * 3).normalize().toArray(normaler, n * 3);
    const ljus = 0.3 * skugga * skugga + 0.8 * nyckel * Math.max(0, a.dot(LAMPOR.nyckel.mot));
    farg(bit.slag, blandning, ton).multiplyScalar(ljus).toArray(farger, n * 3);
  }
  return { lagen, normaler, farger };
}
