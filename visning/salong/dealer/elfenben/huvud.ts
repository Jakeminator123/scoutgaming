// Huvudets och halsens nät: rader från hjässan till kragen, tätast där ansiktet har mest form. Varje punkt läggs på fältets yta.
import { ansikte, MUN, MUNBREDD, springa } from './ansikte.ts';
import { kulle, kurva, steg } from './rakning.ts';
import type { Pass } from './pass.ts';
import { nyttRutnat, utanDolda, type Yta } from './yta.ts';

/** En rad: strålarnas mitt, och hur mycket de lutar framåt, åt sidan och bakåt. */
type Rad = { y: number; z: number; fram: number; sida: number; bak: number };

const GRAD = Math.PI / 180;

/** Raderna nerifrån och upp. `tathet` 1 är full kvalitet. */
function skapaRader(tathet: number): Rad[] {
  const rader: Rad[] = [];
  const antal = (n: number): number => Math.max(2, Math.round(n * tathet));
  // Halsen.
  for (let i = 0, n = antal(9); i < n; i++) {
    const t = i / n;
    rader.push({ y: -205 + 88 * t, z: -40 + 24 * t, fram: 0, sida: 0, bak: 0 });
  }
  // Under hakan vrids strålarna framåt och uppåt som en solfjäder.
  for (let i = 0, n = antal(15); i < n; i++) {
    const t = i / n;
    const u = Math.pow(1 - t, 0.9);
    rader.push({ y: -92, z: 0, fram: -37 * u, sida: -23 * u, bak: -20 * u });
  }
  // Ansiktet: vågräta strålar. Tätheten följer formerna.
  const tatt = (y: number): number => 1 / (3.1 - 1.6 * kulle(y + 68, 12) - 0.9 * kulle(y + 68, 3) - 1.5 * kulle(y + 42, 9) - 2.2 * kulle(y + 8, 7) - 1.3 * kulle(y - 10, 9));
  let y = -92;
  while (y < 44) {
    rader.push({ y, z: 0, fram: 0, sida: 0, bak: 0 });
    y += 1 / tatt(y) / tathet;
  }
  // Skallen upp till hjässan.
  for (let i = 0, n = antal(12); i <= n; i++) {
    const t = i / n;
    const v = 89.5 * t;
    rader.push({ y: 44 - 8 * t, z: -12 * t, fram: v, sida: v, bak: v });
  }
  return rader;
}

/** Kolumnernas vinklar runt huvudet, från mitten bak ett varv. Tätast mitt fram. */
function skapaKolumner(tathet: number): number[] {
  const halva: number[] = [0];
  const lucka = kurva([0, 1.3], [20, 1.42], [34, 1.9], [60, 3.2], [95, 5], [130, 9], [180, 11]);
  let v = 0;
  while (v < 180) {
    v += lucka(v) / tathet;
    halva.push(v);
  }
  const skala = 180 / halva[halva.length - 1]!;
  const ratt = halva.map((x) => x * skala);
  return [...ratt.slice(1).map((x) => -x).reverse(), ...ratt.slice(0, -1)];
}

/** Var strålen från (0, oy, oz) går ut genom huden, räknat från mitten. */
function utat(oy: number, oz: number, dx: number, dy: number, dz: number, gissning: number): number {
  let t = gissning + 5;
  let d = ansikte(dx * t, oy + dy * t, oz + dz * t);
  while (d < 0 && t < 200) {
    t += 6;
    d = ansikte(dx * t, oy + dy * t, oz + dz * t);
  }
  for (let i = 0; i < 30 && d > 0.05; i++) {
    t -= Math.max(d * 0.85, 0.05);
    d = ansikte(dx * t, oy + dy * t, oz + dz * t);
  }
  return t + d * 0.9;
}

