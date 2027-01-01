// Köpet kopa-yta: dockans yta som en 3D-fil, ur bilden framifrån och två av vyerna runt om.
import { Logger, NodeIO, Primitive, type Scene } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { gallandeFil } from '@scout/innehall-dockor/byggformat';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import sharp from 'sharp';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import { type Kopval, skapaModellkop, type Stegregel } from './modellkop.ts';
import { FRONT, RUNTOM, valdVy } from './vyer.ts';

/** Ytorna som syns i scenen. En yta som ingen nod visar räknas inte. */
function ytorna(scen: Scene): readonly Primitive[] {
  const ytor: Primitive[] = [];
  scen.traverse((nod) => void ytor.push(...(nod.getMesh()?.listPrimitives() ?? [])));
  return ytor;
}
const arTrianglar = (yta: Primitive): boolean =>
  yta.getMode() === Primitive.Mode.TRIANGLES && (yta.getIndices() ?? yta.getAttribute('POSITION'))!.getCount() >= 3;
/** Kastar när bilden inte går att läsa till slutet. */
async function harBild(yta: Primitive): Promise<boolean> {
  const bild = yta.getMaterial()?.getBaseColorTexture()?.getImage();
  if (!bild) return false;
  await sharp(bild).stats();
  return true;
}
/** Filens egen längd, ur huvudet. Biblioteket prövar den inte, så en avhuggen fil hade annars kunnat se hel ut. */
const arHel = (fil: Uint8Array): boolean => fil.byteLength > 12 && new DataView(fil.buffer, fil.byteOffset).getUint32(8, true) === fil.byteLength;

export const YTA: Stegregel = {
  filer({ steg, filer }, bygge) {
    if (steg !== 'yta') throw new Jobbstopp('underlag');
    const runtom = RUNTOM.map((vy) => gallandeFil(bygge.filer, 'vy', vy)?.filId);
    // Sidan först och sedan ryggen. Vilken vy som är vilken vet bara den som godkände köpet, så den ordningen är payloadens.
    return [valdVy(bygge, FRONT), ...filer.slice(1).filter((id) => runtom.includes(id))];
  },
  leverans({ steg }) {
    if (steg !== 'yta') throw new Jobbstopp('underlag');
    return [{ slag: 'yta', vy: null }];
  },
  storst: 250 * 1024 * 1024,
  async prova(innehall) {
    if (!arHel(innehall)) return null;
    try {
      await MeshoptDecoder.ready;
      const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.SILENT)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
      const rot = (await io.readBinary(innehall)).getRoot();
      const ytor = rot.listScenes().flatMap(ytorna);
      if (ytor.length === 0 || !ytor.every(arTrianglar) || rot.listSkins().length > 0 || rot.listAnimations().length > 0) return null;
      for (const yta of ytor) if (await harBild(yta)) return 'model/gltf-binary';
      return null;
    } catch {
      return null;
    }
  },
};

export const skapaKopaYta = (val?: Kopval): Jobbkod => skapaModellkop(YTA, val);
