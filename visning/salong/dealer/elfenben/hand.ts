// Vänster hand: formen som ett avståndsfält, lederna och hur fingrarna böjs i varje grepp. Millimeter från handleden, med z mot
// fingertopparna, y ut genom handryggen och tummen på minus x. Höger hand är spegelbilden.
import { Euler, Quaternion, Vector3 } from 'three';
import { ellips, mjukmax, mjukmin, stav, steg } from './rakning.ts';
import type { Pass } from './pass.ts';
import { skapaSkal } from './skal.ts';
import { bind, nyttRutnat, raknaNormaler, type Rutnat, type Yta } from './yta.ts';

type Finger = {
  /** Knogens läge, och hur många grader fingret pekar utåt från rakt fram. */
  readonly knoge: readonly [number, number, number];
  readonly ut: number;
  /** De tre falangernas längd, den sista till mitten av fingertoppen. */
  readonly langd: readonly [number, number, number];
  /** Tjockleken vid knogen, de två lederna och toppen. */
  readonly tjock: readonly [number, number, number, number];
};

/** Pekfingret först och lillfingret sist. */
export const FINGRAR: readonly Finger[] = [
  { knoge: [-26, 2.5, 84], ut: -5, langd: [44, 25.5, 17], tjock: [9.3, 8.4, 7.4, 5.7] },
  { knoge: [-5, 4.5, 87], ut: 0, langd: [48, 29, 18], tjock: [9.5, 8.6, 7.6, 5.9] },
  { knoge: [14.5, 3, 82], ut: 5, langd: [44, 27.5, 18], tjock: [9, 8.2, 7.2, 5.6] },
  { knoge: [31.5, -0.5, 73], ut: 11, langd: [35, 20, 15.5], tjock: [8.1, 7.1, 6.2, 4.9] },
];
/** Tummen: roten vid handleden och de tre benens längd. */
export const TUMME = {
  rot: [-15, -6, 17] as const,
  langd: [45, 33, 23] as const,
  tjock: [13.5, 10.6, 9.4, 6.9] as const,
};

const GRAD = Math.PI / 180;

/** Hur handen hålls: böjningen i grader i knogen och de två lederna för varje finger, och hur mycket fingret vinklas utåt. */
export type Fingerlage = {
  /** Fyra fingrar om fyra tal: knoge, mellanled, ytterled, utåt. */
  readonly fingrar: readonly (readonly [number, number, number, number])[];
  /** Tummens rot framåt-inåt och ner mot handflatan, och böjningen i dess två leder. */
  readonly tumme: readonly [number, number, number, number];
};

/** Så står fingrarna när handen formas: nästan raka och lite isär, så att de inte växer ihop. */
export const GRUNDLAGE: Fingerlage = {
  fingrar: [[10, 14, 8, -3], [10, 14, 8, 0], [10, 14, 8, 2], [10, 14, 8, 3]],
  tumme: [0, 0, 8, 8],
};

const euler = new Euler();
/** Knogens vridning i handen. */
export function knogvridning(finger: number, lage: Fingerlage, ut: Quaternion): Quaternion {
  const [boj, , , isar] = lage.fingrar[finger]!;
  // Fingrarna längst ut rullar lite, så att alla böjs mot samma punkt i handflatan.
  return ut.setFromEuler(euler.set(boj * GRAD, (FINGRAR[finger]!.ut + isar) * GRAD, (finger - 1) * -3 * GRAD, 'YXZ'));
}
/** Tummens rot: den pekar snett framåt, och nageln är vänd uppåt och utåt. */
export function tumvridning(lage: Fingerlage, ut: Quaternion): Quaternion {
  const [in_, ner] = lage.tumme;
  return ut.setFromEuler(euler.set((8 + ner) * GRAD, (-37 + in_) * GRAD, 38 * GRAD, 'YXZ'));
}

