// Skjortärmen: ett rör av tyg från armhålan till manschetten, med veck där tyg viker sig. Byggs för vänster arm i vila. Höger arm är en
// spegelbild med lite andra veck.
import { Vector3 } from 'three';
import { motKroppen } from './kropp.ts';
import type { Pass } from './pass.ts';
import { kulle, kurva, mjukmax, steg } from './rakning.ts';
import { ARMBAGSHALL, AXEL, bojArm } from './stomme.ts';
import { nyttRutnat, raknaNormaler, type Rutnat } from './yta.ts';

export type Armlinje = {
  /** Var på linjen axeln, armbågen och handleden sitter, i meter från linjens början. */
  readonly axel: number;
  readonly armbage: number;
  readonly handled: number;
  lage(s: number, ut: Vector3): void;
  /** Riktningen, utsidan av böjen och tvärs över den. */
  ram(s: number, t: Vector3, n: Vector3, b: Vector3): void;
  /** Manschettens bredd och tjocklek, tvärs över underarmen. */
  readonly bredd: Vector3;
  readonly tjock: Vector3;
};

/** Linjen mitt i ärmen, från skuldran till handleden, med rundade hörn. `handbredd` är riktningen tvärs över handen. */
export function skapaArmlinje(handled: Vector3, handbredd: Vector3): Armlinje {
  const armbage = bojArm(AXEL, handled.clone(), ARMBAGSHALL, new Vector3());
  const hornen = [new Vector3(0.1, 0.276, -1.703), AXEL.clone(), armbage, handled.clone()];
  const rundning = [0, 0.045, 0.032, 0];
  // Punkter tätt längs linjen, med en båge i varje hörn.
  const punkter: Vector3[] = [];
  const marken = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const a = hornen[i]!, b = hornen[i + 1]!;
    const riktning = b.clone().sub(a).normalize();
    const fran = a.clone().addScaledVector(riktning, rundning[i]!);
    const till = b.clone().addScaledVector(riktning, -rundning[i + 1]!);
    for (let k = 0; k <= 24; k++) punkter.push(fran.clone().lerp(till, k / 24));
    if (i === 2) break;
    const vidare = hornen[i + 2]!.clone().sub(b).normalize();
    const efter = b.clone().addScaledVector(vidare, rundning[i + 1]!);
    marken[i + 1] = punkter.length + 7;
    for (let k = 1; k < 16; k++) {
      const t = k / 16;
      punkter.push(till.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(efter, t * t));
    }
  }
  const langder = [0];
  for (let i = 1; i < punkter.length; i++) langder.push(langder[i - 1]! + punkter[i]!.distanceTo(punkter[i - 1]!));
  const tvars = AXEL.clone().sub(armbage).cross(handled.clone().sub(armbage)).normalize();
  const under = handled.clone().sub(armbage).normalize();
  const bredd = handbredd.clone().addScaledVector(under, -handbredd.dot(under)).normalize();
  const leta = (s: number): number => {
    let i = 1;
    while (i < langder.length - 1 && langder[i]! < s) i++;
    return i;
  };
  return {
    axel: langder[marken[1]!]!,
    armbage: langder[marken[2]!]!,
    handled: langder.at(-1)!,
    bredd,
    tjock: new Vector3().crossVectors(bredd, under),
    lage(s, ut) {
      const i = leta(s);
      const h = langder[i]! - langder[i - 1]!;
      ut.lerpVectors(punkter[i - 1]!, punkter[i]!, h > 0 ? (s - langder[i - 1]!) / h : 0);
    },
    ram(s, t, n, b) {
      const i = leta(s);
      const fore = punkter[Math.max(i - 3, 0)]!, efter = punkter[Math.min(i + 2, punkter.length - 1)]!;
      t.subVectors(efter, fore).normalize();
      b.copy(tvars).addScaledVector(t, -tvars.dot(t)).normalize();
      n.crossVectors(t, b);
    },
  };
}

