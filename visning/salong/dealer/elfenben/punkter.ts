// Punkter jämnt spridda över figuren i vila, för punktmolnet i filmen.
import type { BufferGeometry, Color } from 'three';

export type Moln = { readonly lagen: Float32Array; readonly normaler: Float32Array; readonly farger: Float32Array };

/** Bråkdelar av två tal som aldrig går jämnt ut ihop: punkterna fyller trianglarna jämnt utan att se slumpade ut. */
const STEG_U = 0.7548776662466927;
const STEG_V = 0.5698402909980532;

/**
 * `ben` är benens matriser i vila, sexton tal per ben: fingrarna är formade raka och ska ligga som när handen vilar. Varje triangel får
 * punkter efter sin yta. Färgen är den inbakade gånger materialets, i det linjära rummet.
 */
export function spridPunkter(delar: readonly { nat: BufferGeometry; farg: Color }[], ben: Float32Array, antal: number): Moln {
  const ut: Moln = { lagen: new Float32Array(antal * 3), normaler: new Float32Array(antal * 3), farger: new Float32Array(antal * 3) };
  const stallda = delar.map(({ nat, farg }) => ({ ...iVila(nat, ben), farger: nat.getAttribute('color').array, farg: [farg.r, farg.g, farg.b] as const, horn: nat.index!.array }));
  const ytor = stallda.map(({ lagen, horn }) => {
    const summor = new Float64Array(horn.length / 3);
    let summa = 0;
    for (let i = 0; i < summor.length; i++) summor[i] = summa += triangelyta(lagen, horn[i * 3]! * 3, horn[i * 3 + 1]! * 3, horn[i * 3 + 2]! * 3);
    return summor;
  });
  const perPunkt = ytor.reduce((s, y) => s + y.at(-1)!, 0) / antal;

  let punkt = 0;
  let fore = 0;
  for (const [d, { lagen, normaler, farger, farg, horn }] of stallda.entries()) {
    const summor = ytor[d]!;
    for (let t = 0; t < summor.length; t++) {
      while (punkt < antal && (punkt + 0.5) * perPunkt <= fore + summor[t]!) {
        let u = (punkt * STEG_U) % 1, v = (punkt * STEG_V) % 1;
        if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const a = horn[t * 3]! * 3, b = horn[t * 3 + 1]! * 3, c = horn[t * 3 + 2]! * 3, i = punkt * 3;
        for (let k = 0; k < 3; k++) {
          const blanda = (x: ArrayLike<number>): number => x[a + k]! + (x[b + k]! - x[a + k]!) * u + (x[c + k]! - x[a + k]!) * v;
          ut.lagen[i + k] = blanda(lagen);
          ut.normaler[i + k] = blanda(normaler);
          ut.farger[i + k] = blanda(farger) * farg[k]!;
        }
        const l = Math.hypot(ut.normaler[i]!, ut.normaler[i + 1]!, ut.normaler[i + 2]!) || 1;
        for (let k = 0; k < 3; k++) ut.normaler[i + k]! /= l;
        punkt++;
      }
    }
    fore += summor.at(-1)!;
  }
  return ut;
}

function triangelyta(p: Float32Array, a: number, b: number, c: number): number {
  const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
  const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}

/** Samma sak som grafikkortet gör med näten: varje punkt flyttas av sina ben. */
function iVila(nat: BufferGeometry, ben: Float32Array): { lagen: Float32Array; normaler: Float32Array } {
  const p = nat.getAttribute('position').array, n = nat.getAttribute('normal').array;
  const nr = nat.getAttribute('skinIndex').array, vikt = nat.getAttribute('skinWeight').array;
  const lagen = new Float32Array(p.length), normaler = new Float32Array(p.length);
  for (let i = 0, j = 0; i < p.length; i += 3, j += 4) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!, nx = n[i]!, ny = n[i + 1]!, nz = n[i + 2]!;
    for (let k = 0; k < 4; k++) {
      const w = vikt[j + k]!;
      if (w === 0) continue;
      const m = nr[j + k]! * 16;
      for (let r = 0; r < 3; r++) {
        const a = ben[m + r]!, b = ben[m + 4 + r]!, c = ben[m + 8 + r]!;
        lagen[i + r]! += w * (a * x + b * y + c * z + ben[m + 12 + r]!);
        normaler[i + r]! += w * (a * nx + b * ny + c * nz);
      }
    }
  }
  return { lagen, normaler };
}
