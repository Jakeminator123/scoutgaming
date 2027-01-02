// Rummet: ritaren, lamporna, ridån och golvet. Ljuset är en mjuk nyckel framifrån, en lime kant bakifrån höger och en kall bakifrån
// vänster. Källa: casino 83a6bc8, studion/entre/scen.mjs.
import { MATT } from '@scout/innehall-bord/matt';
import {
  BackSide, type Camera, CanvasTexture, CircleGeometry, Color, DoubleSide, Fog, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping,
  PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Scene, ShaderMaterial, SphereGeometry, SpotLight, WebGLRenderer,
} from 'three';
import type { Niva } from '../typer.ts';
import { LIME } from './tal.ts';

/** Nästan svart, samma i bakgrunden och dimman, så att rummet aldrig tar slut. */
const MORKT = 0x07080a;

/** Hur starkt varje ljus lyser, 1 är som vanligt. Filmen på startsidan tänder dem ett i taget. */
export type Ljus = { nyckel: number; lime: number; kall: number; fyll: number; miljo: number; rida: number; kantglod: number };

export type Grund = {
  readonly ritare: WebGLRenderer;
  readonly scen: Scene;
  readonly kamera: PerspectiveCamera;
  readonly ljus: Ljus;
  /** Ytan i CSS-punkter och hur många bildpunkter det går på var och en. */
  storlek(bredd: number, hojd: number, tathet: number): void;
  /** Ritar genom rummets kamera, eller genom en egen. */
  rita(genom?: Camera): void;
  /** Lämnar tillbaka allt grafikminne, också det som andra delar har lagt i scenen. */
  slapp(): void;
};

function skapaMiljo(ritare: WebGLRenderer, scen: Scene): { slapp(): void } {
  const rum = new Scene();
  rum.background = new Color(0x0b0d0f);
  const lampa = (farg: number, styrka: number, bredd: number, hojd: number, x: number, y: number, z: number): void => {
    const nat = new Mesh(new PlaneGeometry(bredd, hojd), new MeshBasicMaterial({ color: new Color(farg).multiplyScalar(styrka), side: DoubleSide }));
    nat.position.set(x, y, z);
    nat.lookAt(0, 0, 0);
    rum.add(nat);
  };
  lampa(0xfff1e0, 9, 3, 1.2, -1.5, 4, 4);
  lampa(0xdfe8ff, 4, 1, 4, -5, 1.5, 1);
  lampa(LIME, 5, 0.5, 5, 4.5, 1.5, -3);
  lampa(0xffffff, 3, 5, 0.3, 0, 4.4, -2);
  const raknare = new PMREMGenerator(ritare);
  const mal = raknare.fromScene(rum, 0.03);
  raknare.dispose();
  for (const nat of rum.children as Mesh<PlaneGeometry, MeshBasicMaterial>[]) {
    nat.geometry.dispose();
    nat.material.dispose();
  }
  scen.environment = mal.texture;
  return { slapp: () => mal.dispose() };
}

