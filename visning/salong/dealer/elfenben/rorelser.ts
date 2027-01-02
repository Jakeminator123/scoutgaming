// Dealerns rörelser: händerna som förs till ett mål, blicken, gesterna och andningen. Skriver en hållning som skelettet ställs i.
import { Euler, Quaternion, Vector3, type Object3D } from 'three';
import { skapaRorelser } from '../../rum/rorelse.ts';
import { folj, klamp } from '../../rum/tal.ts';
import type { Gest, Grepp, Handmal, Punkt, Sida } from '../../typer.ts';
import { GREPP, type Greppform } from './grepp.ts';
import { kulle, steg } from './rakning.ts';
import { platta, speglad, type Hallning, type Handlage } from './rigg.ts';
import { AXEL, NACKLED } from './stomme.ts';

const GRAD = Math.PI / 180;
const MM = 0.001;
/** Där fingertopparna ligger i vila, för vänster hand. */
const VILOPUNKT: Punkt = [0.2, 0.007, -1.41];

type Hand = Handlage & { kortmitt: Vector3; kortvridning: Quaternion; grepp: Grepp };

const nyHand = (): Hand => ({ lage: new Vector3(), vridning: new Quaternion(), fingrar: new Float32Array(20), kortmitt: new Vector3(), kortvridning: new Quaternion(), grepp: 'vila' });

const euler = new Euler();
const v = new Vector3();

/** Räknar ut handledens läge och vridning så att greppets spets hamnar på målet. */
function tillHand(sida: Sida, mal: Handmal, ut: Hand): Hand {
  const tecken = sida === 'vanster' ? 1 : -1;
  const grepp = mal.grepp ?? 'vila';
  const form: Greppform = GREPP[grepp];
  const [x, y, z] = mal.punkt;
  // Utan önskad riktning pekar fingrarna ungefär dit underarmen kommer ifrån.
  const egen = Math.atan2(x * tecken - 0.25, z - AXEL.z) * 0.55;
  const riktning = mal.riktning === undefined ? egen : mal.riktning * GRAD * tecken;
  ut.vridning.setFromEuler(euler.set(-form.lyft * GRAD, riktning, -form.roll * GRAD, 'YXZ'));
  v.copy(form.spets).applyQuaternion(ut.vridning).multiplyScalar(MM);
  // Ingen finger går genom filten, hur lågt målet än ligger.
  ut.lage.set((x * tecken - v.x) * tecken, Math.max(y, form.under * MM) - v.y, z - v.z);
  speglad(ut.vridning, tecken);
  platta(form.fingrar, ut.fingrar);
  ut.kortmitt.copy(form.kortmitt).multiplyScalar(MM);
  ut.kortmitt.x *= tecken;
  speglad(ut.kortvridning.copy(form.kortvridning), tecken);
  ut.grepp = grepp;
  return ut;
}

export function viloHallning(): Hallning & { hander: Record<Sida, Hand> } {
  const [x, y, z] = VILOPUNKT;
  return {
    fram: 0, vrid: 0, sned: 0, andning: 0, nick: 0, blick: 0, lut: 0,
    hander: { vanster: tillHand('vanster', { punkt: [x, y, z] }, nyHand()), hoger: tillHand('hoger', { punkt: [-x, y, z] }, nyHand()) },
  };
}

/** Snabb men mjuk start, och ett långt lugnt slut. */
const bana = (t: number): number => 1 - Math.pow(1 - Math.pow(t, 1.35), 3.1);

