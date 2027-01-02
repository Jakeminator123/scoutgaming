// Handen: en bur med fem fingrar, leder och tumvalk, och vinklarna för varje grepp. Måtten är millimeter från handleden, med z ut längs
// fingrarna, y upp genom handryggen och tummen åt -x. Så ser dealerns vänstra hand ut, och den högra är en spegelbild.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { nyBur, punkt, rutnat, stada, vandUtat, yta, type Bur } from './bur.ts';

const GRAD = Math.PI / 180;

/** Ett finger: knogens läge, riktningen i sidled i grader, falangernas längd, och halva bredden vid rot, mittled, ytterled och topp. */
type Finger = {
  readonly knoge: readonly [number, number, number];
  readonly sned: number;
  readonly langder: readonly [number, number, number];
  readonly bredder: readonly [number, number, number, number];
};
export const FINGRAR: readonly Finger[] = [
  { knoge: [-26, 1, 87], sned: -4, langder: [41, 24.5, 21.5], bredder: [9, 8.3, 7.3, 5.9] },
  { knoge: [-5.5, 3, 90], sned: -0.5, langder: [45, 27.5, 22.5], bredder: [9.2, 8.5, 7.5, 6.1] },
  { knoge: [14, 1.5, 86], sned: 3.5, langder: [41.5, 26, 21.5], bredder: [8.7, 8, 7.1, 5.8] },
  { knoge: [31, -2.5, 78], sned: 9, langder: [32.5, 19.5, 19], bredder: [7.6, 7, 6.2, 5.1] },
];
/** Tummens leder från roten till toppen, och ovansidan, som är vriden utåt. */
const TUMLEDER: readonly (readonly [number, number, number])[] = [[-19, -8, 20], [-45, -15, 51], [-61, -20, 80], [-71, -24, 105]];
const TUMUPP = new Vector3(-0.5, 0.85, -0.1);
const TUMLANGDER = [0, 1, 2].map((l) => new Vector3(...TUMLEDER[l]!).distanceTo(new Vector3(...TUMLEDER[l + 1]!)));

/** Benen i en hand: handen själv, tre per finger och sist tre i tummen. */
export const HANDBEN = 1 + 3 * FINGRAR.length + 3;
const TUMBEN = 1 + 3 * FINGRAR.length;
/** Kanalerna efter läget: vikten för varje ben, hur långt ut på fingret punkten sitter (0 i handflatan, 1 i toppen) och nageln. */
export const KANAL = { vikt: 3, ut: 3 + HANDBEN, nagel: 4 + HANDBEN } as const;
const BREDD = 5 + HANDBEN;

/** En vridning där z pekar längs `ut` och y så nära `upp` det går. */
function ram(ut: Vector3, upp: Vector3): Quaternion {
  const z = ut.clone().normalize(), x = upp.clone().cross(z).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}

/** Var varje ben sitter i buren, med z längs benet. `foralder` är -1 för handen själv. */
export const HANDENS_BEN: readonly { readonly foralder: number; readonly lage: Vector3; readonly vridning: Quaternion }[] = (() => {
  const ben: { foralder: number; lage: Vector3; vridning: Quaternion }[] = [{ foralder: -1, lage: new Vector3(), vridning: new Quaternion() }];
  for (const finger of FINGRAR) {
    const ut = new Vector3(Math.sin(finger.sned * GRAD), 0, Math.cos(finger.sned * GRAD)), vridning = ram(ut, new Vector3(0, 1, 0));
    const lage = new Vector3(...finger.knoge);
    for (let led = 0; led < 3; led++) {
      ben.push({ foralder: led === 0 ? 0 : ben.length - 1, lage: lage.clone(), vridning });
      lage.addScaledVector(ut, finger.langder[led]!);
    }
  }
  for (let led = 0; led < 3; led++) {
    const fran = new Vector3(...TUMLEDER[led]!), till = new Vector3(...TUMLEDER[led + 1]!);
    ben.push({ foralder: led === 0 ? 0 : ben.length - 1, lage: fran, vridning: ram(till.sub(fran), TUMUPP) });
  }
  return ben;
})();