/** Ärmens radie, från axeln (0) till armbågen (0,5) och ner till manschetten (1). Tyget buktar över resåren och manschetten. */
const RADIE = kurva([0, 0.0505], [0.18, 0.049], [0.3, 0.0472], [0.42, 0.0445], [0.52, 0.0445], [0.64, 0.0435], [0.78, 0.0405], [0.88, 0.0395], [0.95, 0.0395], [0.98, 0.0365], [1, 0.033]);
/** Manschettens halva bredd och tjocklek. Den är platt som handleden. */
const MANSCHETT = [0.0335, 0.0262] as const;
/** Ärmen slutar så här långt före handleden, och resåren sitter så här långt från armbågen. */
const SLUT = 0.046;
const RESAR = -0.122;
/** Från armhålan hit följer ärmen kroppen. Sedan är den ett rör. */
const ROT = 0.085;

/** Ett veck tvärs över ärmen. `s` är var på armen det börjar och slutar, räknat från armbågen i meter, och `v` var runt den, i grader. */
type Veck = readonly [s0: number, v0: number, s1: number, v1: number, boj: number, bredd: number, hojd: number];
/**
 * Runt armen är 0 insidan av armvecket, 180 armbågens spets och 270 sidan mot kameran. Uppe vid axeln är 0 snett framåt och nedåt, och
 * armhålan ligger mellan 30 och 90. Vecken börjar där tyget kläms ihop, i armvecket och i armhålan, och dör ut på vägen mot utsidan, som
 * är spänd. De ovanför manschetten är tyg som har glidit ner.
 */
const VECK: readonly Veck[] = [
  [-0.004, 372, -0.062, 218, 0.5, 0.0085, 0.0046],
  [0.002, 375, -0.02, 232, 0.3, 0.0075, 0.005],
  [0.008, 375, 0.03, 228, -0.3, 0.0075, 0.0046],
  [0.014, 372, 0.072, 240, -0.5, 0.0085, 0.0038],
  [-0.012, 348, -0.1, 278, 0.4, 0.009, 0.0028],
  [0.004, 345, 0.01, 480, 0.2, 0.008, 0.0036],
  [-0.01, 350, -0.055, 490, -0.4, 0.009, 0.003],
  [0.016, 350, 0.065, 490, 0.4, 0.009, 0.003],
  [-0.214, 388, -0.14, 258, 0.2, 0.009, 0.0036],
  [-0.233, 392, -0.172, 232, 0.2, 0.0098, 0.0046],
  [-0.252, 394, -0.224, 222, 0.3, 0.01, 0.0046],
  [-0.27, 388, -0.286, 226, 0.2, 0.01, 0.0036],
  [-0.24, 82, -0.19, 200, -0.2, 0.0095, 0.0036],
  [-0.256, 84, -0.262, 206, 0.2, 0.0095, 0.0032],
  [0.118, 196, 0.142, 330, 0.5, 0.0095, 0.0028],
  [0.15, 214, 0.164, 372, -0.4, 0.0085, 0.003],
  [0.136, 30, 0.156, 170, 0.4, 0.009, 0.0024],
];
/** Rynkor som löper längs armen, från manschettens söm och uppåt: var runt armen, hur långt, hur brett och hur högt. */
const RYNKOR: readonly (readonly [v: number, langd: number, bredd: number, hojd: number])[] = [
  [236, 0.05, 9, 0.0019], [262, 0.066, 10, 0.0022], [291, 0.055, 9, 0.002], [318, 0.04, 9, 0.0015], [205, 0.045, 10, 0.0016], [20, 0.05, 12, 0.0016], [70, 0.045, 12, 0.0015], [130, 0.05, 12, 0.0015],
];

