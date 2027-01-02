// Västen och det man ser av skjortan under den. Varje stycke spänns mellan två kanter som är ritade i rummet, och trycks sedan ut mot
// kroppen med lite luft emellan. Allt byggs för figurens vänstra sida.
import { Vector3 } from 'three';
import { motKroppen, paKroppen } from './kropp.ts';
import type { Pass } from './pass.ts';
import { kulle, kurva, steg, type Kurva } from './rakning.ts';
import { nyttRutnat, raknaNormaler, utanDolda, type Rutnat, type Yta } from './yta.ts';

/** Hur långt utanför kroppen västens tyg ligger. */
const LUFT = 0.0055;

/** En kant på plagget, från nederkanten (0) till axelsömmen (1). */
type Kant = { readonly x: Kurva; readonly y: Kurva; readonly z: Kurva };
type Hall = readonly [v: number, x: number, y: number, z: number];
const kant = (...hall: readonly Hall[]): Kant => ({
  x: kurva(...hall.map(([v, x]) => [v, x] as const)),
  y: kurva(...hall.map(([v, , y]) => [v, y] as const)),
  z: kurva(...hall.map(([v, , , z]) => [v, z] as const)),
});

/** Framkanten: rakt upp till halsringningens spets, och sedan upp till nacken. */
const FRAM = kant([0, -0.011, -0.5, -1.606], [0.22, -0.011, -0.17, -1.604], [0.45, -0.011, 0.04, -1.598], [0.52, -0.0095, 0.08, -1.594], [0.57, 0.0005, 0.107, -1.593], [0.66, 0.0215, 0.152, -1.595], [0.76, 0.0405, 0.199, -1.603], [0.86, 0.056, 0.246, -1.626], [0.94, 0.0645, 0.285, -1.662], [1, 0.069, 0.325, -1.703]);
/** Sidan: sömmen upp till armhålan, och armhålans framkant upp till axeln. */
const SIDA = kant([0, 0.176, -0.5, -1.72], [0.22, 0.151, -0.17, -1.712], [0.45, 0.151, 0.04, -1.708], [0.55, 0.16, 0.108, -1.704], [0.575, 0.1605, 0.111, -1.69], [0.61, 0.1585, 0.124, -1.672], [0.67, 0.149, 0.152, -1.65], [0.76, 0.1385, 0.199, -1.641], [0.86, 0.14, 0.241, -1.645], [0.94, 0.148, 0.275, -1.668], [1, 0.1535, 0.299, -1.703]);
/** Armhålans bakkant och mitt bak. */
const SIDA_BAK = kant([0, 0.17, -0.5, -1.716], [0.22, 0.147, -0.17, -1.702], [0.45, 0.147, 0.04, -1.698], [0.55, 0.159, 0.108, -1.7], [0.575, 0.16, 0.111, -1.714], [0.61, 0.158, 0.124, -1.732], [0.67, 0.151, 0.155, -1.752], [0.76, 0.14, 0.2, -1.768], [0.86, 0.141, 0.241, -1.757], [0.94, 0.148, 0.275, -1.732], [1, 0.1535, 0.299, -1.703]);
const MITT_BAK = kant([0, 0, -0.5, -1.84], [0.22, 0, -0.17, -1.812], [0.45, 0, 0.04, -1.808], [0.55, 0, 0.1, -1.815], [0.66, 0, 0.17, -1.818], [0.76, 0, 0.22, -1.815], [0.86, 0, 0.262, -1.804], [0.94, 0, 0.292, -1.789], [1, 0, 0.318, -1.776]);
/** Ryggens överkant: från axeln till nacken och ner mot mitten. */
const NACKE = kant([0, 0.1535, 0.299, -1.703], [0.3, 0.112, 0.304, -1.704], [0.55, 0.069, 0.325, -1.705], [0.7, 0.052, 0.326, -1.737], [1, 0, 0.318, -1.776]);

