// Ljuset som bakas in i ytorna: hur mycket av rummets mjuka ljus som når varje punkt, och mörkret i fördjupningar. Det gör att figuren
// har form också i det jämna studioljuset, där lamporna inte räcker till.
//
// Figuren ritas i ett glest rutnät av celler. Från varje punkt går sex koner ut i det, och det som står i vägen skymmer.
import type { Pass } from './pass.ts';
import type { Yta } from './yta.ts';

type Ljusrum = { readonly cell: number; readonly x: number; readonly y: number; readonly z: number; readonly nivaer: readonly Niva[] };
type Niva = { readonly nx: number; readonly ny: number; readonly nz: number; readonly tat: Float32Array };

/** Rutnätet över allt som kan skymma. `cell` är cellens sida i samma mått som ytorna. */
export async function skapaLjusrum(ytor: readonly Yta[], cell: number, pass: Pass): Promise<Ljusrum> {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const { lagen } of ytor) {
    for (let i = 0; i < lagen.length; i += 3) {
      x0 = Math.min(x0, lagen[i]!); x1 = Math.max(x1, lagen[i]!);
      y0 = Math.min(y0, lagen[i + 1]!); y1 = Math.max(y1, lagen[i + 1]!);
      z0 = Math.min(z0, lagen[i + 2]!); z1 = Math.max(z1, lagen[i + 2]!);
    }
  }
  // Varje nivå har hälften så många celler åt varje håll, så måtten är jämna i fyra steg.
  const jamn = (langd: number): number => Math.ceil((langd / cell + 4) / 16) * 16;
  const nx = jamn(x1 - x0), ny = jamn(y1 - y0), nz = jamn(z1 - z0);
  const bas = new Float32Array(nx * ny * nz);
  const fx = x0 - cell * 2, fy = y0 - cell * 2, fz = z0 - cell * 2;
  const satt = (x: number, y: number, z: number): void => {
    bas[Math.floor((x - fx) / cell) + nx * (Math.floor((y - fy) / cell) + ny * Math.floor((z - fz) / cell))] = 1;
  };
  for (const { lagen: p, trianglar: t } of ytor) {
    if (pass.slut()) await pass.vila();
    for (let i = 0; i < p.length; i += 3) satt(p[i]!, p[i + 1]!, p[i + 2]!);
    // Mitten av trianglarna också, så att glesa ytor blir täta.
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i]! * 3, b = t[i + 1]! * 3, c = t[i + 2]! * 3;
      satt((p[a]! + p[b]! + p[c]!) / 3, (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3, (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3);
    }
  }
  const nivaer: Niva[] = [{ nx, ny, nz, tat: bas }];
  while (nivaer.length < 5) {
    const forra = nivaer.at(-1)!;
    const mx = forra.nx >> 1, my = forra.ny >> 1, mz = forra.nz >> 1;
    const tat = new Float32Array(mx * my * mz);
    const a = forra.tat, rad = forra.nx, skiva = forra.nx * forra.ny;
    for (let z = 0; z < mz; z++) {
      if (pass.slut()) await pass.vila();
      for (let y = 0; y < my; y++) {
        let i = z * 2 * skiva + y * 2 * rad;
        for (let x = 0; x < mx; x++, i += 2) {
          const s = a[i]! + a[i + 1]! + a[i + rad]! + a[i + rad + 1]! + a[i + skiva]! + a[i + skiva + 1]! + a[i + skiva + rad]! + a[i + skiva + rad + 1]!;
          // En yta tvärs igenom cellen fyller hälften av dess delar, och ska ändå skymma helt.
          tat[x + mx * (y + my * z)] = Math.min(1, s / 4.4);
        }
      }
    }
    nivaer.push({ nx: mx, ny: my, nz: mz, tat });
  }
  return { cell, x: fx, y: fy, z: fz, nivaer };
}

/** Hur tätt det är runt en punkt, mjukt mellan cellerna. */
function tathet({ nx, ny, nz, tat }: Niva, x: number, y: number, z: number): number {
  const fx = x - 0.5, fy = y - 0.5, fz = z - 0.5;
  const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
  if (ix < 0 || iy < 0 || iz < 0 || ix >= nx - 1 || iy >= ny - 1 || iz >= nz - 1) return 0;
  const tx = fx - ix, ty = fy - iy, tz = fz - iz;
  const i = ix + nx * (iy + ny * iz);
  const j = i + nx * ny;
  const a = tat[i]! + (tat[i + 1]! - tat[i]!) * tx, b = tat[i + nx]! + (tat[i + nx + 1]! - tat[i + nx]!) * tx;
  const c = tat[j]! + (tat[j + 1]! - tat[j]!) * tx, d = tat[j + nx]! + (tat[j + nx + 1]! - tat[j + nx]!) * tx;
  const e = a + (b - a) * ty;
  return e + (c + (d - c) * ty - e) * tz;
}

/**
 * Sex koner som tillsammans täcker halvklotet framför ytan: en rakt ut och fem runt om. Fyra tal var: riktningen längs ytan, riktningen
 * ut från den och vikten. De ligger på rad för att den innersta slingan ska slippa packa upp dem.
 */
const KONER = Float64Array.from([[0, 0, 1, 0.25], ...[0, 1, 2, 3, 4].map((i) => {
  const v = (i / 5) * Math.PI * 2;
  return [Math.cos(v) * 0.866, Math.sin(v) * 0.866, 0.5, 0.15];
})].flat());

/** Rummets ljus från ett håll: en stor mjuk lampa snett framifrån vänster, lite från alla håll och minst underifrån. */
function himmel(x: number, y: number, z: number): number {
  const mot = -0.4 * x + 0.6 * y + 0.69 * z;
  return 0.42 + 0.16 * y + 0.2 * z + (mot > 0 ? 0.62 * mot * mot : 0);
}

