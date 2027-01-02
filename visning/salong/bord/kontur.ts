// Filtens kontur med mjuka hörn, och tvärsnitt som dras längs den. Sargen, limelinjen och träet följer därför exakt samma kurva.
// Allt byggs i bordets egna meter, så att en skuggare kan läsa läget rakt av.
import { MATT } from '@scout/innehall-bord/matt';
import { BufferAttribute, BufferGeometry } from 'three';
import { mjuk } from '../rum/tal.ts';

/** En punkt på en kontur: läget, riktningen ut från formen och hur långt det är dit längs konturen. */
export type Banpunkt = {
  readonly x: number;
  readonly z: number;
  readonly utX: number;
  readonly utZ: number;
  readonly langd: number;
  /** 0 längs dealerns raka kant och 1 längs bågen, med en mjuk övergång i hörnen. */
  readonly bage: number;
};

/** En punkt i ett tvärsnitt: hur långt ut från konturen, och höjden över filten. */
export type Snittpunkt = readonly [ut: number, y: number];

/** Filtens hörn mot dealern. Filten i MATT har raka hörn, men en sarg går inte att klä runt ett rakt hörn. */
export const HORNRADIE = 0.032;
/** Så långt in på bågen har sargen blivit full tjock. */
const OVERGANG = 0.17;

/** En halvcirkel runt `mittX` och `mittZ`, avskuren med en rak kant vid `rak` och med rundade hörn där. */
type Halvcirkel = { readonly mittX: number; readonly mittZ: number; readonly radie: number; readonly rak: number; readonly horn: number };

/** Ett varv med början i hörnet till vänster i bilden, längs den raka kanten. Den sista punkten är den första igen. */
export function halvcirkel({ mittX, mittZ, radie, rak, horn }: Halvcirkel, delar: number): readonly Banpunkt[] {
  const hornZ = rak + horn;
  const hornX = Math.sqrt((radie - horn) ** 2 - (hornZ - mittZ) ** 2);
  const start = Math.atan2(hornZ - mittZ, hornX);
  const hornbitar = Math.max(6, Math.round(delar / 9));
  const ra: { x: number; z: number; vinkel: number }[] = [];
  const bagen = (cx: number, cz: number, r: number, fran: number, till: number, antal: number, tata: number): void => {
    for (let i = 1; i <= antal; i++) {
      const t = i / antal;
      // Tätare i ändarna, där sargen byter form.
      const vinkel = fran + (till - fran) * (t - (tata * Math.sin(2 * Math.PI * t)) / (2 * Math.PI));
      ra.push({ x: cx + Math.cos(vinkel) * r, z: cz + Math.sin(vinkel) * r, vinkel });
    }
  };
  ra.push({ x: mittX - hornX, z: rak, vinkel: -Math.PI / 2 }, { x: mittX + hornX, z: rak, vinkel: -Math.PI / 2 });
  bagen(mittX + hornX, hornZ, horn, -Math.PI / 2, start, hornbitar, 0);
  bagen(mittX, mittZ, radie, start, Math.PI - start, delar, 0.6);
  bagen(mittX - hornX, hornZ, horn, Math.PI - start, Math.PI * 1.5, hornbitar, 0);

  let langd = 0;
  const langder = ra.map((punkt, i) => {
    const forra = ra[i - 1];
    if (forra) langd += Math.hypot(punkt.x - forra.x, punkt.z - forra.z);
    return langd;
  });
  const rakt = langder[1]!;
  return ra.map(({ x, z, vinkel }, i) => ({
    x, z, utX: Math.cos(vinkel), utZ: Math.sin(vinkel), langd: langder[i]!,
    bage: mjuk(Math.min(langder[i]! - rakt, langd - langder[i]!) / OVERGANG),
  }));
}

/** Filtens kontur. Allt som hör till sargen räknas ut från den. */
export const filtkontur = (delar: number): readonly Banpunkt[] => {
  const { mitt, radie, bakkant } = MATT.filt;
  return halvcirkel({ mittX: mitt[0], mittZ: mitt[2], radie, rak: bakkant, horn: HORNRADIE }, delar);
};

