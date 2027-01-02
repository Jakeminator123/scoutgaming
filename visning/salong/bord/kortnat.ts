// Alla kort som ett enda nät: samma form i många exemplar. Varje exemplar säger sitt läge, vilken framsida det har och hur böjt det är.
// Böjningen går längs kortets långsida och räknas på grafikkortet, också när skuggan ritas.
import { MATT } from '@scout/innehall-bord/matt';
import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshDepthMaterial, MeshStandardMaterial,
  type Quaternion, RGBADepthPacking, Vector3, type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Niva } from '../typer.ts';
import { BAKRUTA, BLANKRUTA, FORSTA, ritaKortbild, RUTSTEG } from './kortbild.ts';

const { bredd: B, hojd: H, horn: HORN, tjocklek: T } = MATT.kort;
/** Raka bitar i varje hörn, och skivor på mitten så att böjningen blir rund. */
const HORNBITAR = 3;
const SKIVOR = 8;
/** Vilken sida en punkt hör till, för skuggaren. */
const SIDA = { fram: 0, bak: 1, kant: 2 } as const;

/** Halva bredden vid varje skiva, från kortets överkant till dess underkant. */
function skivorna(): readonly { z: number; halv: number; ut: number; langs: number }[] {
  const hornet = Array.from({ length: HORNBITAR + 1 }, (_, i) => {
    const vinkel = (i / HORNBITAR) * (Math.PI / 2);
    return { z: -H / 2 + HORN * (1 - Math.cos(vinkel)), halv: B / 2 - HORN * (1 - Math.sin(vinkel)), ut: Math.sin(vinkel), langs: -Math.cos(vinkel) };
  });
  const mitten = Array.from({ length: SKIVOR - 1 }, (_, i) => ({ z: (-H / 2 + HORN) * (1 - (2 * (i + 1)) / SKIVOR), halv: B / 2, ut: 1, langs: 0 }));
  return [...hornet, ...mitten, ...hornet.toReversed().map((rad) => ({ ...rad, z: -rad.z, langs: -rad.langs }))];
}

function byggKort(): BufferGeometry {
  const rader = skivorna();
  const lagen: number[] = [];
  const normaler: number[] = [];
  const uv: number[] = [];
  const sidor: number[] = [];
  const index: number[] = [];
  const punkt = (x: number, y: number, z: number, n: readonly [number, number, number], sida: number): number => {
    lagen.push(x, y, z);
    normaler.push(...n);
    // Baksidan ses från andra hållet, så dess vänster är framsidans höger.
    uv.push(0.5 + (sida === SIDA.bak ? -x : x) / B, 0.5 - z / H);
    return sidor.push(sida) - 1;
  };
  for (const [sida, y] of [[SIDA.fram, T / 2], [SIDA.bak, -T / 2]] as const) {
    const par = rader.map(({ z, halv }) => [punkt(-halv, y, z, [0, Math.sign(y), 0], sida), punkt(halv, y, z, [0, Math.sign(y), 0], sida)] as const);
    for (const [i, [a, b]] of par.slice(0, -1).entries()) {
      const [c, d] = par[i + 1]!;
      if (y > 0) index.push(a, c, b, b, c, d);
      else index.push(a, b, c, b, d, c);
    }
  }
  // Kanten runt om, ett varv från överkanten längs höger sida och tillbaka längs vänster.
  const varv = [...rader.map((rad) => ({ ...rad, sida: 1 })), ...rader.toReversed().map((rad) => ({ ...rad, sida: -1 }))];
  const kant = varv.map(({ z, halv, ut, langs, sida }) => {
    const n = [ut * sida, 0, langs] as const;
    return [punkt(halv * sida, T / 2, z, n, SIDA.kant), punkt(halv * sida, -T / 2, z, n, SIDA.kant)] as const;
  });
  for (const [i, [a, b]] of kant.entries()) {
    const [c, d] = kant[(i + 1) % kant.length]!;
    index.push(a, c, b, b, c, d);
  }
  const form = new BufferGeometry();
  form.setAttribute('position', new BufferAttribute(new Float32Array(lagen), 3));
  form.setAttribute('normal', new BufferAttribute(new Float32Array(normaler), 3));
  form.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  form.setAttribute('sida', new BufferAttribute(new Float32Array(sidor), 1));
  form.setIndex(index);
  return form;
}

const tal = (x: number): string => x.toFixed(6);
const INNAN = '#include <common>\nattribute vec2 ruta;\nattribute float boj;\nattribute float sida;';
/** Kortets ändar hänger och mitten är högst, så ett böjt kort som landar går aldrig ner i filten. */
const LAGE = `#include <begin_vertex>
  float andel = position.z / ${tal(H / 2)};
  transformed.y += boj * (1. - andel * andel);`;
