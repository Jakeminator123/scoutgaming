// Ritaren och kameran. Bilden ritas när något har ändrats och aldrig i en slinga.
import type { Kamera } from '@scout/innehall-bord/format';
import { kameraram } from '@scout/innehall-bord/geometri';
import {
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  NeutralToneMapping,
  PCFSoftShadowMap,
  PerspectiveCamera,
  RGBADepthPacking,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { utsnitt, type Ytmatt } from './platser.ts';
import { type Narbild, type Niva, type Rityta, webb } from './typer.ts';

/** `skugga` är skuggbildens sida i punkter, och `tathet` högsta antalet bildpunkter per CSS-punkt. */
export const NIVAER: Readonly<Record<Niva, { readonly skugga: number; readonly tathet: number }>> = {
  dator: { skugga: 2048, tathet: 2 },
  telefon: { skugga: 1024, tathet: 2 },
  enkel: { skugga: 0, tathet: 1 },
};

/** Ställer kameran som bordets kamera står, med synfältet som ytan behöver. */
export function stallKamera(kamera: PerspectiveCamera, yta: Ytmatt, k: Kamera): void {
  const { lage, fram, hoger, upp } = kameraram(k);
  const bakat = new Vector3(...fram).negate();
  kamera.position.set(...lage);
  kamera.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...hoger), new Vector3(...upp), bakat));
  kamera.fov = utsnitt(yta, k).synfalt;
  kamera.aspect = yta.bredd / yta.hojd;
  kamera.updateProjectionMatrix();
  kamera.updateMatrixWorld();
}

export type Grund = {
  readonly ritare: WebGLRenderer;
  readonly scen: Scene;
  /** Ytans mått nu, eller null medan ytan inte syns. */
  matt(): Ytmatt | null;
  rita(): void;
  /** Skuggan räknas om vid nästa ritning. Kör den när ett nät som ger skugga har kommit till eller flyttats. */
  nySkugga(): void;
  /** Ritar en bild och räknar den, skuggan medräknad. Noll medan ytan inte syns. */
  ritning(): { readonly trianglar: number; readonly ritanrop: number };
  /** Som i dörren: flera rutor med egna kameror i stället för bordets, och null ger den tillbaka. Ritar genast. */
  narbilder(las: (() => readonly Narbild[]) | null): void;
  minne(): number;
  stang(): void;
};

/** Grafikens inställningar för hur en bild läses in. */
type Bildlasning = {
  readonly UNPACK_FLIP_Y_WEBGL: number;
  readonly UNPACK_PREMULTIPLY_ALPHA_WEBGL: number;
  pixelStorei(vad: number, varde: boolean): void;
};

function startaRitare(yta: Rityta): WebGLRenderer {
  try {
    return new WebGLRenderer({ canvas: yta as never, antialias: true, powerPreference: 'high-performance' });
  } catch (fel) {
    throw new Error('Webbläsaren kan inte visa 3D. Prova en annan webbläsare.', { cause: fel });
  }
}

/**
 * Ritar samma scen i varje ruta och lämnar resten av ytan genomskinlig. Ritarens inställningar är efteråt som de var, så att nästa
 * bild kan vara bordets.
 */
function ritaRutor(ritare: WebGLRenderer, scen: Scene, kamera: PerspectiveCamera, yta: Ytmatt, bilder: readonly Narbild[]): void {
  const tackning = ritare.getClearAlpha();
  ritare.setClearAlpha(0);
  ritare.clear();
  ritare.setClearAlpha(tackning);
  // Utan gränsen hade varje ruta tömt hela ytan.
  ritare.setScissorTest(true);
  for (const { ruta, fran, mot, synfalt } of bilder) {
    if (!(ruta.bredd > 0 && ruta.hojd > 0)) continue;
    // three räknar höjden från ytans nederkant.
    const plats = [ruta.x, yta.hojd - ruta.y - ruta.hojd, ruta.bredd, ruta.hojd] as const;
    ritare.setViewport(...plats);
    ritare.setScissor(...plats);
    kamera.position.set(...fran);
    kamera.lookAt(...mot);
    kamera.fov = synfalt;
    kamera.aspect = ruta.bredd / ruta.hojd;
    kamera.updateProjectionMatrix();
    ritare.render(scen, kamera);
  }
  ritare.setScissorTest(false);
  ritare.setViewport(0, 0, yta.bredd, yta.hojd);
}

