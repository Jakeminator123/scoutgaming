// En okänd 3D-fil ur minnet, ställd bakom bordet. Inget krav på skelett. Hämtas av index.ts först när någon provar en egen docka,
// så att spelaren aldrig laddar den.
import { MATT } from '@scout/innehall-bord/matt';
import {
  AnimationMixer,
  Box3,
  type BufferGeometry,
  Group,
  type InstancedMesh,
  Light,
  LoadingManager,
  type Material,
  Mesh,
  MeshPhysicalMaterial,
  type Object3D,
  SkinnedMesh,
  Sphere,
  Texture,
  Vector3,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { hamtaFil } from './modell.ts';
import type { LaddaModell } from './typer.ts';

const FILEN = 'Filen';
export const GAR_INTE = 'Filen går inte att visa.';
/** Utanför de här gränserna är filen nog i en annan enhet än meter, och då visas modellen som en person i vanlig längd. */
const HOJD = { lagst: 1, hogst: 2.3, annars: 1.73 };
/** Där dealerns axlar brukar vara, i djupled. */
const BAKOM_BORDET = -1.74;
/** Så långt ska det vara mellan modellen och filtens raka kant. Sargen ryms emellan. */
const LUFT = 0.08;

/** Allt som ritas: ytor, och också punkter och linjer. */
type Ritat = Object3D & { readonly geometry: BufferGeometry; readonly material: Material | Material[] };

function ritatI(rot: Object3D): Ritat[] {
  const ut: Ritat[] = [];
  rot.traverse((del) => {
    if ('geometry' in del) ut.push(del as Ritat);
  });
  return ut;
}
const materialI = (ritat: readonly Ritat[]): Set<Material> => new Set(ritat.flatMap(({ material }) => material));

export function slappAllt(rot: Object3D): void {
  rot.removeFromParent();
  const ritat = ritatI(rot);
  for (const del of ritat) {
    del.geometry.dispose();
    if (del instanceof SkinnedMesh) del.skeleton.dispose();
    if ((del as Partial<InstancedMesh>).isInstancedMesh) (del as unknown as InstancedMesh).dispose();
  }
  for (const material of materialI(ritat)) {
    for (const bild of Object.values(material)) {
      if (!(bild instanceof Texture)) continue;
      bild.dispose();
      (bild.image as { close?: () => void } | null)?.close?.();
    }
    material.dispose();
  }
}

/** Läser en fil ur minnet. Den får inget med sig som ändrar resten av bilden. Varje fel är en mening som går att visa. */
export async function lasEgen(adress: string, avbryt?: AbortSignal): Promise<GLTF> {
  // Annars hade en okänd adress kunnat hämtas från nätet.
  if (!adress.startsWith('blob:')) throw new Error('Bara en fil på den här datorn går att prova.');
  const fil = await hamtaFil(FILEN, adress, (svar) => svar.arrayBuffer(), avbryt);
  // Kontrollen har redan nekat en fil med adresser ut. Skulle en slinka igenom hämtas den ändå inte.
  const hamtare = new LoadingManager();
  hamtare.setURLModifier((en) => {
    if (!en.startsWith('blob:')) throw new Error('Filen hämtar något från en annan adress.');
    return en;
  });
  const gltf = await new GLTFLoader(hamtare).parseAsync(fil, '').catch((fel: unknown) => {
    throw new Error(GAR_INTE, { cause: fel });
  });
  // Filens egna lampor hade lyst på bordet och korten.
  const lampor: Light[] = [];
  gltf.scene.traverse((del) => {
    if (del instanceof Light) lampor.push(del);
  });
  for (const lampa of lampor) lampa.removeFromParent();
  // Genomsläppligt glas ritas i en egen bild som three aldrig lämnar tillbaka.
  for (const material of materialI(ritatI(gltf.scene))) if (material instanceof MeshPhysicalMaterial) material.transmission = 0;
  return gltf;
}

/** Skalan och platsen som ställer modellen bakom bordet, med fötterna på golvet. I filen ser den mot z, och dit är spelarna. */
function stallBakom(rot: Object3D): number {
  rot.updateMatrixWorld(true);
  const ram = new Box3().setFromObject(rot);
  const hojd = ram.max.y - ram.min.y;
  const mitt = ram.getCenter(new Vector3());
  if (!(hojd > 0) || ![hojd, ...mitt].every(Number.isFinite)) throw new Error('Modellen har ingen höjd.');
  const skala = hojd < HOJD.lagst || hojd > HOJD.hogst ? HOJD.annars / hojd : 1;
  const djup = ((ram.max.z - ram.min.z) / 2) * skala;
  rot.scale.setScalar(skala);
  rot.position.set(
    -mitt.x * skala,
    -MATT.golv.underFilten - ram.min.y * skala,
    Math.min(BAKOM_BORDET, MATT.filt.bakkant - LUFT - djup) - mitt.z * skala,
  );
  rot.updateMatrixWorld(true);
  return hojd;
}

export const laddaModell: LaddaModell = async (scen, adress, avbryt) => {
  const { scene, animations } = await lasEgen(adress, avbryt);
  const rot = new Group();
  rot.add(scene);
  try {
    const hojd = stallBakom(rot);
    const ritat = ritatI(rot);
    for (const del of ritat) {
      if (del instanceof Mesh) del.castShadow = del.receiveShadow = true;
      // three räknar gränserna ur grundläget, och modellen ska synas också när den rör sig utanför dem.
      del.frustumCulled = false;
      if (del instanceof SkinnedMesh) del.boundingSphere = del.boundingBox!.getBoundingSphere(new Sphere());
    }

    // En rörelse med en enda ruta är en ställning. Samma räkning som i kontrollen av filen.
    const klippen = animations.filter(({ duration, tracks }) => duration > 0 && tracks.some(({ times }) => times.length > 1));
    const blandare = new AnimationMixer(scene);
    let [nr, tid] = [0, 0];
    const visaRutan = (): void => {
      const klipp = klippen[nr];
      if (!klipp) return;
      const rorelse = blandare.clipAction(klipp);
      if (!rorelse.isRunning()) {
        // Leder som nästa rörelse inte har går tillbaka till grundläget.
        blandare.stopAllAction();
        rorelse.play();
      }
      rorelse.time = tid;
      blandare.update(0);
    };
    rot.visible = false;
    scen.add(rot);
    return {
      hojd,
      rorelser: klippen.length,
      visa() {
        rot.visible = true;
      },
      tick(sekunder) {
        tid += sekunder;
        if (tid >= (klippen[nr]?.duration ?? Infinity)) [nr, tid] = [(nr + 1) % klippen.length, 0];
        visaRutan();
      },
      slapp() {
        blandare.stopAllAction();
        blandare.uncacheRoot(scene);
        slappAllt(rot);
      },
    };
  } catch (fel) {
    slappAllt(rot);
    throw new Error(GAR_INTE, { cause: fel });
  }
};
