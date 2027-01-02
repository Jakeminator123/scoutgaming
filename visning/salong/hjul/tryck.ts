// Trycket på duken: linjer, nummer och texter. Bilden säger bara hur väl varje färg täcker tyget. Färgerna läggs i skuggaren, så att
// väven syns genom trycket och kanterna är skarpa på nära håll.
//
// Kanalerna: rött är det röda blocket (grönt på nollan), grönt är det svarta, blått är elfenben. Rött och grönt ihop är lime.
import { CanvasTexture } from 'three';
import type { Niva } from '../typer.ts';
import { DUKEN, type Falt, FALTEN, KONTUR, NOLLANS_HORN } from './falt.ts';
import { farg } from './ordning.ts';
import { runda } from './profil.ts';
import { narTypsnittetFinns, TYPSNITT } from './typsnitt.ts';

const MARGINAL = 0.02;
/** Biten av filten som bilden täcker. */
export const TRYCKRUTA = {
  x: DUKEN.x0 - MARGINAL, z: DUKEN.z0 - MARGINAL, bredd: DUKEN.x1 - DUKEN.x0 + 2 * MARGINAL, djup: DUKEN.z1 - DUKEN.z0 + 2 * MARGINAL,
} as const;
const BLACK = { rod: '#ff0000', svart: '#00ff00', elfenben: '#0000ff', lime: '#ffff00' } as const;

/** Spelaren ser duken snett uppifrån. Texten ritas högre än den är, så att den ser rätt ut därifrån. */
const TOJNING = 1.26;
/** Siffrornas höjd som del av teckenstorleken i Space Grotesk. */
const SIFFERHOJD = 0.7;
/** Så långt in från rutans kant börjar färgen, och hur runda hörnen är. */
export const BLOCK = { in: 0.0052, horn: 0.0065 } as const;
const LINJE = 0.0013;
const RAMLINJE = 0.0021;

const NEDRE = { lag: '1–18', jamnt: 'Jämnt', rod: 'Röd', svart: 'Svart', udda: 'Udda', hog: '19–36' } as const;
const DUSSIN = ['1:a 12', '2:a 12', '3:e 12'] as const;

/** Ritar i meter på filten. */
function skapaPenna(pensel: CanvasRenderingContext2D, tathet: number) {
  const px = (x: number): number => (x - TRYCKRUTA.x) * tathet;
  const pz = (z: number): number => (z - TRYCKRUTA.z) * tathet;
  const bana = (punkter: readonly (readonly [number, number, ...unknown[]])[]): void => {
    pensel.beginPath();
    for (const [x, z] of punkter) pensel.lineTo(px(x), pz(z));
    pensel.closePath();
  };
  const fyll = (black: string): void => {
    pensel.fillStyle = black;
    pensel.fill();
  };
  const dra = (black: string, tjock: number): void => {
    pensel.strokeStyle = black;
    pensel.lineWidth = tjock * tathet;
    pensel.stroke();
  };
  return {
    bana, fyll, dra,
    /** `horn` är radien för de vänstra och de högra hörnen. */
    ruta({ x0, x1, z0, z1 }: Falt, inat: number, [vanster, hoger]: readonly [number, number]): void {
      const radier = [vanster, hoger, hoger, vanster].map((r) => r * tathet);
      pensel.beginPath();
      pensel.roundRect(px(x0 + inat), pz(z0 + inat), (x1 - x0 - 2 * inat) * tathet, (z1 - z0 - 2 * inat) * tathet, radier);
    },
    /** Text med mitten på punkten. `hojd` är siffrornas höjd i meter. Liggande text läses nedifrån och upp. */
    text(text: string, x: number, z: number, hojd: number, { vikt = 700, liggande = false } = {}): void {
      pensel.save();
      pensel.translate(px(x), pz(z));
      if (liggande) pensel.rotate(-Math.PI / 2);
      pensel.scale(liggande ? TOJNING : 1, liggande ? 1 : TOJNING);
      pensel.font = `${vikt} ${(hojd / SIFFERHOJD) * tathet}px ${TYPSNITT}`;
      pensel.fillStyle = BLACK.elfenben;
      pensel.fillText(text, 0, (hojd / 2) * tathet);
      pensel.restore();
    },
  };
}

function ritaFalt(penna: ReturnType<typeof skapaPenna>, falt: Falt): void {
  const { satsning, x0, x1, z0, z1 } = falt;
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
  penna.ruta(falt, 0, [0, 0]);
  penna.dra(BLACK.elfenben, LINJE);
  switch (satsning.slag) {
    case 'nummer': {
      const noll = satsning.tal === 0;
      penna.ruta(falt, BLOCK.in, [noll ? NOLLANS_HORN - BLOCK.in : BLOCK.horn, BLOCK.horn]);
      penna.fyll(farg(satsning.tal) === 'svart' ? BLACK.svart : BLACK.rod);
      penna.text(String(satsning.tal), x, z, noll ? 0.042 : 0.0345);
      break;
    }
    case 'dussin':
      penna.text(DUSSIN[satsning.tal - 1]!, x, z, 0.0215, { vikt: 600 });
      break;
    case 'kolumn':
      penna.text('2 till 1', x, z, 0.0148, { vikt: 600, liggande: true });
      break;
    case 'rod':
    case 'svart': {
      const [b, d] = [(x1 - x0) / 2 - 0.011, (z1 - z0) / 2 - 0.0085];
      penna.bana([[x - b, z], [x, z - d], [x + b, z], [x, z + d]]);
      penna.fyll(BLACK[satsning.slag]);
      penna.dra(BLACK.elfenben, LINJE);
      penna.text(NEDRE[satsning.slag], x, z, 0.0185, { vikt: 600 });
      break;
    }
    default:
      penna.text(NEDRE[satsning.slag], x, z, 0.0215, { vikt: 600 });
  }
}

export function ritaTryck(niva: Niva): CanvasTexture {
  const duk = document.createElement('canvas');
  duk.width = niva === 'latt' ? 1536 : 2560;
  const tathet = duk.width / TRYCKRUTA.bredd;
  duk.height = Math.round(TRYCKRUTA.djup * tathet);
  const pensel = duk.getContext('2d');
  if (!pensel) throw new Error('Webbläsaren kan inte rita duken.');
  const penna = skapaPenna(pensel, tathet);
  const bild = new CanvasTexture(duk);
  bild.anisotropy = 16;
  const rita = (): void => {
    pensel.globalCompositeOperation = 'source-over';
    pensel.fillStyle = '#000';
    pensel.fillRect(0, 0, duk.width, duk.height);
    // Färgerna läggs ihop kanal för kanal, så att ett nummer på ett rött block syns i båda.
    pensel.globalCompositeOperation = 'lighter';
    pensel.textAlign = 'center';
    pensel.save();
    penna.bana(runda(KONTUR));
    pensel.clip();
    for (const falt of FALTEN) ritaFalt(penna, falt);
    pensel.restore();
    penna.bana(runda(KONTUR));
    penna.dra(BLACK.lime, RAMLINJE);
    bild.needsUpdate = true;
  };
  rita();
  narTypsnittetFinns(bild, rita);
  return bild;
}
