// En bit av figuren: trianglarna med benen de hänger på, linjerna som ritas på dem och ljuset som badas in. Bitar av samma slag blir ett
// enda nät, så att hela dealern ritas med några få anrop.
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';
import type { Yta } from './bur.ts';

/** Vilket material biten har. */
export type Slag = 'hud' | 'tyg' | 'har' | 'oga';

export type Bit = {
  readonly slag: Slag;
  readonly antal: number;
  /** Läget i bindningen: armarna i vila och fingrarna raka. Meter. */
  readonly lagen: Float32Array;
  readonly normaler: Float32Array;
  readonly index: Uint32Array;
  /** Fyra ben per punkt, och hur mycket var och en drar. */
  readonly ben: Uint16Array;
  readonly vikter: Float32Array;
  /** Avståndet i millimeter till en linje som lyser och till en söm, och hur tydliga de är där. */
  readonly linjer: Float32Array;
  /** Två tal per punkt: 0 är materialets första färg och 1 dess andra, och ett tal som varje material använder på sitt eget sätt. */
  readonly ton: Float32Array;
  /** Hur mycket punkten ser av himlen, nyckeln, kanten till höger och kanten till vänster. */
  readonly ljus: Float32Array;
  /** Så mörk blir punkten som mest i ljusbadet, och hur mycket av lamporna bakom den får ta. Små delar som sitter trångt blir annars svarta. */
  readonly minst: Float32Array;
  readonly kantljus: number;
};

export type Drag = readonly (readonly [ben: number, vikt: number])[];

/** Hur en punkt på biten hänger och ser ut. `tal` är burens egna kanaler för punkten, från plats `i` i `punkter`. */
export type Beskrivning = {
  readonly slag: Slag;
  /** Meter per mått i buren. */
  readonly skala: number;
  /** Var buren står i figuren. Utan värde står den redan rätt. */
  readonly plats?: Matrix4;
  /** Skjuter ut punkter längs normalen, i meter: veck och sömmar. */
  readonly relief?: (p: Vector3, punkter: Float64Array, i: number) => number;
  readonly drag: (p: Vector3, punkter: Float64Array, i: number) => Drag;
  /** [avstånd till lyslinjen, dess styrka, avstånd till sömmen, dess styrka] */
  readonly linjer?: (p: Vector3, punkter: Float64Array, i: number) => readonly [number, number, number, number];
  readonly ton?: (p: Vector3, punkter: Float64Array, i: number) => readonly [ton: number, eget: number];
  /** Halvan slutar i x = 0 och möter sin spegelbild där. */
  readonly halv?: boolean;
  /** Numret på ytorna i en remsa som är smalare än en bildpunkt på håll. De får normalen från kanten de hänger i, annars blir de till prickar. */
  readonly remsa?: number;
  readonly minst?: number | ((punkter: Float64Array, i: number) => number);
  readonly kantljus?: number;
  /** Ytor som aldrig syns, till exempel under håret. De ritas inte, men formen räknas med dem. */
  readonly dold?: (mitt: Vector3, del: number) => boolean;
};

const p = new Vector3(), a = new Vector3(), b = new Vector3();

/** Normalerna räknas ur ytorna, tyngre ju större ytan är. I en halva har mittlinjen samma normal på båda sidor. */
function raknaNormaler(lagen: Float32Array, fyror: Int32Array, ut: Float32Array, halv: boolean): void {
  ut.fill(0);
  for (let f = 0; f < fyror.length; f += 4) {
    const [i, j, k, l] = [fyror[f]! * 3, fyror[f + 1]! * 3, fyror[f + 2]! * 3, fyror[f + 3]! * 3];
    // Diagonalernas kryss räcker för en fyrhörning.
    const ax = lagen[k]! - lagen[i]!, ay = lagen[k + 1]! - lagen[i + 1]!, az = lagen[k + 2]! - lagen[i + 2]!;
    const bx = lagen[l]! - lagen[j]!, by = lagen[l + 1]! - lagen[j + 1]!, bz = lagen[l + 2]! - lagen[j + 2]!;
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    for (const h of [i, j, k, l]) {
      ut[h]! += nx;
      ut[h + 1]! += ny;
      ut[h + 2]! += nz;
    }
  }
  for (let i = 0; i < ut.length; i += 3) {
    if (halv && Math.abs(lagen[i]!) < 1e-6) ut[i] = 0;
    const langd = Math.hypot(ut[i]!, ut[i + 1]!, ut[i + 2]!) || 1;
    ut[i]! /= langd;
    ut[i + 1]! /= langd;
    ut[i + 2]! /= langd;
  }
}