/** Naglarna: vilket ben de sitter på, mitten längs benet, och halva längden och bredden. */
export const NAGLAR: readonly { readonly ben: number; readonly mitt: number; readonly langd: number; readonly bredd: number }[] = [
  ...FINGRAR.map(({ langder: [, , l], bredder: [, , , b] }, f) => ({ ben: 3 + f * 3, mitt: l * 0.66, langd: l * 0.27, bredd: b * 0.8 })),
  { ben: TUMBEN + 2, mitt: 17.5, langd: 7.4, bredd: 6.9 },
];

type Vikt = readonly (readonly [ben: number, vikt: number])[];
/** En ring runt ett finger, `langs` millimeter ut på benet: halva bredden, och hur mycket den når över och under mitten. */
type Ring = { readonly ben: number; readonly langs: number; readonly halv: number; readonly over: number; readonly under: number; readonly vikt: Vikt; readonly ut: number; readonly nagel?: number };
/** Åtta punkter runt ringen: från lillfingrets motsatta sida, över ovansidan och tillbaka undertill. */
const RUNT: readonly (readonly [sida: number, hojd: number])[] = [[-0.66, 0.8], [0, 1], [0.66, 0.8], [1, 0], [0.72, -0.78], [0, -1], [-0.72, -0.78], [-1, 0]];

function laggPunkt(bur: Bur, x: number, y: number, z: number, vikt: Vikt, ut = 0, nagel = 0): number {
  const tal = Array.from({ length: BREDD }, () => 0);
  tal[0] = x;
  tal[1] = y;
  tal[2] = z;
  for (const [ben, del] of vikt) tal[KANAL.vikt + ben]! += del;
  tal[KANAL.ut] = ut;
  tal[KANAL.nagel] = nagel;
  return punkt(bur, ...tal);
}

function laggRing(bur: Bur, r: Ring): number[] {
  const { lage, vridning } = HANDENS_BEN[r.ben]!;
  return RUNT.map(([sida, hojd]) => {
    const p = new Vector3(sida * r.halv, hojd * (hojd > 0 ? r.over : r.under), r.langs).applyQuaternion(vridning).add(lage);
    return laggPunkt(bur, p.x, p.y, p.z, r.vikt, r.ut, hojd > 0 ? r.nagel : 0);
  });
}

/** Lederna och toppen på ett finger, från första falangens mitt. `a`, `b` och `c` är fingrets tre ben. */
function fingerringar(a: number, langder: readonly [number, number, number], [, b1, b2, b3]: readonly [number, number, number, number]): Ring[] {
  const b = a + 1, c = a + 2, [l1, l2, l3] = langder, hel = l1 + l2 + l3;
  return [
    { ben: a, langs: l1 - 7, halv: b1 * 0.99, over: b1 * 0.9, under: b1 * 0.98, vikt: [[a, 0.9], [b, 0.1]], ut: (l1 - 7) / hel },
    { ben: a, langs: l1, halv: b1 * 1.05, over: b1 * 1.03, under: b1 * 0.86, vikt: [[a, 0.5], [b, 0.5]], ut: l1 / hel },
    { ben: b, langs: 7, halv: b1 * 0.97, over: b1 * 0.89, under: b1 * 0.97, vikt: [[a, 0.1], [b, 0.9]], ut: (l1 + 7) / hel },
    { ben: b, langs: l2 - 5, halv: b2 * 1.02, over: b2 * 0.92, under: b2 * 0.97, vikt: [[b, 0.85], [c, 0.15]], ut: (l1 + l2 - 5) / hel },
    { ben: c, langs: 3.5, halv: b2, over: b2 * 0.86, under: b2 * 0.9, vikt: [[b, 0.2], [c, 0.8]], ut: (l1 + l2 + 3.5) / hel },
    { ben: c, langs: l3 * 0.52, halv: b3 * 1.17, over: b3 * 0.84, under: b3 * 1.24, vikt: [[c, 1]], ut: (l1 + l2 + l3 * 0.52) / hel, nagel: 1 },
    { ben: c, langs: l3 * 0.86, halv: b3 * 0.9, over: b3 * 0.52, under: b3 * 0.95, vikt: [[c, 1]], ut: 0.97, nagel: 1 },
  ];
}

