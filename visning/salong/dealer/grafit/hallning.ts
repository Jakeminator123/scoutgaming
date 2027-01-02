// Ställer benen: bålen lutar, huvudet vänds, och varje arm räknas baklänges från fingertopparna. Inget skapas här medan figuren rör sig.
import { Euler, Quaternion, Vector3, type Bone } from 'three';
import { VILOARM, VRIDPLATS, speglaVridning } from './benen.ts';
import { GREPPEN, VILA, VILOLAGE, handens, nyaVridningar, topparna } from './grepp.ts';
import { HANDBEN, lagsta } from './hand.ts';
import { ARMBEN, BEN, LEDER, OVERARM, UNDERARM, langsVridning, losArm, nyttArmlage, sidansStart } from './skelett.ts';

/** Kroppens läge. Vinklarna är radianer: framåt, åt sidan och runt den egna axeln. `lock` är hur stängda ögonen är, 0 till 1. */
export type Kropp = {
  framat: number; vrid: number; sidled: number;
  huvudUpp: number; huvudVrid: number; huvudSned: number;
  lock: number; andas: number;
};
export const nyKropp = (): Kropp => ({ framat: 0, vrid: 0, sidled: 0, huvudUpp: 0, huvudVrid: 0, huvudSned: 0, lock: 0, andas: 0 });

/** En hand, som om den satt på vänster sida: toppen som ska till målet, vinklarna i grader och fingrarnas vridningar. */
export type Handlage = {
  readonly topp: Vector3; riktning: number; lut: number; roll: number;
  /** Hur mycket armvecket öppnar sig: 0 som i vila och 1 när armen är så rak att ärmen blir slät. */
  rak: number;
  readonly fingrar: readonly Quaternion[];
  /** Det som räknades ut senast: handleden och handens vridning. Fortfarande som på vänster sida. */
  readonly handled: Vector3; readonly vridning: Quaternion;
};
export function nyttHandlage(): Handlage {
  const fingrar = nyaVridningar();
  for (const [i, q] of VILOLAGE.vridningar.entries()) fingrar[i]!.copy(q);
  return { topp: VILA.punkt.clone(), riktning: VILA.riktning, lut: GREPPEN.vila.lut, roll: GREPPEN.vila.roll, rak: 0, fingrar, handled: VILOLAGE.handled.clone(), vridning: VILOLAGE.vridning.clone() };
}