/**
 * Stegen ut längs varje kon: avståndet i celler, och vilken nivå av rutnätet som läses där. Konen vidgas, så cellerna blir större utåt. Den
 * börjar en bit ut från ytan, så att den inte skymmer sig själv.
 */
const STEGEN = Float64Array.of(1.7, 3.2, 6, 11.3, 21.3);
const STEGNIVA = Uint8Array.of(1, 2, 3, 4, 4);

/**
 * Ljuset i varje punkt, ungefär 1 där en yta vetter fritt mot lampan och 0 där allt är skymt. `riktat` är hur mycket av ljuset som kommer
 * från lampan. Resten är lika från alla håll, för det som vänder sig mycket när figuren rör sig.
 */
export async function ljusIn(yta: Yta, rum: Ljusrum, pass: Pass, riktat = 1): Promise<Float32Array> {
  const ut = new Float32Array(yta.antal);
  const { lagen: p, normaler: n } = yta;
  for (let i = 0; i < yta.antal; i++) {
    if (i % 64 === 0 && pass.slut()) await pass.vila();
    const nx = n[i * 3]!, ny = n[i * 3 + 1]!, nz = n[i * 3 + 2]!;
    // Två riktningar längs ytan.
    const s = nz >= 0 ? 1 : -1;
    const a = -1 / (s + nz), b = nx * ny * a;
    const ux = 1 + s * nx * nx * a, uy = s * b, uz = -s * nx;
    const vx = b, vy = s + ny * ny * a, vz = -ny;
    const px = (p[i * 3]! - rum.x) / rum.cell + nx * 0.8, py = (p[i * 3 + 1]! - rum.y) / rum.cell + ny * 0.8, pz = (p[i * 3 + 2]! - rum.z) / rum.cell + nz * 0.8;
    let ljus = 0;
    for (let k = 0; k < KONER.length; k += 4) {
      const cu = KONER[k]!, cv = KONER[k + 1]!, cn = KONER[k + 2]!;
      const dx = ux * cu + vx * cv + nx * cn, dy = uy * cu + vy * cv + ny * cn, dz = uz * cu + vz * cv + nz * cn;
      let fritt = 1;
      for (let m = 0; m < STEGEN.length; m++) {
        const t = STEGEN[m]!, niva = STEGNIVA[m]!, skala = 1 / (1 << niva);
        fritt *= 1 - 0.95 * tathet(rum.nivaer[niva]!, (px + dx * t) * skala, (py + dy * t) * skala, (pz + dz * t) * skala);
        if (fritt < 0.03) break;
      }
      ljus += KONER[k + 3]! * fritt * (0.78 + (himmel(dx, dy, dz) - 0.78) * riktat);
    }
    ut[i] = ljus;
  }
  return ut;
}

/** Hur mycket ytan är en grop (plus) eller en kant (minus), mätt mot grannarna. `varv` är hur brett det jämnas ut. */
export async function halighet(yta: Yta, varv: number, pass: Pass): Promise<Float32Array> {
  const { lagen: p, normaler: n, trianglar: t, antal } = yta;
  let varde = new Float32Array(antal);
  const grannar = new Float32Array(antal);
  for (let i = 0; i < t.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = t[i + k]!, b = t[i + ((k + 1) % 3)]!;
      const dx = p[b * 3]! - p[a * 3]!, dy = p[b * 3 + 1]! - p[a * 3 + 1]!, dz = p[b * 3 + 2]! - p[a * 3 + 2]!;
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
      varde[a]! += (dx * n[a * 3]! + dy * n[a * 3 + 1]! + dz * n[a * 3 + 2]!) / l;
      varde[b]! -= (dx * n[b * 3]! + dy * n[b * 3 + 1]! + dz * n[b * 3 + 2]!) / l;
      grannar[a]!++; grannar[b]!++;
    }
  }
  for (let i = 0; i < antal; i++) varde[i]! /= grannar[i] || 1;
  for (let v = 0; v < varv; v++) {
    if (pass.slut()) await pass.vila();
    const nytt = new Float32Array(antal);
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i]!, b = t[i + 1]!, c = t[i + 2]!;
      const s = varde[a]! + varde[b]! + varde[c]!;
      nytt[a]! += s; nytt[b]! += s; nytt[c]! += s;
    }
    // Varje triangel bidrar med tre värden, och varje punkt sitter i lika många trianglar som halva antalet grannräkningar.
    for (let i = 0; i < antal; i++) nytt[i]! /= (grannar[i]! / 2) * 3 || 1;
    varde = nytt;
  }
  return varde;
}

/** Hur en sorts yta färgas av ljuset. Alla färger är det som materialets färg gångras med. */
export type Ton = {
  /** Färgen i djupaste skuggan och i fullt ljus. */
  readonly skugga: readonly [number, number, number];
  readonly ljus: readonly [number, number, number];
  /** Ljuset där skuggan börjar och där det är fullt. */
  readonly fran: number;
  readonly till: number;
  /** Hur mycket gropar mörknar och kanter ljusnar. */
  readonly grop: number;
  readonly kant: number;
};

export function fargsatt(yta: Yta, ljus: Float32Array, hal: Float32Array, ton: Ton): void {
  for (let i = 0; i < yta.antal; i++) {
    let t = (ljus[i]! - ton.fran) / (ton.till - ton.fran);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const h = hal[i]!;
    const djup = h > 0 ? 1 - Math.min(h * ton.grop, 0.75) : 1 + Math.min(-h * ton.kant, 0.35);
    for (let k = 0; k < 3; k++) yta.farger[i * 3 + k]! *= (ton.skugga[k]! + (ton.ljus[k]! - ton.skugga[k]!) * t) * djup;
  }
}
