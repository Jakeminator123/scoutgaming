// Spelar in dockan för en film: samma docka, bord, ljus och kamera som i scenen, men utan bakgrund. Bara i webbläsaren.
//
// Filmen läggs över bordet och korten i scenen (filmyta.ts). Det som står framför henne är därför ett hål i bilden: bordet, korten
// i skon och slasken, och kortet hon håller i. Hennes skugga på bordet följer med som delvis täckt svart.
import type { Fyrhorning } from '@scout/innehall-bord/format';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import type { Stallning } from '@scout/innehall-rigg/bakfil';
import {
  CustomBlending, DstAlphaFactor, type Material, Mesh, MeshBasicMaterial, NeutralToneMapping, type Object3D, OneFactor, OneMinusSrcAlphaFactor,
  PCFSoftShadowMap, PerspectiveCamera, Scene, ShadowMaterial, Texture, WebGLRenderer, ZeroFactor,
} from 'three';
import { laddaBord } from './bord.ts';
import { laddaDocka } from './docka.ts';
import { skapaKortlager } from './kortlager.ts';
import { NIVAER, stallKamera } from './scen.ts';
import { skapaStudio } from './studio.ts';
import { skapaTillbehor } from './tillbehor.ts';
import { type Scendel, type Tillbehorsval, webb } from './typer.ts';

export type Inspelning = {
  /** Rutan som RGBA, den översta raden först. Färgen är gånger täckningen. `kort` är kortet hon håller i. */
  ruta(stallning: Stallning, kort: Fyrhorning | null): Uint8Array;
  stang(): void;
};

/** Scenens exponering, se skapaGrund i scen.ts. Ändras den ena ändras den andra. */
const EXPONERING = 0.7;
/** Så mycket mörkare blir filten där hennes skugga är helt tät. Resten är ljuset från de andra lamporna. */
const SKUGGA = 0.33;
/** Hålen ritas före allt annat, så att det som är bakom dem aldrig ritas. */
const FORST = -1;

/** Det av grafiken som läser bilden. */
type Grafik = {
  readonly RGBA: number;
  readonly UNSIGNED_BYTE: number;
  isContextLost(): boolean;
  readPixels(x: number, y: number, bredd: number, hojd: number, form: number, typ: number, till: Uint8Array): void;
};

const naten = (rot: Object3D): Mesh[] => {
  const nat: Mesh[] = [];
  rot.traverse((del) => {
    if (del instanceof Mesh) nat.push(del);
  });
  return nat;
};

/** Grafikkortet har den nedersta raden först. */
function vand(rader: Uint8Array, bredd: number): Uint8Array {
  const ut = new Uint8Array(rader.length);
  for (let fran = 0, till = rader.length - bredd * 4; till >= 0; fran += bredd * 4, till -= bredd * 4) ut.set(rader.subarray(fran, fran + bredd * 4), till);
  return ut;
}