/** Ridån: en kula runt allt, med veck, ett svagt ljus bakom dealern och en strimma lime till höger. */
function skapaRida(): Mesh<SphereGeometry, ShaderMaterial> {
  const nat = new Mesh(new SphereGeometry(7, 48, 32), new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: { uTon: { value: new Color(LIME) }, uStyrka: { value: 1 } },
    vertexShader: 'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 v;uniform vec3 uTon;uniform float uStyrka;
      float br(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}
      void main(){vec3 d=normalize(v);float x=atan(d.x,-d.z),y=d.y;
      float veck=smoothstep(.0,.35,abs(fract(x*13.)-.5)*2.);
      float mitt=exp(-x*x*1.5)*exp(-pow(y-.02,2.)*5.);
      vec3 c=vec3(.018,.021,.024)+vec3(.115,.128,.132)*mitt*(.55+.45*veck)*uStyrka;
      c+=uTon*uStyrka*.10*exp(-pow((x-.62)*2.6,2.))*exp(-pow(y,2.)*4.)*(.4+.6*veck);
      c*=smoothstep(-.42,-.08,y)*.85+.15;
      c+=(br(gl_FragCoord.xy)-.5)/255.;gl_FragColor=vec4(c,1.);}`,
  }));
  nat.position.set(0, 0.25, -0.6);
  nat.renderOrder = -1;
  nat.name = 'rida';
  return nat;
}

/** Golvet är mörkt under bordet och tonar ut mot ridån. */
function skapaGolv(): Mesh<CircleGeometry, MeshStandardMaterial> {
  const ton = document.createElement('canvas');
  ton.width = ton.height = 256;
  const pensel = ton.getContext('2d');
  if (!pensel) throw new Error('Webbläsaren kan inte rita golvet.');
  const fall = pensel.createRadialGradient(128, 128, 0, 128, 128, 128);
  fall.addColorStop(0.35, '#fff');
  fall.addColorStop(1, '#000');
  pensel.fillStyle = fall;
  pensel.fillRect(0, 0, 256, 256);
  const nat = new Mesh(
    new CircleGeometry(5, 48),
    new MeshStandardMaterial({ color: 0x0b0d0f, roughness: 0.45, metalness: 0.2, transparent: true, alphaMap: new CanvasTexture(ton) }),
  );
  nat.rotation.x = -Math.PI / 2;
  nat.position.y = -MATT.golv.underFilten - 0.1;
  nat.name = 'golv';
  return nat;
}

/** Kastar om webbläsaren saknar 3D. Då är inget kvar att släppa. */
export function skapaGrund(duk: HTMLCanvasElement, niva: Niva): Grund {
  const ritare = new WebGLRenderer({ canvas: duk, antialias: true, powerPreference: 'high-performance' });
  ritare.toneMapping = NeutralToneMapping;
  ritare.toneMappingExposure = 1.08;
  ritare.shadowMap.enabled = true;
  ritare.shadowMap.type = PCFSoftShadowMap;
  const latt = niva === 'latt';

  const scen = new Scene();
  scen.background = new Color(MORKT);
  scen.fog = new Fog(MORKT, 2.6, 7.5);
  const kamera = new PerspectiveCamera(30, 1, 0.02, 20);
  const miljo = skapaMiljo(ritare, scen);

  const nyckel = new SpotLight(0xfff6ee, 12, 7, 0.5, 0.85, 1.6);
  nyckel.position.set(-0.75, 1.75, 0.55);
  nyckel.target.position.set(0, 0.12, -1.5);
  nyckel.castShadow = true;
  nyckel.shadow.mapSize.setScalar(latt ? 1024 : 2048);
  nyckel.shadow.bias = -0.0004;
  nyckel.shadow.normalBias = 0.012;
  nyckel.shadow.camera.near = 0.6;
  nyckel.shadow.camera.far = 5;
  const lime = new SpotLight(LIME, 9, 5, 0.42, 1, 1.6);
  lime.position.set(0.82, 0.12, -3.2);
  lime.target.position.set(0.02, 0.5, -1.68);
  lime.castShadow = !latt;
  // En grov karta ger mjuka kanter på filten och är billigare. Grövre än så här ger prickar av ljus vid näsan och på händerna.
  lime.shadow.mapSize.setScalar(512);
  lime.shadow.bias = -0.0006;
  lime.shadow.normalBias = 0.01;
  lime.shadow.camera.near = 0.4;
  lime.shadow.camera.far = 4;
  const kall = new SpotLight(0xd4e2ff, 9, 5, 0.42, 1, 1.6);
  kall.position.set(-1.15, 0.12, -2.95);
  kall.target.position.set(0, 0.5, -1.68);
  const himmel = new HemisphereLight(0xe9eefc, 0x1a1510, 0.42);
  /** Ljuset som studsar upp från filten mot dealern. */
  const studs = new PointLight(0xfff3e6, 0.8, 2.2, 1.4);
  studs.position.set(0, 0.22, -0.75);
  const rida = skapaRida();
  const golv = skapaGolv();
  scen.add(rida, golv, studs, nyckel, nyckel.target, lime, lime.target, kall, kall.target, himmel);

  const ljus: Ljus = { nyckel: 1, lime: 1, kall: 1, fyll: 1, miljo: 1, rida: 1, kantglod: 1 };
  return {
    ritare, scen, kamera, ljus,
    storlek(bredd, hojd, tathet) {
      ritare.setPixelRatio(tathet);
      ritare.setSize(bredd, hojd, false);
      kamera.aspect = bredd / hojd;
    },
    rita(genom = kamera) {
      nyckel.intensity = 12 * ljus.nyckel;
      lime.intensity = 9 * ljus.lime;
      kall.intensity = 9 * ljus.kall;
      himmel.intensity = 0.42 * ljus.fyll;
      studs.intensity = 0.8 * ljus.fyll;
      scen.environmentIntensity = 0.62 * ljus.miljo;
      rida.material.uniforms.uStyrka!.value = ljus.rida;
      ritare.render(scen, genom);
    },
    slapp() {
      scen.traverse((del) => {
        const { geometry, material } = del as Partial<Mesh>;
        geometry?.dispose();
        for (const ett of [material ?? []].flat()) {
          for (const varde of Object.values(ett)) if (varde && typeof varde === 'object' && 'isTexture' in varde) (varde as CanvasTexture).dispose();
          ett.dispose();
        }
      });
      miljo.slapp();
      ritare.dispose();
      ritare.forceContextLoss();
    },
  };
}