/** En kedja av leder i grundläget: början och slutet på varje ben, i handens mått, och det yttersta benets vridning. */
type Kedja = { readonly leder: readonly number[]; readonly ytterst: Quaternion };
function kedja(rot: readonly [number, number, number], vridning: Quaternion, bojar: readonly number[], langder: readonly number[]): Kedja {
  const leder = [...rot];
  const p = new Vector3(...rot), q = vridning.clone(), ben = new Vector3();
  for (const [i, langd] of langder.entries()) {
    if (i > 0) q.multiply(new Quaternion().setFromEuler(new Euler(bojar[i - 1]! * GRAD, 0, 0)));
    p.add(ben.set(0, 0, langd).applyQuaternion(q));
    leder.push(p.x, p.y, p.z);
  }
  return { leder, ytterst: q };
}
const KEDJOR = FINGRAR.map((f, i) => kedja(f.knoge, knogvridning(i, GRUNDLAGE, new Quaternion()), GRUNDLAGE.fingrar[i]!.slice(1, 3), f.langd));
const TUMKEDJA = kedja(TUMME.rot, tumvridning(GRUNDLAGE, new Quaternion()), GRUNDLAGE.tumme.slice(2), TUMME.langd);
const LEDER = KEDJOR.map((k) => k.leder);
const TUMLEDER = TUMKEDJA.leder;

/** Ett finger: tre ben med mjuka leder. */
function fingerfalt(x: number, y: number, z: number, l: readonly number[], t: readonly number[]): number {
  let d = stav(x, y, z, l[0]!, l[1]!, l[2]!, l[3]!, l[4]!, l[5]!, t[0]!, t[1]! - 0.1);
  d = mjukmin(d, stav(x, y, z, l[3]!, l[4]!, l[5]!, l[6]!, l[7]!, l[8]!, t[1]!, t[2]! - 0.1), 1.5);
  return mjukmin(d, stav(x, y, z, l[6]!, l[7]!, l[8]!, l[9]!, l[10]!, l[11]!, t[2]!, t[3]!), 1.5);
}

/** Tummen med muskeln i sin rot. */
function tumfalt(x: number, y: number, z: number): number {
  const l = TUMLEDER;
  const rot = stav(x, y, z, l[0]!, l[1]!, l[2]!, l[3]!, l[4]!, l[5]!, TUMME.tjock[0], TUMME.tjock[1]);
  const spets = mjukmin(
    stav(x, y, z, l[3]!, l[4]!, l[5]!, l[6]!, l[7]!, l[8]!, TUMME.tjock[1], TUMME.tjock[2] - 0.5),
    stav(x, y, z, l[6]!, l[7]!, l[8]!, l[9]!, l[10]!, l[11]!, TUMME.tjock[2], TUMME.tjock[3]), 3,
  );
  return mjukmin(rot, spets, 5);
}

/** Var handens ben börjar vid handleden, i sidled. */
const ROTTER = [-11, -3, 6, 13] as const;

export function handfalt(x: number, y: number, z: number): number {
  let d = 1e3;
  if (z < 118) {
    // Handflatan: ett ben från handleden till varje knoge, som smälter ihop till en platta.
    for (let i = 0; i < 4; i++) {
      const [kx, ky, kz] = FINGRAR[i]!.knoge;
      d = mjukmin(d, stav(x, y, z, ROTTER[i]!, 1, 6, kx, ky - 1, kz - 2, 12, 9.8 - i * 0.35), 15);
    }
    // Lillfingrets valk, och kuddarna i handflatan som fyller ut mellan benen.
    d = mjukmin(d, ellips(x - 24, y + 6, z - 32, 12, 10.5, 30), 14);
    d = mjukmin(d, ellips(x - 4, y + 4.2, z - 70, 31, 9.6, 22), 12);
    d = mjukmin(d, ellips(x - 7, y + 3.5, z - 40, 22, 9.4, 26), 12);
    // Handleden är bredare än den är tjock.
    if (z < 50) d = mjukmin(d, mjukmax((Math.hypot(x / 27, y / 18.5) - 1) * 21, z - 16, 20), 16);
    // Simhuden mellan fingrarna.
    d = mjukmin(d, stav(x, y, z, -25, 0, 93, 14, 1, 92, 7.5, 7.5), 7);
    d = mjukmin(d, stav(x, y, z, 14, 1, 92, 31, -3, 82, 7.5, 6.8), 7);
    // Senorna på handryggen löper ut mot knogarna, och knogarna står upp lite.
    if (y > 0 && z > 20) {
      for (let i = 0; i < 4; i++) {
        const [kx, , kz] = FINGRAR[i]!.knoge;
        const t = (z - 6) / (kz - 6);
        const sidled = (x - ROTTER[i]! - (kx - ROTTER[i]!) * t) / 2.9;
        const sena = 1 / (1 + sidled * sidled);
        d -= 1.05 * sena * sena * steg(0.38, 0.86, t) * steg(1.16, 0.98, t);
      }
    }
  }
  if (z > 52) {
    let f = 1e3;
    for (let i = 0; i < 4; i++) {
      const l = LEDER[i]!;
      // Bara fingrarna i närheten räknas.
      const t = (z - l[2]!) / (l[11]! - l[2]!);
      if (Math.abs(x - l[0]! - (l[9]! - l[0]!) * t) < 24) f = Math.min(f, fingerfalt(x, y, z, l, FINGRAR[i]!.tjock));
    }
    d = mjukmin(d, f, 7);
  }
  return x < 22 && z < 125 ? mjukmin(d, tumfalt(x, y, z), 13) : d;
}