/** Hur mycket vecken lyfter tyget. `fran` är meter från armbågen. Höger arm ligger i ljuset och behöver lite djupare veck för att synas. */
function vecken(fran: number, grader: number, sida: 1 | -1): number {
  const s = fran * (1 + 0.05 * sida) + 0.002 * sida;
  let h = 0;
  for (const [s0, v0, s1, v1, boj, bredd, hojd] of VECK) {
    if (s < Math.min(s0, s1) - 0.04 || s > Math.max(s0, s1) + 0.04) continue;
    let v = grader;
    const lagst = Math.min(v0, v1), hogst = Math.max(v0, v1);
    if (v < lagst) v += 360;
    if (v > hogst) continue;
    const u = (v - v0) / (v1 - v0);
    const linje = s0 + (s1 - s0) * (u + boj * u * (1 - u));
    const lutning = ((s1 - s0) * (1 + boj * (1 - 2 * u))) / (((v1 - v0) * Math.PI) / 180 * 0.046);
    const d = (s - linje) / Math.sqrt(1 + lutning * lutning);
    if (Math.abs(d) > bredd * 3.2) continue;
    // Brant på ena sidan och flack på den andra, med en fåra under den branta.
    const rygg = d > 0 ? kulle(d, bredd * 1.25) : kulle(d, bredd * 0.62);
    const fara = 0.62 * kulle(d + bredd * 1.15, bredd * 0.62);
    h += hojd * (rygg - fara) * steg(0, 0.16, u) * steg(1, 0.45, u);
  }
  return h * (1.1 - 0.1 * sida);
}

/** Ärmens radie vid `s`, åt hållet `grader` runt armen. `a` och `b` är samma håll mätt i manschettens bredd och tjocklek. */
function radien(linje: Armlinje, s: number, grader: number, a: number, b: number, sida: 1 | -1): number {
  const slut = linje.handled - SLUT;
  const fran = s - linje.armbage;
  const vidResar = fran - RESAR;
  const nere = s - slut;
  let radie = RADIE(s / slut);
  // Tyget är inte spänt: låga vågor som aldrig går jämnt ut.
  radie += 0.0006 * Math.sin(grader * 0.035 + s * 31 + sida) * Math.sin(s * 47 - grader * 0.035 + sida * 2);
  const plan = steg(0.022, 0.009, Math.abs(vidResar));
  radie += vecken(fran, grader, sida) * (1 - 0.9 * plan);
  for (const [vid, langd, bredd, hojd] of RYNKOR) {
    let dv = grader - vid;
    dv -= Math.round(dv / 360) * 360;
    radie += hojd * (kulle(dv, bredd) - 0.7 * kulle(dv - bredd * 1.5, bredd * 0.7)) * steg(-langd, -0.006, nere) * steg(0.001, -0.008, nere);
  }
  // Resåren drar ihop tyget, som rynkar sig och buktar på båda sidor om den.
  radie += -0.0036 * steg(0.0165, 0.0085, Math.abs(vidResar)) + 0.0014 * kulle(vidResar + 0.023, 0.012) + 0.0011 * kulle(vidResar - 0.022, 0.011);
  radie += 0.0009 * Math.sin((grader * Math.PI * 13) / 180 + sida) * (kulle(vidResar + 0.017, 0.007) + kulle(vidResar - 0.017, 0.007));
  // De sista centimetrarna formar sig efter manschetten och viker in mot den.
  const vid = steg(-0.034, -0.004, nere);
  if (vid > 0) radie += (1 / Math.hypot(a / MANSCHETT[0], b / MANSCHETT[1]) + 0.0016 + 0.0042 * steg(0, -0.011, nere) - radie) * vid;
  return radie;
}

/** Ärmens mitt. Under axeln vilar tyget på armen och hänger på undersidan. */
function armmitt(linje: Armlinje, s: number, ut: Vector3): void {
  linje.lage(s, ut);
  ut.y -= 0.007 * kulle(s - linje.armbage + 0.192, 0.042);
}

/** Så många lägen mellan två gränser, tätare där `vikt` är större. */
function fordela(fran: number, till: number, antal: number, vikt: (s: number) => number): number[] {
  const DELAR = 400;
  const summor = [0];
  for (let i = 1; i <= DELAR; i++) summor.push(summor[i - 1]! + vikt(fran + ((i - 0.5) / DELAR) * (till - fran)));
  const ut: number[] = [];
  for (let n = 0, i = 1; n < antal; n++) {
    const mal = (n / (antal - 1)) * summor[DELAR]!;
    while (i < DELAR && summor[i]! < mal) i++;
    ut.push(fran + ((i - 1 + (mal - summor[i - 1]!) / (summor[i]! - summor[i - 1]!)) / DELAR) * (till - fran));
  }
  return ut;
}