/** Veck från knappen mot sidan, där västen spänner: höjden vid knappen och ute i sidan. */
const SPANT = [[0.066, 0.1], [0.018, 0.036], [-0.034, -0.006], [-0.082, -0.05]] as const;

/** Framstycket. `over` är sidan som ligger överst där västen knäpps. */
export async function byggFramstycke(tathet: number, over: boolean, pass: Pass): Promise<Rutnat> {
  const rader = Math.round(44 * tathet);
  const kolumner = Math.round(26 * tathet);
  const yta = nyttRutnat(rader, kolumner);
  const insnitt = Math.round(0.47 * (kolumner - 5)) + 2;
  for (let r = 0; r < rader; r++) {
    if (pass.slut()) await pass.vila();
    const v = Math.pow(r / (rader - 1), 0.72);
    const ax = FRAM.x(v), ay = FRAM.y(v), az = FRAM.z(v), bx = SIDA.x(v), by = SIDA.y(v), bz = SIDA.z(v);
    for (let k = 0; k < kolumner; k++) {
      // De yttersta kolumnerna rullar in tygets kant mot skjortan.
      const i = (k - 2) / (kolumner - 5);
      const u = k < 2 ? k * 0.006 : k > kolumner - 3 ? 1 - (kolumner - 1 - k) * 0.006 : 0.012 + i * 0.976;
      const plats = (r * kolumner + k) * 3;
      const ut = 0.05 * 4 * u * (1 - u) * steg(1, 0.8, v);
      yta.lagen[plats] = ax + (bx - ax) * u + ut * 0.25;
      yta.lagen[plats + 1] = ay + (by - ay) * u;
      yta.lagen[plats + 2] = az + (bz - az) * u + ut;
      const x = yta.lagen[plats]!, y = yta.lagen[plats + 1]!;
      let luft = LUFT + (over ? 0.0022 : -0.0016) * steg(0.05, 0.02, x);
      if (y < 0.13) {
        // Insnittet som formar västen i midjan, och vecken där den spänner.
        if (k === insnitt) luft -= 0.0012 * steg(0.1, 0.07, y) * steg(-0.42, -0.36, y);
        for (const [mitt, ute] of SPANT) {
          const d = y - mitt - (ute - mitt) * steg(0, 0.14, x);
          luft += 0.0013 * (kulle(d, 0.008) - 0.8 * kulle(d + 0.011, 0.007)) * steg(0.012, 0.03, x) * steg(0.14, 0.05, x);
        }
      }
      const fall = Math.min(k, kolumner - 1 - k);
      luft = fall === 0 ? 0.0004 : fall === 1 ? luft * 0.7 : luft;
      // Axelsömmen: framstycket sluts ner mot ryggen, som går in under det.
      if (r === rader - 1) luft = Math.min(luft, 0.0032);
      motKroppen(yta.lagen, plats, luft, true);
    }
  }
  raknaNormaler(yta);
  return yta;
}

const a = new Vector3(), b = new Vector3();

/** Slaget: en remsa satäng längs halsringningen, smal nertill och bredast över bröstet. */
export function byggSlag(tathet: number, over: boolean): Rutnat {
  const rader = Math.round(38 * tathet);
  const kolumner = 9;
  const yta = nyttRutnat(rader, kolumner);
  const TVARS = [0, 0, 0.06, 0.2, 0.45, 0.72, 0.93, 1, 1] as const;
  const LYFT = [0.0005, 0.0045, 0.0076, 0.0088, 0.0092, 0.009, 0.0086, 0.0072, 0.0045] as const;
  for (let r = 0; r < rader; r++) {
    // Upptill slutar slaget under kragen.
    const v = 0.515 + (r / (rader - 1)) * 0.465;
    const bredd = 0.027 * steg(0.5, 0.68, v) * (1 - 0.2 * steg(0.8, 1, v)) + 0.001;
    a.set(FRAM.x(v), FRAM.y(v), FRAM.z(v));
    b.set(SIDA.x(v), SIDA.y(v), SIDA.z(v)).sub(a).normalize();
    for (let k = 0; k < kolumner; k++) {
      const plats = (r * kolumner + k) * 3;
      const langs = bredd * TVARS[k]!;
      yta.lagen[plats] = a.x + b.x * langs;
      yta.lagen[plats + 1] = a.y + b.y * langs - langs * 0.25 * steg(0.55, 0.75, v);
      yta.lagen[plats + 2] = a.z + b.z * langs + 0.01;
      motKroppen(yta.lagen, plats, LYFT[k]! * (over ? 1 : 0.62 + 0.38 * steg(0.56, 0.68, v)) * (1 - 0.5 * steg(0.9, 0.97, v)) + (over ? 0.0022 * steg(0.64, 0.54, v) : 0), true);
    }
  }
  raknaNormaler(yta);
  return yta;
}

