// Kroppen under plaggen som ett avståndsfält i meter: bål, axlar och hals. Skjortan och västen läggs på den med olika luft emellan.
import { ellips, kurva, mjukmax, mjukmin, stav } from './rakning.ts';

// Bålens snitt på varje höjd: halva bredden, framsidan och ryggen.
const BREDD = kurva([-0.52, 0.172], [-0.34, 0.176], [-0.2, 0.158], [-0.08, 0.143], [0.02, 0.146], [0.1, 0.156], [0.17, 0.164], [0.22, 0.158], [0.27, 0.12], [0.31, 0.07], [0.36, 0.05]);
const FRAM = kurva([-0.52, -1.612], [-0.3, -1.608], [-0.12, -1.61], [0, -1.604], [0.1, -1.594], [0.17, -1.594], [0.22, -1.609], [0.26, -1.636], [0.3, -1.662], [0.36, -1.67]);
const RYGG = kurva([-0.52, -1.84], [-0.3, -1.83], [-0.12, -1.806], [0.02, -1.806], [0.14, -1.818], [0.22, -1.815], [0.28, -1.797], [0.33, -1.772], [0.36, -1.76]);

/** Armbågen i vila. Överarmen hör till formen nära axeln, så att skjortan och västen ligger lika runt ärmhålet. */
const ARMBAGE = [0.338, 0.112, -1.797] as const;

/** Ungefärligt avstånd till kroppens yta, minus inuti. */
export function kropp(px: number, y: number, z: number, arm = true): number {
  const x = Math.abs(px);
  const a = BREDD(y), f = FRAM(y), b = RYGG(y);
  const mitt = (f * 0.45 + b * 0.55);
  const djup = z > mitt ? f - mitt : mitt - b;
  const u = x / a, v = Math.abs(z - mitt) / djup;
  const n = 2.35;
  const g = Math.pow(Math.pow(u, n) + Math.pow(v, n), 1 / n);
  let d = Math.sqrt(x * x + (z - mitt) * (z - mitt)) * (1 - 1 / Math.max(g, 0.05)) * 0.94;
  if (y > 0.02) {
    // Kappmuskeln, nyckelbenet och axelkulan.
    d = mjukmin(d, stav(x, y, z, 0.03, 0.303, -1.722, 0.142, 0.258, -1.706, 0.026, 0.032), 0.055);
    d = mjukmin(d, stav(x, y, z, 0.06, 0.238, -1.672, 0.158, 0.24, -1.694, 0.036, 0.045), 0.06);
    d = mjukmin(d, ellips(x - 0.168, y - 0.226, z + 1.702, 0.041, 0.045, 0.043), 0.04);
    d = mjukmin(d, stav(px, y, z, 0, 0.26, -1.712, 0, 0.42, -1.69, 0.052, 0.045), 0.04);
    if (arm) d = mjukmin(d, stav(x, y, z, 0.17, 0.232, -1.7, ARMBAGE[0], ARMBAGE[1], ARMBAGE[2], 0.043, 0.045), 0.035);
  }
  return d;
}

/** Strålarna till kroppen går ut från bålens mittlinje. Över den här höjden vrids de uppåt i stället för att flyttas. */
const BROST = 0.19;
const MITTLINJE = -1.705;

/**
 * En punkt på kroppen ur plaggens eget mönster: `vinkel` är grader runt bålen, 0 rakt fram och 90 mot figurens vänster, och `hojd` är
 * meter. `luft` är hur långt utanför kroppen tyget ligger. Med `arm` räknas överarmen till kroppen.
 */
export function paKroppen(vinkel: number, hojd: number, luft: number, ut: Float32Array, plats: number, arm = false): void {
  const v = (vinkel * Math.PI) / 180;
  const lut = hojd > BROST ? (hojd - BROST) / 0.115 : 0;
  const oy = hojd > BROST ? BROST : hojd;
  const dx = Math.sin(v) * Math.cos(lut), dy = Math.sin(lut), dz = Math.cos(v) * Math.cos(lut);
  let t = 0.14;
  let forra = t;
  let d = kropp(dx * t, oy + dy * t, MITTLINJE + dz * t, arm) - luft;
  t -= d;
  for (let i = 0; i < 14; i++) {
    const nu = kropp(dx * t, oy + dy * t, MITTLINJE + dz * t, arm) - luft;
    // Sekantsteg, men aldrig längre än fältet tillåter.
    const lutning = Math.abs(t - forra) > 1e-7 ? (nu - d) / (t - forra) : 1;
    forra = t;
    d = nu;
    t -= d / Math.max(lutning, 0.45);
    if (Math.abs(d) < 0.00003) break;
  }
  ut[plats] = dx * t;
  ut[plats + 1] = oy + dy * t;
  ut[plats + 2] = MITTLINJE + dz * t;
}

const E = 0.0012;
/**
 * Flyttar en punkt i närheten av kroppen till `luft` meter utanför den, rakt ut från ytan. Med `bara` flyttas bara det som ligger längre
 * in, och mjukt: så beter sig tyg som spänner över en grop. Skriver i `ut` från `plats`.
 */
export function motKroppen(ut: Float32Array, plats: number, luft: number, arm: boolean, bara = false): void {
  let x = ut[plats]!, y = ut[plats + 1]!, z = ut[plats + 2]!;
  for (let varv = 0; varv < 4; varv++) {
    const a = kropp(x + E, y + E, z + E, arm), b = kropp(x + E, y - E, z - E, arm), c = kropp(x - E, y + E, z - E, arm), d = kropp(x - E, y - E, z + E, arm);
    const gx = a + b - c - d, gy = a - b + c - d, gz = a - b - c + d;
    const l = Math.sqrt(gx * gx + gy * gy + gz * gz) + 1e-12;
    let steget = luft - (a + b + c + d) / 4;
    if (bara) steget = mjukmax(steget, 0, varv === 0 ? 0.006 : 0.0005);
    if (Math.abs(steget) < 0.00004) break;
    steget /= Math.max(l / (4 * E), 0.5);
    x += (gx / l) * steget; y += (gy / l) * steget; z += (gz / l) * steget;
  }
  ut[plats] = x; ut[plats + 1] = y; ut[plats + 2] = z;
}
