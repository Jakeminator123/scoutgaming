// Alla marker som ett enda nät: samma form i många exemplar, med valörens färg ur en gemensam bild.
import { MATT } from '@scout/innehall-bord/matt';
import {
  BufferAttribute, BufferGeometry, CanvasTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial,
  Quaternion, RepeatWrapping, SRGBColorSpace, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Niva } from '../typer.ts';
import { MARKERRADIE, MITTRADIE, ritaKant, ritaOvansida, VALORER } from './markerbild.ts';

const { radie: R, hojd: H } = MATT.marker;
/** Mitten är nedsänkt, och kanterna är fasade. I meter. */
const MITT = MITTRADIE / 1000;
const NEDSANKT = 0.00045;
const FAS = 0.0006;

/** Bilden: en rad ovansidor, och under den en remsa per valör med kanten utrullad. */
const LUFT = 4;
const REMSA = { hojd: 24, luft: 4 };

function ritaBild(niva: Niva): { bild: CanvasTexture; sida: number; hojd: number } {
  const sida = niva === 'latt' ? 192 : 320;
  const duk = document.createElement('canvas');
  duk.width = sida * VALORER.length;
  duk.height = sida + VALORER.length * (REMSA.hojd + REMSA.luft);
  const pensel = duk.getContext('2d', { alpha: false });
  if (!pensel) throw new Error('Webbläsaren kan inte rita markerna.');
  for (const [nr, valor] of VALORER.entries()) {
    pensel.save();
    pensel.beginPath();
    pensel.rect(nr * sida, 0, sida, sida);
    pensel.clip();
    pensel.translate((nr + 0.5) * sida, sida / 2);
    pensel.scale((sida / 2 - LUFT) / MARKERRADIE, (sida / 2 - LUFT) / MARKERRADIE);
    ritaOvansida(pensel, valor);
    pensel.restore();
    ritaKant(pensel, valor, 0, sida + nr * (REMSA.hojd + REMSA.luft), duk.width, REMSA.hojd + REMSA.luft);
  }
  const bild = new CanvasTexture(duk);
  bild.colorSpace = SRGBColorSpace;
  bild.wrapS = RepeatWrapping;
  bild.anisotropy = 8;
  return { bild, sida, hojd: duk.height };
}

/** En cirkel av punkter: avståndet från mitten, höjden och normalens lutning utåt. `kant` säger att punkten hör till remsan. */
type Varv = { readonly r: number; readonly y: number; readonly ut: number; readonly upp: number; readonly kant: 0 | 1 };

/** Ytan uppifrån och ner. Varje par är ett band, och ett nytt par börjar där ytan har en skarp kant. */
const BAND: readonly (readonly [Varv, Varv])[] = [
  [{ r: 0, y: H / 2 - NEDSANKT, ut: 0, upp: 1, kant: 0 }, { r: MITT - 0.0002, y: H / 2 - NEDSANKT, ut: 0, upp: 1, kant: 0 }],
  [{ r: MITT - 0.0002, y: H / 2 - NEDSANKT, ut: -0.8, upp: 0.6, kant: 0 }, { r: MITT + 0.0003, y: H / 2, ut: -0.8, upp: 0.6, kant: 0 }],
  [{ r: MITT + 0.0003, y: H / 2, ut: 0, upp: 1, kant: 0 }, { r: R - FAS, y: H / 2, ut: 0, upp: 1, kant: 0 }],
  [{ r: R - FAS, y: H / 2, ut: 0.2, upp: 0.98, kant: 0 }, { r: R, y: H / 2 - FAS, ut: 0.95, upp: 0.3, kant: 0 }],
  [{ r: R, y: H / 2 - FAS, ut: 0.95, upp: 0.3, kant: 1 }, { r: R, y: FAS - H / 2, ut: 0.95, upp: -0.3, kant: 1 }],
  [{ r: R, y: FAS - H / 2, ut: 0.95, upp: -0.3, kant: 1 }, { r: R - FAS, y: -H / 2, ut: 0.2, upp: -0.98, kant: 1 }],
  [{ r: R - FAS, y: -H / 2, ut: 0, upp: -1, kant: 0 }, { r: 0, y: -H / 2, ut: 0, upp: -1, kant: 0 }],
];