/** `docka` och `bord` är adresserna till 3D-filerna. Nekas med en mening som går att visa, och då är inget kvar att stänga. */
export async function skapaInspelning(val: {
  docka: string; bord: string; bild: { bredd: number; hojd: number }; tillbehor: Tillbehorsval;
}): Promise<Inspelning> {
  const { bild: { bredd, hojd } } = val;
  let ritare: WebGLRenderer;
  try {
    ritare = new WebGLRenderer({ canvas: webb.document.createElement('canvas') as never, alpha: true, antialias: true });
  } catch (fel) {
    throw new Error('Webbläsaren kan inte visa 3D. Prova en annan webbläsare.', { cause: fel });
  }
  ritare.setDrawingBufferSize(bredd, hojd, 1);
  ritare.toneMapping = NeutralToneMapping;
  ritare.toneMappingExposure = EXPONERING;
  ritare.shadowMap.enabled = true;
  ritare.shadowMap.type = PCFSoftShadowMap;

  const scen = new Scene();
  const kamera = new PerspectiveCamera(30, 1, 0.1, 30);
  stallKamera(kamera, { bredd, hojd }, MATT.kamera);

  const halet = new MeshBasicMaterial({ colorWrite: false });
  const skuggan = new ShadowMaterial({ opacity: SKUGGA, depthWrite: false });
  /** Delarna och materialen, i den ordning de ska lämnas tillbaka. */
  const delar: Scendel[] = [{ slapp: () => ritare.dispose() }, { slapp: () => halet.dispose() }, { slapp: () => skuggan.dispose() }];
  const lagg = <D extends Scendel>(del: D): D => {
    delar.push(del);
    return del;
  };
  const stang = (): void => {
    for (const del of delar.splice(0).toReversed()) del.slapp();
  };
  /** Nätet hindrar sikten men syns inte och ger ingen skugga. Dess eget material lämnas tillbaka först, så att delen kan ta bort det. */
  const gorHal = (nat: Mesh): void => {
    const eget = nat.material as Material;
    nat.material = halet;
    nat.renderOrder = FORST;
    nat.castShadow = false;
    lagg({ slapp: () => void (nat.material = eget) });
  };

  try {
    // Bara lamporna. Fonden och golvet syns först när studion visas.
    lagg(skapaStudio(ritare, scen, NIVAER.dator.skugga));

    const fore = new Set(scen.children);
    lagg(await laddaBord(scen, val.bord, BORDEN[0]));
    for (const nat of scen.children.filter((del) => !fore.has(del)).flatMap(naten)) {
      // Trycket ligger på filten och har ingen egen form.
      if ((nat.material as Material).transparent) {
        nat.visible = false;
        continue;
      }
      gorHal(nat);
      const skuggad = new Mesh(nat.geometry, skuggan);
      skuggad.receiveShadow = true;
      nat.add(skuggad);
      lagg({ slapp: () => skuggad.removeFromParent() });
    }

    const tillbehor = lagg(skapaTillbehor(scen));
    const utan = new Set(scen.children);
    tillbehor.byt(val.tillbehor);
    for (const nat of scen.children.filter((del) => !utan.has(del)).flatMap(naten)) {
      const plast = nat.material as Material;
      if (!plast.transparent) {
        gorHal(nat);
        continue;
      }
      // Plasten är ingen kant utan en ton över det som är bakom den. Scenen ritar den själv, så här tonar den bara henne.
      plast.premultipliedAlpha = true;
      plast.blending = CustomBlending;
      [plast.blendSrc, plast.blendDst] = [DstAlphaFactor, OneMinusSrcAlphaFactor];
      [plast.blendSrcAlpha, plast.blendDstAlpha] = [ZeroFactor, OneFactor];
    }

    const bilden = new Texture();
    lagg({ slapp: () => bilden.dispose() });
    const innan = new Set(scen.children);
    const kortet = lagg(skapaKortlager(scen, bilden));
    for (const nat of scen.children.filter((del) => !innan.has(del)).flatMap(naten)) gorHal(nat);

    const figur = lagg(await laddaDocka(scen, val.docka));

    const gl = ritare.getContext() as unknown as Grafik;
    const rader = new Uint8Array(bredd * hojd * 4);
    return {
      ruta(stallning, kort) {
        figur.stall(stallning);
        kortet.lagg({ kort: [], losa: kort ? [{ motiv: null, horn: kort }] : [] });
        ritare.render(scen, kamera);
        // Läses i samma anrop: webbläsaren tömmer ytan när den har visats.
        gl.readPixels(0, 0, bredd, hojd, gl.RGBA, gl.UNSIGNED_BYTE, rader);
        if (gl.isContextLost()) throw new Error('Webbläsaren tappade 3D-bilden. Filma igen.');
        return vand(rader, bredd);
      },
      stang,
    };
  } catch (fel) {
    stang();
    throw fel;
  }
}