/** Punkter som bara remsan använder ärver normalen från grannen närmast kanten. */
function arvNormaler({ fyror, delar }: Yta, remsa: number, normaler: Float32Array): void {
  const klar = new Uint8Array(normaler.length / 3), remsans: number[] = [];
  for (const [f, del] of delar.entries()) {
    if (del === remsa) remsans.push(f * 4);
    else for (let h = 0; h < 4; h++) klar[fyror[f * 4 + h]!] = 1;
  }
  for (let nya = true; nya;) {
    nya = false;
    const fore = klar.slice();
    for (const f of remsans) {
      for (let h = 0; h < 4; h++) {
        const fran = fyror[f + h]!;
        for (const till of [fyror[f + ((h + 1) % 4)]!, fyror[f + ((h + 3) % 4)]!]) {
          if (!fore[fran] || klar[till]) continue;
          normaler.copyWithin(till * 3, fran * 3, fran * 3 + 3);
          klar[till] = 1;
          nya = true;
        }
      }
    }
  }
}

const INGEN_LINJE = [99, 0, 99, 0] as const, INGEN_TON = [0, 0] as const;

/** De fyra ben som drar mest i en punkt får dela på vikten. */
function fyraStarkast(drag: Drag, ben: Uint16Array, vikter: Float32Array, plats: number): void {
  let summa = 0;
  for (const [vilket, vikt] of drag) {
    if (vikt <= 0.004 || vikt <= vikter[plats + 3]!) continue;
    let k = 3;
    for (; k > 0 && vikter[plats + k - 1]! < vikt; k--) {
      vikter[plats + k] = vikter[plats + k - 1]!;
      ben[plats + k] = ben[plats + k - 1]!;
    }
    vikter[plats + k] = vikt;
    ben[plats + k] = vilket;
  }
  for (let k = 0; k < 4; k++) summa += vikter[plats + k]!;
  for (let k = 0; k < 4; k++) vikter[plats + k]! /= summa;
}

/** Gör en rundad yta till en bit. Pausar mellan stegen. */
export function* nyBit(yta: Yta, hur: Beskrivning): Generator<void, Bit> {
  const { antal, punkter, bredd, fyror } = yta;
  const lagen = new Float32Array(antal * 3), normaler = new Float32Array(antal * 3);
  for (let i = 0; i < antal; i++) {
    p.set(punkter[i * bredd]!, punkter[i * bredd + 1]!, punkter[i * bredd + 2]!).multiplyScalar(hur.skala);
    if (hur.plats) p.applyMatrix4(hur.plats);
    p.toArray(lagen, i * 3);
  }
  raknaNormaler(lagen, fyror, normaler, hur.halv ?? false);
  if (hur.remsa !== undefined) arvNormaler(yta, hur.remsa, normaler);
  yield;
  if (hur.relief) {
    for (let i = 0; i < antal; i++) {
      const ut = hur.relief(p.fromArray(lagen, i * 3), punkter, i * bredd);
      if (ut !== 0) for (let k = 0; k < 3; k++) lagen[i * 3 + k]! += normaler[i * 3 + k]! * ut;
    }
    raknaNormaler(lagen, fyror, normaler, hur.halv ?? false);
    yield;
  }

  const ben = new Uint16Array(antal * 4), vikter = new Float32Array(antal * 4), linjer = new Float32Array(antal * 4), ton = new Float32Array(antal * 2);
  const minst = new Float32Array(antal).fill(typeof hur.minst === 'number' ? hur.minst : 0);
  for (let i = 0; i < antal; i++) {
    if (typeof hur.minst === 'function') minst[i] = hur.minst(punkter, i * bredd);
    p.fromArray(lagen, i * 3);
    fyraStarkast(hur.drag(p, punkter, i * bredd), ben, vikter, i * 4);
    linjer.set(hur.linjer?.(p, punkter, i * bredd) ?? INGEN_LINJE, i * 4);
    ton.set(hur.ton?.(p, punkter, i * bredd) ?? INGEN_TON, i * 2);
    if (i % 600 === 599) yield;
  }
  yield;

  const index: number[] = [];
  for (let f = 0; f < fyror.length; f += 4) {
    const [i, j, k, l] = [fyror[f]!, fyror[f + 1]!, fyror[f + 2]!, fyror[f + 3]!];
    if (hur.dold) {
      a.fromArray(lagen, i * 3).add(b.fromArray(lagen, k * 3)).multiplyScalar(0.5);
      if (hur.dold(a, yta.delar[f / 4]!)) continue;
    }
    index.push(i, j, k, i, k, l);
  }
  return { slag: hur.slag, antal, lagen, normaler, index: Uint32Array.from(index), ben, vikter, linjer, ton, ljus: new Float32Array(antal * 4).fill(1), minst, kantljus: hur.kantljus ?? 1 };
}

