// Ett eget bord ur minnet, i stället för bordets 3D-fil. Det ställs dit mätningen i bordsmatning.ts säger. Hämtas av index.ts först när
// någon provar ett, som egen-modell.ts.
import { Group } from 'three';
import { laggBord } from './bord.ts';
import { GAR_INTE, lasEgen, slappAllt } from './egen-modell.ts';
import type { LaddaEgetBord } from './typer.ts';

export const laddaEgetBord: LaddaEgetBord = async (scen, adress, { skala, flytt }, bord, avbryt) => {
  const { scene } = await lasEgen(adress, avbryt);
  const rot = new Group();
  rot.add(scene);
  rot.scale.setScalar(skala);
  rot.position.set(...flytt);
  try {
    const del = laggBord(scen, rot, bord);
    del.visa(false);
    return {
      ...del,
      slapp() {
        del.slapp();
        slappAllt(rot);
      },
    };
  } catch (fel) {
    slappAllt(rot);
    throw new Error(GAR_INTE, { cause: fel });
  }
};
