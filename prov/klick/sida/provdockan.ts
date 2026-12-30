// Scenen Provdockan: dockan vid provbordet, med vald rörelse om och om igen.
// Allt bor här tills visning/scen3d finns.
import {
  AnimationMixer,
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  Scene,
  SkinnedMesh,
  Vector3,
  WebGLRenderer,
} from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Provsida } from '../kontrakt.ts';
import { PROVSPAR } from '../provdocka/index.ts';
import type { Provspar, Punkt, SparId } from '../provdocka/typer.ts';
import { ADRESSER } from './mall.ts';
import { mattvakt } from './ritmatt.ts';
import { fonster, type Ritkontext, type Rityta } from './webbtyper.ts';

const BAKGRUND = '#0a0b0d';
const KORT = { bredd: 0.063, langd: 0.088, tjocklek: 0.0006 };
/** Kameran står hos spelarna. Bilden rymmer alltid så här mycket åt sidan och på höjden vid målet. */
const KAMERA = { plats: new Vector3(0, 0.95, 0.75), mal: new Vector3(0, 0.17, -1.35), halvBredd: 0.52, halvHojd: 0.62 };

async function hamta3d(adress: string, vad: string): Promise<GLTF> {
  const svar = await fetch(adress);
  if (!svar.ok) throw new Error(`3D-filen för ${vad} gick inte att hämta. Servern svarade ${svar.status}.`);
  try {
    return await new GLTFLoader().parseAsync(await svar.arrayBuffer(), '');
  } catch (fel) {
    throw new Error(`3D-filen för ${vad} är trasig. ${fel instanceof Error ? fel.message : ''}`, { cause: fel });
  }
}

function startaRitare(yta: unknown): WebGLRenderer {
  try {
    return new WebGLRenderer({ canvas: yta as never, antialias: true });
  } catch (fel) {
    throw new Error('Webbläsaren kan inte visa 3D. Prova en annan webbläsare.', { cause: fel });
  }
}

/** Kortets läge vid en tid mellan två rutor. Efter släppet ligger det kvar där spåret lämnade det. */
function kortlage({ rutor, slapp }: Provspar, tid: number): Matrix4 | null {
  const ruta = Math.min(tid, slapp ?? rutor.length - 1);
  const fran = rutor[Math.floor(ruta)]?.kort;
  if (!fran) return null;
  const till = rutor[Math.ceil(ruta)]?.kort ?? fran;
  const mellan = (a: Punkt, b: Punkt): Vector3 => new Vector3(...a).lerp(new Vector3(...b), ruta % 1);
  const langs = mellan(fran.langs, till.langs).normalize();
  const normal = mellan(fran.normal, till.normal).normalize();
  const bredd = new Vector3().crossVectors(langs, normal);
  // Spårets kort har ingen tjocklek. Det ritade lyfts till halva sin, annars sjunker det ner i filten.
  const mitt = mellan(fran.mitt, till.mitt).addScaledVector(normal, KORT.tjocklek / 2);
  return new Matrix4().makeBasis(bredd, langs, normal).setPosition(mitt);
}

