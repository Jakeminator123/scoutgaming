// En stillbild ur scenen som den är nu, i ett eget mått. Ytan på sidan lånas för en enda ritning och lämnas som den var.
import type { Kamera } from '@scout/innehall-bord/format';
import { PerspectiveCamera, Vector2 } from 'three';
import type { Ytmatt } from './platser.ts';
import { type Grund, stallKamera } from './scen.ts';
import { webb } from './typer.ts';

/** JPEG från 0 till 1. Ett rum med många detaljer väger då omkring 0,3 MB i 1280 gånger 720. */
const KVALITET = 0.85;
/** En punkt där ingen färg är starkare än så här, av 255, ser svart ut. */
const SVART = 4;

type Bildduk = {
  width: number;
  height: number;
  getContext(slag: '2d', val: { willReadFrequently: true }): {
    drawImage(bild: unknown, x: number, y: number): void;
    getImageData(x: number, y: number, bredd: number, hojd: number): { readonly data: Uint8ClampedArray };
  } | null;
  toBlob(svara: (bild: Blob | null) => void, typ: 'image/jpeg', kvalitet: number): void;
};

/** Helt svart eller helt genomskinlig, i RGBA: inget ritades. */
export function arTom(punkter: Uint8ClampedArray): boolean {
  for (let i = 0; i < punkter.length; i += 4) {
    if (punkter[i + 3]! > 0 && Math.max(punkter[i]!, punkter[i + 1]!, punkter[i + 2]!) > SVART) return false;
  }
  return true;
}

/** Ritaren sparar inte sin bild, så den ritas och kopieras i samma anrop. Inget annat hinner rita eller mäta ytan emellan. */
function kopiera({ ritare, scen, rita }: Pick<Grund, 'ritare' | 'scen' | 'rita'>, k: Kamera, matt: Ytmatt): Bildduk | null {
  const duk = webb.document.createElement('canvas') as unknown as Bildduk;
  [duk.width, duk.height] = [matt.bredd, matt.hojd];
  const pensel = duk.getContext('2d', { willReadFrequently: true });
  if (!pensel) return null;
  const kamera = new PerspectiveCamera(30, 1, 0.1, 30);
  stallKamera(kamera, matt, k);

  const fore = ritare.getSize(new Vector2());
  const tathet = ritare.getPixelRatio();
  try {
    ritare.setDrawingBufferSize(matt.bredd, matt.hojd, 1);
    ritare.render(scen, kamera);
    pensel.drawImage(ritare.domElement, 0, 0);
  } finally {
    ritare.setDrawingBufferSize(fore.x, fore.y, tathet);
    rita();
  }
  return arTom(pensel.getImageData(0, 0, matt.bredd, matt.hojd).data) ? null : duk;
}

/** JPEG i just det måttet. Null när bilden är tom eller inte gick att ta. Nekas aldrig. */
export async function taStillbild(grund: Pick<Grund, 'ritare' | 'scen' | 'rita'>, k: Kamera, matt: Ytmatt): Promise<Blob | null> {
  try {
    const duk = kopiera(grund, k, matt);
    return duk && (await new Promise<Blob | null>((klart) => duk.toBlob(klart, 'image/jpeg', KVALITET)));
  } catch {
    return null;
  }
}