/** Syr ringarna efter varandra och stänger toppen. */
function laggFinger(bur: Bur, rot: readonly number[], ringar: readonly Ring[], langd: number, del: number): void {
  const alla = ringar.map((r) => laggRing(bur, r));
  rutnat(bur, [rot, ...alla], { runt: true, del });
  const sist = ringar.at(-1)!, { lage, vridning } = HANDENS_BEN[sist.ben]!;
  const p = new Vector3(0, -sist.halv * 0.3, langd).applyQuaternion(vridning).add(lage);
  const topp = laggPunkt(bur, p.x, p.y, p.z, sist.vikt, 1, 0.5);
  const r = alla.at(-1)!;
  for (let k = 7; k > 0; k -= 2) yta(bur, [topp, r[k]!, r[(k + 1) % 8]!, r[(k + 2) % 8]!], del);
}

const mjukt = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const kulle = (x: number, mitt: number, bredd: number): number => Math.exp(-(((x - mitt) / bredd) ** 2));

/** Handflatans rader från handleden till knogarna, som andelar av vägen till varje knoge. Tummen växer ut mellan rad 2 och 4. */
const RADER = [-0.3, 0, 0.19, 0.42, 0.65, 0.86, 1] as const;
const TUMRAD = 2;

/** En rad i handflatan: tolv punkter på handryggen, tre per finger, tolv i handflatan och en på var sida. */
function laggRad(bur: Bur, andel: number): { ovan: number[]; under: number[]; inre: number; yttre: number } {
  const ovan: number[] = [], under: number[] = [];
  const t = Math.max(0, andel), ute = mjukt(t * 1.15);
  const blanda = (a: number, b: number): number => a + (b - a) * ute;
  const mot = andel === 1 ? 0.5 : andel > 0.8 ? 0.08 : 0;
  for (const [f, finger] of FINGRAR.entries()) {
    const [kx, ky, kz] = finger.knoge, ben = 1 + f * 3;
    for (const sida of [-1, 0, 1]) {
      // `v` går från tummens sida (-1) till lillfingrets (1). Handleden är en ellips, och ute vid knogarna har varje finger sin egen kulle.
      const v = ((f * 3 + sida + 1) / 11) * 2 - 1, valv = Math.sqrt(1 - (v * 0.8) ** 2);
      const x = blanda(v * 21, kx + sida * finger.bredder[0] * 0.78);
      const knoge = kulle(andel, 1, 0.16) * (sida === 0 ? 2.6 : 0.2);
      const hog = blanda(19 * valv - 1, ky + 9.2 - Math.abs(sida) * 1.8) + knoge;
      // Undersidan: tumvalken, lillfingervalken och gropen mellan dem.
      const valk = kulle(t, 0.4, 0.3);
      const grop = 4.5 * kulle(v, 0.05, 0.3) * mjukt(t * 2);
      const lag = blanda(-18.5 * valv, ky - 15.5) - valk * (v > 0.3 ? 4 * v : v < -0.3 ? -6.5 * v : 0) + grop;
      const tummen = v < -0.3 ? 0.35 * valk * -v : 0;
      ovan.push(laggPunkt(bur, x, hog, andel * kz, [[0, 1 - mot], [ben, mot]]));
      under.push(laggPunkt(bur, x, lag, andel * kz - 2 * t, [[0, 1 - mot - tummen], [ben, mot], [TUMBEN, tummen]]));
    }
  }
  const [px, py, pz] = FINGRAR[0]!.knoge, [lx, ly, lz] = FINGRAR[3]!.knoge;
  const inre = laggPunkt(bur, blanda(-25.8, px - 10.5), blanda(-1.5, py - 4), andel * pz - 1, [[0, 1 - mot], [1, mot]]);
  const yttre = laggPunkt(bur, blanda(25.8, lx + 9.5) + 3.5 * kulle(t, 0.45, 0.3), blanda(-2.5, ly - 4), andel * lz, [[0, 1 - mot], [10, mot]]);
  return { ovan, under, inre, yttre };
}

