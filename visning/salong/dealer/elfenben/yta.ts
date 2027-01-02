// Ytor: läge, normal, färg och ben för varje punkt, och trianglarna mellan dem. De flesta är rutnät med rader och kolumner.
import { BufferAttribute, BufferGeometry } from 'three';

export type Yta = {
  readonly antal: number;
  readonly lagen: Float32Array;
  readonly normaler: Float32Array;
  /** Ljus och skugga som är inbakade i ytan, och som materialets färg gångras med. */
  readonly farger: Float32Array;
  readonly trianglar: Uint32Array;
  /** Fyra ben per punkt, och hur mycket var och ett drar. */
  readonly ben: Uint8Array;
  readonly vikter: Float32Array;
};

export function nyYta(antal: number, trianglar: Uint32Array): Yta {
  return {
    antal, trianglar,
    lagen: new Float32Array(antal * 3),
    normaler: new Float32Array(antal * 3),
    farger: new Float32Array(antal * 3).fill(1),
    ben: new Uint8Array(antal * 4),
    vikter: new Float32Array(antal * 4),
  };
}

export type Rutnat = Yta & { readonly rader: number; readonly kolumner: number; readonly sluten: boolean; readonly vand: boolean };

/**
 * Ett rutnät med `rader` gånger `kolumner` punkter. `sluten` knyter ihop den sista kolumnen med den första. Sett utifrån ska raderna gå
 * uppåt och kolumnerna åt höger. Går de åt andra hållet sätts `vand`.
 */
export function nyttRutnat(rader: number, kolumner: number, val: { sluten?: boolean; vand?: boolean } = {}): Rutnat {
  const { sluten = false, vand = false } = val;
  const bredd = sluten ? kolumner : kolumner - 1;
  const trianglar = new Uint32Array((rader - 1) * bredd * 6);
  let i = 0;
  for (let r = 0; r < rader - 1; r++) {
    for (let k = 0; k < bredd; k++) {
      let a = r * kolumner + k;
      let b = r * kolumner + ((k + 1) % kolumner);
      if (vand) [a, b] = [b, a];
      const c = a + kolumner;
      const d = b + kolumner;
      // Diagonalen växlar, så att ytan inte får en riktning.
      const horn = (r + k) % 2 === 0 ? [a, b, d, a, d, c] : [a, b, c, b, d, c];
      trianglar.set(horn, i);
      i += 6;
    }
  }
  return { ...nyYta(rader * kolumner, trianglar), rader, kolumner, sluten, vand };
}

/** Normalerna i ett rutnät, räknade på grannarna i båda ledderna. Sömmen i en sluten yta blir lika len som resten. */
export function raknaNormaler({ lagen: p, normaler: n, rader, kolumner, sluten, vand }: Rutnat): void {
  const tecken = vand ? -1 : 1;
  for (let r = 0; r < rader; r++) {
    const ner = Math.max(r - 1, 0) * kolumner;
    const upp = Math.min(r + 1, rader - 1) * kolumner;
    for (let k = 0; k < kolumner; k++) {
      const vanster = sluten ? (k + kolumner - 1) % kolumner : Math.max(k - 1, 0);
      const hoger = sluten ? (k + 1) % kolumner : Math.min(k + 1, kolumner - 1);
      const a = (r * kolumner + vanster) * 3, b = (r * kolumner + hoger) * 3;
      const c = (ner + k) * 3, d = (upp + k) * 3;
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
      const vx = p[d]! - p[c]!, vy = p[d + 1]! - p[c + 1]!, vz = p[d + 2]! - p[c + 2]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1) * tecken;
      const i = (r * kolumner + k) * 3;
      n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l;
    }
  }
}