/** Ryggen, från sidsömmen till mitt bak. Den går in en bit under framstycket. */
export function byggRygg(tathet: number): Rutnat {
  const rader = Math.round(26 * tathet);
  const kolumner = Math.round(16 * tathet);
  const yta = nyttRutnat(rader, kolumner);
  for (let r = 0; r < rader; r++) {
    const v = Math.pow(r / (rader - 1), 0.72);
    const topp = steg(0.62, 1, v);
    for (let k = 0; k < kolumner; k++) {
      // Kanten rullar in mot skjortan, som på framstycket.
      const u = k < 2 ? k * 0.006 : 0.012 + ((k - 2) / (kolumner - 3)) * 0.988;
      const plats = (r * kolumner + k) * 3;
      for (const [n, namn] of (['x', 'y', 'z'] as const).entries()) {
        // Överkanten går över axeln och runt nacken. Den drar med sig raderna närmast under.
        const rak = SIDA_BAK[namn](1) + (MITT_BAK[namn](1) - SIDA_BAK[namn](1)) * u;
        yta.lagen[plats + n] = SIDA_BAK[namn](v) + (MITT_BAK[namn](v) - SIDA_BAK[namn](v)) * u + (NACKE[namn](u) - rak) * topp;
      }
      yta.lagen[plats + 2]! -= 0.04 * 4 * u * (1 - u) * (1 - topp);
      const sist = r === rader - 1;
      if (sist) yta.lagen[plats + 2]! += 0.007 * steg(0.66, 0.5, u);
      motKroppen(yta.lagen, plats, k === 0 ? 0.0004 : sist ? 0.0024 : k === 1 ? 0.0034 : LUFT - 0.0006, true);
    }
  }
  raknaNormaler(yta);
  return yta;
}

/** Halsringningens halva bredd på varje höjd, mätt till västens kant. */
const OPPET = kurva([0.08, -0.0095], [0.107, 0.0005], [0.152, 0.0215], [0.199, 0.0405], [0.246, 0.056], [0.285, 0.0645], [0.325, 0.069]);
/** Det som västen täcker, en bit in under kanten. */
const underVasten = (x: number, y: number, z: number): boolean => Math.abs(x) > OPPET(y) + 0.02 || z < -1.715;

/** Skjortan i halsringningen och runt halsen. */
export function byggSkjorta(tathet: number): Yta {
  const rader = Math.round(24 * tathet);
  const halva = Math.round(22 * tathet);
  const kolumner = halva * 2;
  const yta = nyttRutnat(rader, kolumner, { sluten: true });
  const vinklar = kurva([0, 0], [0.18, 7.6], [0.24, 9], [0.6, 36], [0.8, 80], [1, 180]);
  for (let r = 0; r < rader; r++) {
    const hojd = 0.07 + (r / (rader - 1)) * 0.236;
    for (let k = 0; k < kolumner; k++) {
      const x = k / halva - 1;
      const vinkel = Math.sign(x) * vinklar(Math.abs(x));
      // Knappslån är dubbel och ligger högre än resten. Ute under västen sjunker tyget undan för ärmen.
      const undan = 0.014 * steg(40, 62, Math.abs(vinkel)) * steg(0.292, 0.265, hojd);
      paKroppen(vinkel, hojd, 0.0004 + 0.0017 * steg(8.8, 7.8, Math.abs(vinkel)) - undan, yta.lagen, (r * kolumner + k) * 3);
    }
  }
  raknaNormaler(yta);
  return utanDolda(yta, underVasten);
}

