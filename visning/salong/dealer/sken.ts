// Skannern, hologrammet och det jämna ljuset, lagt ovanpå ett vanligt material. Alla material på samma dealer delar samma värden.
// Källa: casino 83a6bc8, studion/entre/scen.mjs (skapaDealer).
import { Color, LinearSRGBColorSpace, type MeshStandardMaterial } from 'three';
import { LIME } from '../rum/tal.ts';
import type { Sken } from '../typer.ts';

export type Skenets = ReturnType<typeof skapaSken>;

/** Värdena som dealern visar, och `lagg` som ger dem till ett material. Kör `tick` före varje bild. */
export function skapaSken() {
  const sken: Sken = { riv: -9, kant: 1, holo: 0, jamn: 0.45, tid: 0 };
  const uniforms = {
    uRiv: { value: -9 }, uKant: { value: 1 }, uHolo: { value: 0 }, uJamn: { value: 0.45 }, uTid: { value: 0 },
    uGlod: { value: new Color().setHex(LIME, LinearSRGBColorSpace) },
  };
  return {
    sken,
    tick(): void {
      uniforms.uRiv.value = sken.riv;
      uniforms.uKant.value = sken.kant;
      uniforms.uHolo.value = sken.holo;
      uniforms.uJamn.value = sken.jamn;
      uniforms.uTid.value = sken.tid;
    },
    lagg<M extends MeshStandardMaterial>(material: M): M {
      material.onBeforeCompile = (program) => {
        Object.assign(program.uniforms, uniforms);
        program.vertexShader = program.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vVarld;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvVarld=(modelMatrix*vec4(transformed,1.)).xyz;');
        program.fragmentShader = program.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vVarld;uniform float uRiv,uHolo,uTid,uKant,uJamn;uniform vec3 uGlod;')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(vVarld.y<uRiv) discard;')
          .replace('#include <dithering_fragment>', `#include <dithering_fragment>
            // Jämnt studioljus: ytans egen färg bär bilden, och lamporna ger bara form ovanpå.
            gl_FragColor.rgb=mix(gl_FragColor.rgb,linearToOutputTexel(vec4(diffuseColor.rgb,1.)).rgb*(.93+.10*clamp(dot(normalize(vNormal),normalize(vec3(-.25,.45,.86))),0.,1.)),uJamn);
            gl_FragColor.rgb=mix(gl_FragColor.rgb,uGlod,exp(-(vVarld.y-uRiv)*70.)*uKant);
            if(uHolo>.001){
              float l=dot(gl_FragColor.rgb,vec3(.3,.59,.11));
              float f=pow(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))),1.6);
              float rad=smoothstep(.25,.6,abs(fract(vVarld.y*210.)-.5)*2.);
              float svep=exp(-pow((fract(vVarld.y*1.1+uTid*.16)-.5)*16.,2.));
              vec3 h=uGlod*(l*(.35+l*.95)+f*.55+svep*.35)*(.32+.68*rad);
              float korn=fract(sin(dot(floor(vVarld.xy*260.),vec2(12.9,78.2)))*43758.5);
              gl_FragColor.rgb=mix(gl_FragColor.rgb,h,step(korn,uHolo*1.02));
            }`);
      };
      // Utan en egen nyckel delar three programmet med ett vanligt material.
      material.customProgramCacheKey = () => 'salong-sken';
      return material;
    },
  };
}