export function skapaDealerrorelser(nu: ReturnType<typeof viloHallning>) {
  const rorelser = skapaRorelser();
  const vila = viloHallning();
  const start = { vanster: nyHand(), hoger: nyHand() };
  const mal = { vanster: nyHand(), hoger: nyHand() };
  const gest = { nick: 0, blick: 0, fram: 0, lut: 0 };
  const rest = { nick: 0, blick: 0, fram: 0, lut: 0 };
  const blick = { mal: null as Vector3 | null, punkt: new Vector3(), nick: 0, vrid: 0, nickmal: 0, vridmal: 0 };
  let tid = 0;

  const kopiera = (fran: Hand, till: Hand): void => {
    till.lage.copy(fran.lage);
    till.vridning.copy(fran.vridning);
    till.fingrar.set(fran.fingrar);
    till.kortmitt.copy(fran.kortmitt);
    till.kortvridning.copy(fran.kortvridning);
    till.grepp = fran.grepp;
  };

  const hand = (sida: Sida, hit: Handmal, sekunder: number): Promise<void> => {
    const a = start[sida], b = mal[sida], h = nu.hander[sida];
    kopiera(h, a);
    tillHand(sida, hit, b);
    const avstand = a.lage.distanceTo(b.lage);
    // En hand som för ett kort över filten går lågt. Annars lyfter den, och mer ju längre den ska.
    const langs = a.grepp === 'platt' && b.grepp === 'platt';
    const lyft = langs ? 0.004 : Math.min(0.062, avstand * 0.24 + (a.grepp === b.grepp ? 0 : 0.008));
    return rorelser.kor(sida, sekunder, (t) => {
      const e = bana(t);
      h.lage.lerpVectors(a.lage, b.lage, e);
      h.lage.y += lyft * Math.sin(Math.PI * Math.min(1, e * 1.02)) ** 1.2;
      h.vridning.slerpQuaternions(a.vridning, b.vridning, steg(0, 1, e));
      const f = steg(0.1, 0.92, e);
      for (let i = 0; i < 20; i++) h.fingrar[i] = a.fingrar[i]! + (b.fingrar[i]! - a.fingrar[i]!) * f;
      h.kortmitt.lerpVectors(a.kortmitt, b.kortmitt, f);
      h.kortvridning.slerpQuaternions(a.kortvridning, b.kortvridning, f);
      h.grepp = b.grepp;
    });
  };

  const GESTER: Record<Gest, readonly [sekunder: number, steg: (t: number) => void]> = {
    nicka: [0.95, (t) => { gest.nick = 0.2 * kulle(t - 0.3, 0.17) + 0.07 * kulle(t - 0.68, 0.14); gest.fram = 0.012 * kulle(t - 0.34, 0.2); }],
    skaka: [1.3, (t) => { gest.blick = 0.2 * Math.sin(t * Math.PI * 4) * steg(0, 0.16, t) * steg(1, 0.45, t); gest.nick = 0.03 * Math.sin(Math.PI * t); }],
    bocka: [1.9, (t) => { const b = steg(0, 0.38, t) * steg(1, 0.5, t); gest.fram = 0.17 * b; gest.nick = 0.26 * steg(0.04, 0.42, t) * steg(1, 0.56, t); }],
    vakna: [2.2, (t) => { const b = steg(0.92, 0.12, t); gest.nick = 0.6 * b - 0.035 * kulle(t - 0.84, 0.1); gest.fram = 0.07 * steg(0.8, 0.05, t); gest.lut = 0.05 * b; }],
  };

  return {
    hand,
    vila: (sekunder: number): Promise<void> =>
      Promise.all([hand('vanster', { punkt: VILOPUNKT }, sekunder), hand('hoger', { punkt: [-VILOPUNKT[0], VILOPUNKT[1], VILOPUNKT[2]] }, sekunder)]).then(() => undefined),
    se(mot: Punkt | Vector3 | null): void {
      if (mot === null) blick.mal = null;
      else blick.mal = 'isVector3' in mot ? blick.punkt.copy(mot) : blick.punkt.set(mot[0], mot[1], mot[2]);
    },
    gest(slag: Gest): Promise<void> {
      const [sekunder, rita] = GESTER[slag];
      // En ny gest tar över mjukt: resten av den förra tonas ut i början.
      Object.assign(rest, gest);
      return rorelser.kor('gest', sekunder, (t) => {
        gest.nick = gest.blick = gest.fram = gest.lut = 0;
        rita(t);
        const kvar = slag === 'vakna' ? 0 : steg(0.3, 0, t);
        gest.nick += rest.nick * kvar; gest.blick += rest.blick * kvar; gest.fram += rest.fram * kvar; gest.lut += rest.lut * kvar;
      });
    },
    tick(dt: number): void {
      tid += dt;
      rorelser.tick(dt);
      const { vanster, hoger } = nu.hander;
      // Bålen följer händerna: framåt när de sträcker sig, och åt sidan som handen går.
      const framat = Math.max(0, vanster.lage.z - vila.hander.vanster.lage.z) + Math.max(0, hoger.lage.z - vila.hander.hoger.lage.z);
      const sida = vanster.lage.x - vila.hander.vanster.lage.x + (hoger.lage.x - vila.hander.hoger.lage.x);
      const framvrid = vanster.lage.z - vila.hander.vanster.lage.z - (hoger.lage.z - vila.hander.hoger.lage.z);
      nu.fram = framat * 0.42 + gest.fram + 0.004 * Math.sin(tid * 0.43);
      nu.vrid = klamp(sida * 0.28 - framvrid * 0.3, -0.35, 0.35) + 0.006 * Math.sin(tid * 0.31 + 1);
      nu.sned = klamp(-sida * 0.1, -0.1, 0.1) + 0.004 * Math.sin(tid * 0.27 + 2);
      nu.andning = 0.0011 * (1 + Math.sin(tid * 1.5));
      // Blicken: från huvudets led till punkten, sedd från bröstet.
      let vrid = 0, nick = 0.01;
      if (blick.mal) {
        v.subVectors(blick.mal, NACKLED);
        vrid = klamp(Math.atan2(v.x, v.z) - nu.vrid, -0.85, 0.85);
        nick = klamp(Math.atan2(-(v.y - 0.06), Math.sqrt(v.x * v.x + v.z * v.z)), -0.35, 0.5);
      }
      // Två led efter varandra ger en mjuk början också.
      blick.vridmal = folj(blick.vridmal, vrid, 9, dt); blick.nickmal = folj(blick.nickmal, nick, 9, dt);
      blick.vrid = folj(blick.vrid, blick.vridmal, 7, dt); blick.nick = folj(blick.nick, blick.nickmal, 7, dt);
      nu.blick = blick.vrid + gest.blick + 0.012 * Math.sin(tid * 0.37) + 0.006 * Math.sin(tid * 0.91 + 1.3);
      nu.nick = blick.nick + gest.nick + 0.008 * Math.sin(tid * 0.53 + 0.4);
      nu.lut = -blick.vrid * 0.1 + gest.lut + 0.008 * Math.sin(tid * 0.29 + 2.1);
    },
  };
}

/** Skriver kortets läge: i handens mått, flyttat till handens plats på bordet. */
export function kortIHand(hand: Hand, ben: Object3D, ut: Object3D): void {
  ut.position.copy(hand.kortmitt).applyQuaternion(ben.quaternion).add(ben.position);
  ut.quaternion.copy(ben.quaternion).multiply(hand.kortvridning);
}
