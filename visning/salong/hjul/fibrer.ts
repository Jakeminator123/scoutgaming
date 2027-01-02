// Ulltrådarna i filten och kornet i lädret, uträknade i kod. Bilden går att lägga kant i kant.
// R och G är ytans lutning, B hur ljus ytan är, och A ett långsamt moln som döljer att bilden upprepas.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three';
import { mellan, mjuk } from '../rum/tal.ts';
import { skapaSlump } from './tra.ts';

const SIDA = 256;
const MASK = SIDA - 1;
const FIBRER = 9000;
/** Så här många knölar har molnet på bildens bredd. Varje storlek till är dubbelt så fin och hälften så stark. */
const MOLN = [4, 8, 16, 32] as const;

function lodaFibrer(slump: () => number): Float32Array {
  const hojd = new Float32Array(SIDA * SIDA);
  for (let i = 0; i < FIBRER; i++) {
    const vinkel = slump() * Math.PI;
    const [dx, dy, langd, styrka] = [Math.cos(vinkel), Math.sin(vinkel), 3 + slump() * 8, 0.3 + slump() * 0.7];
    const [x, y] = [slump() * SIDA, slump() * SIDA];
    for (let s = 0; s < langd; s++) {
      const plats = ((y + dy * s) & MASK) * SIDA + ((x + dx * s) & MASK);
      hojd[plats] = Math.max(hojd[plats]!, styrka);
    }
  }
  return hojd;
}

function laggMoln(slump: () => number): Float32Array {
  const ut = new Float32Array(SIDA * SIDA);
  for (const [nr, antal] of MOLN.entries()) {
    const galler = Float32Array.from({ length: antal * antal }, slump);
    const steg = SIDA / antal;
    for (let y = 0; y < SIDA; y++) {
      const rad = Math.floor(y / steg);
      const nasta = ((rad + 1) % antal) * antal;
      const fy = mjuk((y % steg) / steg);
      for (let x = 0; x < SIDA; x++) {
        const spalt = Math.floor(x / steg);
        const bredvid = (spalt + 1) % antal;
        const fx = mjuk((x % steg) / steg);
        const over = mellan(galler[rad * antal + spalt]!, galler[rad * antal + bredvid]!, fx);
        const under = mellan(galler[nasta + spalt]!, galler[nasta + bredvid]!, fx);
        ut[y * SIDA + x]! += mellan(over, under, fy) / 2 ** (nr + 1);
      }
    }
  }
  return ut;
}

export function skapaFibrer(): DataTexture {
  const slump = skapaSlump(19);
  const hojd = lodaFibrer(slump);
  const moln = laggMoln(slump);
  const punkter = new Uint8ClampedArray(SIDA * SIDA * 4);
  for (let y = 0; y < SIDA; y++) {
    for (let x = 0; x < SIDA; x++) {
      const har = y * SIDA + x;
      const hoger = hojd[y * SIDA + ((x + 1) & MASK)]!;
      const under = hojd[((y + 1) & MASK) * SIDA + x]!;
      punkter.set([127.5 + (hojd[har]! - hoger) * 110, 127.5 + (hojd[har]! - under) * 110, 96 + hojd[har]! * 130, moln[har]! * 272], har * 4);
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