const vinklar = new Euler(0, 0, 0, 'YXZ');
const vridning = (q: Quaternion, x: number, y: number, z: number): Quaternion => q.setFromEuler(vinklar.set(x, y, z, 'YXZ'));
const halvvags = (x: number, a: number, b: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Lederna i vila, mätta från leden innan. */
const STEG = {
  brost: LEDER.brost.clone().sub(LEDER.bal), axel: LEDER.axel.clone().sub(LEDER.brost), arm: LEDER.arm.clone().sub(LEDER.axel), hals: LEDER.hals.clone().sub(LEDER.brost),
} as const;
const VILOVRIDNING = {
  over: langsVridning(VILOARM.armbage.clone().sub(VILOARM.skuldra), VILOARM.normal, new Quaternion()).invert(),
  under: langsVridning(VILOARM.handled.clone().sub(VILOARM.armbage), VILOARM.normal, new Quaternion()).invert(),
  hand: VILOLAGE.vridning.clone().invert(),
  underaxel: VILOARM.handled.clone().sub(VILOARM.armbage).normalize(),
} as const;
/** Cosinus för vinkeln i armbågen när armen är så här lång från skuldran till handleden. */
const bojning = (langd: number): number => (OVERARM ** 2 + UNDERARM ** 2 - langd ** 2) / (2 * OVERARM * UNDERARM);
/** Vinkeln i vila, och 45 grader till. */
const BOJD = Math.acos(bojning(VILOARM.handled.distanceTo(VILOARM.skuldra))), SLAT = BOJD + Math.PI / 4;
const RAKT = new Quaternion();

const qBal = new Quaternion(), qBrost = new Quaternion(), qHuvud = new Quaternion(), qHals = new Quaternion(), qAxel = new Quaternion(), qOver = new Quaternion(), qUnder = new Quaternion(), qVrid = new Quaternion(), q = new Quaternion();
const pBrost = new Vector3(), pAxel = new Vector3(), pArm = new Vector3(), mal = new Vector3(), v = new Vector3();
const arm = nyttArmlage();

/** Hur långt fram bålen behöver luta för att handen ska nå, i radianer. */
export function lutningFor(lage: Handlage): number {
  const langt = Math.hypot(lage.topp.x - 0.2, lage.topp.z - LEDER.arm.z);
  return 0.24 * halvvags(langt, 0.34, 0.92);
}

/** Ställer ett av armens ben. Läget och vridningen gäller vänster sida, och på den högra speglas de. */
function stallArmben(b: Bone, plats: Vector3, vrid: Quaternion, vanster: boolean): void {
  b.position.copy(plats);
  b.quaternion.copy(vrid);
  if (vanster) return;
  b.position.x *= -1;
  speglaVridning(b.quaternion);
}

export function stallBenen(ben: readonly Bone[], kropp: Kropp, sidor: readonly [vanster: Handlage, hoger: Handlage]): void {
  vridning(qBal, kropp.framat, kropp.vrid * 0.5, kropp.sidled);
  ben[BEN.bal]!.quaternion.copy(qBal);
  vridning(q, kropp.framat * 0.3 + kropp.andas * 0.006, kropp.vrid * 0.5, kropp.sidled * 0.4);
  ben[BEN.brost]!.quaternion.copy(q);
  ben[BEN.brost]!.position.copy(STEG.brost).y += kropp.andas * 0.0016;
  qBrost.copy(qBal).multiply(q);
  pBrost.copy(ben[BEN.brost]!.position).applyQuaternion(qBal).add(LEDER.bal);

  // Huvudet håller sin egen riktning när bålen lutar, och halsen ligger mellan dem.
  vridning(qHuvud, kropp.huvudUpp, kropp.huvudVrid, kropp.huvudSned);
  qHals.copy(qBrost).slerp(qHuvud, 0.45);
  ben[BEN.hals]!.quaternion.copy(q.copy(qBrost).invert().multiply(qHals));
  ben[BEN.huvud]!.quaternion.copy(q.copy(qHals).invert().multiply(qHuvud));
  ben[BEN.lock]!.quaternion.copy(vridning(q, kropp.lock * 0.5, 0, 0));

  for (let nr = 0; nr < 2; nr++) {
    const lage = sidor[nr]!, vanster = nr === 0, tecken = vanster ? 1 : -1, start = sidansStart(vanster);
    handens(lage.riktning, lage.lut, lage.roll, lage.vridning);
    mal.copy(topparna(lage.fingrar, v).applyQuaternion(lage.vridning)).negate().add(lage.topp);
    // Inget finger går någonsin ned i filten. Hellre lyfts hela handen.
    mal.y = Math.max(mal.y, 0.0004 - lagsta(lage.fingrar, lage.vridning) / 1000);

    // Axeln följer med handen: framåt när den sträcks och uppåt när den lyfts.
    const langt = halvvags(Math.hypot(mal.x - LEDER.arm.x, mal.y - LEDER.arm.y, mal.z - LEDER.arm.z), 0.3, 0.56);
    vridning(q, 0, -0.3 * langt * tecken, tecken * (0.02 * kropp.andas * 0.5 + 0.1 * halvvags(mal.y, 0.12, 0.4) - 0.03 * langt));
    qAxel.copy(qBrost).multiply(q);
    pAxel.copy(STEG.axel).setX(STEG.axel.x * tecken).applyQuaternion(qBrost).add(pBrost);
    pArm.copy(STEG.arm).setX(STEG.arm.x * tecken).applyQuaternion(qAxel).add(pAxel);
    ben[start + ARMBEN.axel]!.position.copy(pAxel);
    ben[start + ARMBEN.axel]!.quaternion.copy(qAxel);

    // Härifrån räknas båda sidorna som vänster, och den högra speglas tillbaka när benen ställs.
    pArm.x *= tecken;
    losArm(pArm, mal, arm);
    lage.handled.copy(arm.handled);
    lage.rak = halvvags(Math.acos(bojning(arm.handled.distanceTo(arm.skuldra))), BOJD, SLAT);
    langsVridning(v.copy(arm.armbage).sub(arm.skuldra), arm.normal, qOver).multiply(VILOVRIDNING.over);
    langsVridning(v.copy(arm.handled).sub(arm.armbage), arm.normal, qUnder).multiply(VILOVRIDNING.under);
    // Handens vridning runt underarmen delas med ärmen, så att den snor sig mjukt.
    qVrid.copy(qUnder).invert().multiply(q.copy(lage.vridning).multiply(VILOVRIDNING.hand));
    const runt = VILOVRIDNING.underaxel, langs = qVrid.x * runt.x + qVrid.y * runt.y + qVrid.z * runt.z;
    qVrid.set(runt.x * langs, runt.y * langs, runt.z * langs, qVrid.w).normalize();
    q.copy(RAKT).slerp(qVrid, 0.6);
    qVrid.copy(qUnder).multiply(q);

    stallArmben(ben[start + ARMBEN.over]!, arm.skuldra, qOver, vanster);
    stallArmben(ben[start + ARMBEN.armbage]!, arm.armbage, q.copy(qOver).slerp(qUnder, 0.5), vanster);
    stallArmben(ben[start + ARMBEN.under]!, arm.armbage, qUnder, vanster);
    stallArmben(ben[start + ARMBEN.vrid]!, v.copy(arm.armbage).lerp(arm.handled, VRIDPLATS), qVrid, vanster);
    stallArmben(ben[start + ARMBEN.hand]!, arm.handled, lage.vridning, vanster);
    for (let b = 1; b < HANDBEN; b++) {
      const led = ben[start + ARMBEN.hand + b]!.quaternion.copy(lage.fingrar[b]!);
      if (!vanster) speglaVridning(led);
    }
  }
}
