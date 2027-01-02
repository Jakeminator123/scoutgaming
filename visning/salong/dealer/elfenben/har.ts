// Håret: en enda form med sidbena. Lockarna löper från benan och hårfästet, över skallen och ner mot nacken. Millimeter från huvudets
// mitt. Varje sida är ett rutnät där en kolumn följer en lock hela vägen, så att fårorna aldrig går tvärs över nätet.
import { Vector3 } from 'three';
import { kulle, kurva, steg, type Kurva } from './rakning.ts';
import { ansikte } from './ansikte.ts';
import type { Pass } from './pass.ts';
import { nyttRutnat, raknaNormaler, type Rutnat } from './yta.ts';

/** Härifrån ses skallen när håret läggs på den. */
const MITT = new Vector3(0, 22, -12);

type Rad = readonly [s: number, x: number, y: number, z: number];
type Led = { readonly x: Kurva; readonly y: Kurva; readonly z: Kurva };
const led = (...rader: readonly Rad[]): Led => ({
  x: kurva(...rader.map(([s, x]) => [s, x] as const)),
  y: kurva(...rader.map(([s, , y]) => [s, y] as const)),
  z: kurva(...rader.map(([s, , , z]) => [s, z] as const)),
});

type Sida = {
  /** Var lockarna börjar och slutar, och två punkter som de böjer sig mot på vägen. `s` går från nacken (0) till polisongen (1). */
  readonly start: Led; readonly slut: Led; readonly forst: Led; readonly sist: Led;
  readonly lockar: number;
  /** Där benan övergår i hårfästet, räknat i `s`. */
  readonly bena: number;
  /** Hårets tjocklek på toppen, på sidan och längst ner. */
  readonly topp: number; readonly sidan: number;
  /** Lyftet i luggen. */
  readonly lugg: number;
};

const NACKE = [[11, 83, -94], [2, 0, -100]] as const;

/** Den stora sidan: luggen sveper från benan över pannan. */
const SVEPET: Sida = {
  start: led([0, 18, 105, -42], [0.18, 28, 106, -12], [0.36, 32, 97, 26], [0.5, 33, 73, 59], [0.62, 8, 72.5, 72], [0.74, -22, 69.5, 68], [0.85, -49, 56, 50], [0.92, -66, 35, 30], [0.965, -71, 11, 20], [1, -72, -9, 15]),
  slut: led([0, 0, -62, -74], [0.18, -16, -61, -72], [0.36, -32, -57, -66], [0.5, -46, -46, -58], [0.62, -56, -30, -52], [0.74, -66, -8, -46], [0.85, -72, 10, -36], [0.92, -75, 22, -20], [0.965, -75, 13, -1], [1, -73, -9, 4]),
  forst: led([0, ...NACKE[0]], [0.18, -15, 105, -40], [0.36, -20, 112, 15], [0.5, -20, 104, 55], [0.62, -35, 98, 55], [0.74, -55, 85, 45], [0.85, -66, 62, 25], [0.92, -74, 42, 10], [0.965, -74, 20, 12], [1, -73, -8, 11]),
  sist: led([0, ...NACKE[1]], [0.18, -40, 20, -95], [0.36, -70, 30, -75], [0.5, -82, 45, -55], [0.62, -82, 45, -45], [0.74, -84, 45, -35], [0.85, -82, 40, -25], [0.92, -78, 34, -11], [0.965, -76, 20, 4], [1, -73, -8, 8]),
  lockar: 11, bena: 0.5, topp: 15, sidan: 7.5, lugg: 11,
};
/** Den lilla sidan går rakt ner från benan. */
const SIDAN: Sida = {
  start: led([0, 18, 105, -42], [0.25, 28, 106, -12], [0.5, 32, 97, 26], [0.66, 33, 73, 59], [0.8, 52, 56, 49], [0.9, 66, 35, 30], [0.955, 71, 11, 20], [1, 72, -9, 15]),
  slut: led([0, 0, -62, -74], [0.25, 20, -60, -70], [0.5, 42, -49, -60], [0.66, 58, -26, -52], [0.8, 69, 2, -42], [0.9, 75, 22, -20], [0.955, 75, 13, -1], [1, 73, -9, 4]),
  forst: led([0, ...NACKE[0]], [0.25, 48, 95, -40], [0.5, 60, 85, 5], [0.66, 62, 76, 28], [0.8, 68, 58, 18], [0.9, 74, 42, 10], [0.955, 74, 20, 12], [1, 73, -8, 11]),
  sist: led([0, ...NACKE[1]], [0.25, 48, 20, -90], [0.5, 76, 30, -68], [0.66, 82, 36, -50], [0.8, 80, 38, -32], [0.9, 78, 34, -11], [0.955, 76, 20, 4], [1, 73, -8, 8]),
  lockar: 7, bena: 0.66, topp: 10.5, sidan: 7, lugg: 2.5,
};

