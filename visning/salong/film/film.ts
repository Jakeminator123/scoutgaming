// Filmen på startsidan: ett suddigt foto skannas, blir ett nät, löses upp i punkter och blir dealern i 3D, som delar ut första handen.
// Allt före given är en ren funktion av tiden, så att tidslinjen går att dra i. Källa: casino 83a6bc8, studion/entre/film.mjs.
import type { Punkt } from '@scout/innehall-bord/format';
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, LinearSRGBColorSpace, LineSegments, Mesh, MeshBasicMaterial,
  PlaneGeometry, Points, ShaderMaterial, Sphere, Vector3,
} from 'three';
import type { Bordsdel, Dealer } from '../typer.ts';
import type { Grund, Ljus } from '../rum/grund.ts';
import { LIME, andel, mellan, mjuk } from '../rum/tal.ts';
import { VYER, type Vy } from '../kamera/vyer.ts';
import { FOTOSIDA, fotografera, fotomitt, skapaFotoskiva } from './foto.ts';
import { glesa, kanter, trianglar } from './natet.ts';

export type Film = {
  /** Ställer scenen för tiden och svarar var kameran står. */
  vid(tid: number): Vy;
  /** Gömmer filmens egna delar. Rummet, bordet och dealern syns som vanligt. */
  klar(): void;
  slapp(): void;
};

/** Fotots bildpunkter, en gång på bredden och en på höjden. Lika många punkter flyger till dealerns yta. */
const KOLUMNER = 150;
const RADER = 150;
const NATPUNKTER = 430;

const blanda = (a: Punkt, b: Punkt, t: number): Punkt => [mellan(a[0], b[0], t), mellan(a[1], b[1], t), mellan(a[2], b[2], t)];
const blandaVy = (a: Vy, b: Vy, t: number): Vy => ({
  fran: blanda(a.fran, b.fran, t), mot: blanda(a.mot, b.mot, t), synfalt: mellan(a.synfalt, b.synfalt, t),
  bredd: mellan(a.bredd, b.bredd, t), upp: mellan(a.upp, b.upp, t), ned: mellan(a.ned, b.ned, t),
});