function byggMarker(delar: number): BufferGeometry {
  const lagen: number[] = [];
  const normaler: number[] = [];
  const uv: number[] = [];
  const kanter: number[] = [];
  const index: number[] = [];
  for (const band of BAND) {
    const forsta = kanter.length;
    for (const { r, y, ut, upp, kant } of band) {
      for (let i = 0; i <= delar; i++) {
        const vinkel = (i / delar) * Math.PI * 2;
        const [cos, sin] = [Math.cos(vinkel), Math.sin(vinkel)];
        lagen.push(cos * r, y, sin * r);
        normaler.push(cos * ut, upp, sin * ut);
        // På ovansidan är uv läget i cirkeln, -1 till 1. På kanten är det varvet och höjden, 0 till 1.
        uv.push(kant ? i / delar : (cos * r) / R, kant ? y / H + 0.5 : (-sin * r) / R);
        kanter.push(kant);
      }
    }
    for (let i = 0; i < delar; i++) {
      const a = forsta + i;
      const b = a + delar + 1;
      if (band[0].r > 0) index.push(a, a + 1, b);
      if (band[1].r > 0) index.push(a + 1, b + 1, b);
    }
  }
  const form = new BufferGeometry();
  form.setAttribute('position', new BufferAttribute(new Float32Array(lagen), 3));
  form.setAttribute('normal', new BufferAttribute(new Float32Array(normaler), 3));
  form.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  form.setAttribute('kant', new BufferAttribute(new Float32Array(kanter), 1));
  form.setIndex(index);
  return form;
}

export type Markernat = {
  readonly nat: InstancedMesh;
  /** `valor` är numret i VALORER. */
  skriv(nr: number, lage: Vector3, vridning: number, lutning: number, valor: number): void;
  klar(antal: number): void;
  slapp(): void;
};

export function skapaMarkernat(niva: Niva, antal: number): Markernat {
  const form = byggMarker(niva === 'latt' ? 18 : 28);
  const valorer = new InstancedBufferAttribute(new Float32Array(antal), 1).setUsage(DynamicDrawUsage);
  form.setAttribute('valor', valorer);
  const { bild, sida, hojd } = ritaBild(niva);
  const radie = (sida / 2 - LUFT) / sida;
  const remsa = REMSA.hojd + REMSA.luft;
  const material = new MeshStandardMaterial({ map: bild, color: 0xd2d2d2, roughness: 0.44, envMapIntensity: 0.9 });
  material.onBeforeCompile = (program: WebGLProgramParametersWithUniforms) => {
    program.vertexShader = program.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float valor;\nattribute float kant;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec2 iRutan = uv * ${radie.toFixed(5)} + .5;
        vec2 ovan = vec2((valor + iRutan.x) / ${VALORER.length}., 1. - ${(sida / hojd).toFixed(5)} * (1. - iRutan.y));
        vec2 runt = vec2(uv.x, 1. - (${sida}. + (valor + 1. - uv.y) * ${remsa}.) / ${hojd}.);
        vMapUv = kant > .5 ? runt : ovan;`);
  };
  material.customProgramCacheKey = () => `salong-marker-${niva}`;
  const nat = new InstancedMesh(form, material, antal);
  nat.instanceMatrix.setUsage(DynamicDrawUsage);
  nat.name = 'markerna';
  nat.castShadow = nat.receiveShadow = true;
  nat.frustumCulled = false;
  nat.count = 0;
  const matris = new Matrix4();
  const runt = new Quaternion();
  const snett = new Quaternion();
  const helt = new Vector3(1, 1, 1);
  const upp = new Vector3(0, 1, 0);
  const tvars = new Vector3(1, 0, 0);
  return {
    nat,
    skriv(nr, lage, vridning, lutning, valor) {
      runt.setFromAxisAngle(upp, vridning);
      if (lutning) runt.premultiply(snett.setFromAxisAngle(tvars, lutning));
      nat.setMatrixAt(nr, matris.compose(lage, runt, helt));
      valorer.setX(nr, valor);
    },
    klar(nu) {
      nat.count = nu;
      nat.instanceMatrix.needsUpdate = valorer.needsUpdate = true;
    },
    slapp() {
      form.dispose();
      material.dispose();
      bild.dispose();
      nat.dispose();
    },
  };
}