export async function startaProvdockan(yta: unknown, val: Readonly<Record<string, string>>): Promise<Provsida> {
  const spar = PROVSPAR[val.rorelse as SparId];
  const [docka, bord] = await Promise.all([hamta3d(ADRESSER.docka, 'dockan'), hamta3d(ADRESSER.bord, 'bordet')]);
  const rorelse = docka.animations.find(({ name }) => name === spar.id);
  if (!rorelse) throw new Error(`3D-filen för dockan saknar rörelsen ${spar.id}.`);
  // Först när filerna är läsbara, så att ett fel i dem inte lämnar en startad ritare.
  const ritare = startaRitare(yta);

  const scen = new Scene();
  scen.background = new Color(BAKGRUND);
  const ljus = new DirectionalLight('#ffffff', 2.4);
  ljus.position.set(-1.2, 2.4, 1.8);
  const kort = new Mesh(
    new BoxGeometry(KORT.bredd, KORT.langd, KORT.tjocklek),
    new MeshStandardMaterial({ color: '#f2f1ed', roughness: 0.6 }),
  );
  kort.matrixAutoUpdate = false;
  scen.add(new HemisphereLight('#ffffff', '#3a4048', 1.6), ljus, bord.scene, docka.scene, kort);

  // three stryker punkten i eye.L. Filens eget namn ligger kvar i userData.
  const leder = new Map<string, Object3D>();
  docka.scene.traverse((del) => {
    const namn: unknown = del.userData.name;
    if (typeof namn === 'string') leder.set(namn, del);
    // Hudens gränser räknas i vilan, så en utsträckt arm kunde annars försvinna.
    del.frustumCulled = false;
  });

  const blandare = new AnimationMixer(docka.scene);
  const spelas = blandare.clipAction(rorelse).play();
  const kamera = new PerspectiveCamera(30, 1, 0.1, 10);
  kamera.position.copy(KAMERA.plats);
  kamera.lookAt(KAMERA.mal);

  const matt = yta as Rityta;
  const sista = spar.rutor.length - 1;
  let tid = 0;

  const andrade = mattvakt();

  const rita = (): void => {
    const nu = { bredd: matt.clientWidth, hojd: matt.clientHeight, tathet: Math.min(fonster.devicePixelRatio, 2) };
    // Måtten läses varje ruta, så att en ny fönsterstorlek eller zoom gäller från nästa. Ritytan och kameran ställs bara om då.
    if (andrade(nu)) {
      kamera.aspect = nu.bredd / Math.max(nu.hojd, 1);
      const halv = Math.max(KAMERA.halvHojd, KAMERA.halvBredd / kamera.aspect);
      kamera.fov = (2 * Math.atan(halv / KAMERA.plats.distanceTo(KAMERA.mal)) * 180) / Math.PI;
      kamera.updateProjectionMatrix();
      ritare.setPixelRatio(nu.tathet);
      ritare.setSize(nu.bredd, nu.hojd, false);
    }

    spelas.time = tid / spar.bilderPerSekund;
    blandare.update(0);
    const lage = kortlage(spar, tid);
    kort.visible = lage !== null;
    if (lage) kort.matrix.copy(lage);
    ritare.render(scen, kamera);
  };

  let start: number | null = null;
  // Den som har bett om mindre rörelse får första rutan. Paus kommer med sidans egna knappar.
  if (!fonster.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    ritare.setAnimationLoop((nu) => {
      const borjan = (start ??= nu);
      tid = (((nu - borjan) / 1000) * spar.bilderPerSekund) % sista;
      rita();
    });
  }
  fonster.addEventListener('resize', rita);
  rita();

  return {
    rutor: spar.rutor.length,
    stall(ruta) {
      if (!Number.isInteger(ruta) || ruta < 0 || ruta > sista) throw new RangeError(`Rutan ${ruta} finns inte. Sista rutan är ${sista}.`);
      ritare.setAnimationLoop(null);
      tid = ruta;
      rita();
    },
    punkt(led) {
      const del = leder.get(led);
      if (!del) throw new Error(`Dockan har ingen led som heter ${led}.`);
      const { x, y, z } = del.getWorldPosition(new Vector3());
      return [x, y, z];
    },
    /** 0 till 255 per färg. Bilden ritas om först, eftersom webbläsaren tömmer ytan när den har visats. */
    farg(x, y) {
      rita();
      const gl = ritare.getContext() as unknown as Ritkontext;
      const inom = (andel: number, antal: number): number => Math.min(antal - 1, Math.max(0, Math.floor(andel * antal)));
      const punkt = new Uint8Array(4);
      const rad = gl.drawingBufferHeight - 1 - inom(y, gl.drawingBufferHeight);
      gl.readPixels(inom(x, gl.drawingBufferWidth), rad, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, punkt);
      const [rod = 0, gron = 0, bla = 0] = punkt;
      return [rod, gron, bla];
    },
    minne: () => ritare.info.memory.geometries + ritare.info.memory.textures + (ritare.info.programs?.length ?? 0),
    stang() {
      ritare.setAnimationLoop(null);
      fonster.removeEventListener('resize', rita);
      blandare.stopAllAction();
      scen.traverse((del) => {
        if (!(del instanceof Mesh)) return;
        del.geometry.dispose();
        for (const material of [del.material].flat()) material.dispose();
        if (del instanceof SkinnedMesh) del.skeleton.dispose();
      });
      ritare.dispose();
    },
  };
}
