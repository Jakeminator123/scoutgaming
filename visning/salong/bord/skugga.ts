// Mjuka skuggor direkt under det som ligger på filten. Lampans egen skuggkarta är för grov för ett kort som är tre tiondels millimeter
// tjockt, så korten och de understa markerna får varsin mörk fläck i stället. Ju högre upp saken är, desto svagare och suddigare.
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from 'three';
import { LYFT } from './lager.ts';

/** Hur långt skuggan flyttar sig per meter höjd. Lampan står framför och till vänster om bordet. */
const KAST = { x: 0.43, z: -0.95 };
/** Vid den här höjden har fläcken tonat ut till en tredjedel, och där tar lampans egen skugga vid. */
const TONAR = 0.014;

export type Skuggor = {
  readonly nat: InstancedMesh;
  /** Skuggan av en rektangel med rundade hörn vars mitt är på `hojd` över ytan. `yta` är ytans egen höjd. En cirkel är bara hörn. */
  skriv(nr: number, x: number, z: number, vridning: number, halvBredd: number, halvDjup: number, horn: number, hojd: number, yta: number): void;
  klar(antal: number): void;
  slapp(): void;
};

export function skapaSkuggor(antal: number, styrka: number): Skuggor {
  const form = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const matt = new InstancedBufferAttribute(new Float32Array(antal * 4), 4).setUsage(DynamicDrawUsage);
  const ton = new InstancedBufferAttribute(new Float32Array(antal), 1).setUsage(DynamicDrawUsage);
  form.setAttribute('matt', matt);
  form.setAttribute('ton', ton);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 matt;attribute float ton;varying vec2 vP;varying vec4 vMatt;varying float vTon;
      void main(){vMatt=matt;vTon=ton;vP=position.xz*(matt.xy+matt.w);
      gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(vP.x,0.,vP.y,1.);}`,
    fragmentShader: `varying vec2 vP;varying vec4 vMatt;varying float vTon;
      void main(){vec2 q=abs(vP)-vMatt.xy+vMatt.z;
      float d=length(max(q,0.))+min(max(q.x,q.y),0.)-vMatt.z;
      float s=1.-smoothstep(-vMatt.w*.8,vMatt.w,d);
      gl_FragColor=vec4(0.,0.,0.,s*(.35+.65*s)*vTon);}`,
  });
  const nat = new InstancedMesh(form, material, antal);
  nat.instanceMatrix.setUsage(DynamicDrawUsage);
  nat.name = 'skuggor';
  nat.frustumCulled = false;
  nat.renderOrder = 1;
  nat.count = 0;
  const matris = new Matrix4();
  return {
    nat,
    skriv(nr, x, z, vridning, halvBredd, halvDjup, horn, hojd, yta) {
      matris.makeRotationY(vridning).setPosition(x + KAST.x * hojd, yta + LYFT.skugga, z + KAST.z * hojd);
      nat.setMatrixAt(nr, matris);
      matt.setXYZW(nr, halvBredd, halvDjup, horn, 0.0042 + hojd * 0.45);
      ton.setX(nr, styrka * Math.exp(-hojd / TONAR));
    },
    klar(nu) {
      nat.count = nu;
      nat.instanceMatrix.needsUpdate = matt.needsUpdate = ton.needsUpdate = true;
    },
    slapp() {
      form.dispose();
      material.dispose();
      nat.dispose();
    },
  };
}
