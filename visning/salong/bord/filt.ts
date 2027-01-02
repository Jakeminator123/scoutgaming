// Filten med trycket i tyget. Väven, trycket, skuggan intill sargen och fältet som lyser räknas i samma skuggare, så att trycket
// ser ut att sitta i tråden och inte ovanpå den.
import { slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import {
  BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, type Object3D, ShapeUtils, type Texture, Vector2, Vector3, Vector4,
} from 'three';
import type { Rorelser } from '../rum/rorelse.ts';
import { mellan, mjuk } from '../rum/tal.ts';
import type { Niva, Tryckplats, Trycksort } from '../typer.ts';
import { FICKA } from './ficka.ts';
import { type Banpunkt, filtkontur, HORNRADIE, rektangelkontur } from './kontur.ts';
import type { Bordsfarger } from './svepfarg.ts';
import { FALT, KANAL, ritaTryck, TRYCKRUTA } from './tryck.ts';
import { TRADAR } from './yta.ts';

/** Så bred är en tråd i väven, i meter. */
const TRADBREDD = 0.00078;
/** Ett andetag i fältet som lyser, in eller ut, och hur lång tid det tar att tändas och slockna. I sekunder. */
const ANDETAG = 1.2;
const TANDTID = 0.35;

/** Filten som en platt form med hål för fickan. */
function byggFilt(kontur: readonly Banpunkt[]): BufferGeometry {
  const runt = (punkter: readonly Banpunkt[]): Vector2[] => punkter.slice(0, -1).map(({ x, z }) => new Vector2(x, -z));
  const utsida = runt(kontur).toReversed();
  const hal = runt(rektangelkontur(FICKA.x, FICKA.z, FICKA.bredd, FICKA.djup, FICKA.horn, 3));
  const trianglar = ShapeUtils.triangulateShape(utsida, [hal]);
  const punkter = [...utsida, ...hal];
  const lagen = new Float32Array(punkter.length * 3);
  const normaler = new Float32Array(punkter.length * 3);
  for (const [i, { x, y }] of punkter.entries()) {
    lagen.set([x, 0, -y], i * 3);
    normaler.set([0, 1, 0], i * 3);
  }
  const form = new BufferGeometry();
  form.setAttribute('position', new BufferAttribute(lagen, 3));
  form.setAttribute('normal', new BufferAttribute(normaler, 3));
  form.setIndex(trianglar.flat());
  return form;
}

const tal = (x: number): string => x.toFixed(5);
const vek = (...x: readonly number[]): string => `vec${x.length}(${x.map(tal).join(', ')})`;

const FILTPAR = /* glsl */ `
  uniform sampler2D uTyg, uTryck;
  uniform vec3 uTonFilt[3], uTonTryck[3], uVikt;
  uniform vec4 uFalt[2];
  uniform vec2 uFalthorn, uFaltljus;
  uniform float uGlod;
  // Avstånd till en rektangel med rundade hörn, mindre än noll inuti.
  float tillRuta(vec2 p, vec2 halv, float horn) {
    vec2 q = abs(p) - halv + horn;
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - horn;
  }
  // Den mjuka skuggan runt något som står på filten.
  float fotskugga(vec2 p, vec2 mitt, vec2 langs, vec2 halv, float mjukt) {
    vec2 q = p - mitt;
    return exp(-max(tillRuta(vec2(dot(q, langs), dot(q, vec2(-langs.y, langs.x))), halv, .004), 0.) / mjukt);
  }`;

function filtkod(): string {
  const { mitt, radie, bakkant } = MATT.filt;
  const { fot, langd, bredd } = MATT.sko;
  const bakat = new Vector2(fot.bak[0] - fot.motSpelarna[0], fot.bak[2] - fot.motSpelarna[2]).normalize();
  const skomitt = [(fot.motDealern[0] + fot.bak[0]) / 2, (fot.motDealern[2] + fot.bak[2]) / 2] as const;
  const slask = slaskmitt(MATT);
  const vriden = (slask.vridning * Math.PI) / 180;
  return /* glsl */ `
    vec2 p = vBord.xz;
    vec3 tonFilt = sveptFarg(uTonFilt), tonTryck = sveptFarg(uTonTryck);

    // Väven. Molnen ligger snett mot varandra i olika storlek, så att inget mönster syns upprepas.
    vec4 vav = texture2D(uTyg, p * ${tal(1 / (TRADAR * TRADBREDD))});
    float moln = texture2D(uTyg, mat2(.8, .6, -.6, .8) * p * 5.3).a + texture2D(uTyg, mat2(.6, -.8, .8, .6) * p * 23.).a - 1.;
    vec2 lut = (vav.rg * 2. - 1.) * .9;
    normal = normalize((viewMatrix * vec4(lut.x, 1., lut.y, 0.)).xyz);

    // Hur långt det är in från kanten, med filtens rundade hörn.
    vec2 in2 = vec2(${tal(radie)} - distance(p, ${vek(mitt[0], mitt[2])}), p.y - ${tal(bakkant)});
    vec2 horn = ${tal(HORNRADIE)} - in2;
    float kant = ${tal(HORNRADIE)} - length(max(horn, 0.)) - min(max(horn.x, horn.y), 0.);
    float ficka = tillRuta(p - ${vek(FICKA.x, FICKA.z)}, ${vek(FICKA.bredd / 2, FICKA.djup / 2)}, ${tal(FICKA.horn)});

    vec2 iTrycket = (p - ${vek(TRYCKRUTA.vanster, TRYCKRUTA.bort)}) / ${vek(TRYCKRUTA.bredd, TRYCKRUTA.djup)};
    float tackning = dot(texture2D(uTryck, vec2(iTrycket.x, 1. - iTrycket.y)).rgb, uVikt);
    // Nyckelljuset är varmt och limeljuset gult, så en grå filt blir brun om den inte börjar lite kall.
    vec3 tyg = tonFilt * vec3(.6, .63, .7) * (1. + moln * .16);
    diffuseColor.rgb = mix(tyg, tonTryck * .84, tackning) * (.16 + vav.b * 1.78);

    // Tyg blir ljusare när man ser det längs ytan. Lampan över bordet ger en pöl av ljus framför dealern som faller av mot sargen.
    diffuseColor.rgb *= 1. + .5 * pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);
    float pol = smoothstep(.8, .0, length((p - vec2(0., -1.1)) * vec2(1., 1.45)));
    diffuseColor.rgb *= mix(mix(.34, 1.3, pol), 1., tackning * .6);
    float skugga = 1. - .58 * exp(-max(in2.x, 0.) / .02);
    skugga *= 1. - .3 * exp(-max(in2.y, 0.) / .006);
    skugga *= 1. - .5 * exp(-max(ficka, 0.) / .005);
    skugga *= 1. - .6 * fotskugga(p, ${vek(...skomitt)}, ${vek(bakat.x, bakat.y)}, ${vek(langd / 2, bredd / 2)}, .012);
    skugga *= 1. - .5 * fotskugga(p, ${vek(slask.mitt[0], slask.mitt[2])}, ${vek(Math.cos(vriden), -Math.sin(vriden))},
      ${vek(MATT.slask.bredd / 2, MATT.slask.djup / 2)}, .009);
    diffuseColor.rgb *= skugga;

    // Skenet från limelinjen runt filten, och från fältet som lyser.
    vec3 sken = uLime * uGlod * (.05 * exp(-max(kant, 0.) / .0045) + .009 * exp(-max(kant, 0.) / .026));
    for (int i = 0; i < 2; i++) {
      float d = tillRuta(p - uFalt[i].xy, uFalt[i].zw, uFalthorn[i]);
      float inuti = smoothstep(.001, -.002, d);
      float ramen = .8 * exp(-d * d / .000005);
      float utanfor = .17 * exp(-max(d, 0.) / .012) * (1. - inuti);
      float innanfor = (.2 * exp(min(d, 0.) / .009) + .018) * inuti;
      sken += uLime * uFaltljus[i] * (ramen + utanfor + innanfor);
    }
    totalEmissiveRadiance += sken * (.55 + vav.b) + svepljus();`;
}

export type Filtdel = {
  readonly nat: Object3D;
  tryck(sort: Trycksort, sekunder: number): void;
  lys(plats: Tryckplats | null): void;
  tick(dt: number): void;
  slapp(): void;
};

/** `glod` är hur starkt limelinjen runt filten lyser. */
export function skapaFilt(niva: Niva, farger: Bordsfarger, tyg: Texture, rorelser: Rorelser, glod: { value: number }): Filtdel {
  const tryck = ritaTryck(niva);
  const vikt = { value: new Vector3() };
  const falt = { value: [new Vector4(), new Vector4()] };
  const falthorn = { value: new Vector2() };
  const faltljus = { value: new Vector2() };
  const form = byggFilt(filtkontur(niva === 'latt' ? 48 : 96));
  const material = new MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.35 });
  farger.lagg(material, 'filt', {
    uTyg: { value: tyg }, uTryck: { value: tryck }, uTonFilt: farger.ton('filt'), uTonTryck: farger.ton('tryck'), uVikt: vikt,
    uFalt: falt, uFalthorn: falthorn, uFaltljus: faltljus, uGlod: glod,
  }, FILTPAR, filtkod());
  const nat = new Mesh(form, material);
  nat.name = 'filt';
  nat.receiveShadow = true;

  const fran = new Vector3();
  const mal = new Vector3();
  /** Trycket som fältet hör till. Ljuset tonas bort tillsammans med det. */
  const horTill: ['x' | 'y' | 'z', 'x' | 'y' | 'z'] = ['x', 'x'];
  let lyser = false;
  let tant = 0;
  let klocka = 0;
  /** Det fält som lyste innan får slockna i sin egen takt, från så starkt som det var. */
  let slocknarFran = 0;
  let slocknat = 1;
  return {
    nat,
    tryck(sort, sekunder) {
      fran.copy(vikt.value);
      mal.set(0, 0, 0);
      if (sort !== 'tomt') mal[KANAL[sort]] = 1;
      void rorelser.kor('tryck', sekunder, (t) => void vikt.value.lerpVectors(fran, mal, mjuk(t)));
    },
    lys(plats) {
      const nytt = plats && FALT[plats];
      if (nytt && lyser && falt.value[0]!.x === nytt.mitt[0] && falt.value[0]!.y === nytt.mitt[2]) return;
      if (faltljus.value.x > 0) {
        falt.value[1]!.copy(falt.value[0]!);
        falthorn.value.y = falthorn.value.x;
        horTill[1] = horTill[0];
        slocknarFran = faltljus.value.x;
        slocknat = 0;
      }
      lyser = Boolean(nytt);
      tant = klocka = 0;
      if (!nytt) return;
      falt.value[0]!.set(nytt.mitt[0], nytt.mitt[2], nytt.halvBredd, nytt.halvDjup);
      falthorn.value.x = nytt.horn;
      horTill[0] = plats === 'plats' ? KANAL.blackjack : plats === 'ante' || plats === 'spela' ? KANAL.trekort : KANAL.baccarat;
    },
    tick(dt) {
      klocka += dt;
      tant = lyser ? Math.min(1, tant + dt / TANDTID) : 0;
      slocknat = Math.min(1, slocknat + dt / TANDTID);
      const andas = mellan(1, 0.5, 0.5 - 0.5 * Math.cos((klocka * Math.PI) / ANDETAG));
      faltljus.value.set(mjuk(tant) * andas * vikt.value[horTill[0]], slocknarFran * (1 - mjuk(slocknat)) * vikt.value[horTill[1]]);
    },
    slapp() {
      form.dispose();
      material.dispose();
      tryck.dispose();
    },
  };
}