/** Ansiktsnätet på fotot: punkterna, trianglarna och linjerna, i fotots egna koordinater. */
function skapaNat(dealer: Dealer, mitt: Vector3, foto: ShaderMaterial['uniforms'][string]) {
  const moln = dealer.punkter(26_000);
  const x: number[] = [];
  const y: number[] = [];
  const djup: number[] = [];
  const halv = FOTOSIDA / 2 - 0.012;
  for (let i = 0; i < moln.lagen.length; i += 3) {
    const dx = moln.lagen[i]! - mitt.x;
    const dy = moln.lagen[i + 1]! - mitt.y;
    // Huvudets framsida och lite av halsen. Resten av kroppen hör inte till ett ansikte.
    if (moln.normaler[i + 2]! < 0.2 || moln.lagen[i + 2]! < dealer.huvud[2] - 0.02 || Math.abs(dx) > halv || dy > halv || dy < -0.125) continue;
    x.push(dx);
    y.push(dy);
    djup.push(moln.lagen[i + 2]! - dealer.huvud[2]);
  }
  const valda = glesa(x, y, NATPUNKTER);
  const n = valda.length;
  const lagen = new Float32Array(n * 3);
  const relief = new Float32Array(n);
  const uv = new Float32Array(n * 2);
  const rang = new Float32Array(n);
  let fro = 7;
  for (const [i, k] of valda.entries()) {
    lagen.set([x[k]!, y[k]!, 0.002], i * 3);
    relief[i] = djup[k]!;
    uv.set([x[k]! / FOTOSIDA + 0.5, y[k]! / FOTOSIDA + 0.5], i * 2);
    rang[i] = (fro = (fro * 16807) % 2147483647) / 2147483647;
  }
  // Långa trianglar spänner över tomrum bredvid halsen och ska bort.
  const alla = trianglar(valda.map((k) => x[k]! * 10), valda.map((k) => y[k]! * 10));
  const hornen: number[] = [];
  for (let i = 0; i < alla.length; i += 3) {
    const t = [valda[alla[i]!]!, valda[alla[i + 1]!]!, valda[alla[i + 2]!]!];
    const langst = Math.max(...t.map((p, k) => Math.hypot(x[p]! - x[t[(k + 1) % 3]!]!, y[p]! - y[t[(k + 1) % 3]!]!)));
    if (langst < 0.034) hornen.push(alla[i]!, alla[i + 1]!, alla[i + 2]!);
  }

  const geometri = new BufferGeometry();
  geometri.setAttribute('position', new BufferAttribute(lagen, 3));
  geometri.setAttribute('relief', new BufferAttribute(relief, 1));
  geometri.setAttribute('uv', new BufferAttribute(uv, 2));
  geometri.setAttribute('rang', new BufferAttribute(rang, 1));
  geometri.setIndex(hornen);
  const linjer = new BufferGeometry();
  for (const namn of ['position', 'relief', 'rang']) linjer.setAttribute(namn, geometri.getAttribute(namn));
  linjer.setIndex(kanter(hornen));

  const uniforms = {
    f: foto, uLyft: { value: 0 }, uSyns: { value: 0 }, uSvepY: { value: 9 }, uTand: { value: 0 }, uPx: { value: 1 },
    uLime: { value: new Color().setHex(LIME, LinearSRGBColorSpace) },
  };
  const huvud = 'attribute float relief,rang;varying vec2 v;varying float vy,vr;varying vec3 vP;uniform float uLyft,uPx,uSvepY,uTand;';
  const lyft = (over: number): string => `vec3 p=position;p.z+=(relief*1.2+.004)*uLyft+${over.toFixed(4)};`;
  const yta = new Mesh(geometri, new ShaderMaterial({
    uniforms, transparent: true, side: DoubleSide,
    vertexShader: `${huvud}void main(){v=uv;${lyft(0)}vec4 q=modelViewMatrix*vec4(p,1.);vP=q.xyz;gl_Position=projectionMatrix*q;}`,
    fragmentShader: `varying vec2 v;varying vec3 vP;uniform sampler2D f;uniform float uSyns;
      void main(){vec3 n=normalize(cross(dFdx(vP),dFdy(vP)));float l=.66+.42*max(0.,dot(n,normalize(vec3(-.35,.5,.8))));
      gl_FragColor=vec4(texture2D(f,v).rgb*l,uSyns);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }));
  const tradar = new LineSegments(linjer, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: `${huvud}void main(){${lyft(0.0006)}vy=p.y;vr=rang;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
    fragmentShader: `varying float vy;uniform float uSvepY,uTand;uniform vec3 uLime;
      void main(){float d=(vy-uSvepY)/.02;float a=(.16+.55*exp(-d*d))*step(uSvepY,vy+.004)*uTand;gl_FragColor=vec4(uLime*a,a);}`,
  }));
  const prickar = new Points(geometri, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `${huvud}void main(){${lyft(0.001)}vy=p.y;vr=rang;vec4 q=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*q;
      float d=(p.y-uSvepY)/.018;gl_PointSize=max(1.5,uPx*(1.15+1.6*exp(-d*d))*.00125/-q.z);}`,
    fragmentShader: `varying float vy,vr;uniform float uSvepY,uTand;uniform vec3 uLime;
      void main(){float d=(vy-uSvepY)/.018;float g=exp(-d*d);float a=step(uSvepY,vy+.004)*uTand*(.6+.4*g);
      gl_FragColor=vec4(mix(uLime,vec3(1.),step(.72,vr)*.8+g*.4),a);}`,
  }));
  yta.renderOrder = 6;
  tradar.renderOrder = 7;
  prickar.renderOrder = 8;
  const grupp = new Group();
  grupp.add(yta, tradar, prickar);
  return { grupp, uniforms, yta };
}