/** Hjässan och nacken en bit in under håret syns aldrig och behöver inga trianglar. Bakom öronens skålar skulle huden sticka igenom. */
const dold = (x: number, y: number, z: number): boolean =>
  y > 86 || (y > 68 && z < 52) || (y > 52 && z < 2) || (Math.abs(x) < 60 && ((y > 28 && z < -30) || (y > -30 && z < -62))) ||
  (Math.abs(x) > 55 && Math.hypot((y + 13) / 19, (z + 13) / 13) < 1);

/** Nätet i millimeter från huvudets mitt. */
export async function byggHuvud(tathet: number, pass: Pass): Promise<Yta> {
  const rader = skapaRader(tathet);
  const kolumner = skapaKolumner(tathet);
  const nk = kolumner.length;
  const yta = nyttRutnat(rader.length, nk, { sluten: true });
  const { lagen, normaler } = yta;
  const halv = nk / 2;
  for (const [r, rad] of rader.entries()) {
    if (pass.slut()) await pass.vila();
    let t = 75;
    for (let k = halv; k <= nk; k++) {
      const vinkel = kolumner[k % nk]! * GRAD;
      const sin = Math.abs(Math.sin(vinkel));
      const cos = k === nk ? -1 : Math.cos(vinkel);
      const lut = (cos > 0 ? rad.fram * cos * cos + rad.sida * sin * sin : rad.bak * cos * cos + rad.sida * sin * sin) * GRAD;
      // Raderna vid ögat och munnen böjs så att de följer springorna.
      const x = 84 * sin;
      const boj = cos > 0 && rad.fram === 0
        ? (springa(Math.min(Math.max(x, 12), 54)) + 9.9) * kulle(rad.y + 9.9, 6) * steg(3, 16, x) + 2.4 * steg(0, 25, x) * kulle(rad.y + 68.6, 7)
        : 0;
      const oy = rad.y + boj;
      const dx = k === nk ? 0 : sin * Math.cos(lut), dy = Math.sin(lut), dz = cos * Math.cos(lut);
      t = utat(oy, rad.z, dx, dy, dz, t);
      const px = dx * t, py = oy + dy * t, pz = rad.z + dz * t;
      const e = 0.4;
      // Lutningen i fältet är normalen. Fyra prov i en tetraeder räcker.
      const a = ansikte(px + e, py + e, pz + e), b = ansikte(px + e, py - e, pz - e);
      const c = ansikte(px - e, py + e, pz - e), f = ansikte(px - e, py - e, pz + e);
      let nx = a + b - c - f, ny = a - b + c - f, nz = a - b - c + f;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      for (const [kol, tecken] of [[k % nk, k === nk ? -1 : 1], [(nk - k) % nk, -1]] as const) {
        const i = (r * nk + kol) * 3;
        lagen[i] = px * tecken; lagen[i + 1] = py; lagen[i + 2] = pz;
        normaler[i] = nx * tecken; normaler[i + 1] = ny; normaler[i + 2] = nz;
      }
    }
  }
  if (pass.slut()) await pass.vila();
  return utanDolda(yta, dold);
}

/** Det lilla som är målat på porslinet: en tunn mörk linje längs varje sluten ögonspringa, och en svag ton i munnen. */
export function malaAnsikte({ antal, lagen, farger }: Yta): void {
  for (let i = 0; i < antal; i++) {
    const x = Math.abs(lagen[i * 3]!), y = lagen[i * 3 + 1]!, z = lagen[i * 3 + 2]!;
    if (z < 45 || y > 12 || y < -90) continue;
    const frans = 0.74 * kulle(y - springa(x) + 0.5, 1) * steg(14, 19, x) * steg(50.5, 45, x);
    const mun = 0.45 * kulle(y - MUN(x), 1.1) * steg(MUNBREDD + 1, MUNBREDD - 6, x);
    const ton = 1 - Math.max(frans, mun);
    for (let k = 0; k < 3; k++) farger[i * 3 + k]! *= ton;
  }
}