/** En rektangel med rundade hörn, samma varv som filtens kontur. */
export function rektangelkontur(mittX: number, mittZ: number, bredd: number, djup: number, horn: number, hornbitar: number): readonly Banpunkt[] {
  const punkter: Banpunkt[] = [];
  const [bx, bz] = [bredd / 2 - horn, djup / 2 - horn];
  let langd = 0;
  // Hörnen i tur och ordning: bort till höger, nära till höger, nära till vänster, bort till vänster.
  for (const [nr, [sx, sz]] of ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).entries()) {
    for (let i = 0; i <= hornbitar; i++) {
      const vinkel = (nr - 1 + i / hornbitar) * (Math.PI / 2);
      const [utX, utZ] = [Math.cos(vinkel), Math.sin(vinkel)];
      const [x, z] = [mittX + sx * bx + utX * horn, mittZ + sz * bz + utZ * horn];
      const forra = punkter.at(-1);
      if (forra) langd += Math.hypot(x - forra.x, z - forra.z);
      punkter.push({ x, z, utX, utZ, langd, bage: 1 });
    }
  }
  const forst = punkter[0]!;
  const sist = punkter.at(-1)!;
  return [...punkter, { ...forst, langd: langd + Math.hypot(forst.x - sist.x, forst.z - sist.z) }];
}

/**
 * Drar tvärsnittet längs en sluten kontur. Snittet går inifrån och ut, över ovansidan, och ska ha lika många punkter hela vägen.
 * Normalerna räknas ur grannpunkterna, så att ytan blir mjuk också där tvärsnittet byter form. En skarp kant blir två svep.
 * `uv` är meter: längs konturen, och tvärs över räknat från snittets punkt nummer `nolla`. `bage` är konturens eget värde.
 */
export function svep(kontur: readonly Banpunkt[], snitt: (bage: number) => readonly Snittpunkt[], nolla = 0): BufferGeometry {
  const rader = kontur.length;
  const bredd = snitt(1).length;
  const lagen = new Float32Array(rader * bredd * 3);
  const normaler = new Float32Array(rader * bredd * 3);
  const uv = new Float32Array(rader * bredd * 2);
  const bagar = new Float32Array(rader * bredd);
  for (const [i, { x, z, utX, utZ, langd, bage }] of kontur.entries()) {
    let tvars = 0;
    let forra: Snittpunkt | undefined;
    for (const [j, punkt] of snitt(bage).entries()) {
      if (forra) tvars += Math.hypot(punkt[0] - forra[0], punkt[1] - forra[1]);
      forra = punkt;
      const plats = i * bredd + j;
      lagen.set([x + utX * punkt[0], punkt[1], z + utZ * punkt[0]], plats * 3);
      uv.set([langd, tvars], plats * 2);
    }
    bagar.fill(bage, i * bredd, (i + 1) * bredd);
    const noll = uv[(i * bredd + nolla) * 2 + 1]!;
    for (let j = 0; j < bredd; j++) uv[(i * bredd + j) * 2 + 1]! -= noll;
  }
  const varv = rader - 1;
  for (let i = 0; i < rader; i++) {
    const [fore, efter] = [((i - 1 + varv) % varv) * bredd, ((i + 1) % varv) * bredd];
    for (let j = 0; j < bredd; j++) {
      const [a, b] = [(fore + j) * 3, (efter + j) * 3];
      const [c, d] = [(i * bredd + Math.max(0, j - 1)) * 3, (i * bredd + Math.min(bredd - 1, j + 1)) * 3];
      const [ax, ay, az] = [lagen[b]! - lagen[a]!, lagen[b + 1]! - lagen[a + 1]!, lagen[b + 2]! - lagen[a + 2]!];
      const [bx, by, bz] = [lagen[d]! - lagen[c]!, lagen[d + 1]! - lagen[c + 1]!, lagen[d + 2]! - lagen[c + 2]!];
      const [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
      const n = Math.hypot(nx, ny, nz) || 1;
      normaler.set([nx / n, ny / n, nz / n], (i * bredd + j) * 3);
    }
  }
  const index = new Uint16Array((rader - 1) * (bredd - 1) * 6);
  let plats = 0;
  for (let i = 0; i < rader - 1; i++) {
    for (let j = 0; j < bredd - 1; j++) {
      const a = i * bredd + j;
      index.set([a, a + bredd, a + 1, a + 1, a + bredd, a + bredd + 1], plats);
      plats += 6;
    }
  }
  const form = new BufferGeometry();
  form.setAttribute('position', new BufferAttribute(lagen, 3));
  form.setAttribute('normal', new BufferAttribute(normaler, 3));
  form.setAttribute('uv', new BufferAttribute(uv, 2));
  form.setAttribute('bage', new BufferAttribute(bagar, 1));
  form.setIndex(new BufferAttribute(index, 1));
  return form;
}
