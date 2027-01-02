// Gör en yta av ett avståndsfält: ett glest rutnät i rymden hittar ytan, och varje punkt dras sedan ut exakt på den.
// Används för handen, där fingrarna växer ihop med handflatan på ett sätt som inget rullat rutnät klarar.
import type { Pass } from './pass.ts';
import { nyYta, type Yta } from './yta.ts';

export type Falt = (x: number, y: number, z: number) => number;
export type Lada = { readonly fran: readonly [number, number, number]; readonly till: readonly [number, number, number]; readonly ruta: readonly [number, number, number] };

/** Rutorna provas först i block om så här många, och de block som ligger nära ytan i halva block. Då kostar tomrummet nästan inget. */
const BLOCK = 4;
const HALVT = BLOCK / 2;

export async function skapaSkal(falt: Falt, lada: Lada, pass: Pass): Promise<Yta> {
  const [hx, hy, hz] = lada.ruta;
  const block = lada.fran.map((a, i) => Math.ceil((lada.till[i]! - a) / lada.ruta[i]! / BLOCK)) as [number, number, number];
  const nx = block[0] * BLOCK + 1, ny = block[1] * BLOCK + 1, nz = block[2] * BLOCK + 1;
  const [x0, y0, z0] = lada.fran;
  const varden = new Float32Array(nx * ny * nz).fill(Number.NaN);
  // Halva diagonalen i ett block, med lite till för att fältet inte är ett exakt avstånd.
  const rackvidd = (Math.hypot(hx, hy, hz) * BLOCK) / 2 * 1.25;
  const levande: number[] = [];
  const mitten = (i: number, j: number, k: number, sida: number): number => falt(x0 + (i + sida / 2) * hx, y0 + (j + sida / 2) * hy, z0 + (k + sida / 2) * hz);
  for (let bz = 0; bz < nz - 1; bz += BLOCK) {
    for (let by = 0; by < ny - 1; by += BLOCK) {
      if (pass.slut()) await pass.vila();
      for (let bx = 0; bx < nx - 1; bx += BLOCK) {
        if (Math.abs(mitten(bx, by, bz, BLOCK)) > rackvidd) continue;
        for (let halva = 0; halva < 8; halva++) {
          const cx = bx + (halva & 1) * HALVT, cy = by + ((halva >> 1) & 1) * HALVT, cz = bz + (halva >> 2) * HALVT;
          if (Math.abs(mitten(cx, cy, cz, HALVT)) > rackvidd / 2) continue;
          levande.push(cx, cy, cz);
          for (let k = cz; k <= cz + HALVT; k++) {
            for (let j = cy; j <= cy + HALVT; j++) {
              for (let i = cx; i <= cx + HALVT; i++) {
                const plats = i + nx * (j + ny * k);
                if (Number.isNaN(varden[plats]!)) varden[plats] = falt(x0 + i * hx, y0 + j * hy, z0 + k * hz);
              }
            }
          }
        }
      }
    }
  }

  // En punkt i varje ruta som ytan går igenom, i mitten av korsningarna med rutans kanter.
  const nummer = new Int32Array(nx * ny * nz).fill(-1);
  const lagen: number[] = [];
  const steg = [1, nx, nx * ny] as const;
  for (let b = 0; b < levande.length; b += 3) {
    if (b % 192 === 0 && pass.slut()) await pass.vila();
    for (let k = 0; k < HALVT; k++) {
      for (let j = 0; j < HALVT; j++) {
        for (let i = 0; i < HALVT; i++) {
          const cx = levande[b]! + i, cy = levande[b + 1]! + j, cz = levande[b + 2]! + k;
          const plats = cx + nx * (cy + ny * cz);
          let sx = 0, sy = 0, sz = 0, antal = 0;
          for (let axel = 0; axel < 3; axel++) {
            const u = (axel + 1) % 3, v = (axel + 2) % 3;
            for (let h = 0; h < 4; h++) {
              const du = h & 1, dv = h >> 1;
              const start = plats + du * steg[u]! + dv * steg[v]!;
              const a = varden[start]!, c = varden[start + steg[axel]!]!;
              if (a < 0 === c < 0) continue;
              const t = a / (a - c);
              const punkt = [0, 0, 0];
              punkt[axel] = t; punkt[u] = du; punkt[v] = dv;
              sx += punkt[0]!; sy += punkt[1]!; sz += punkt[2]!;
              antal++;
            }
          }
          if (antal === 0) continue;
          nummer[plats] = lagen.length / 3;
          lagen.push(x0 + (cx + sx / antal) * hx, y0 + (cy + sy / antal) * hy, z0 + (cz + sz / antal) * hz);
        }
      }
    }
  }

  // Varje kant som byter tecken ger en fyrhörning mellan de fyra rutorna runt den.
  const trianglar: number[] = [];
  for (let b = 0; b < levande.length; b += 3) {
    if (b % 192 === 0 && pass.slut()) await pass.vila();
    for (let k = 0; k < HALVT; k++) {
      for (let j = 0; j < HALVT; j++) {
        for (let i = 0; i < HALVT; i++) {
          const plats = levande[b]! + i + nx * (levande[b + 1]! + j + ny * (levande[b + 2]! + k));
          for (let axel = 0; axel < 3; axel++) {
            const a = varden[plats]!, c = varden[plats + steg[axel]!]!;
            if (a < 0 === c < 0 || Number.isNaN(c)) continue;
            const u = steg[(axel + 1) % 3]!, v = steg[(axel + 2) % 3]!;
            const p = nummer[plats]!, q = nummer[plats - u]!, r = nummer[plats - u - v]!, s = nummer[plats - v]!;
            if (p === undefined || q === undefined || r === undefined || s === undefined || p < 0 || q < 0 || r < 0 || s < 0) continue;
            if (a < 0) trianglar.push(p, q, r, p, r, s);
            else trianglar.push(p, r, q, p, s, r);
          }
        }
      }
    }
  }

  const yta = nyYta(lagen.length / 3, new Uint32Array(trianglar));
  const e = Math.min(hx, hy, hz) * 0.16;
  for (let i = 0; i < yta.antal; i++) {
    if (i % 64 === 0 && pass.slut()) await pass.vila();
    // Fyra prov i en tetraeder ger både lutningen, som är normalen, och hur långt punkten är från ytan.
    const x = lagen[i * 3]!, y = lagen[i * 3 + 1]!, z = lagen[i * 3 + 2]!;
    const a = falt(x + e, y + e, z + e), b = falt(x + e, y - e, z - e), c = falt(x - e, y + e, z - e), d = falt(x - e, y - e, z + e);
    let nx = a + b - c - d, ny = a - b + c - d, nz = a - b - c + d;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    // Lutningens längd säger hur mycket fältet sträcks.
    const avstand = (a + b + c + d) / 4 / Math.max(l / (4 * e), 0.5);
    yta.lagen[i * 3] = x - nx * avstand; yta.lagen[i * 3 + 1] = y - ny * avstand; yta.lagen[i * 3 + 2] = z - nz * avstand;
    yta.normaler[i * 3] = nx; yta.normaler[i * 3 + 1] = ny; yta.normaler[i * 3 + 2] = nz;
  }
  return yta;
}