/** Hur långt en punkt har kommit förbi en led, längs riktningen mellan benen före och efter den. */
function forbi(x: number, y: number, z: number, l: readonly number[], led: number): number {
  const i = led * 3;
  const fore = Math.max(i - 3, 0), efter = i + 3;
  let ux = l[efter]! - l[fore]!, uy = l[efter + 1]! - l[fore + 1]!, uz = l[efter + 2]! - l[fore + 2]!;
  const langd = Math.hypot(ux, uy, uz);
  ux /= langd; uy /= langd; uz /= langd;
  return (x - l[i]!) * ux + (y - l[i + 1]!) * uy + (z - l[i + 2]!) * uz;
}

/** Varje punkt följer sitt finger och böjs mjukt i lederna. `hand` är handens ben, och fingrarnas ben kommer i ordning från `finger`. */
async function bindFingrar(yta: Yta, hand: number, finger: number, pass: Pass): Promise<void> {
  const vikt = new Float32Array(16);
  const nara = [0, 0, 0, 0];
  for (let p = 0; p < yta.antal; p++) {
    if (p % 128 === 0 && pass.slut()) await pass.vila();
    const x = yta.lagen[p * 3]!, y = yta.lagen[p * 3 + 1]!, z = yta.lagen[p * 3 + 2]!;
    vikt.fill(0);
    let narmast = 1e3;
    for (let i = 0; i < 4; i++) {
      nara[i] = fingerfalt(x, y, z, LEDER[i]!, FINGRAR[i]!.tjock);
      narmast = Math.min(narmast, nara[i]!);
    }
    let summa = 0;
    for (let i = 0; i < 4; i++) summa += Math.exp((narmast - nara[i]!) / 1.5);
    for (let i = 0; i < 4; i++) {
      const del = Math.exp((narmast - nara[i]!) / 1.5) / summa;
      if (del < 0.01) continue;
      const l = LEDER[i]!;
      // Böjen sprids över en bit av fingret, så att det blir en båge och inte ett knä.
      const ett = steg(-12, 13, forbi(x, y, z, l, 0)) * steg(9, 1, nara[i]!) * del;
      const tva = steg(-12, 12, forbi(x, y, z, l, 1));
      const tre = steg(-9, 9, forbi(x, y, z, l, 2));
      vikt[1 + i * 3] = ett * (1 - tva);
      vikt[2 + i * 3] = ett * tva * (1 - tre);
      vikt[3 + i * 3] = ett * tva * tre;
    }
    const avstand = tumfalt(x, y, z);
    const med = steg(10, 0, avstand) * (1 - steg(70, 84, z + x * 0.8));
    if (med > 0) {
      const ett = steg(-6, 30, forbi(x, y, z, TUMLEDER, 0)) * med;
      const tva = steg(-13, 13, forbi(x, y, z, TUMLEDER, 1));
      const tre = steg(-11, 11, forbi(x, y, z, TUMLEDER, 2));
      for (let i = 1; i < 13; i++) vikt[i]! *= 1 - ett;
      vikt[13] = ett * (1 - tva);
      vikt[14] = ett * tva * (1 - tre);
      vikt[15] = ett * tva * tre;
    }
    let kvar = 1;
    for (let i = 1; i < 16; i++) kvar -= vikt[i]!;
    vikt[0] = Math.max(kvar, 0);
    // De fyra som drar mest får vara med.
    let total = 0;
    for (let n = 0; n < 4; n++) {
      let mest = 0;
      for (let i = 1; i < 16; i++) if (vikt[i]! > vikt[mest]!) mest = i;
      yta.ben[p * 4 + n] = mest === 0 ? hand : finger + mest - 1;
      yta.vikter[p * 4 + n] = vikt[mest]!;
      total += vikt[mest]!;
      vikt[mest] = -1;
    }
    for (let n = 0; n < 4; n++) yta.vikter[p * 4 + n] = Math.max(yta.vikter[p * 4 + n]! / total, 0);
  }
}

