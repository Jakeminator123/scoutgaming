// Numren till hjulets ring, ritade i ett rutnät där varje fack får en egen ruta. Då blir de skarpa också när kameran står nära.
import { CanvasTexture } from 'three';
import type { Niva } from '../typer.ts';
import { ORDNING } from './ordning.ts';
import { narTypsnittetFinns, TYPSNITT } from './typsnitt.ts';

/** Bildens rutnät. Skuggaren räknar ut facket ur samma tal. */
export const SPALTER = 8;
export const RADER = 5;
/** Rutans höjd som del av bredden, samma som fackets bit av nummerringen. */
const HOGT = 0.94;

/** Rutan för ett fack i bilden: nederkant till vänster och storleken, 0 till 1. */
export function siffrutan(fack: number): { readonly u: number; readonly v: number; readonly bredd: number; readonly hojd: number } {
  return { u: (fack % SPALTER) / SPALTER, v: 1 - (Math.floor(fack / SPALTER) + 1) / RADER, bredd: 1 / SPALTER, hojd: 1 / RADER };
}

export function ritaSiffror(niva: Niva): CanvasTexture {
  const ruta = niva === 'latt' ? 128 : 256;
  const duk = document.createElement('canvas');
  duk.width = SPALTER * ruta;
  duk.height = Math.round(RADER * ruta * HOGT);
  const pensel = duk.getContext('2d');
  if (!pensel) throw new Error('Webbläsaren kan inte rita hjulets siffror.');
  const bild = new CanvasTexture(duk);
  bild.anisotropy = 16;
  const rita = (): void => {
    pensel.fillStyle = '#000';
    pensel.fillRect(0, 0, duk.width, duk.height);
    pensel.fillStyle = '#fff';
    pensel.textAlign = 'center';
    pensel.font = `700 ${ruta * 0.74}px ${TYPSNITT}`;
    for (const [fack, nummer] of ORDNING.entries()) {
      const text = String(nummer);
      const { actualBoundingBoxAscent: upp, actualBoundingBoxDescent: ned } = pensel.measureText(text);
      const mittX = ((fack % SPALTER) + 0.5) * ruta;
      const mittY = (Math.floor(fack / SPALTER) + 0.5) * ruta * HOGT;
      pensel.fillText(text, mittX, mittY + (upp - ned) / 2);
    }
    bild.needsUpdate = true;
  };
  rita();
  narTypsnittetFinns(bild, rita);
  return bild;
}
