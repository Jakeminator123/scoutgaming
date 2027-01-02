// Hela figuren: varje del huggs ur sin bur, hängs på benen, får sina linjer och badas i ljus. Resultatet är ett nät per material.
import { Matrix4, Vector3, type Skeleton } from 'three';
import type { Niva } from '../../typer.ts';
import { ARMKANAL, ARMSKALA, ARMSTART, manschettbur } from './arm.ts';
import { VILOARM, andraSidan, iLage } from './benen.ts';
import { nyBit, speglad, type Bit, type Drag } from './bit.ts';
import { hall, nyBur, punkt, runda, rutnat, spegla, type Bur, type Yta } from './bur.ts';
import { VILOLAGE } from './grepp.ts';
import { HANDBEN, HANDENS_BEN, KANAL, NAGLAR, handbur } from './hand.ts';
import { harbur } from './har.ts';
import { HUVUDKANAL, HUVUDMITT, OGA, huvudbur } from './huvud.ts';
import { AXELDJUP, kavajbur, knappbur, omlott, polobur } from './kavaj.ts';
import { bada, type Badare } from './ljusbad.ts';
import { orabur } from './ora.ts';
import { ARMBEN, BEN, sidansStart } from './skelett.ts';
import { REMSA, SLAGKANAL, brostdjup, slagbur, tillKanten } from './slag.ts';

const PA_HUVUDET = new Matrix4().makeTranslation(HUVUDMITT);

/** Det som huden får i stället för ett avstånd till en nagel, så att materialet vet att den hör till huvudet eller ett öra. */
const HUVUDET = 20, ORAT = 40;