/** Fickan: en smal list på bröstet. Den sitter bara på figurens vänstra sida. */
export function byggFicka(tathet: number): Rutnat {
  const kolumner = Math.round(16 * tathet);
  const TVARS = [-1, -1, -0.86, 0, 0.86, 1, 1] as const;
  const LYFT = [0.004, 0.0066, 0.0076, 0.0079, 0.0076, 0.0064, 0.004] as const;
  const yta = nyttRutnat(TVARS.length, kolumner);
  for (let r = 0; r < TVARS.length; r++) {
    for (let k = 0; k < kolumner; k++) {
      const u = Math.min(1, Math.max(-1, ((k - 1) / (kolumner - 3)) * 2 - 1));
      const plats = (r * kolumner + k) * 3;
      yta.lagen[plats] = 0.093 + u * 0.037 - TVARS[r]! * 0.001;
      yta.lagen[plats + 1] = 0.116 + u * 0.0042 + TVARS[r]! * 0.0062;
      yta.lagen[plats + 2] = -1.6;
      motKroppen(yta.lagen, plats, k === 0 || k === kolumner - 1 ? 0.004 : LYFT[r]!, true);
    }
  }
  raknaNormaler(yta);
  return yta;
}

/** En knapp: en rund skiva med en upphöjd kant. `luft` är hur långt utanför kroppen den sitter. */
function byggKnapp(x: number, y: number, radie: number, luft: number, tathet: number): Rutnat {
  // Från undersidan, över kanten och in till mitten: andel av radien och höjd.
  const PROFIL = [[0.9, 0], [1, 0.16], [0.98, 0.3], [0.84, 0.4], [0.68, 0.32], [0.5, 0.25], [0.02, 0.25]] as const;
  const kolumner = Math.round(14 * tathet);
  const yta = nyttRutnat(PROFIL.length, kolumner, { sluten: true });
  const fot = new Float32Array([x, y, -1.6, x, y, -1.6]);
  motKroppen(fot, 0, luft, false);
  motKroppen(fot, 3, luft + 0.01, false);
  const normal = new Vector3(fot[3]! - fot[0]!, fot[4]! - fot[1]!, fot[5]! - fot[2]!).normalize();
  const upp = new Vector3(0, 1, 0).addScaledVector(normal, -normal.y).normalize();
  const sida = new Vector3().crossVectors(upp, normal);
  for (const [r, [andel, hojd]] of PROFIL.entries()) {
    for (let k = 0; k < kolumner; k++) {
      const v = (k / kolumner) * Math.PI * 2;
      a.fromArray(fot).addScaledVector(normal, hojd * radie).addScaledVector(sida, Math.cos(v) * andel * radie).addScaledVector(upp, Math.sin(v) * andel * radie);
      a.toArray(yta.lagen, (r * kolumner + k) * 3);
    }
  }
  raknaNormaler(yta);
  return yta;
}

/** Västens svarta knappar och skjortans små vita. */
export function byggKnappar(tathet: number): { vast: Rutnat[]; skjorta: Rutnat[] } {
  return {
    vast: [0.066, 0.018, -0.03, -0.078, -0.126].map((y) => byggKnapp(0, y, 0.0062, LUFT + 0.0018, tathet)),
    skjorta: [0.226, 0.178, 0.13].map((y) => byggKnapp(0, y, 0.0044, 0.0018, tathet)),
  };
}
