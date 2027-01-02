// Kulan som den syns: en elfenbensvit kula, och ett kort ljust spår efter den när den går så fort att ögat inte hinner med.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, ShaderMaterial } from 'three';
import { klamp } from '../rum/tal.ts';
import type { Niva } from '../typer.ts';
import type { Kullage } from './kula.ts';
import type { Hjulmaterial } from './material.ts';
import { KULRADIE } from './profil.ts';
import { svarva } from './svarv.ts';

/** Så länge är slutaren öppen: spåret är sträckan som kulan går på den tiden. */
const SLUTARE = 1 / 26;
/** Farten där spåret börjar synas och där det är som starkast, i radianer per sekund. */
const SYNS = 2.6;
const STARKAST = 7.5;
const BITAR = 24;
type Sparvarde = 'uVinkel' | 'uLangd' | 'uRadie' | 'uHojd' | 'uStyrka';

/** Ett platt band längs cirkeln. Hur långt och var det ligger räknas i grafikkortet. */
function byggSparet(): Mesh<BufferGeometry, ShaderMaterial> {
  const lagen = new Float32Array((BITAR + 1) * 2 * 3);
  const index: number[] = [];
  for (let i = 0; i <= BITAR; i++) {
    lagen.set([i / BITAR, -1, 0, i / BITAR, 1, 0], i * 6);
    if (i < BITAR) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const form = new BufferGeometry();
  form.setAttribute('position', new BufferAttribute(lagen, 3));
  form.setIndex(index);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    uniforms: {
      uVinkel: { value: 0 }, uLangd: { value: 0 }, uRadie: { value: 0 }, uHojd: { value: 0 }, uStyrka: { value: 0 },
      uTon: { value: new Color('#f1e9d8') },
    },
    vertexShader: /* glsl */ `
      uniform float uVinkel, uLangd, uRadie, uHojd;
      varying vec2 v;
      void main() {
        v = position.xy;
        float vinkel = uVinkel - uLangd * v.x;
        float r = uRadie + v.y * ${KULRADIE.toFixed(5)} * .92;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(cos(vinkel) * r, uHojd, sin(vinkel) * r, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uStyrka;
      uniform vec3 uTon;
      varying vec2 v;
      void main() {
        float tvars = 1. - v.y * v.y;
        gl_FragColor = vec4(uTon * uStyrka * tvars * pow(1. - v.x, 1.6), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const nat = new Mesh(form, material);
  // Formen får sin plats i skuggaren, så kanterna som three räknar med stämmer inte.
  nat.frustumCulled = false;
  return nat;
}

export type Kulan = {
  /** Ligger i hjulets mitt. */
  readonly grupp: Group;
  /** Ställer kulan. `fart` är hur fort den går runt, i radianer per sekund. */
  stall(lage: Readonly<Kullage>, fart: number): void;
  slapp(): void;
};

export function skapaKulan(niva: Niva, { elfenben, uKula }: Hjulmaterial): Kulan {
  const bitar = niva === 'latt' ? 10 : 16;
  const halv = Array.from({ length: bitar + 1 }, (_, i): readonly [number, number] => {
    const vinkel = (Math.PI * i) / bitar - Math.PI / 2;
    return [i === 0 || i === bitar ? 0 : Math.cos(vinkel) * KULRADIE, Math.sin(vinkel) * KULRADIE];
  });
  const kula = new Mesh(svarva(halv, { delar: bitar * 2 }), elfenben);
  kula.castShadow = true;
  const spar = byggSparet();
  const { uVinkel, uLangd, uRadie, uHojd, uStyrka } = spar.material.uniforms as Record<Sparvarde, { value: number }>;
  const grupp = new Group();
  grupp.add(kula, spar);
  return {
    grupp,
    stall({ vinkel, radie, hojd }, fart) {
      kula.position.set(Math.cos(vinkel) * radie, hojd, Math.sin(vinkel) * radie);
      uKula.value.addVectors(kula.position, grupp.position);
      const styrka = klamp((Math.abs(fart) - SYNS) / (STARKAST - SYNS));
      spar.visible = styrka > 0;
      if (!spar.visible) return;
      uVinkel.value = vinkel;
      uLangd.value = fart * SLUTARE;
      uRadie.value = radie;
      uHojd.value = hojd;
      uStyrka.value = styrka * 0.85;
    },
    slapp() {
      kula.geometry.dispose();
      spar.geometry.dispose();
      spar.material.dispose();
    },
  };
}
