// Material och bilder för hjulet, bordet under det och kulan. Alla läser `yta` ur hörnen (svarv.ts): ljuset i vrån, strävheten och
// glöden. Därför räcker få material och få anrop.
import {
  Color, type IUniform, MeshPhysicalMaterial, type MeshPhysicalMaterialParameters, MeshStandardMaterial, Vector2, Vector3,
} from 'three';
import { LIME } from '../rum/tal.ts';
import type { Niva } from '../typer.ts';
import { skapaFibrer } from './fibrer.ts';
import { KULRADIE } from './profil.ts';
import { RADER, ritaSiffror, SPALTER } from './siffror.ts';
import { malaSpegling, SPEGELSTYRKA } from './spegling.ts';
import { ritaTra } from './tra.ts';

/** En täckning mellan 0 och 1 blir en skarp kant också när kameran står närmare än bilden räcker till. `uv` mäts i bildpunkter. */
export const SKARP = /* glsl */ `
  float skarpare(vec2 uv) { return 1. / clamp(max(length(dFdx(uv)), length(dFdy(uv))), .14, 1.); }`;

const PAR = /* glsl */ `
  varying vec3 vYta, vPlats, vLage; varying vec2 vRuta;
  uniform vec3 uLime, uKula;
  // Hur mycket av lampan som når fram, för en yta som räknar ut sin skugga själv.
  float lampljus = 1.;
  ${SKARP}`;

/** Vrån tar både det mjuka ljuset och speglingen. Utan det lyser skåror som borde vara svarta. Kulan skymmer det som den ligger mot. */
const VRA = /* glsl */ `
  vec3 motKulan = (viewMatrix * vec4(uKula, 1.)).xyz + vViewPosition;
  float kulskugga = clamp(dot(geometryNormal, normalize(motKulan)), 0., 1.) * min(1., ${(KULRADIE ** 2).toExponential(3)} / dot(motKulan, motKulan));
  float ambientOcclusion = vYta.x * (1. - kulskugga);
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  reflectedLight.directDiffuse *= mix(1., ambientOcclusion, .45);
  reflectedLight.directSpecular *= lampljus * smoothstep(.15, .7, ambientOcclusion);
  float spegelskugga = computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), ambientOcclusion, material.roughness);
  reflectedLight.indirectSpecular *= spegelskugga;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= spegelskugga;
    clearcoatSpecularDirect *= smoothstep(.15, .7, ambientOcclusion);
  #endif`;

/** Siffrorna på ringen, och rutan som vann: den lyser i lime med mörk siffra. Former utan siffra har `uv` utanför bilden. */
const SIFFERKOD = /* glsl */ `
  vec2 rutor = vRuta * vec2(${SPALTER}., ${RADER}.);
  float siffra = texture2D(uSiffror, vRuta).r;
  siffra = clamp((siffra - .5) * skarpare(vRuta * vec2(textureSize(uSiffror, 0))) + .5, 0., 1.) * step(vRuta.x, 1.);
  float fack = floor(rutor.x) + ${SPALTER}. * (${RADER - 1}. - floor(rutor.y));
  float vann = uVinst.y * step(abs(fack - uVinst.x), .5) * step(vRuta.x, 1.);
  diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.86, .82, .72), siffra), mix(uLime, vec3(.01), siffra), vann);
  totalEmissiveRadiance += uLime * vann * .75 * (1. - siffra);`;

/** Svarvspåren: tunna ringar runt axeln, lite ljusare och lite strävare om vartannat. De syns bara på nära håll. */
const SVARVKOD = /* glsl */ `
  float ut = length(vLage.xz);
  float ringar = texture2D(uFibrer, vec2(ut * 19., .31)).b + texture2D(uFibrer, vec2(ut * 7., .67)).a - 1.05;
  diffuseColor.rgb *= 1. + ringar * .2;
  roughnessFactor = clamp(roughnessFactor + ringar * .08, .2, 1.);`;

/** Lädret: fina korn, lite ojämnt slitet, och en söm längs insidan. `vRuta` är meter längs kanten och tvärs över den. */
const LADERKOD = /* glsl */ `
  vec4 korn = texture2D(uFibrer, vRuta * 15.);
  float moln = texture2D(uFibrer, vRuta * vec2(1.7, 4.1)).a - .5;
  normal = normalize(normal + (viewMatrix * vec4(korn.r - .5, 0., korn.g - .5, 0.)).xyz * .34);
  diffuseColor.rgb *= .62 + korn.b * .55 + moln * .35;
  roughnessFactor = clamp(roughnessFactor + moln * .3, .2, 1.);`;