/** `vidStorlek` körs efter varje ny storlek på ytan, när bilden är ritad. */
export function skapaGrund(val: {
  yta: Rityta;
  niva: Niva;
  kamera: Kamera;
  fel(orsak: string): void;
  vidStorlek(): void;
}): Grund {
  const { yta, niva } = val;
  const { skugga, tathet: hogstaTathet } = NIVAER[niva];
  const ritare = startaRitare(yta);
  ritare.toneMapping = NeutralToneMapping;
  // Casinos exponering för studions lampor (standarden/standard.ts). Högre bleker filten, så att Vinröd blir rosa.
  ritare.toneMappingExposure = 0.7;
  ritare.shadowMap.enabled = skugga > 0;
  ritare.shadowMap.type = PCFSoftShadowMap;
  // Skuggan räknas en gång från början, annars läser golvet en tom skuggbild. Sedan bara efter nySkugga().
  ritare.shadowMap.autoUpdate = false;
  ritare.shadowMap.needsUpdate = true;

  const scen = new Scene();
  const kamera = new PerspectiveCamera(30, 1, 0.1, 30);
  const narkamera = kamera.clone();
  let lasNarbilder: (() => readonly Narbild[]) | null = null;
  // three håller annars ett eget material för skuggan, och det går inte att lämna tillbaka.
  const skuggmaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  let satt = { bredd: 0, hojd: 0, tathet: 0 };
  let slut = false;

  const matt = (): Ytmatt | null => {
    const { clientWidth: bredd, clientHeight: hojd } = yta;
    return bredd > 0 && hojd > 0 ? { bredd, hojd } : null;
  };

  /** Måtten sätts bara när de har ändrats, eftersom det tömmer ytan. Svarar om de var nya. */
  const nyaMatt = (nu: Ytmatt): boolean => {
    const tathet = Math.min(webb.devicePixelRatio, hogstaTathet);
    if (nu.bredd === satt.bredd && nu.hojd === satt.hojd && tathet === satt.tathet) return false;
    satt = { ...nu, tathet };
    // Samma sak som setPixelRatio och setSize, men ytan töms en gång i stället för två.
    ritare.setDrawingBufferSize(nu.bredd, nu.hojd, tathet);
    stallKamera(kamera, nu, val.kamera);
    return true;
  };
  const ritaOm = (alltid: boolean): void => {
    const nu = matt();
    if (slut || !nu) return;
    const nya = nyaMatt(nu);
    if (alltid || nya) {
      if (lasNarbilder) ritaRutor(ritare, scen, narkamera, nu, lasNarbilder());
      else ritare.render(scen, kamera);
    }
    if (nya) val.vidStorlek();
  };
  const vidMatt = (): void => ritaOm(false);
  const vidTappad = (): void => {
    slut = true;
    val.fel('Webbläsaren tappade 3D-bilden. Ladda om sidan.');
  };
  const vakt = new webb.ResizeObserver(vidMatt);
  vakt.observe(yta);
  // Tätheten ändras när fönstret flyttas till en annan skärm, och då har ytan kvar sina mått.
  webb.addEventListener('resize', vidMatt);
  yta.addEventListener('webglcontextlost', vidTappad);

  const nySkugga = (): void => {
    scen.traverse((del) => {
      if (del instanceof Mesh && del.castShadow) del.customDepthMaterial = skuggmaterial;
    });
    ritare.shadowMap.needsUpdate = true;
  };

  return {
    ritare,
    scen,
    matt,
    rita: () => ritaOm(true),
    nySkugga,
    ritning() {
      const { info } = ritare;
      // three nollar annars räkningen när skuggan är ritad.
      info.autoReset = false;
      info.reset();
      nySkugga();
      ritaOm(true);
      info.autoReset = true;
      return { trianglar: info.render.triangles, ritanrop: info.render.calls };
    },
    narbilder(las) {
      lasNarbilder = las;
      ritaOm(true);
    },
    minne: () => ritare.info.memory.geometries + ritare.info.memory.textures + (ritare.info.programs?.length ?? 0),
    stang() {
      slut = true;
      vakt.disconnect();
      webb.removeEventListener('resize', vidMatt);
      yta.removeEventListener('webglcontextlost', vidTappad);
      scen.clear();
      skuggmaterial.dispose();
      // Nästa scen på samma yta får samma grafik, så inställningarna lämnas som de var från början.
      ritare.resetState();
      // De här två glömmer three, och då klagar webbläsaren när nästa scen startar.
      const gl = ritare.getContext() as unknown as Bildlasning;
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      ritare.dispose();
    },
  };
}