/** Punktmolnet: varje ruta i fotot flyger till en egen punkt på dealerns yta. */
function skapaMoln(dealer: Dealer, mitt: Vector3, foto: ShaderMaterial['uniforms'][string]) {
  const antal = KOLUMNER * RADER;
  const { lagen, farger } = dealer.punkter(Math.round(antal * 1.5));
  // Det som bordet skymmer får inga punkter. Resten räcker alltid, annars används de om igen.
  const synliga: number[] = [];
  for (let i = 0; i < lagen.length / 3; i++) if (lagen[i * 3 + 1]! > -0.01) synliga.push(i);
  const mal = Array.from({ length: antal }, (_, k) => synliga[Math.floor((k * synliga.length) / antal)]!);
  // Rad för rad uppifrån, och från vänster: då korsar punkterna varandra så lite som möjligt.
  mal.sort((a, b) => lagen[b * 3 + 1]! - lagen[a * 3 + 1]!);
  const fran = new Float32Array(antal * 3);
  const till = new Float32Array(antal * 3);
  const farg = new Float32Array(antal * 3);
  const uv = new Float32Array(antal * 2);
  const slump = new Float32Array(antal);
  let fro = 31;
  for (let rad = 0; rad < RADER; rad++) {
    const raden = mal.slice(rad * KOLUMNER, (rad + 1) * KOLUMNER).sort((a, b) => lagen[a * 3]! - lagen[b * 3]!);
    for (let kol = 0; kol < KOLUMNER; kol++) {
      const q = rad * KOLUMNER + kol;
      const k = raden[kol]!;
      const u = (kol + 0.5) / KOLUMNER;
      const v = 1 - (rad + 0.5) / RADER;
      uv.set([u, v], q * 2);
      fran.set([mitt.x + (u - 0.5) * FOTOSIDA, mitt.y + (v - 0.5) * FOTOSIDA, mitt.z], q * 3);
      till.set([lagen[k * 3]!, lagen[k * 3 + 1]!, lagen[k * 3 + 2]!], q * 3);
      farg.set([farger[k * 3]!, farger[k * 3 + 1]!, farger[k * 3 + 2]!], q * 3);
      slump[q] = (fro = (fro * 16807) % 2147483647) / 2147483647;
    }
  }
  const geometri = new BufferGeometry();
  geometri.setAttribute('position', new BufferAttribute(fran, 3));
  geometri.setAttribute('mal', new BufferAttribute(till, 3));
  geometri.setAttribute('farg', new BufferAttribute(farg, 3));
  geometri.setAttribute('uv', new BufferAttribute(uv, 2));
  geometri.setAttribute('slump', new BufferAttribute(slump, 1));
  geometri.boundingSphere = new Sphere(mitt.clone(), 3);
  const uniforms = {
    f: foto, uFlyg: { value: 0 }, uSyns: { value: 0 }, uPx: { value: 1 }, uRiv: { value: 9 }, uTid: { value: 0 },
    uSteg: { value: FOTOSIDA / KOLUMNER }, uLime: { value: new Color().setHex(LIME, LinearSRGBColorSpace) },
  };
  const punkter = new Points(geometri, new ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: `attribute vec3 mal,farg;attribute float slump;varying vec3 vc;varying float va;uniform sampler2D f;
      uniform float uFlyg,uSyns,uPx,uRiv,uTid,uSteg;uniform vec3 uLime;
      void main(){
        float rad=1.-uv.y;
        float t=clamp(uFlyg*1.9-rad*.45-slump*.45,0.,1.);t=t*t*(3.-2.*t);
        vec3 p=mix(position,mal,t);float b=sin(t*3.14159);
        p+=b*vec3(sin(slump*40.+p.y*14.+uTid*.7)*.055,cos(slump*31.+p.x*12.)*.04,.10+.16*slump+.05*sin(p.y*20.+uTid));
        vec3 fran=textureLod(f,uv,1.5).rgb;
        vc=mix(fran,farg,t);vc=mix(vc,uLime*(.3+dot(vc,vec3(.33))),b*.6*step(.45,slump));
        va=uSyns*step(p.y,uRiv);
        vec4 q=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*q;
        gl_PointSize=max(1.,uPx*uSteg*mix(1.08,.9,min(1.,t+b))/-q.z);
      }`,
    fragmentShader: `varying vec3 vc;varying float va;void main(){if(va<.02)discard;gl_FragColor=vec4(vc,va);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }));
  punkter.frustumCulled = false;
  punkter.renderOrder = 4;
  return { punkter, uniforms };
}

/** Fyra hörn runt fotot, samma som i märket. */
function skapaHorn() {
  const material = new MeshBasicMaterial({ color: LIME, transparent: true, toneMapped: false });
  const grupp = new Group();
  const ut = FOTOSIDA / 2 + 0.014;
  const [lang, smal] = [0.032, 0.0022];
  const [ligger, star] = [new PlaneGeometry(lang, smal), new PlaneGeometry(smal, lang)];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      const a = new Mesh(ligger, material);
      a.position.set(x * (ut - lang / 2), y * (ut - smal / 2), 0);
      const b = new Mesh(star, material);
      b.position.set(x * (ut - smal / 2), y * (ut - lang / 2), 0);
      grupp.add(a, b);
    }
  }
  grupp.renderOrder = 9;
  return { grupp, material };
}

/** Ringen som drar fram ytan: en skarp linje med en slöja av ljus ovanför. */
function skapaRing() {
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    uniforms: { uLime: { value: new Color().setHex(LIME, LinearSRGBColorSpace) }, uStyrka: { value: 1 } },
    vertexShader: 'varying float vy;void main(){vy=position.y+.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying float vy;uniform vec3 uLime;uniform float uStyrka;
      void main(){float linje=smoothstep(.06,.0,vy);float sloja=pow(1.-vy,3.)*.22;float a=(linje+sloja)*uStyrka;gl_FragColor=vec4(uLime*a,a);}`,
  });
  const nat = new Mesh(new CylinderGeometry(1, 1, 1, 96, 1, true), material);
  nat.renderOrder = 10;
  return { nat, material };
}

