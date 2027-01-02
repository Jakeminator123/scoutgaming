// Sargen runt filten: limelinjen, den stoppade läderkanten, metallisten, träet med sina räfflor och foten. Allt är tvärsnitt som dras
// längs filtens kontur. Mot dealern smalnar lädret av till en låg rak list, så att sargen och listen är ett enda stycke.
import { MATT } from '@scout/innehall-bord/matt';
import { type BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { LIME, mellan } from '../rum/tal.ts';
import type { Niva } from '../typer.ts';
import { foga } from './foga.ts';
import { filtkontur, halvcirkel, type Snittpunkt, svep } from './kontur.ts';
import type { Bordsfarger } from './svepfarg.ts';
import { skapaNarv } from './yta.ts';

/** Limelinjen är en låg rundad list, så att den syns också där kameran ser den nästan från sidan. */
const LIMELIST: readonly Snittpunkt[] = [
  [0.0002, -0.001], [0.0003, 0.0009], [0.0008, 0.0016], [0.0014, 0.0018], [0.002, 0.0016], [0.0025, 0.0009], [0.0026, -0.001],
];

/** Lädret längs bågen, inifrån och ut. Punkt 8 är toppen på kedern, den tunna strängen i sömmen. */
const LADER_BAGE: readonly Snittpunkt[] = [
  [0.0038, -0.003], [0.004, 0.003], [0.0054, 0.01], [0.009, 0.0162], [0.0144, 0.0203], [0.0186, 0.0221], [0.0205, 0.0211],
  [0.022, 0.0238], [0.0238, 0.0248], [0.0256, 0.024], [0.0271, 0.0219], [0.0292, 0.0239], [0.0355, 0.0262], [0.045, 0.0265],
  [0.0545, 0.0242], [0.0637, 0.0184], [0.0703, 0.0099], [0.0738, -0.0006], [0.0742, -0.0112], [0.0714, -0.0213], [0.0652, -0.0284], [0.056, -0.032],
];
/** Samma punkter i listen mot dealern. */
const LADER_RAK: readonly Snittpunkt[] = [
  [0.0038, -0.003], [0.004, 0.0002], [0.0044, 0.0016], [0.0052, 0.0026], [0.0066, 0.0032], [0.0086, 0.0034], [0.01, 0.0034],
  [0.0112, 0.0035], [0.0126, 0.0035], [0.014, 0.0035], [0.0154, 0.0035], [0.0174, 0.0035], [0.0205, 0.0035], [0.024, 0.0034],
  [0.0272, 0.0029], [0.03, 0.0018], [0.032, 0], [0.0332, -0.003], [0.0336, -0.008], [0.0334, -0.015], [0.0322, -0.024], [0.03, -0.032],
];
const KEDER = 8;
/** Under lädret ligger allt så här mycket längre in på dealerns sida. */
const RAK_IN = 0.026;
const LIST_OVER: readonly Snittpunkt[] = [
  [0.056, -0.0318], [0.0548, -0.033], [0.0544, -0.0345], [0.0544, -0.0372], [0.0536, -0.0384], [0.051, -0.0388],
];
const TRA: readonly Snittpunkt[] = [[0.051, -0.0388], [0.0496, -0.066], [0.0468, -0.1], [0.0425, -0.132]];
const LIST_UNDER: readonly Snittpunkt[] = [
  [0.0425, -0.132], [0.0436, -0.1328], [0.044, -0.1342], [0.0438, -0.1362], [0.0426, -0.1374], [0.012, -0.138],
];
/** Foten är en egen mindre halvcirkel, så långt in att den bara syns när kameran står lågt. */
const FOT = { mittX: MATT.filt.mitt[0], mittZ: MATT.filt.mitt[2] + 0.03, radie: 0.46, rak: MATT.filt.bakkant + 0.05, horn: 0.14 };
const FOTSNITT: readonly Snittpunkt[] = [[0.16, -0.136], [0.07, -0.17], [0.02, -0.24], [0, -0.36], [0, -1.02], [0.03, -1.05], [0.03, -1.16]];

const inat = (snitt: readonly Snittpunkt[]) => (bage: number): readonly Snittpunkt[] =>
  snitt.map(([ut, y]) => [ut - RAK_IN * (1 - bage), y]);
const lader = (bage: number): readonly Snittpunkt[] =>
  LADER_BAGE.map(([ut, y], i) => [mellan(LADER_RAK[i]![0], ut, bage), mellan(LADER_RAK[i]![1], y, bage)]);

/** Riktningen längs konturen i kamerans rum, ur hur långt det är längs den. */
const LANGS = 'vec3 langs = normalize(dFdx(vBordUv.x) * dFdx(-vViewPosition) + dFdy(vBordUv.x) * dFdy(-vViewPosition));';

/** `vBordUv` är meter: längs sargen, och tvärs över räknat från kedern. */
const LADERKOD = /* glsl */ `
    vec4 narv = texture2D(uNarv, vBordUv * 41.);
    float moln = texture2D(uTyg, vBordUv * vec2(3.1, 5.3)).a - .5;
    ${LANGS}
    vec3 tvars = normalize(cross(normal, langs));
    vec2 lut = (narv.rg * 2. - 1.) * .36 * (.35 + .65 * vBage);
    diffuseColor.rgb *= .62 + narv.b * .76 + moln * .3;
    roughnessFactor += moln * .14 - (narv.b - .45) * .2;

    // Fåran på var sida om kedern, och ett stygn i varje steg bredvid den. Långt bort blir stygnen en svag linje.
    float tvarsOm = abs(vBordUv.y);
    diffuseColor.rgb *= 1. - .62 * vBage * exp(-pow((tvarsOm - .0032) / .0011, 2.));
    float bildpunkt = length(fwidth(vBordUv));
    vec2 stygn = vec2((fract(vBordUv.x / .0068) - .5) * .0068, tvarsOm - .0068);
    float d = length(vec2(max(abs(stygn.x) - .0017, 0.), stygn.y)) - .00052;
    float trad = mix(clamp(.5 - d / max(bildpunkt, .00005), 0., 1.), smoothstep(.0016, 0., abs(stygn.y)) * .3, smoothstep(.0012, .0034, bildpunkt));
    trad *= smoothstep(.35, .8, vBage);
    float hal = exp(-pow(max(abs(d) - .0001, 0.) / .0005, 2.)) * (1. - trad) * vBage;
    diffuseColor.rgb = mix(diffuseColor.rgb * (1. - .5 * hal), uTrad * (.75 + .5 * smoothstep(.0005, -.0005, stygn.y)), trad);
    roughnessFactor = mix(roughnessFactor, .8, trad);
    lut *= 1. - trad;
    normal = normalize(normal + langs * lut.x + tvars * lut.y);

    // Limelinjen lyser upp lädrets insida, närmast filten.
    float insida = max(vBord.y, 0.) * vBage + length(max(vBord.y, 0.)) * 3. * (1. - vBage);
    float inat = smoothstep(-.016, -.03, vBordUv.y);
    totalEmissiveRadiance += uLime * uGlod * .035 * exp(-insida / .007) * inat + svepljus() * .5;`;

/** Hur bred en stav i träet är. */
const STAV = 0.0102;
/**
 * Räfflor som halva stavar bredvid varandra, med en mörk fog emellan. Varje stav har sin egen ton och sina egna ådror. Blir en stav
 * smalare än några bildpunkter tonas den ut till sitt medelvärde, för annars flimrar räfflorna när kameran rör sig.
 */
const TRAKOD = /* glsl */ `
    float stav = vBordUv.x / ${STAV};
    float nara = smoothstep(.42, .14, fwidth(stav));
    float x = fract(stav) * 2. - 1.;
    float nr = mix(.5, fract(sin(floor(stav) * 12.9898) * 43758.5453), nara);
    ${LANGS}
    normal = normalize(normal * mix(1., sqrt(1. - x * x * .8), nara) + langs * x * .86 * nara);
    float ader = texture2D(uTyg, vec2(vBordUv.x * 21. + nr, vBordUv.y * 2.1 + nr * 7.)).a;
    vec3 valnot = mix(vec3(.17, .125, .095), vec3(.33, .245, .18), ader) * (.76 + nr * .48);
    diffuseColor.rgb = valnot * sveptFarg(uTonTra) * 1.7 * mix(.74, 1. - .9 * smoothstep(.7, 1., abs(x)), nara);
    // Lädret hänger ut över träet och skymmer lampan närmast.
    diffuseColor.rgb *= mix(.28, 1., smoothstep(.0, .05, vBordUv.y)) * mix(1., .72, smoothstep(.07, .094, vBordUv.y));
    totalEmissiveRadiance += svepljus() * .5;`;

export type Sargdel = { readonly grupp: Object3D; tick(): void; slapp(): void };

/** `glod` är hur starkt limelinjen runt filten lyser. `ram` är ramen runt fickan, som är av samma metall som listerna. */
export function skapaSarg(niva: Niva, farger: Bordsfarger, tyg: Texture, glod: { value: number }, ram: BufferGeometry): Sargdel {
  const delar = niva === 'latt' ? 48 : 96;
  const kontur = filtkontur(delar);
  const narv = skapaNarv();

  const lime = new MeshStandardMaterial({ color: LIME, emissive: LIME, roughness: 0.5, fog: false });
  const skinn = new MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.47 });
  farger.lagg(skinn, 'lader', { uNarv: { value: narv }, uTyg: { value: tyg }, uTrad: { value: new Color('#5d6740') }, uGlod: glod },
    'uniform sampler2D uNarv, uTyg; uniform vec3 uTrad; uniform float uGlod;', LADERKOD);
  const metall = new MeshStandardMaterial({ color: 0x74797e, metalness: 1, roughness: 0.34 });
  const tra = new MeshStandardMaterial({ roughness: 0.42 });
  farger.lagg(tra, 'tra', { uTyg: { value: tyg }, uTonTra: farger.ton('tra') }, 'uniform sampler2D uTyg; uniform vec3 uTonTra[3];', TRAKOD);
  const mork = new MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.6 });

  const nat: readonly (readonly [namn: string, form: BufferGeometry, material: MeshStandardMaterial])[] = [
    ['limelinje', svep(kontur, () => LIMELIST), lime],
    ['lader', svep(kontur, lader, KEDER), skinn],
    ['metall', foga([svep(kontur, inat(LIST_OVER)), svep(kontur, inat(LIST_UNDER)), ram]), metall],
    ['tra', svep(kontur, inat(TRA)), tra],
    ['fot', svep(halvcirkel(FOT, delar / 2), () => FOTSNITT), mork],
  ];
  const grupp = new Group();
  for (const [namn, form, material] of nat) {
    const del = new Mesh(form, material);
    del.name = namn;
    del.castShadow = namn === 'lader';
    del.receiveShadow = namn !== 'limelinje';
    grupp.add(del);
  }
  return {
    grupp,
    tick: () => void (lime.emissiveIntensity = 0.82 * glod.value),
    slapp() {
      for (const [, form, material] of nat) {
        form.dispose();
        material.dispose();
      }
      narv.dispose();
    },
  };
}
