// Övergången mellan två ställningar som inte möts. Den raka vägen går genom filten, så varje arm lyfts lite i axeln på vägen:
// inget i ändarna och mest i mitten. Lyftet räknas en gång, ur prov av hela vägen.
import type { Punkt } from '@scout/innehall-bord/format';
import type { Stallning } from '@scout/innehall-rigg/bakfil';
import { Quaternion, Vector3 } from 'three';
import type { Overgang } from './typer.ts';

/** En arm i en ställning. */
export type Arm = {
  /** Leden som armen lyfts i. */
  readonly led: string;
  /** Handens lägsta punkt över filten, i meter. `Infinity` när handen inte är över filten. */
  readonly hojd: number;
  /** Hur långt från axeln den punkten är, i sidled. */
  readonly sidled: number;
  /** Vågrät axel i måtten som leden vrids i. Ett positivt tal lyfter handen. */
  readonly axel: Punkt;
};

/** Så många steg prövas vägen i. */
const STEG = 24;
/** Mitt på vägen går handen minst så här mycket över den lägsta av ändarna, i meter. Då räcker det också mellan stegen. */
const MARGINAL = 0.001;
/** Ett lyft flyttar handen till en annan plats, där det kan behövas lite till. */
const FORSOK = 8;
/** Saknas mindre än så här räcker lyftet, i radianer. Det är en tiondels millimeter i handen, och marginalen är tio gånger större. */
const NOG = 2e-4;
/** Mer än så här lyfts en arm aldrig, i radianer. Handen är då inte under filten utan utanför bordet. */
const HOGST = 0.8;


const mjuk = (andel: number): number => andel * andel * (3 - 2 * andel);
const mellan = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((x, i) => x + (b[i]! - x) * t);
const vridningen = (q: readonly number[]): Quaternion => new Quaternion().fromArray(q).normalize();

/** Den raka vägen. Paren slås upp en gång, eftersom vägen räknas i många steg. Det som bara finns i den ena ställningen gäller hela vägen. */
function rakt(fran: Stallning, till: Stallning): (t: number) => Stallning {
  const par = Object.keys({ ...fran.leder, ...till.leder }).map((led) => {
    const a = fran.leder[led] ?? {};
    const { vridning, lage, skala } = { ...a, ...till.leder[led] };
    return {
      led,
      vridning: vridning && [vridningen(a.vridning ?? vridning), vridningen(vridning)] as const,
      lage: lage && [a.lage ?? lage, lage] as const,
      skala: skala && [a.skala ?? skala, skala] as const,
    };
  });
  const former = Object.keys({ ...fran.former, ...till.former }).map((form) => [form, fran.former[form] ?? 0, till.former[form] ?? 0] as const);
  const mitt = new Quaternion();
  return (t) => {
    const leder: Record<string, Stallning['leder'][string]> = {};
    for (const { led, vridning, lage, skala } of par) {
      const nu: Stallning['leder'][string] = {};
      if (vridning) nu.vridning = mitt.copy(vridning[0]).slerp(vridning[1], t).toArray();
      if (lage) nu.lage = mellan(...lage, t);
      if (skala) nu.skala = mellan(...skala, t);
      leder[led] = nu;
    }
    return { leder, kort: null, former: Object.fromEntries(former.map(([form, a, b]) => [form, a + (b - a) * t])) };
  };
}

/** Hur en arm lyfts på vägen: runt vilken axel, och hur långt i mitten, i radianer. */
export type Lyft = { readonly led: string; readonly axel: Punkt; readonly vinkel: number };

/** Andelen är tiden, 0 till 1. Farten är mjuk i ändarna, och ändarna är exakt de två ställningarna. På vägen syns inget kort. */
export function skapaOvergang(fran: Stallning, till: Stallning, lyften: readonly Lyft[], vagen = rakt(fran, till)): Overgang {
  return (andel) => {
    if (andel <= 0) return fran;
    if (andel >= 1) return till;
    const t = mjuk(andel);
    const stallning = vagen(t);
    for (const { led, axel, vinkel } of lyften) {
      const ledens = stallning.leder[led];
      if (!ledens?.vridning) continue;
      const lyft = new Quaternion().setFromAxisAngle(new Vector3(...axel), vinkel * Math.sin(Math.PI * t));
      ledens.vridning = lyft.multiply(new Quaternion().fromArray(ledens.vridning)).toArray();
    }
    return stallning;
  };
}

/** Så lite lyft som räcker för att ingen hand ska gå lägre än i den lägsta av ändarna. `armarna` ställer dockan och mäter. */
export function raknaLyft(armarna: (stallning: Stallning) => readonly Arm[], fran: Stallning, till: Stallning): readonly Lyft[] {
  const [forst, sist] = [armarna(fran), armarna(till)];
  const golv = forst.map(({ hojd }, i) => {
    const lagst = Math.min(hojd, sist[i]!.hojd);
    return Number.isFinite(lagst) ? lagst : 0;
  });
  const vagen = rakt(fran, till);
  let lyften = armarna(vagen(0.5)).map(({ led, axel }): Lyft => ({ led, axel, vinkel: 0 }));
  for (let forsok = 0; forsok < FORSOK; forsok++) {
    const overgang = skapaOvergang(fran, till, lyften, vagen);
    const mer = lyften.map(() => 0);
    for (let steg = 1; steg < STEG; steg++) {
      const del = Math.sin(Math.PI * mjuk(steg / STEG));
      armarna(overgang(steg / STEG)).forEach(({ hojd, sidled }, i) => {
        mer[i] = Math.max(mer[i]!, (golv[i]! + MARGINAL * del - hojd) / (sidled * del));
      });
    }
    if (mer.every((x) => x < NOG)) break;
    lyften = lyften.map((lyft, i) => ({ ...lyft, vinkel: Math.min(HOGST, lyft.vinkel + mer[i]!) }));
  }
  return lyften;
}