const mjukt = (x: number, a: number, b: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Skarven i ansiktet sedd från sidan: från tinningen, ned framför örat och längs käken. Höjd och djup i millimeter. */
const SKARV: readonly (readonly [y: number, z: number])[] = [
  [60, 29], [44, 25.5], [28, 22], [12, 18.8], [-3, 16.2], [-17, 14.6], [-30, 14.4], [-42, 16], [-53, 19.8], [-63, 25.8], [-72, 33.5], [-80, 42.5], [-87, 52.5], [-93, 63.5], [-98, 76], [-102, 92],
];
/** Avståndet till skarven, och hur tydlig den är: den tonar ut vid tinningen och under hakan. */
function skarv(y: number, z: number): [mm: number, styrka: number] {
  let narmast = 1e9;
  for (let i = 1; i < SKARV.length; i++) {
    const [ay, az] = SKARV[i - 1]!, [by, bz] = SKARV[i]!;
    const t = Math.min(1, Math.max(0, ((y - ay) * (by - ay) + (z - az) * (bz - az)) / ((by - ay) ** 2 + (bz - az) ** 2)));
    const dy = y - (ay + (by - ay) * t), dz = z - (az + (bz - az) * t), langd = Math.hypot(dy, dz);
    if (langd < Math.abs(narmast)) narmast = langd * Math.sign(dz * (ay - by) + dy * (bz - az) || 1);
  }
  return [narmast, mjukt(z, 66, 40) * mjukt(y, 46, 12)];
}

/** Hårets kant bakom örat och i nacken: under den syns huden. Djup och höjd i millimeter, bakifrån och fram. */
const HARKANT: readonly (readonly [z: number, y: number])[] = [[-75, -70], [-53, -70.5], [-47.5, -56], [-43.5, -39], [-38, -21], [-29, -6], [-14, 2], [1, 0], [9, 0], [20, 14]];
function underHaret(y: number, z: number): boolean {
  if (z > HARKANT.at(-1)![0]) return y > 91;
  const i = Math.max(1, HARKANT.findIndex(([djup]) => djup >= z)), [az, ay] = HARKANT[i - 1]!, [bz, by] = HARKANT[i]!;
  return y > ay + ((by - ay) * (z - az)) / (bz - az) + 15;
}

/** Halsen nedanför polokragens kant, som lutar framåt. */
const underPolon = (p: Vector3): boolean => p.y < 0.346 - 0.018 * Math.min(1, Math.max(-1, (p.z + 1.687) / 0.057));

const paHuvudet = (): Drag => [[BEN.huvud, 1]];
/** Bålens tyg följer bröstet, och ute på axeln följer det axeln. */
function paBalen(q: Vector3): [bal: number, brost: number, axel: number] {
  const uppe = mjukt(q.y, -0.16, 0.1), axel = 0.62 * mjukt(Math.abs(q.x), 0.085, 0.18) * mjukt(q.y, 0.2, 0.3);
  return [1 - uppe, uppe * (1 - axel), axel];
}
const balensDrag = (q: Vector3): Drag => {
  const [bal, brost, axel] = paBalen(q);
  return [[BEN.bal, bal], [BEN.brost, brost], [sidansStart(q.x > 0) + ARMBEN.axel, axel]];
};

/** Ögat: en bit av en kula som planar ut åt sidorna, så att den når in i ögonvrårna utan att tränga igenom locken. */
function ogonbur(): Bur {
  const bur = nyBur(3), [ox, oy, oz] = OGA.mitt, rader: number[][] = [];
  for (let y = -8; y <= 8; y += 4) {
    rader.push(Array.from({ length: 9 }, (_, k) => {
      const x = (k - 4) * 4.1, ut = Math.hypot(x, y), rund = Math.min(ut, 9);
      return punkt(bur, ox + x, oy + y, oz + Math.sqrt(OGA.radie ** 2 - rund ** 2) - (ut - rund) * 0.95 - 0.22 * Math.max(0, x - 6));
    }));
  }
  rutnat(bur, rader);
  return bur;
}

/** Från grov bur till rundad yta, med pauser. */
function* hugg(bur: Bur, ganger: number, varv = 2, kanaler?: number): Generator<void, Yta> {
  yield* hall(bur, varv, kanaler);
  const yta = runda(bur, ganger);
  yield;
  return yta;
}

/** Avståndet i millimeter till nagelns kant, mindre än noll på nageln. `p` är handens egna millimeter. */
const lokal = new Vector3();
function nagelkant(t: Float64Array, i: number): number {
  if (t[i + KANAL.nagel]! < 0.02) return 9;
  let narmast = 9;
  for (const { ben, mitt, langd, bredd } of NAGLAR) {
    const { lage, vridning } = HANDENS_BEN[ben]!;
    lokal.set(t[i]!, t[i + 1]!, t[i + 2]!).sub(lage).applyQuaternion(vridning.clone().invert());
    if (lokal.y < 0) continue;
    const rund = bredd * 0.62, x = Math.abs(lokal.x) - bredd + rund, z = Math.abs(lokal.z - mitt) - langd + rund;
    narmast = Math.min(narmast, Math.hypot(Math.max(x, 0), Math.max(z, 0)) + Math.min(Math.max(x, z), 0) - rund);
  }
  return narmast;
}

/** Bygger alla bitar, i vila och med fingrarna raka. Skelettet ska stå i bindningen, och `boj` ställer det i vila. */
export function* byggFigur(niva: Niva, skelett: Skeleton, boj: () => void): Generator<void, { bitar: Bit[]; vila: Badare[] }> {
  const fint = niva === 'full' ? 2 : 1;
  const bitar: Bit[] = [], start = sidansStart(true);
  const par = (bit: Bit, andra?: (spegelbild: Bit) => void): void => {
    const spegelbild = speglad(bit, andraSidan);
    andra?.(spegelbild);
    bitar.push(bit, spegelbild);
  };
  // Dealerns vänstra framkant ligger över den högra.
  const under = ({ lagen }: Bit): void => { for (let i = 0; i < lagen.length; i += 3) if (lagen[i + 2]! > AXELDJUP) lagen[i + 2]! -= omlott(lagen[i]!, lagen[i + 1]!); };

  const huvud = yield* hugg(huvudbur(), 2, 3);
  bitar.push(yield* nyBit(huvud, {
    slag: 'hud', skala: 0.001, plats: PA_HUVUDET,
    drag(_, t, i) {
      const lock = t[i + HUVUDKANAL.lock]!, ned = t[i + HUVUDKANAL.hals]!;
      const fast = mjukt(ned, 0.5, 1), med = (1 - mjukt(ned, 0.05, 0.65)) * (1 - lock);
      return [[BEN.lock, lock], [BEN.huvud, med], [BEN.brost, fast], [BEN.hals, Math.max(0, 1 - lock - med - fast)]];
    },
    linjer(_, t, i) {
      const [mm, styrka] = skarv(t[i + 1]!, t[i + 2]!);
      // Undersidan av käken och halsen ligger på samma höjd som skarven, men den ska bara gå längs käken.
      return [mm, styrka * (1 - mjukt(t[i + HUVUDKANAL.hals]!, 0.01, 0.045)), 99, 0];
    },
    ton: () => [0, HUVUDET],
    minst: 0.36,
    dold: (p) => underHaret((p.y - HUVUDMITT.y) * 1000, (p.z - HUVUDMITT.z) * 1000) || underPolon(p),
  }));
  yield;
  par(yield* nyBit(yield* hugg(orabur(), 1), { slag: 'hud', skala: 0.001, plats: PA_HUVUDET, drag: paHuvudet, ton: () => [0, ORAT], minst: 0.42, kantljus: 0.5 }));
  par(yield* nyBit(yield* hugg(ogonbur(), 1), { slag: 'oga', skala: 0.001, plats: PA_HUVUDET, drag: paHuvudet, minst: 0.35 }));
  yield;
  bitar.push(yield* nyBit(yield* hugg(harbur(huvud), fint), { slag: 'har', skala: 0.001, plats: PA_HUVUDET, drag: paHuvudet, ton: (_, t, i) => [0, mjukt(t[i + 3]!, 0, 16)] }));
  yield;

  const kavaj = yield* hugg(kavajbur(VILOARM), fint);
  const djup = brostdjup(kavaj), { bur: slag, kant: slagkant } = slagbur(djup);
  par(yield* nyBit(kavaj, {
    slag: 'tyg', skala: 1, halv: true,
    drag(p, t, i) {
      const s = Math.max(0, t[i + ARMKANAL.langs]!), [bal, brost, axel] = paBalen(p);
      if (s === 0) return [[BEN.bal, bal], [BEN.brost, brost], [start + ARMBEN.axel, axel]];
      // Ärmen släpper bålen strax nedanför sömmen, och går sedan från ben till ben.
      const fast = 1 - mjukt(s, 0, 0.3), mitt = mjukt(s, 0.74, 1), nedre = mjukt(s, 1, 1.26), vrid = 0.8 * mjukt(s, 1.3, 1.85), over = 1 - fast;
      return [
        [BEN.brost, fast * (bal + brost)], [start + ARMBEN.axel, fast * axel], [start + ARMBEN.over, over * (1 - mitt)],
        [start + ARMBEN.armbage, over * mitt * (1 - nedre)], [start + ARMBEN.under, nedre * (1 - vrid)], [start + ARMBEN.vrid, nedre * vrid],
      ];
    },
    // På bålen är den första linjen skuggan under slaget, och på ärmen är den var runt armen punkten sitter. Den andra är hur långt ned på
    // ärmen, och hur tydlig axelsömmen är. Se material.ts.
    linjer(p, t, i) {
      const s = t[i + ARMKANAL.langs]!;
      const langd = ARMSTART + Math.max(0, s) * ARMSKALA;
      // Under armen tonar sömmen ut, för där möts för många veck för att den ska se sydd ut.
      const syns = mjukt(p.y, 0.215, 0.262);
      return s > 0 ? [t[i + ARMKANAL.sin]!, 0, langd, syns] : [tillKanten(slagkant, p.x, p.y, p.z), -1, langd, syns];
    },
    ton: (_, t, i) => [0, t[i + ARMKANAL.langs]! > 0 ? t[i + ARMKANAL.cos]! - 2 : 1],
    // Skuggan i armvecket blir annars smutsig.
    minst: (t, i) => 0.34 * mjukt(t[i + ARMKANAL.langs]!, 0.2, 0.6),
    dold: (p) => p.x < 0.14 && p.z > AXELDJUP && tillKanten(slagkant, p.x, p.y, p.z) < -12,
  }), (bit) => {
    under(bit);
    // Nyckelljuset kommer från den högra sidan, så där faller nästan ingen skugga från slaget.
    for (let i = 1; i < bit.linjer.length; i += 4) bit.linjer[i]! *= 0.4;
  });
  par(yield* nyBit(yield* hugg(slag, fint), {
    slag: 'tyg', skala: 1, halv: true, drag: balensDrag, remsa: REMSA,
    // Kanten går ned i kavajen, och den del som inte syns skulle annars svärta den som syns.
    minst: (t, i) => 1 - 0.45 * mjukt(t[i + SLAGKANAL.kant]!, 0, 9),
    linjer: (_, t, i) => [t[i + SLAGKANAL.kant]!, 0, t[i + SLAGKANAL.som]!, 0.8],
  }), under);
  yield;
  bitar.push(yield* nyBit(yield* hugg(knappbur(djup), 1), { slag: 'har', skala: 1, drag: balensDrag }));
  bitar.push(yield* nyBit(yield* hugg(spegla(polobur()), fint), {
    slag: 'tyg', skala: 1, ton: () => [1, 0],
    drag(_, t, i) {
      const upp = 0.6 * (1 - mjukt(t[i + 3]!, 4, 34));
      return [[BEN.brost, 1 - upp], [BEN.hals, upp]];
    },
    linjer: (_, t, i) => [t[i + 3]! - 4, 1, 99, 0],
  }));
  yield;
  par(yield* nyBit(yield* hugg(manschettbur(VILOARM, VILOLAGE.vridning), 1), {
    slag: 'tyg', skala: 1, ton: () => [1, 0],
    drag: () => [[start + ARMBEN.vrid, 0.8], [start + ARMBEN.hand, 0.2]],
    linjer: (_, t, i) => [t[i + 3]! - 2.6, 1, 99, 0],
  }));
  yield;

  const handensUt = new Vector3(0, 0, 1).applyQuaternion(VILOLAGE.vridning);
  // Bara läget hålls. Vikterna och färgen ska vara så mjuka som möjligt.
  par(yield* nyBit(yield* hugg(handbur(), fint, 2, 3), {
    slag: 'hud', skala: 0.001, plats: new Matrix4().compose(VILOLAGE.handled, VILOLAGE.vridning, new Vector3(1, 1, 1)),
    drag(_, t, i) {
      const inne = mjukt(-t[i + 2]!, 0, 24) * 0.7, drag: [number, number][] = [[start + ARMBEN.vrid, inne]];
      for (let b = 0; b < HANDBEN; b++) if (t[i + KANAL.vikt + b]! > 0.004) drag.push([start + ARMBEN.hand + b, t[i + KANAL.vikt + b]! * (1 - inne)]);
      return drag;
    },
    ton: (_, t, i) => [mjukt(t[i + KANAL.ut]!, 0.02, 0.8), nagelkant(t, i)],
    minst: 0.25,
    // Handleden längst in syns aldrig i manschetten.
    dold: (p) => p.sub(VILOLAGE.handled).dot(handensUt) < -0.019,
  }));
  yield;

  // Ljuset räknas med händerna som de vilar, och fint runt huvudet och händerna där skuggorna är små.
  boj();
  const vila: Badare[] = [];
  for (const bit of bitar) {
    vila.push({ ...iLage(bit, skelett), ljus: bit.ljus });
    yield;
  }
  yield* bada(vila, 0.0105, true);
  const av = (val: (bit: Bit, i: number) => boolean): Badare[] => vila.filter((_, i) => val(bitar[i]!, i));
  yield* bada(av((bit) => bit.slag !== 'tyg' && bit.ben[0]! > 1 && bit.ben[0]! < 5), 0.0042, false);
  // Händerna ligger likadant, så den högra får samma skuggor som den vänstra.
  const [vanster, hoger] = bitar.slice(-2) as [Bit, Bit], fore = Float32Array.from(vanster.ljus);
  yield* bada([vila.at(-2)!], 0.0036, false);
  for (let i = 0; i < fore.length; i += 4) hoger.ljus[i]! *= fore[i]! > 0 ? vanster.ljus[i]! / fore[i]! : 1;
  for (const { ljus, minst, kantljus, slag } of bitar) {
    for (let i = 0; i < minst.length; i++) {
      const lagst = minst[i]!, fran = i * 4;
      ljus[fran] = lagst + (1 - lagst) * ljus[fran]!;
      if (slag === 'tyg') ljus[fran + 1] = lagst + (1 - lagst) * ljus[fran + 1]!;
      ljus[fran + 2]! *= kantljus;
      ljus[fran + 3]! *= kantljus;
    }
  }
  return { bitar, vila };
}
