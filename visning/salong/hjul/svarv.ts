// Formerna: svarvade varv ur en profil, och hopfogning så att mycket ritas i ett enda anrop.
//
// Varje hörn bär tre tal till skuggaren i `yta`: hur mycket av rummets ljus som når dit, hur sträv ytan är och hur starkt den glöder.
import { BufferAttribute, BufferGeometry, type Color } from 'three';
import { normaler, type Profil } from './profil.ts';

export const VARV = Math.PI * 2;

export type Svarvning = {
  /** Så många raka bitar varvet får. */
  readonly delar: number;
  /** Från och till vilken vinkel, medurs uppifrån. Utan dem ett helt varv. */
  readonly fran?: number;
  readonly till?: number;
  /** Drar isär formen på mitten så här långt åt x, så att en cirkel får raka långsidor. */
  readonly isar?: number;
  /** Ljuset som når varje punkt på profilen, 0 till 1. */
  readonly skugga?: readonly number[];
  readonly strav?: number;
  readonly glod?: number | readonly number[];
  /** Tar med riktningen runt varvet, för material med svarvade spår. */
  readonly spar?: boolean;
};

/** Vinkeln för varje rad i formen, och hur långt åt x raden är flyttad. En avlång form får två rader där de raka sidorna börjar. */
function rader({ delar, fran = 0, till = VARV, isar = 0 }: Svarvning): readonly (readonly [vinkel: number, dx: number])[] {
  if (!isar) return Array.from({ length: delar + 1 }, (_, i) => [fran + ((till - fran) * i) / delar, 0] as const);
  const halva = Math.ceil(delar / 2);
  const bage = (start: number, dx: number) => Array.from({ length: halva + 1 }, (_, i) => [start + (Math.PI * i) / halva, dx] as const);
  return [...bage(-Math.PI / 2, isar), ...bage(Math.PI / 2, 0), [Math.PI * 1.5, isar]];
}

/** Svarvar en profil runt y-axeln. `uv` är andelen av varvet och meter längs profilen. På en avlång form är båda i meter. */
export function svarva(profil: Profil, val: Svarvning): BufferGeometry {
  const varvet = rader(val);
  const ut = normaler(profil);
  const bredd = profil.length;
  const antal = varvet.length * bredd;
  const lagen = new Float32Array(antal * 3);
  const riktningar = new Float32Array(antal * 3);
  const uv = new Float32Array(antal * 2);
  const yta = new Float32Array(antal * 3);
  const { skugga, strav = 1, glod = 0, isar } = val;
  let n = 0;
  let runt = 0;
  for (const [i, [vinkel, dx]] of varvet.entries()) {
    const fore = varvet[i - 1];
    if (fore) runt += isar ? (vinkel - fore[0]) * profil[0]![0] + Math.abs(dx - fore[1]) : 1 / (varvet.length - 1);
    const cos = Math.cos(vinkel);
    const sin = Math.sin(vinkel);
    let langs = 0;
    for (const [j, [r, y]] of profil.entries()) {
      const forra = profil[j - 1];
      if (forra) langs += Math.hypot(r - forra[0], y - forra[1]);
      const [nr, ny] = ut[j]!;
      lagen.set([cos * r + dx, y, sin * r], n * 3);
      riktningar.set([cos * nr, ny, sin * nr], n * 3);
      uv.set([runt, langs], n * 2);
      yta.set([skugga?.[j] ?? 1, strav, typeof glod === 'number' ? glod : glod[j]!], n * 3);
      n++;
    }
  }
  const index: number[] = [];
  for (let i = 0; i < varvet.length - 1; i++) {
    for (let j = 0; j < bredd - 1; j++) {
      const a = i * bredd + j;
      index.push(a, a + 1, a + bredd, a + 1, a + bredd + 1, a + bredd);
    }
  }
  const ny = form({ position: [lagen, 3], normal: [riktningar, 3], uv: [uv, 2], yta: [yta, 3] }, index);
  if (!val.spar) return ny;
  const riktning = varvet.flatMap(([vinkel]) => profil.flatMap(() => [-Math.sin(vinkel), 0, Math.cos(vinkel), 1]));
  return ny.setAttribute('tangent', new BufferAttribute(new Float32Array(riktning), 4));
}

