// Fotot som filmen börjar med: dealern själv, tagen rakt framifrån utan perspektiv, så att en punkt på ansiktet ligger på samma ställe
// i fotot som i rummet. Källa: casino 83a6bc8, studion/entre/film.mjs, där fotot är en fil.
import {
  Color, HalfFloatType, LinearSRGBColorSpace, Mesh, OrthographicCamera, PlaneGeometry, ShaderMaterial, type Texture, Vector3, WebGLRenderTarget,
} from 'three';
import type { Grund } from '../rum/grund.ts';
import { LIME } from '../rum/tal.ts';
import type { Dealer } from '../typer.ts';

/** Fotots sida i meter. Huvudet, halsen och lite av axlarna ryms. */
export const FOTOSIDA = 0.34;
/** Så långt framför huvudets mitt hänger fotot. */
const FRAMFOR = 0.13;

export const fotomitt = (dealer: Dealer): Vector3 => new Vector3(dealer.huvud[0], dealer.huvud[1] - 0.012, dealer.huvud[2] + FRAMFOR);

/**
 * Tar fotot. Allt utom dealern och lamporna göms så länge, och rummet ser likadant ut efteråt. Kantljusen är släckta: de skulle sitta kvar i
 * fotot som streck när nätet vrids.
 */
export function fotografera(grund: Grund, dealer: Dealer, sida: number): WebGLRenderTarget {
  const { ritare, scen, ljus } = grund;
  const mitt = fotomitt(dealer);
  const halv = FOTOSIDA / 2;
  const kamera = new OrthographicCamera(-halv, halv, halv, -halv, 0.05, 4);
  kamera.position.set(mitt.x, mitt.y, mitt.z + 1.4);
  kamera.lookAt(mitt);
  const mal = new WebGLRenderTarget(sida, sida, { type: HalfFloatType, samples: 4, generateMipmaps: true });
  const { background, fog } = scen;
  const gomda = scen.children.filter((del) => del.visible && del !== dealer.grupp && !('isLight' in del) && del.type !== 'Object3D');
  for (const del of gomda) del.visible = false;
  const fore = { ...dealer.sken };
  const ljusfore = { ...ljus };
  Object.assign(ljus, { nyckel: 0.9, lime: 0, kall: 0, fyll: 1.5, miljo: 0.8 });
  Object.assign(dealer.sken, { riv: -9, holo: 0, jamn: 0.5 });
  dealer.tick(0);
  scen.background = new Color(0x565c5e);
  scen.fog = null;
  ritare.setRenderTarget(mal);
  grund.rita(kamera);
  ritare.setRenderTarget(null);
  scen.background = background;
  scen.fog = fog;
  Object.assign(dealer.sken, fore);
  Object.assign(ljus, ljusfore);
  dealer.tick(0);
  for (const del of gomda) del.visible = true;
  return mal;
}

/** Så blir en bildpunkt i fotot ett suddigt, grått foto av okänt ursprung. */
const FOTOFARG = `
  float brus(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}
  vec3 tillGra(vec3 c){return vec3(dot(c,vec3(.3,.59,.11)));}`;

/** Fotot på sin skiva. Linjen går uppifrån och ned: först läser den, sedan ger den skärpa och färg. */
export function skapaFotoskiva(foto: Texture) {
  const uniforms = {
    f: { value: foto }, uRutor: { value: 12 }, uSvep: { value: 1.1 }, uSkarp: { value: 0 }, uFarg: { value: 0 }, uSyns: { value: 0 },
    uTid: { value: 0 }, uLinje: { value: 0 }, uLime: { value: new Color().setHex(LIME, LinearSRGBColorSpace) },
  };
  const nat = new Mesh(new PlaneGeometry(FOTOSIDA, FOTOSIDA), new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 v;uniform sampler2D f;uniform float uRutor,uSvep,uFarg,uSkarp,uSyns,uTid,uLinje;uniform vec3 uLime;${FOTOFARG}
      void main(){
        float last=step(uSvep,v.y);
        vec2 ruta=(floor(v*uRutor)+.5)/uRutor;
        vec3 skarp=texture2D(f,v).rgb;
        float grov=tillGra(textureLod(f,ruta,log2(512./uRutor)).rgb).r;
        vec3 trist=vec3(.014+grov*.5)*(.94+.1*brus(ruta+floor(uTid*9.)*.01));
        trist*=.86+.14*step(.05,min(fract(v.x*uRutor),fract(v.y*uRutor)));
        vec3 laddad=mix(tillGra(skarp)*.92,skarp,uFarg>1.5?last:uFarg);
        vec3 c=mix(trist,laddad,max(last,uSkarp));
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float fran=v.y-uSvep;
        gl_FragColor.rgb+=uLime*uLinje*(exp(-abs(fran)*260.)+exp(-abs(fran)*20.)*.3*step(0.,fran));
        vec2 e=abs(v-.5)*2.;
        gl_FragColor.a=uSyns*smoothstep(1.,.985,max(e.x,e.y));
      }`,
  }));
  nat.renderOrder = 5;
  return { nat, uniforms };
}