export type Tillagg = { readonly namn: string; readonly uniforms?: Record<string, IUniform>; readonly par?: string; readonly kod?: string };

export type Hjulmaterial = ReturnType<typeof skapaMaterial>;

export function skapaMaterial(niva: Niva) {
  const bilder = { siffror: ritaSiffror(niva), tra: ritaTra(), spegling: malaSpegling(), fibrer: skapaFibrer() };
  /** Kulans mitt i rummet, för skuggan under den. */
  const uKula = { value: new Vector3(0, -9, 0) };
  /** Facket som vann och hur starkt det lyser. */
  const uVinst = { value: new Vector2(-1, 0) };
  const uLime = { value: new Color(LIME) };

  /** Lägger till det som alla ytor vid hjulet har gemensamt, och `kod` som är ytans egen. */
  function medYta<M extends MeshStandardMaterial>(material: M, { namn, uniforms, par = '', kod = '' }: Tillagg): M {
    material.name = namn;
    material.onBeforeCompile = (program) => {
      Object.assign(program.uniforms, { uLime, uKula }, uniforms);
      program.vertexShader = program.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 yta; varying vec3 vYta, vPlats, vLage; varying vec2 vRuta;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vYta = yta; vRuta = uv; vLage = position; vPlats = (modelMatrix * vec4(position, 1.)).xyz;`);
      program.fragmentShader = program.fragmentShader
        .replace('#include <common>', `#include <common>\n${PAR}${par}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          roughnessFactor = min(1., roughnessFactor * vYta.y);
          totalEmissiveRadiance += uLime * vYta.z;
          ${kod}`)
        .replace('#include <aomap_fragment>', VRA);
    };
    material.customProgramCacheKey = () => `hjul-${namn}`;
    return material;
  }
  const blankt = (val: MeshPhysicalMaterialParameters, styrka = 1) => ({ envMap: bilder.spegling, envMapIntensity: SPEGELSTYRKA * styrka, ...val });

  const fibrer = { uniforms: { uFibrer: { value: bilder.fibrer } }, par: 'uniform sampler2D uFibrer;' };
  const ytor = {
    /** Trä under blank lack. Träet blänker knappt själv: det gör lacken, och då behåller träet sin djupa färg. */
    lack: medYta(niva === 'full'
      ? new MeshPhysicalMaterial(blankt({ map: bilder.tra, roughness: 0.55, specularIntensity: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }, 0.72))
      : new MeshStandardMaterial(blankt({ map: bilder.tra, roughness: 0.16 })), { namn: 'lack' }),
    stal: medYta(new MeshStandardMaterial(blankt({ color: 0xdfe1dc, metalness: 1, roughness: 0.14 })), { namn: 'stal' }),
    /** Nummerringen, fackens botten och knopparna. Färgen kommer ur hörnen. */
    emalj: medYta(new MeshStandardMaterial(blankt({ vertexColors: true, roughness: 0.26 }, 0.7)), {
      namn: 'emalj', uniforms: { uSiffror: { value: bilder.siffror }, uVinst },
      par: 'uniform sampler2D uSiffror; uniform vec2 uVinst;', kod: SIFFERKOD,
    }),
    /** Svarvad metall: fina spår runt axeln, som drar ut speglingen till strålar från mitten. */
    svarvat: medYta(new MeshPhysicalMaterial(blankt({
      color: 0x9da19f, metalness: 1, roughness: 0.34, anisotropy: 0.8, anisotropyRotation: Math.PI / 2,
    })), {
      namn: 'svarvat', ...fibrer, kod: SVARVKOD,
    }),
    lader: medYta(new MeshStandardMaterial(blankt({ color: 0x17181a, roughness: 0.46 }, 0.6)), { namn: 'lader', ...fibrer, kod: LADERKOD }),
    /** Kulan. Högre brytning än plast, så att blänket syns mot det vita. */
    elfenben: medYta(new MeshPhysicalMaterial(blankt({ color: 0xcfc5b0, roughness: 0.12, ior: 1.9 })), { namn: 'elfenben' }),
  };
  return {
    ...ytor, bilder, medYta, uKula, uVinst,
    slapp() {
      for (const ett of [...Object.values(ytor), ...Object.values(bilder)]) ett.dispose();
    },
  };
}