/** Ärmen och hur långt ner på armen varje rad sitter. `sida` 1 är vänster arm och -1 höger. */
export async function byggArm(linje: Armlinje, tathet: number, sida: 1 | -1, pass: Pass): Promise<{ yta: Rutnat; langs: number[] }> {
  const rotrader = Math.round(19 * tathet);
  const ror = Math.round(64 * tathet);
  // Den sista raden viker in under ärmen och stänger den mot manschetten.
  const rader = rotrader + ror + 1;
  const kolumner = Math.round(40 * tathet);
  const yta = nyttRutnat(rader, kolumner, { sluten: true });
  const langs: number[] = [];
  const c = new Vector3(), t = new Vector3(), n = new Vector3(), b = new Vector3(), p = new Vector3(), ut = new Vector3();
  const hal = new Vector3(), upp = new Vector3(), fram = new Vector3(), vecknormal = new Vector3();
  const tatt = new Float32Array(3);
  const start = linje.axel + ROT;
  const forstaVecken = Float32Array.from({ length: kolumner }, (_, k) => vecken(start - linje.armbage, (k / kolumner) * 360, sida));
  const runt = (s: number, k: number): void => {
    const v = (k / kolumner) * Math.PI * 2;
    ut.copy(n).multiplyScalar(Math.cos(v)).addScaledVector(b, -Math.sin(v));
    p.copy(c).addScaledVector(ut, radien(linje, s, (k / kolumner) * 360, ut.dot(linje.bredd), ut.dot(linje.tjock), sida));
    // I armvecket möts överarmens och underarmens tyg i ett plan, och går aldrig igenom varandra.
    const fran = s - linje.armbage;
    const d = (fran < 0 ? -1 : 1) * (p.dot(vecknormal) - veckplats);
    const minst = 0.0004 + 0.03 * Math.abs(fran);
    if (d < minst + 0.01) p.addScaledVector(vecknormal, (fran < 0 ? -1 : 1) * (mjukmax(d, minst, Math.min(0.01, 0.0005 + 0.4 * Math.abs(fran))) - d));
  };
  linje.lage(linje.armbage, c);
  linje.ram(linje.armbage, vecknormal, n, b);
  const veckplats = c.dot(vecknormal);
  const fore = linje.axel - 0.05;
  // Tätast runt armbågen, där utsidan av böjen sträcks, och vid rynkorna ovanför manschetten.
  const slut = linje.handled - SLUT;
  const radlagen = fordela(start, slut, ror, (s) => 1 + 2.4 * kulle(s - linje.armbage, 0.03) + 0.35 * kulle(s - slut, 0.05));
  for (let r = 0; r < rader; r++) {
    if (pass.slut()) await pass.vila();
    const u = r / rotrader;
    const s = u < 1 ? start : radlagen[Math.min(r - rotrader, ror - 1)]!;
    langs.push(u < 1 ? fore + (start - fore) * u : s);
    armmitt(linje, s, c);
    linje.ram(s, t, n, b);
    // Armhålan: en stående oval strax innanför västens kant. Dess håll räknas ur armens, så att inget vrids på vägen.
    upp.set(0, n.y, n.z).normalize();
    fram.set(0, upp.z, -upp.y);
    for (let k = 0; k < kolumner; k++) {
      runt(s, k);
      const plats = (r * kolumner + k) * 3;
      if (u >= 1) {
        if (r === rader - 1) p.addScaledVector(ut, -0.005);
        p.toArray(yta.lagen, plats);
        continue;
      }
      const v = (k / kolumner) * Math.PI * 2;
      hal.copy(upp).multiplyScalar(Math.cos(v)).addScaledVector(fram, -Math.sin(v));
      // Bak och under axelsömmen ligger tyget tätt mot kroppen tills det har kommit ut under västens kant.
      const slatt = Math.max(steg(0.05, -0.4, hal.z) * steg(0.75, 0.3, u), steg(0.55, 0.85, hal.y) * steg(0.3, 0.08, u));
      hal.set(0.12 + 0.022 * hal.y * hal.y, 0.204 + hal.y * 0.095, -1.702 + hal.z * 0.06);
      // Kurvan slutar i ärmens egen riktning, annars syns en kula på axeln där röret börjar. I armhålan får den vika sig tvärt.
      const boj = u * u * (1 - u);
      const rakt = 0.035 + 0.075 * steg(-0.85, 0.1, ut.y) + 0.05 * steg(0.1, 0.7, ut.y);
      p.sub(hal).multiplyScalar(u + boj).addScaledVector(t, -rakt * boj).add(hal);
      // Vecken som dras från armhålan går ända upp på axeln. Det som röret har med sig från sin första rad byts mot radens egna.
      p.addScaledVector(ut, vecken(langs[r]! - linje.armbage, (k / kolumner) * 360, sida) * steg(0.1, 0.5, u) - forstaVecken[k]! * (u + boj));
      p.toArray(yta.lagen, plats);
      motKroppen(yta.lagen, plats, 0.0016, true, true);
      if (slatt === 0) continue;
      p.toArray(tatt);
      motKroppen(tatt, 0, 0.0008, true);
      for (let i = 0; i < 3; i++) yta.lagen[plats + i]! += (tatt[i]! - yta.lagen[plats + i]!) * slatt;
    }
  }
  raknaNormaler(yta);
  return { yta, langs };
}