/** Avståndet från MITT till skallen i en riktning. */
function skalle(dx: number, dy: number, dz: number): number {
  let t = 92;
  for (let i = 0; i < 9; i++) {
    const d = ansikte(MITT.x + dx * t, MITT.y + dy * t, MITT.z + dz * t);
    t -= d * 0.95;
    if (Math.abs(d) < 0.05) break;
  }
  return t;
}

async function byggSida(form: Sida, tathet: number, vand: boolean, pass: Pass): Promise<Rutnat> {
  const perLock = Math.max(6, Math.round(8 * tathet));
  const kolumner = form.lockar * perLock + 4;
  const rader = Math.round(33 * tathet);
  const yta = nyttRutnat(rader, kolumner, { vand });
  const d = new Vector3();
  for (let k = 0; k < kolumner; k++) {
    if (pass.slut()) await pass.vila();
    // De sista kolumnerna ligger tätt, där polisongen rundas av.
    const s = k < kolumner - 4 ? (k / (kolumner - 5)) * 0.965 : 0.965 + [0.012, 0.022, 0.03, 0.035][k - kolumner + 4]!;
    const a = [form.start.x(s), form.start.y(s), form.start.z(s)] as const;
    const b = [form.forst.x(s), form.forst.y(s), form.forst.z(s)] as const;
    const c = [form.sist.x(s), form.sist.y(s), form.sist.z(s)] as const;
    const e = [form.slut.x(s), form.slut.y(s), form.slut.z(s)] as const;
    const vidBena = steg(form.bena + 0.02, form.bena - 0.03, s);
    const sidled = steg(form.bena + 0.05, 0.95, s);
    const bak0 = 0.015 * Math.cos(Math.PI * s * form.lockar) ** 2 * steg(form.bena + 0.02, form.bena + 0.08, s) * steg(0.93, 0.86, s);
    for (let r = 0; r < rader; r++) {
      // Tätare rader i början och slutet, där formen rundas mot huden.
      const q = r / (rader - 1);
      const langs = Math.max(q - 0.11 * Math.sin(2 * Math.PI * q), 0);
      // Hårfästet går in lite mellan lockarna i stället för att vara en rak kant.
      const t = langs * (1 - bak0) + bak0;
      const u = 1 - t;
      const [f0, f1, f2, f3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      d.set(
        a[0] * f0 + b[0] * f1 + c[0] * f2 + e[0] * f3,
        a[1] * f0 + b[1] * f1 + c[1] * f2 + e[1] * f3,
        a[2] * f0 + b[2] * f1 + c[2] * f2 + e[2] * f3,
      ).sub(MITT).normalize();
      const bas = skalle(d.x, d.y, d.z);
      // Tjockleken: rund kant längs hårfästet, en grund fåra längs benan, och tunnare ner mot nacken.
      const full = form.topp + (form.sidan - form.topp) * Math.max(sidled, steg(0.35, 0.85, t));
      const fram = 1 - Math.pow(1 - Math.min(1, langs / (0.1 + 0.05 * vidBena)), 2.4);
      const bak = 1 - Math.pow(1 - Math.min(1, (1 - t) / 0.13), 2.2);
      const nere = 1 - Math.pow(1 - Math.min(1, (1 - s) / 0.05), 2.2);
      const lugg = form.lugg * kulle(s - form.bena - 0.05, 0.2) * steg(0, 0.16, t) * steg(0.62, 0.2, t);
      let h = -1.6 + (full + 1.6 + lugg) * fram * bak * nere + vidBena * 1.9 * (1 - fram);
      // Lockarna: runda ryggar och smala fåror, som vågar sig lite på vägen.
      const vag = s * form.lockar + 0.34 * Math.sin(t * 5.2 + s * 7) * steg(0, 0.25, t);
      const rygg = Math.pow(Math.abs(Math.sin(Math.PI * vag)), 0.55);
      const tunn = Math.pow(Math.abs(Math.sin(Math.PI * vag * 3 + 0.6)), 0.7);
      h += (3 * (rygg - 0.72) + 0.7 * (tunn - 0.6)) * fram * bak * nere * (0.4 + 0.6 * steg(0.02, 0.2, langs));
      d.multiplyScalar(bas + h).add(MITT).toArray(yta.lagen, (r * kolumner + k) * 3);
    }
  }
  raknaNormaler(yta);
  // Topparna viker in mot huden. Där pekar ytan rakt ut från skallen, annars glimmar de i ljuset bakifrån.
  for (let i = yta.antal - kolumner * 2; i < yta.antal; i++) d.fromArray(yta.lagen, i * 3).sub(MITT).normalize().toArray(yta.normaler, i * 3);
  return yta;
}

export async function byggHar(tathet: number, pass: Pass): Promise<Rutnat[]> {
  return [await byggSida(SVEPET, tathet, true, pass), await byggSida(SIDAN, tathet, false, pass)];
}