export async function byggHand(tathet: number, hand: number, finger: number, pass: Pass): Promise<Yta> {
  const r = 1 / tathet;
  const yta = await skapaSkal(handfalt, { fran: [-82, -40, -22], till: [66, 30, 196], ruta: [2.75 * r, 2.75 * r, 3.8 * r] }, pass);
  await bindFingrar(yta, hand, finger, pass);
  return yta;
}

/** Naglarna: en tunn välvd skiva på varje fingertopp. */
export function byggNaglar(tathet: number, finger: number): Rutnat[] {
  const tummen = { kedja: TUMKEDJA, langd: TUMME.langd[2], fore: TUMME.tjock[2], topp: TUMME.tjock[3], bredd: 61 };
  const alla = [...FINGRAR.map((f, i) => ({ kedja: KEDJOR[i]!, langd: f.langd[2], fore: f.tjock[2], topp: f.tjock[3], bredd: 56 })), tummen];
  const rader = Math.max(6, Math.round(9 * tathet)), kolumner = Math.max(6, Math.round(9 * tathet));
  const p = new Vector3();
  return alla.map(({ kedja: k, langd, fore, topp, bredd }, nr) => {
    const yta = nyttRutnat(rader, kolumner, { vand: true });
    const fran = langd * 0.36, till = langd + topp * 0.56;
    for (let r = 0; r < rader; r++) {
      // Ytterst två rader och kolumner som viker ner i huden och ger nageln en kant.
      const u = Math.min(1, Math.max(0, (r - 1) / (rader - 3)));
      for (let c = 0; c < kolumner; c++) {
        const v = Math.min(1, Math.max(-1, ((c - 1) / (kolumner - 3)) * 2 - 1));
        const kant = r === 0 || c === 0 || c === kolumner - 1;
        // Rundad mot nagelbandet och svagt rundad framtill.
        const rund = 1 - v * v;
        const z = fran + (till - fran) * u + (1 - u) * (1 - Math.sqrt(Math.max(rund, 0))) * 2.6 - u * u * (1 - rund) * 2.3;
        const t = z / langd;
        const radie = t < 1 ? fore + (topp - fore) * t : topp * (1 - 0.3 * ((z - langd) / topp) ** 2);
        const vinkel = v * bredd * (1 - 0.1 * (1 - u)) * GRAD;
        const ut = radie + (kant ? -0.5 : 0.28);
        p.set(Math.sin(vinkel) * ut, Math.cos(vinkel) * ut, z - (r === rader - 1 ? 0.5 : 0)).applyQuaternion(k.ytterst);
        if (r === rader - 1) p.addScaledVector(new Vector3(0, -1, 0).applyQuaternion(k.ytterst), 0.6);
        const i = (r * kolumner + c) * 3;
        yta.lagen[i] = p.x + k.leder[6]!; yta.lagen[i + 1] = p.y + k.leder[7]!; yta.lagen[i + 2] = p.z + k.leder[8]!;
        bind(yta, r * kolumner + c, finger + nr * 3 + 2);
      }
    }
    raknaNormaler(yta);
    return yta;
  });
}
