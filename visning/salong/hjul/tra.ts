// Träet under lacken: rökt ebenholts med varma strimmor. Ritat i kod. Ådrorna går längs bildens bredd.
import { CanvasTexture, MirroredRepeatWrapping, SRGBColorSpace } from 'three';
import { mellan } from '../rum/tal.ts';

const SIDA = 512;
const ADROR = 230;
const PORER = 900;

/** Samma tal varje gång, så att hjulet ser likadant ut vid varje besök. */
export function skapaSlump(fro: number): () => number {
  let s = fro >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function ritaTra(): CanvasTexture {
  const duk = document.createElement('canvas');
  duk.width = duk.height = SIDA;
  const pensel = duk.getContext('2d');
  if (!pensel) throw new Error('Webbläsaren kan inte rita träet.');
  const slump = skapaSlump(37);
  pensel.fillStyle = '#17110d';
  pensel.fillRect(0, 0, SIDA, SIDA);

  // Breda stråk av ljusare och mörkare ved, och tunna ådror som följer samma böjning.
  const strak = Array.from({ length: 24 }, slump);
  const boj = (x: number, y: number): number => Math.sin(x * 0.011 + y * 0.013) * 7 + Math.sin(x * 0.027 + y * 0.041 + 2) * 2.4;
  for (let i = 0; i < ADROR; i++) {
    const y = ((i + slump() * 0.9) / ADROR) * (SIDA + 20) - 10;
    const plats = (Math.max(0, y) / SIDA) * (strak.length - 2);
    const ljus = mellan(strak[Math.floor(plats)]!, strak[Math.floor(plats) + 1]!, plats % 1) * 0.75 + slump() * 0.4;
    pensel.strokeStyle = ljus > 0.62 ? `rgb(${92 + ljus * 42} ${58 + ljus * 26} ${36 + ljus * 15})` : '#060505';
    pensel.globalAlpha = ljus > 0.62 ? (ljus - 0.5) * 0.75 : 0.42 - ljus * 0.3;
    pensel.lineWidth = 0.7 + slump() * 3.1;
    pensel.beginPath();
    for (let x = -8; x <= SIDA + 8; x += 24) pensel.lineTo(x, y + boj(x, y));
    pensel.stroke();
  }
  pensel.strokeStyle = '#040303';
  pensel.lineWidth = 0.8;
  for (let i = 0; i < PORER; i++) {
    const [x, y, langd] = [slump() * SIDA, slump() * SIDA, 6 + slump() * 26];
    pensel.globalAlpha = 0.16 + slump() * 0.34;
    pensel.beginPath();
    pensel.moveTo(x, y + boj(x, y));
    pensel.lineTo(x + langd, y + boj(x + langd, y));
    pensel.stroke();
  }
  const bild = new CanvasTexture(duk);
  bild.colorSpace = SRGBColorSpace;
  // Speglad upprepning: fanéren möts ådra mot ådra, som på ett riktigt hjul, och inga skarvar behöver passas in.
  bild.wrapS = bild.wrapT = MirroredRepeatWrapping;
  bild.anisotropy = 8;
  return bild;
}
