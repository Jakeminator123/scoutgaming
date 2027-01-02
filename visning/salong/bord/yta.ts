// Ytornas små bilder: tygets väv och läderets narv, uträknade i kod. Varje bild går att lägga kant i kant.
// R och G är ytans lutning. B är hur ljus ytan är just där. A i väven är ett långsamt moln, som döljer att bilderna upprepas.
// Slingorna är platta och räknar i tabeller, för de körs en enda gång och hinner aldrig bli snabba av sig själva.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three';
import { mjuk } from '../rum/tal.ts';

const SIDA = 256;

/** Samma tal varje gång, så att bordet ser likadant ut vid varje besök. */
export function skapaSlump(fro: number): () => number {
  let s = fro >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mjukt brus i flera storlekar, 0 till 1. Den största har `rutor` knölar på bildens bredd. */
function moln(rutor: number, varv: number, slump: () => number): Float32Array {
  const ut = new Float32Array(SIDA * SIDA);
  const spalt = new Uint8Array(SIDA);
  const andel = new Float32Array(SIDA);
  const summa = 2 - 2 ** (1 - varv);
  for (let nr = 0, antal = rutor; nr < varv; nr++, antal *= 2) {
    const vikt = 0.5 ** nr / summa;
    const galler = Float32Array.from({ length: antal * antal }, slump);
    for (let x = 0; x < SIDA; x++) {
      spalt[x] = Math.floor((x * antal) / SIDA);
      andel[x] = mjuk((x * antal) / SIDA - spalt[x]!);
    }
    for (let y = 0, plats = 0; y < SIDA; y++) {
      const over = spalt[y]! * antal;
      const under = ((spalt[y]! + 1) % antal) * antal;
      const fy = andel[y]!;
      for (let x = 0; x < SIDA; x++, plats++) {
        const s0 = spalt[x]!;
        const s1 = s0 + 1 === antal ? 0 : s0 + 1;
        const fx = andel[x]!;
        const a = galler[over + s0]! * (1 - fx) + galler[over + s1]! * fx;
        const b = galler[under + s0]! * (1 - fx) + galler[under + s1]! * fx;
        ut[plats]! += (a + (b - a) * fy) * vikt;
      }
    }
  }
  return ut;
}

/** `ljus` och `langsamt` är 0 till 1. `lutning` är hur mycket höjderna syns. */
function tillBild(hojd: Float32Array, lutning: number, ljus: (plats: number) => number, langsamt: (plats: number) => number): DataTexture {
  // Klippt till 0 till 255 av sig själv.
  const punkter = new Uint8ClampedArray(SIDA * SIDA * 4);
  const mask = SIDA - 1;
  for (let y = 0, plats = 0; y < SIDA; y++) {
    const over = ((y + mask) & mask) * SIDA;
    const under = ((y + 1) & mask) * SIDA;
    for (let x = 0; x < SIDA; x++, plats++) {
      const rad = plats - x;
      punkter[plats * 4] = 127.5 - (hojd[rad + ((x + 1) & mask)]! - hojd[rad + ((x + mask) & mask)]!) * lutning * 255;
      punkter[plats * 4 + 1] = 127.5 - (hojd[under + x]! - hojd[over + x]!) * lutning * 255;
      punkter[plats * 4 + 2] = ljus(plats) * 255;
      punkter[plats * 4 + 3] = langsamt(plats) * 255;
    }
  }
  const bild = new DataTexture(new Uint8Array(punkter.buffer), SIDA, SIDA, RGBAFormat);
  bild.wrapS = bild.wrapT = RepeatWrapping;
  bild.magFilter = LinearFilter;
  bild.minFilter = LinearMipmapLinearFilter;
  bild.generateMipmaps = true;
  bild.anisotropy = 8;
  bild.needsUpdate = true;
  return bild;
}

/** Trådar på bildens bredd. Jämnt delbart med 4, för mönstret går över två och under två. */
export const TRADAR = 32;
const TRADPUNKTER = SIDA / TRADAR;

/** En tät kypert: varje tråd går över två och under två, ett steg förskjutet mot grannen. */
export function skapaTyg(): DataTexture {
  const slump = skapaSlump(4);
  const ton = Float32Array.from({ length: TRADAR * 2 }, () => 0.92 + slump() * 0.16);
  /** Trådens rundning tvärs över, och vågen längs den för var och en av de fyra förskjutningarna. */
  const rund = Float32Array.from({ length: SIDA }, (_, x) => Math.sqrt(1 - (((x % TRADPUNKTER) + 0.5) / (TRADPUNKTER / 2) - 1) ** 2));
  const vag = Float32Array.from({ length: SIDA * 4 }, (_, i) => {
    const trad = (i % SIDA) / TRADPUNKTER + Math.floor(i / SIDA);
    return 0.72 + 0.28 * Math.cos((trad * Math.PI) / 2);
  });
  const hojd = new Float32Array(SIDA * SIDA);
  for (let y = 0, plats = 0; y < SIDA; y++) {
    const rad = Math.floor(y / TRADPUNKTER);
    const radvag = ((rad + 1) & 3) * SIDA;
    const inslag = rund[y]! * ton[TRADAR + rad]!;
    for (let x = 0; x < SIDA; x++, plats++) {
      const spalt = Math.floor(x / TRADPUNKTER);
      const a = rund[x]! * vag[((spalt + 3) & 3) * SIDA + y]! * ton[spalt]!;
      const b = inslag * vag[radvag + x]!;
      hojd[plats] = (a > b ? a : b) + slump() * 0.22;
    }
  }
  const langsamt = moln(4, 5, slump);
  return tillBild(hojd, 0.42, (plats) => 0.22 + hojd[plats]! * 0.34, (plats) => langsamt[plats]!);
}

/** Korn på bildens bredd. */
const KORN = 20;

/** Läderets narv: rundade korn med fåror emellan. En långsam böjning gör att kornen inte står i rader. */
export function skapaNarv(): DataTexture {
  const slump = skapaSlump(11);
  // Två rutor extra på varje sida, så att grannarna alltid finns utan att räkna runt.
  const rad = KORN + 4;
  const mittX = new Float32Array(rad * rad);
  const mittY = new Float32Array(rad * rad);
  const egna = Float32Array.from({ length: KORN * KORN * 2 }, () => 0.08 + slump() * 0.84);
  for (let j = 0; j < rad; j++) {
    for (let i = 0; i < rad; i++) {
      const korn = ((j + KORN - 2) % KORN) * KORN + ((i + KORN - 2) % KORN);
      mittX[j * rad + i] = i + egna[korn * 2]!;
      mittY[j * rad + i] = j + egna[korn * 2 + 1]!;
    }
  }
  const sinus = Float32Array.from({ length: SIDA }, (_, x) => Math.sin((x / SIDA) * Math.PI * 2));
  const mask = SIDA - 1;
  const hojd = new Float32Array(SIDA * SIDA);
  for (let y = 0, plats = 0; y < SIDA; y++) {
    for (let x = 0; x < SIDA; x++, plats++) {
      const kx = (x * KORN) / SIDA + 1.5 + sinus[(y * 2 + x) & mask]! * 0.34 + sinus[(y * 3 - x * 2) & mask]! * 0.16;
      const ky = (y * KORN) / SIDA + 1.5 + sinus[(x * 3 - y) & mask]! * 0.3 + sinus[(x * 2 + y * 3) & mask]! * 0.2;
      const spalt = Math.floor(kx);
      const forsta = (Math.floor(ky) - 1) * rad + spalt - 1;
      let narmast = 9;
      let nastan = 9;
      for (let j = forsta; j <= forsta + 2 * rad; j += rad) {
        for (let i = j; i < j + 3; i++) {
          const dx = mittX[i]! - kx;
          const dy = mittY[i]! - ky;
          const avstand = dx * dx + dy * dy;
          if (avstand < narmast) {
            nastan = narmast;
            narmast = avstand;
          } else if (avstand < nastan) nastan = avstand;
        }
      }
      const fara = Math.min(1, (Math.sqrt(nastan) - Math.sqrt(narmast)) / 0.5);
      hojd[plats] = fara * (2 - fara) + slump() * 0.08;
    }
  }
  return tillBild(hojd, 0.5, (plats) => 0.34 + hojd[plats]! * 0.16, () => 1);
}