/**
 * En kant som kameran ser snett längs med är bara en tiondels bildpunkt bred. Dess djup blir då så osäkert att den lyser igenom korten
 * ovanför, som prickar. Den viks ihop till ingenting i stället, längs kortets böj. Kanterna som vetter mot kameran ritas som vanligt.
 */
const VIK = `
  if (sida > 1.5) {
    mat4 tillKameran = modelViewMatrix * instanceMatrix;
    vec3 blick = normalize((tillKameran * vec4(transformed, 1.)).xyz);
    if (dot((tillKameran * vec4(objectNormal, 0.)).xyz, blick) > -.6) transformed.y += ${tal(T / 2)} - position.y;
  }`;
const NORMAL = `#include <beginnormal_vertex>
  objectNormal.z += objectNormal.y * boj * position.z * ${tal(2 / (H / 2) ** 2)};
  objectNormal = normalize(objectNormal);`;
const BILD = `#include <uv_vertex>
  vec2 cell = sida < .5 ? ruta : sida < 1.5 ? vec2(${BAKRUTA.kolumn}., ${BAKRUTA.rad}.) : vec2(${BLANKRUTA.kolumn}., ${BLANKRUTA.rad}.);
  vec2 iRutan = mix(vec2(${tal(FORSTA.u0)}, ${tal(FORSTA.v0)}), vec2(${tal(FORSTA.u1)}, ${tal(FORSTA.v1)}), uv);
  vMapUv = iRutan + cell * vec2(${tal(RUTSTEG.u)}, ${tal(RUTSTEG.v)});`;

export type Kortnat = {
  readonly nat: InstancedMesh;
  skriv(nr: number, lage: Vector3, vridning: Quaternion, skala: number, kolumn: number, rad: number, boj: number): void;
  klar(antal: number): void;
  slapp(): void;
};

export function skapaKortnat(niva: Niva, antal: number): Kortnat {
  const form = byggKort();
  const ruta = new InstancedBufferAttribute(new Float32Array(antal * 2), 2).setUsage(DynamicDrawUsage);
  const boj = new InstancedBufferAttribute(new Float32Array(antal), 1).setUsage(DynamicDrawUsage);
  form.setAttribute('ruta', ruta);
  form.setAttribute('boj', boj);
  const bild = ritaKortbild(niva);
  const material = new MeshStandardMaterial({ map: bild, color: 0xd9dbe0, roughness: 0.5, envMapIntensity: 0.7 });
  material.onBeforeCompile = (program: WebGLProgramParametersWithUniforms) => {
    program.vertexShader = program.vertexShader
      .replace('#include <common>', INNAN)
      .replace('#include <uv_vertex>', BILD)
      .replace('#include <beginnormal_vertex>', NORMAL)
      .replace('#include <begin_vertex>', LAGE + VIK);
    // Limeljuset står lågt bakom bordet och speglas rakt mot spelaren. Med full glans blir ett platt kort grönt när det passerar.
    program.fragmentShader = program.fragmentShader
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= .35;');
  };
  material.customProgramCacheKey = () => 'salong-kort';
  const djup = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  djup.onBeforeCompile = (program: WebGLProgramParametersWithUniforms) => {
    program.vertexShader = program.vertexShader.replace('#include <common>', INNAN).replace('#include <begin_vertex>', LAGE);
  };
  djup.customProgramCacheKey = () => 'salong-kort-djup';
  const nat = new InstancedMesh(form, material, antal);
  nat.instanceMatrix.setUsage(DynamicDrawUsage);
  nat.customDepthMaterial = djup;
  nat.name = 'korten';
  nat.castShadow = nat.receiveShadow = true;
  // Korten flyttar sig, och three räknar bara ut gränserna en gång.
  nat.frustumCulled = false;
  nat.count = 0;
  const matris = new Matrix4();
  const storlek = new Vector3();
  return {
    nat,
    skriv(nr, lage, vridning, skala, kolumn, rad, bojning) {
      nat.setMatrixAt(nr, matris.compose(lage, vridning, storlek.setScalar(skala)));
      ruta.setXY(nr, kolumn, rad);
      boj.setX(nr, bojning);
    },
    klar(nu) {
      nat.count = nu;
      nat.instanceMatrix.needsUpdate = ruta.needsUpdate = boj.needsUpdate = true;
    },
    slapp() {
      form.dispose();
      material.dispose();
      djup.dispose();
      bild.dispose();
      nat.dispose();
    },
  };
}