/** Ytan utan de trianglar som har alla hörn i det dolda. Punkterna i dem försvinner också. */
export function utanDolda({ antal, lagen, normaler, farger, trianglar: t }: Yta, dold: (x: number, y: number, z: number) => boolean): Yta {
  const bort = new Uint8Array(antal);
  for (let i = 0; i < antal; i++) bort[i] = dold(lagen[i * 3]!, lagen[i * 3 + 1]!, lagen[i * 3 + 2]!) ? 1 : 0;
  const nummer = new Int32Array(antal).fill(-1);
  const trianglar = new Uint32Array(t.length);
  let kvar = 0;
  let horn = 0;
  for (let i = 0; i < t.length; i += 3) {
    if (bort[t[i]!]! + bort[t[i + 1]!]! + bort[t[i + 2]!]! === 3) continue;
    for (let k = 0; k < 3; k++) {
      const punkt = t[i + k]!;
      if (nummer[punkt]! < 0) nummer[punkt] = kvar++;
      trianglar[horn++] = nummer[punkt]!;
    }
  }
  const ut = nyYta(kvar, trianglar.slice(0, horn));
  for (let i = 0; i < antal; i++) {
    const ny = nummer[i]!;
    if (ny < 0) continue;
    for (let n = 0; n < 3; n++) {
      ut.lagen[ny * 3 + n] = lagen[i * 3 + n]!;
      ut.normaler[ny * 3 + n] = normaler[i * 3 + n]!;
      ut.farger[ny * 3 + n] = farger[i * 3 + n]!;
    }
  }
  return ut;
}

/** Samma yta på andra sidan, speglad i x. `benbyte` säger vilket ben som motsvarar vilket. */
export function spegla(yta: Yta, benbyte: (ben: number) => number = (b) => b): Yta {
  const ut = nyYta(yta.antal, new Uint32Array(yta.trianglar.length));
  ut.lagen.set(yta.lagen);
  ut.normaler.set(yta.normaler);
  ut.farger.set(yta.farger);
  ut.vikter.set(yta.vikter);
  for (let i = 0; i < yta.antal; i++) {
    ut.lagen[i * 3]! *= -1;
    ut.normaler[i * 3]! *= -1;
  }
  for (let i = 0; i < yta.ben.length; i++) ut.ben[i] = benbyte(yta.ben[i]!);
  for (let i = 0; i < yta.trianglar.length; i += 3) {
    ut.trianglar[i] = yta.trianglar[i]!;
    ut.trianglar[i + 1] = yta.trianglar[i + 2]!;
    ut.trianglar[i + 2] = yta.trianglar[i + 1]!;
  }
  return ut;
}

/** Binder en punkt till två ben. `andel` är hur mycket det andra drar. */
export function bind(yta: Yta, punkt: number, a: number, b = a, andel = 0): void {
  const i = punkt * 4;
  yta.ben[i] = a; yta.ben[i + 1] = b;
  yta.vikter[i] = 1 - andel; yta.vikter[i + 1] = andel;
}

/** Flera ytor som delar material blir ett enda nät, så att de ritas i ett anrop. */
export function sammanfoga(ytor: readonly Yta[]): BufferGeometry {
  const antal = ytor.reduce((s, y) => s + y.antal, 0);
  const index = ytor.reduce((s, y) => s + y.trianglar.length, 0);
  const allt = nyYta(antal, new Uint32Array(index));
  let punkt = 0;
  let horn = 0;
  for (const y of ytor) {
    allt.lagen.set(y.lagen, punkt * 3);
    allt.normaler.set(y.normaler, punkt * 3);
    allt.farger.set(y.farger, punkt * 3);
    allt.ben.set(y.ben, punkt * 4);
    allt.vikter.set(y.vikter, punkt * 4);
    for (let i = 0; i < y.trianglar.length; i++) allt.trianglar[horn + i] = y.trianglar[i]! + punkt;
    punkt += y.antal;
    horn += y.trianglar.length;
  }
  const nat = new BufferGeometry();
  nat.setAttribute('position', new BufferAttribute(allt.lagen, 3));
  nat.setAttribute('normal', new BufferAttribute(allt.normaler, 3));
  nat.setAttribute('color', new BufferAttribute(allt.farger, 3));
  nat.setAttribute('skinIndex', new BufferAttribute(allt.ben, 4));
  nat.setAttribute('skinWeight', new BufferAttribute(allt.vikter, 4));
  nat.setIndex(new BufferAttribute(allt.trianglar, 1));
  return nat;
}