export function skapaFilm({ grund, dealer, bord }: { grund: Grund; dealer: Dealer; bord: Bordsdel }): Film {
  const { ritare, scen, ljus } = grund;
  const mitt = fotomitt(dealer);
  const fotot = fotografera(grund, dealer, 512);
  const skiva = skapaFotoskiva(fotot.texture);
  const nat = skapaNat(dealer, mitt, skiva.uniforms.f);
  const moln = skapaMoln(dealer, mitt, skiva.uniforms.f);
  const horn = skapaHorn();
  const ring = skapaRing();
  const fotogrupp = new Group();
  fotogrupp.position.copy(mitt);
  fotogrupp.add(skiva.nat, nat.grupp, horn.grupp);
  scen.add(fotogrupp, moln.punkter, ring.nat);

  const [hx, hy] = dealer.huvud;
  const NARA: Vy = { fran: [hx, mitt.y, mitt.z + 1.02], mot: [hx, mitt.y, mitt.z], synfalt: 30, bredd: FOTOSIDA * 1.16, upp: FOTOSIDA * 0.58, ned: FOTOSIDA * 0.58 };
  const INTILL: Vy = { ...NARA, fran: [hx, mitt.y + 0.004, mitt.z + 0.94], bredd: FOTOSIDA * 1.12, upp: FOTOSIDA * 0.56, ned: FOTOSIDA * 0.56 };
  const HEL: Vy = { fran: [0.06, 0.52, 0.02], mot: [0.02, 0.25, -1.5], synfalt: 33, bredd: 0.82, upp: 0.42, ned: 0.32 };
  const alltLjus = (styrka: number, rida: number): void => {
    for (const n of Object.keys(ljus) as (keyof Ljus)[]) ljus[n] = n === 'rida' ? rida : styrka;
  };
  const visaRummet = (pa: boolean): void => {
    bord.grupp.visible = pa;
    const golv = scen.getObjectByName('golv');
    if (golv) golv.visible = pa;
  };
  const gom = (): void => {
    fotogrupp.visible = moln.punkter.visible = ring.nat.visible = false;
  };
  gom();

  return {
    vid(t) {
      const { uniforms: f } = skiva;
      const { uniforms: n } = nat;
      const { uniforms: m } = moln;
      n.uPx.value = m.uPx.value = ritare.domElement.height / 2 / Math.tan((grund.kamera.fov * Math.PI) / 360);
      m.uTid.value = f.uTid.value = t;

      // Foto och skanning: det första svepet läser punkterna, det andra ger skärpa och färg.
      const s1 = mjuk(andel(t, 1.8, 3.6));
      const s2 = mjuk(andel(t, 3.8, 5.4));
      const forsta = t < 3.7;
      fotogrupp.visible = t < 9.4;
      f.uSyns.value = mjuk(andel(t, 0, 0.7)) * (1 - 0.86 * mjuk(andel(t, 5.6, 6.5))) * (1 - mjuk(andel(t, 8.2, 8.45)));
      f.uRutor.value = t < 0.8 ? 11 : t < 1.4 ? 16 : 24;
      f.uSvep.value = 1.02 - 1.04 * (forsta ? s1 : s2);
      f.uSkarp.value = forsta ? 0 : 1;
      f.uFarg.value = forsta ? 0 : t < 5.4 ? 2 : 1;
      f.uLinje.value = t > 1.8 && t < 5.45 && !(t > 3.6 && t < 3.8) ? 1 : 0;
      n.uSvepY.value = forsta ? FOTOSIDA * (0.52 - 1.04 * s1) : -9;
      n.uTand.value = andel(t, 1.8, 2) * (1 - mjuk(andel(t, 8.1, 8.6)));
      horn.material.opacity = mjuk(andel(t, 0.1, 0.8)) * (1 - mjuk(andel(t, 7.9, 8.4)));
      horn.grupp.scale.setScalar(1 + 0.06 * (1 - mjuk(andel(t, 0.1, 1.1))));

      // Nätet lyfter från fotot och vrids, så att djupet syns.
      const lyft = mjuk(andel(t, 5.6, 6.8));
      n.uLyft.value = lyft;
      n.uSyns.value = mjuk(andel(t, 5.5, 6.1)) * (1 - mjuk(andel(t, 8.1, 8.7)));
      nat.yta.visible = n.uSyns.value > 0.01;
      nat.grupp.rotation.y = lyft * Math.sin(mjuk(andel(t, 5.8, 8.4)) * Math.PI * 2) * 0.55;

      // Punkterna flyger till sina platser, och ringen drar fram ytan uppifrån.
      m.uFlyg.value = andel(t, 8.2, 10.2);
      m.uSyns.value = andel(t, 8.15, 8.4);
      moln.punkter.visible = t > 8.15 && t < 12.1;
      const riv = t < 10 ? 0.84 : mellan(0.74, -0.35, andel(t, 10, 12) ** 1.25);
      m.uRiv.value = riv;
      dealer.sken.riv = t < 12 ? riv : -9;
      dealer.sken.holo = 1 - mjuk(andel(t, 10.9, 12.5));
      dealer.sken.tid = t;
      dealer.grupp.visible = t > 10;
      ring.nat.visible = t > 9.8 && t < 12.1;
      const vidd = mellan(0.17, 0.44, mjuk(andel(t, 10.5, 11.5)));
      ring.nat.scale.set(vidd, 0.1, vidd * 0.72);
      ring.nat.position.set(hx, riv + 0.05, dealer.huvud[2]);
      ring.material.uniforms.uStyrka!.value = mjuk(andel(t, 9.8, 10.1)) * (1 - mjuk(andel(t, 11.6, 12.1)));

      const tant = mjuk(andel(t, 9.7, 12.3));
      alltLjus(tant, tant);
      visaRummet(t > 11.4);

      // Kameran kryper närmare fotot, går runt figuren medan den byggs och backar sedan till bordet.
      const nara = blandaVy(NARA, INTILL, mjuk(andel(t, 0, 6)));
      const sidled: Vy = {
        fran: [mellan(-0.42, 0.24, mjuk(andel(t, 9.6, 12.2))), 0.54, -0.58], mot: [hx, mellan(hy, 0.4, mjuk(andel(t, 10, 12))), mitt.z - 0.05],
        synfalt: 30, bredd: mellan(0.44, 0.62, mjuk(andel(t, 9.6, 12))), upp: mellan(0.2, 0.26, mjuk(andel(t, 10, 12))), ned: mellan(0.22, 0.3, mjuk(andel(t, 10, 12))),
      };
      let vy = blandaVy(nara, sidled, mjuk(andel(t, 8.2, 10.6)));
      vy = blandaVy(vy, HEL, mjuk(andel(t, 11.9, 14)));
      return blandaVy(vy, VYER.hem, mjuk(andel(t, 14, 16.8)));
    },
    klar() {
      gom();
      alltLjus(1, 1);
      visaRummet(true);
      dealer.grupp.visible = true;
      Object.assign(dealer.sken, { riv: -9, holo: 0 });
    },
    slapp() {
      for (const del of [fotogrupp, moln.punkter, ring.nat]) {
        del.removeFromParent();
        del.traverse((ett) => {
          const { geometry, material } = ett as Partial<Mesh>;
          geometry?.dispose();
          for (const en of [material ?? []].flat()) en.dispose();
        });
      }
      fotot.dispose();
    },
  };
}