/** Handens bur. Ytans nummer är fingrets första ben, eller 0 för handflatan. */
export function handbur(): Bur {
  const bur = nyBur(BREDD);
  const rader = RADER.map((andel) => laggRad(bur, andel));
  const varv = (r: number): number[] => [rader[r]!.inre, ...rader[r]!.ovan, rader[r]!.yttre, ...[...rader[r]!.under].reverse()];
  for (let r = 0; r + 1 < rader.length; r++) {
    const bak = varv(r), fram = varv(r + 1), n = bak.length;
    for (let k = 0; k < n; k++) {
      const tummensRot = (k === 0 || k === n - 1) && (r === TUMRAD || r === TUMRAD + 1);
      if (!tummensRot) yta(bur, [bak[k]!, fram[k]!, fram[(k + 1) % n]!, bak[(k + 1) % n]!]);
    }
  }

  // Fingrarnas första ring. I veckan mellan två fingrar delar de en punkt.
  const knogar = rader.at(-1)!;
  const rotter = FINGRAR.map((finger, f) => {
    const b = finger.bredder[0], ben = 1 + f * 3;
    return laggRing(bur, { ben, langs: finger.langder[0] * 0.5, halv: b * 0.98, over: b * 0.9, under: b * 1.04, vikt: [[ben, 1]], ut: 0.2 });
  });
  for (let f = 1; f < rotter.length; f++) {
    const hoger = rotter[f - 1]![3]!, vanster = rotter[f]![7]!;
    for (let k = 0; k < BREDD; k++) bur.punkter[vanster * BREDD + k] = (bur.punkter[vanster * BREDD + k]! + bur.punkter[hoger * BREDD + k]!) / 2;
    bur.punkter[vanster * BREDD + 2]! -= 3;
    rotter[f - 1]![3] = vanster;
  }
  for (const [f, rot] of rotter.entries()) {
    const ben = 1 + f * 3, k = f * 3, { ovan, under } = knogar;
    for (const s of [0, 1]) {
      yta(bur, [ovan[k + s]!, ovan[k + s + 1]!, rot[s + 1]!, rot[s]!], ben);
      yta(bur, [under[k + s]!, under[k + s + 1]!, rot[5 - s]!, rot[6 - s]!], ben);
    }
    const forra = rotter[f - 1];
    if (forra) {
      yta(bur, [ovan[k - 1]!, ovan[k]!, rot[0]!, rot[7]!, forra[2]!], ben);
      yta(bur, [under[k - 1]!, under[k]!, rot[6]!, rot[7]!, forra[4]!], ben);
    }
    laggFinger(bur, rot, fingerringar(ben, FINGRAR[f]!.langder, FINGRAR[f]!.bredder), FINGRAR[f]!.langder[2], ben);
  }
  const pek = rotter[0]!, lill = rotter[3]!;
  yta(bur, [knogar.inre, knogar.ovan[0]!, pek[0]!, pek[7]!], 1);
  yta(bur, [knogar.inre, knogar.under[0]!, pek[6]!, pek[7]!], 1);
  yta(bur, [knogar.yttre, knogar.ovan[11]!, lill[2]!, lill[3]!], 10);
  yta(bur, [knogar.yttre, knogar.under[11]!, lill[4]!, lill[3]!], 10);

  // Tummen växer ut ur fyra rutor på handens sida: valken, grundleden, ytterleden och toppen.
  const [r0, r1, r2] = [rader[TUMRAD]!, rader[TUMRAD + 1]!, rader[TUMRAD + 2]!];
  const hal = [r0.ovan[0]!, r1.ovan[0]!, r2.ovan[0]!, r2.inre, r2.under[0]!, r1.under[0]!, r0.under[0]!, r0.inre];
  const [a, b, c] = [TUMBEN, TUMBEN + 1, TUMBEN + 2];
  const [l1, l2, l3] = TUMLANGDER as [number, number, number];
  laggFinger(bur, hal, [
    { ben: a, langs: l1 * 0.62, halv: 13.5, over: 9.5, under: 14, vikt: [[0, 0.3], [a, 0.7]], ut: 0.05 },
    { ben: a, langs: l1 - 3, halv: 11.4, over: 10.4, under: 11.5, vikt: [[a, 0.6], [b, 0.4]], ut: 0.15 },
    { ben: b, langs: l2 * 0.45, halv: 9.4, over: 8.4, under: 9.8, vikt: [[b, 1]], ut: 0.38 },
    { ben: b, langs: l2 - 5, halv: 9.9, over: 8.8, under: 9, vikt: [[b, 0.85], [c, 0.15]], ut: 0.5 },
    { ben: c, langs: 3.5, halv: 9.9, over: 8.2, under: 8.8, vikt: [[b, 0.2], [c, 0.8]], ut: 0.62 },
    { ben: c, langs: l3 * 0.55, halv: 9.3, over: 6, under: 8.6, vikt: [[c, 1]], ut: 0.82, nagel: 1 },
    { ben: c, langs: l3 * 0.86, halv: 7, over: 3.8, under: 6.2, vikt: [[c, 1]], ut: 0.97, nagel: 1 },
  ], l3, TUMBEN);
  stada(bur);
  vandUtat(bur, [0, 0, 60]);
  return bur;
}