/** Samma bit för den andra sidan. `andra` säger vilket ben som svarar mot ett ben. */
export function speglad(bit: Bit, andra: (ben: number) => number): Bit {
  const lagen = Float32Array.from(bit.lagen), normaler = Float32Array.from(bit.normaler);
  for (let i = 0; i < lagen.length; i += 3) {
    lagen[i] = -lagen[i]!;
    normaler[i] = -normaler[i]!;
  }
  const index = Uint32Array.from(bit.index);
  for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
  return { ...bit, lagen, normaler, index, ben: bit.ben.map(andra), ljus: Float32Array.from(bit.ljus) };
}

/** Alla bitar av ett slag som ett enda nät. Punkter som ingen yta använder följer inte med. */
export function* slaIhop(bitar: readonly Bit[]): Generator<void, BufferGeometry> {
  const nya = bitar.map((bit) => {
    const plats = new Int32Array(bit.antal).fill(-1);
    let n = 0;
    for (const i of bit.index) if (plats[i] === -1) plats[i] = n++;
    return { plats, n };
  });
  const antal = nya.reduce((s, { n }) => s + n, 0), horn = bitar.reduce((s, bit) => s + bit.index.length, 0);
  const lagen = new Float32Array(antal * 3), normaler = new Float32Array(antal * 3), ben = new Uint16Array(antal * 4), vikter = new Float32Array(antal * 4);
  const linjer = new Float32Array(antal * 4), ton = new Float32Array(antal * 2), ljus = new Uint8Array(antal * 4), index = new Uint32Array(horn);
  let forsta = 0, skrivet = 0;
  for (const [nr, bit] of bitar.entries()) {
    const { plats, n } = nya[nr]!;
    for (let i = 0; i < bit.antal; i++) {
      if (plats[i] === -1) continue;
      const till = forsta + plats[i]!;
      for (let k = 0; k < 3; k++) {
        lagen[till * 3 + k] = bit.lagen[i * 3 + k]!;
        normaler[till * 3 + k] = bit.normaler[i * 3 + k]!;
      }
      for (let k = 0; k < 4; k++) {
        ben[till * 4 + k] = bit.ben[i * 4 + k]!;
        vikter[till * 4 + k] = bit.vikter[i * 4 + k]!;
        linjer[till * 4 + k] = bit.linjer[i * 4 + k]!;
        ljus[till * 4 + k] = Math.round(Math.min(1, Math.max(0, bit.ljus[i * 4 + k]!)) * 255);
      }
      ton[till * 2] = bit.ton[i * 2]!;
      ton[till * 2 + 1] = bit.ton[i * 2 + 1]!;
    }
    for (const i of bit.index) index[skrivet++] = forsta + plats[i]!;
    forsta += n;
    yield;
  }
  const geometri = new BufferGeometry();
  geometri.setAttribute('position', new BufferAttribute(lagen, 3));
  geometri.setAttribute('normal', new BufferAttribute(normaler, 3));
  geometri.setAttribute('skinIndex', new BufferAttribute(ben, 4));
  geometri.setAttribute('skinWeight', new BufferAttribute(vikter, 4));
  geometri.setAttribute('linjer', new BufferAttribute(linjer, 4));
  geometri.setAttribute('ton', new BufferAttribute(ton, 2));
  geometri.setAttribute('ljus', new BufferAttribute(ljus, 4, true));
  geometri.setIndex(new BufferAttribute(index, 1));
  return geometri;
}