/** Resåren: ett smalt svart band som håller ärmen uppe. Det följer ärmens yta. */
export function byggResar(linje: Armlinje, tathet: number, sida: 1 | -1): Rutnat {
  const PROFIL = [[-0.0066, -0.0014], [-0.0064, 0.0008], [-0.0052, 0.0015], [0.0052, 0.0015], [0.0064, 0.0008], [0.0066, -0.0014]] as const;
  const kolumner = Math.round(42 * tathet);
  const yta = nyttRutnat(PROFIL.length, kolumner, { sluten: true });
  const c = new Vector3(), t = new Vector3(), n = new Vector3(), b = new Vector3(), ut = new Vector3();
  const s = linje.armbage + RESAR;
  armmitt(linje, s, c);
  linje.ram(s, t, n, b);
  for (const [r, [langs, hojd]] of PROFIL.entries()) {
    for (let k = 0; k < kolumner; k++) {
      const v = (k / kolumner) * Math.PI * 2;
      ut.copy(n).multiplyScalar(Math.cos(v)).addScaledVector(b, -Math.sin(v));
      const radie = radien(linje, s, (k / kolumner) * 360, ut.dot(linje.bredd), ut.dot(linje.tjock), sida) + hojd;
      ut.multiplyScalar(radie).add(c).addScaledVector(t, langs).toArray(yta.lagen, (r * kolumner + k) * 3);
    }
  }
  raknaNormaler(yta);
  return yta;
}

/** Manschetten: ett styvt rör med en rak kant. */
export function byggManschett(linje: Armlinje, tathet: number): Rutnat {
  // Längs armen och ut från den, från under ärmen och runt kanten till insidan. Sist sluts den mot handleden, så att man inte ser igenom.
  const PROFIL = [[-0.058, -0.0022], [-0.0485, 0], [-0.0445, 0.0002], [-0.034, 0.0004], [-0.0212, 0.0006], [-0.0196, 0.0006], [-0.0188, 0.0002], [-0.0178, 0.0007], [-0.0055, 0.0013], [-0.0046, 0.0009], [-0.0043, -0.0002], [-0.0048, -0.0011], [-0.014, -0.0018], [-0.026, -0.0022], [-0.03, -0.02]] as const;
  const kolumner = Math.round(44 * tathet);
  const yta = nyttRutnat(PROFIL.length, kolumner, { sluten: true });
  const c = new Vector3(), t = new Vector3(), n = new Vector3(), b = new Vector3(), p = new Vector3();
  linje.ram(linje.handled - 0.02, t, n, b);
  for (const [r, [langs, ut]] of PROFIL.entries()) {
    linje.lage(linje.handled, c);
    c.addScaledVector(t, langs);
    for (let k = 0; k < kolumner; k++) {
      const v = (k / kolumner) * Math.PI * 2;
      p.copy(c).addScaledVector(linje.bredd, Math.cos(v) * (MANSCHETT[0] + ut)).addScaledVector(linje.tjock, -Math.sin(v) * (MANSCHETT[1] + ut));
      p.toArray(yta.lagen, (r * kolumner + k) * 3);
    }
  }
  raknaNormaler(yta);
  return yta;
}