/**
 * En form av platta sidor med skarpa kanter. Varje sida är hörnen i ordning, medurs sedd inifrån. `buk` låter speglingen glida över
 * sidan som på polerad metall: 0 är en helt plan spegel.
 */
export function fasetter(sidor: readonly (readonly (readonly [number, number, number])[])[], { strav = 1, buk = 0 } = {}): BufferGeometry {
  const lagen: number[] = [];
  const riktningar: number[] = [];
  const index: number[] = [];
  for (const sida of sidor) {
    const forsta = lagen.length / 3;
    const [a, b, c] = [sida[0]!, sida[1]!, sida[2]!];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const langd = Math.hypot(...n) || 1;
    const mitt = [0, 1, 2].map((i) => sida.reduce((summa, horn) => summa + horn[i]!, 0) / sida.length);
    const vidd = Math.max(...sida.map((horn) => Math.hypot(horn[0] - mitt[0]!, horn[1] - mitt[1]!, horn[2] - mitt[2]!)));
    for (const horn of sida) {
      const r = [0, 1, 2].map((i) => n[i]! / langd + ((horn[i]! - mitt[i]!) / vidd) * buk);
      const nylangd = Math.hypot(...r);
      lagen.push(...horn);
      riktningar.push(r[0]! / nylangd, r[1]! / nylangd, r[2]! / nylangd);
    }
    for (let i = 2; i < sida.length; i++) index.push(forsta, forsta + i - 1, forsta + i);
  }
  const antal = lagen.length / 3;
  const yta = new Float32Array(antal * 3);
  for (let i = 0; i < antal; i++) yta.set([1, strav, 0], i * 3);
  const uv = new Float32Array(antal * 2);
  return form({ position: [new Float32Array(lagen), 3], normal: [new Float32Array(riktningar), 3], uv: [uv, 2], yta: [yta, 3] }, index);
}

function form(varden: Record<string, readonly [Float32Array, number]>, index: readonly number[]): BufferGeometry {
  const ny = new BufferGeometry();
  for (const [namn, [tal, storlek]] of Object.entries(varden)) ny.setAttribute(namn, new BufferAttribute(tal, storlek));
  ny.setIndex([...index]);
  return ny;
}

/** Ger hela formen en färg, för material som läser färgen ur hörnen. */
export function farga(ny: BufferGeometry, { r, g, b }: Color): BufferGeometry {
  const antal = ny.getAttribute('position').count;
  const farger = new Float32Array(antal * 3);
  for (let i = 0; i < antal; i++) farger.set([r, g, b], i * 3);
  return ny.setAttribute('color', new BufferAttribute(farger, 3));
}

/** Fogar ihop former med samma slags värden till en. De gamla lämnas till skräpet: de har aldrig varit i grafikminnet. */
export function foga(former: readonly BufferGeometry[]): BufferGeometry {
  const ny = new BufferGeometry();
  for (const namn of Object.keys(former[0]!.attributes)) {
    const delar = former.map((en) => en.getAttribute(namn) as BufferAttribute);
    const alla = new Float32Array(delar.reduce((summa, { array }) => summa + array.length, 0));
    let plats = 0;
    for (const { array } of delar) {
      alla.set(array, plats);
      plats += array.length;
    }
    ny.setAttribute(namn, new BufferAttribute(alla, delar[0]!.itemSize));
  }
  const index: number[] = [];
  let forsta = 0;
  for (const en of former) {
    for (const nr of en.index!.array) index.push(nr + forsta);
    forsta += en.getAttribute('position').count;
  }
  ny.setIndex(index);
  return ny;
}
