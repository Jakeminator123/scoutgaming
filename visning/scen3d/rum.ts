// Rummet runt bordet: en bild som är dubbelt så bred som hög, på insidan av ett klot runt kameran. Orden vridning, speglad,
// horisont, oskarpa och ljusstyrka förklaras i innehall/bakgrunder/format.ts.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import { kameraram } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { Mesh, MeshBasicMaterial, type Scene, SphereGeometry, SRGBColorSpace, Texture } from 'three';
import { hamtaFil } from './modell.ts';
import { type Rumsbitmap, type Scendel, webb } from './typer.ts';

export type Rumsvisning = Extract<Bakgrundsvisning, { slag: 'rum' }>;

const GRAD = Math.PI / 180;
/** Klotets radie i meter. Den syns inte: klotet ritas först och utan djupprov. Den ryms framför kamerans bortre gräns. */
const RADIE = 10;
/** Så många av kamerabildens punkter går det på ett helt varv, räknat i bildens mitt. */
const VARV = 2 * Math.PI * MATT.kamera.brannvidd;

/**
 * Bildens bredd i punkter för en viss oskärpa. En punkt i den mindre bilden täcker lika många punkter i kamerans bild som
 * oskärpan säger, och grafikkortet jämnar ut mellan dem. Bilden görs aldrig större än den är.
 */
export function rumsbredd(bredd: number, oskarpa: number): number {
  return oskarpa > 0 ? Math.min(bredd, Math.max(2, Math.round(VARV / oskarpa))) : bredd;
}

/** Hämtningen går samma väg som 3D-filerna: samma tidsgräns, och samma meningar när den inte går. */
async function lasBild(adress: string, avbryt: AbortSignal): Promise<Rumsbitmap> {
  const fil = await hamtaFil('Rummets bild', adress, (svar) => svar.blob(), avbryt);
  try {
    return await webb.createImageBitmap(fil);
  } catch (fel) {
    throw new Error('Rummets bild är trasig.', { cause: fel });
  }
}

/**
 * Hämtar bilden och gör den så liten som oskärpan tillåter. Nekas med en mening som går att visa, också när den inte har kommit i
 * tid. Avbryts `avbryt` nekas löftet genast.
 */
export async function hamtaRumsbild(adress: string, oskarpa: number, avbryt: AbortSignal): Promise<Texture> {
  let bitmap = await lasBild(adress, avbryt);
  const bredd = rumsbredd(bitmap.width, oskarpa);
  if (bredd < bitmap.width) {
    const hel = bitmap;
    try {
      const resizeHeight = Math.max(1, Math.round((hel.height * bredd) / hel.width));
      bitmap = await webb.createImageBitmap(hel, { resizeWidth: bredd, resizeHeight, resizeQuality: 'high' });
    } catch (fel) {
      throw new Error('Webbläsaren kunde inte läsa in rummets bild. Välj ett annat rum.', { cause: fel });
    } finally {
      hel.close();
    }
  }
  const bild = new Texture(bitmap as never);
  bild.colorSpace = SRGBColorSpace;
  // Bilden vänds i klotet i stället, eftersom webbläsaren inte vänder en uppackad bild.
  bild.flipY = false;
  bild.needsUpdate = true;
  return bild;
}

export function slappRumsbild(bild: Texture): void {
  bild.dispose();
  // En uppackad bild ligger kvar i minnet tills den stängs, också när grafikkortets kopia är borta.
  (bild.image as { close?: () => void } | null)?.close?.();
}

/** Ett klot sett inifrån, med bildens mitt rakt bort från spelarna. I `uv` är 0, 0 bildens övre vänstra hörn. */
function klotet(): SphereGeometry {
  const klot = new SphereGeometry(RADIE, 96, 48);
  const uv = klot.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  // Speglingen vänder ytorna inåt och ger bilden rätt håll.
  klot.scale(-1, 1, 1).rotateY(-Math.PI / 2);
  return klot;
}

/** Lägger rummet i scenen. Rummet äger bilden och lämnar tillbaka den med `slapp`. */
export function laggRum(scen: Scene, bild: Texture, visning: Rumsvisning): Scendel {
  const klot = klotet();
  // Utan tonkurva: bilden är redan färdig för skärmen.
  const yta = new MeshBasicMaterial({ map: bild, toneMapped: false, fog: false, depthTest: false, depthWrite: false });
  yta.color.setScalar(visning.ljusstyrka);
  const nat = new Mesh(klot, yta);
  nat.name = 'rummet';
  nat.position.set(...kameraram(MATT.kamera).lage);
  // three räknar skalan först, sedan vridningen och sist horisonten: speglingen ligger därför i bilden, före vridningen.
  nat.scale.x = visning.speglad ? -1 : 1;
  nat.rotation.set(visning.horisont * GRAD, visning.vridning * GRAD, 0, 'XYZ');
  // Före allt annat, så att bordet ritas över.
  nat.renderOrder = -1;
  nat.frustumCulled = false;
  scen.add(nat);
  return {
    slapp() {
      nat.removeFromParent();
      klot.dispose();
      yta.dispose();
      slappRumsbild(bild);
    },
  };
}