/**
 * Böjningen av varje finger i grader: knoge, mittled, ytterled, och i sidled mot lillfingret. Tummen: in mot handflatan, i sidled, de två
 * yttre lederna, och hur mycket den rullar runt sig själv. En tumme rullar när den möter fingrarna, så att dynan vänds mot dem.
 */
export type Handpose = { readonly fingrar: readonly (readonly [number, number, number, number])[]; readonly tumme: readonly [number, number, number, number, number] };

const led = new Quaternion(), vinkel = new Quaternion(), XAXEL = new Vector3(1, 0, 0), YAXEL = new Vector3(0, 1, 0), ZAXEL = new Vector3(0, 0, 1);

/** Lokala vridningar för handens ben i en pose. `ut` har ett tal per ben och det första lämnas orört. */
export function handvridningar(pose: Handpose, ut: readonly Quaternion[]): void {
  for (let f = 0; f <= FINGRAR.length; f++) {
    const forsta = 1 + f * 3, tumme = f === FINGRAR.length;
    for (let l = 0; l < 3; l++) {
      const { foralder, vridning } = HANDENS_BEN[forsta + l]!;
      // I buren är fingrets ben redan vridna längs fingret, så bara skillnaden mot föräldern behövs innan leden böjs.
      const q = ut[forsta + l]!.copy(HANDENS_BEN[foralder]!.vridning).invert().multiply(vridning);
      const boj = tumme ? pose.tumme[l === 0 ? 0 : l + 1]! : pose.fingrar[f]![l]!;
      if (l === 0) q.multiply(vinkel.setFromAxisAngle(YAXEL, (tumme ? pose.tumme[1] : pose.fingrar[f]![3]) * GRAD));
      q.multiply(led.setFromAxisAngle(XAXEL, boj * GRAD));
      if (tumme && l === 0) q.multiply(led.setFromAxisAngle(ZAXEL, pose.tumme[4] * GRAD));
    }
  }
}

const plats = new Vector3(), samlad = new Quaternion(), steg = new Vector3();
/** Toppens storlek, som en kula i fingret. */
export const toppradie = (finger: number): number => (finger < FINGRAR.length ? FINGRAR[finger]!.bredder[3] * 0.86 : 6.6);
/** Så långt under handleden fingrarnas leder och toppar når som lägst, i millimeter, när handen är vriden med `hand`. */
export function lagsta(vridningar: readonly Quaternion[], hand: Quaternion): number {
  let lagst = 0;
  for (let f = 0; f <= FINGRAR.length; f++) {
    const forsta = 1 + f * 3;
    plats.copy(HANDENS_BEN[forsta]!.lage);
    samlad.identity();
    for (let l = 0; l < 3; l++) {
      samlad.multiply(vridningar[forsta + l]!);
      const tumme = f === FINGRAR.length, sist = l === 2;
      const langd = tumme ? TUMLANGDER[l]! : FINGRAR[f]!.langder[l]!, radie = sist ? toppradie(f) : tumme ? 9 : FINGRAR[f]!.bredder[l + 1]! * 0.92;
      plats.add(steg.set(0, sist ? -toppradie(f) * 0.2 : 0, sist ? langd * 0.8 : langd).applyQuaternion(samlad));
      lagst = Math.min(lagst, steg.copy(plats).applyQuaternion(hand).y - radie);
    }
  }
  return lagst;
}
/** Mitten av fingertoppen i handens egna millimeter, för vridningarna ur `handvridningar`. */
export function fingertopp(finger: number, vridningar: readonly Quaternion[], ut: Vector3): Vector3 {
  const forsta = 1 + finger * 3;
  plats.copy(HANDENS_BEN[forsta]!.lage);
  samlad.identity();
  for (let l = 0; l < 3; l++) {
    samlad.multiply(vridningar[forsta + l]!);
    const langd = finger < FINGRAR.length ? FINGRAR[finger]!.langder[l]! : TUMLANGDER[l]!, sist = l === 2;
    steg.set(0, sist ? -toppradie(finger) * 0.2 : 0, sist ? langd * 0.8 : langd).applyQuaternion(samlad);
    plats.add(steg);
  }
  return ut.copy(plats);
}
