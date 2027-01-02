// Filten med trycket, och ljuset i fälten. Allt räknas i en enda skuggare: trycket sitter i ullen, och varje fält tänds och slocknar
// för sig, så att det blir ett svagt spår efter pekaren.
import { Color, Mesh, MeshStandardMaterial, Vector4 } from 'three';
import { folj } from '../rum/tal.ts';
import type { Niva, Satsning } from '../typer.ts';
import { FILT } from './bord.ts';
import { type Falt, FALTEN, faltnummer, HJULMITT, NOLLANS_HORN, RUTNAT, tacker } from './falt.ts';
import { SKALSKUGGA } from './lampa.ts';
import type { Hjulmaterial } from './material.ts';
import { SKALKANT } from './profil.ts';
import { SPEGELSTYRKA } from './spegling.ts';
import { svarva } from './svarv.ts';
import { BLOCK, ritaTryck, TRYCKRUTA } from './tryck.ts';

/** Hur många gånger per sekund ljuset i ett fält närmar sig sitt mål med e. Det tänds fortare än det slocknar. */
const TAND = 16;
const SLACK = 5;
const ANDETAG = 2.4;
/** Under det syns inget ljus, och fältet räknas som släckt. */
const MORKT = 0.002;

const tal = (x: number): string => x.toFixed(5);
const vek = (...x: readonly number[]): string => `vec${x.length}(${x.map(tal).join(', ')})`;
/** Mitten och halva storleken av ett fält. */
const ram = ({ x0, x1, z0, z1 }: Falt) => [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2] as const;

const PAR = /* glsl */ `
  uniform sampler2D uFibrer, uTryck;
  uniform vec3 uLjus[${FALTEN.length}];
  uniform vec4 uVinnare;
  uniform float uSken;
  uniform vec3 uFilt, uRod, uSvart, uGron, uElfen;
  // Avståndet till blocket i ett fält, mindre än noll inuti. Bara nollan är djupare än två rader, och den är rund mot hjulet.
  float tillBlock(vec2 p, vec2 halv) {
    float horn = halv.y > ${tal(RUTNAT.rad)} && p.x < 0. ? ${tal(NOLLANS_HORN - BLOCK.in)} : ${tal(BLOCK.horn)};
    vec2 q = abs(p) - halv + ${tal(BLOCK.in)} + horn;
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - horn;
  }
  // Fältet under punkten: numret i FALTEN (falt.ts), och mitten och halva storleken i x, z, bredd och djup. Utanför duken är numret -1.
  int hittaFalt(vec2 p, out vec4 ram) {
    const vec2 ruta = ${vek(RUTNAT.spalt, RUTNAT.rad)};
    const float dussin = ${tal(RUTNAT.dussin)}, nedre = ${tal(RUTNAT.nedre)};
    vec2 q = p - ${vek(RUTNAT.x, RUTNAT.z)};
    vec2 nr = floor(q / ruta);
    ram = vec4(0., 0., 1., 1.);
    if (q.y < 0. || q.y > 3. * ruta.y + dussin + nedre || q.x < ${tal(-RUTNAT.nolla)} || q.x > 12. * ruta.x + ${tal(RUTNAT.kolumn)}) return -1;
    if (nr.y < 3.) {
      if (q.x < 0.) { ram = ${vek(...ram(FALTEN[0]!))}; return 0; }
      if (nr.x < 12.) {
        ram = vec4(${vek(RUTNAT.x, RUTNAT.z)} + (nr + .5) * ruta, ruta * .5);
        return int(nr.x * 3. + 3. - nr.y);
      }
      ram = vec4(${tal(ram(FALTEN[37]!)[0])}, ${tal(RUTNAT.z)} + (nr.y + .5) * ruta.y, ${tal(RUTNAT.kolumn / 2)}, ruta.y * .5);
      return 39 - int(nr.y);
    }
    if (q.x < 0. || nr.x >= 12.) return -1;
    bool over = q.y < 3. * ruta.y + dussin;
    float bredd = over ? 4. * ruta.x : 2. * ruta.x;
    float i = floor(q.x / bredd);
    float mittZ = over ? ${tal(ram(FALTEN[40]!)[1])} : ${tal(ram(FALTEN[43]!)[1])};
    ram = vec4(${tal(RUTNAT.x)} + (i + .5) * bredd, mittZ, bredd * .5, (over ? dussin : nedre) * .5);
    return (over ? 40 : 43) + int(i);
  }`;

/** Utan skuggkarta ritar filten själv skuggan som skålen kastar i lampans ljus. */
const EGEN_SKUGGA = /* glsl */ `
    lampljus = smoothstep(-.016, .016, distance(p, ${vek(SKALSKUGGA.x, SKALSKUGGA.z)}) - ${tal(SKALSKUGGA.radie)});
    skugga *= mix(.08, 1., lampljus);`;

const kod = (niva: Niva): string => /* glsl */ `
    vec2 p = vPlats.xz;
    vec4 ull = texture2D(uFibrer, p * 8.5);
    float moln = texture2D(uFibrer, mat2(.8, .6, -.6, .8) * p * 1.3).a + texture2D(uFibrer, mat2(.6, -.8, .8, .6) * p * 5.7).a - 1.;
    normal = normalize(normal + (viewMatrix * vec4(ull.r - .5, 0., ull.g - .5, 0.)).xyz * .6);

    // Trycket. Rött och grönt ihop är lime, se tryck.ts.
    vec2 ruta = (p - ${vek(TRYCKRUTA.x, TRYCKRUTA.z)}) / ${vek(TRYCKRUTA.bredd, TRYCKRUTA.djup)};
    ruta.y = 1. - ruta.y;
    vec3 tryck = texture2D(uTryck, ruta).rgb;
    tryck = clamp((tryck - .5) * skarpare(ruta * vec2(textureSize(uTryck, 0))) + .5, 0., 1.);
    float linje = min(tryck.r, tryck.g);

    vec4 ram;
    int nr = hittaFalt(p, ram);
    vec3 ljus = nr < 0 ? vec3(0.) : uLjus[nr];
    // Strecken mellan fälten ligger utanför blocken, och ska inte byta färg när numret vinner.
    float d = nr < 0 ? 1. : tillBlock(p - ram.xy, ram.zw);
    float vann = ljus.z * smoothstep(.0006, -.0006, d);
    vec3 ton = uFilt * (1. + moln * .24);
    ton = mix(ton, nr == 0 ? uGron : uRod, (tryck.r - linje) * .96);
    ton = mix(ton, uSvart, (tryck.g - linje) * .94);
    // Numret som vann: blocket blir lime och siffran mörk.
    float block = nr < 0 || nr > 36 ? 0. : clamp(tryck.r + tryck.g - linje, 0., 1.);
    ton = mix(ton, uLime, block * vann);
    ton = mix(ton, mix(uElfen, vec3(.004), vann), tryck.b * mix(.93, 1., vann));
    ton = mix(ton, uLime * .82, linje);
    // Numren som en satsning täcker blir klarare i sin egen färg.
    ton *= 1. + .8 * ljus.y * block;
    diffuseColor.rgb = ton * (.42 + ull.b * .92);
    // Ull blir ljusare när man ser den längs ytan.
    diffuseColor.rgb *= 1. + .5 * pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);

    // Skuggan under skålen, som står ut över sin fot, och intill läderkanten.
    float skal = distance(p, ${vek(HJULMITT[0], HJULMITT[2])}) - ${tal(SKALKANT.radie)};
    float skugga = (1. - .62 * (1. - skal / sqrt(skal * skal + .009))) * mix(.12, 1., smoothstep(-.06, .022, skal));
    float in2 = ${tal(FILT.radie)} - length(vec2(p.x - clamp(p.x, ${tal(HJULMITT[0])}, ${tal(HJULMITT[0] + FILT.isar)}), p.y - ${tal(HJULMITT[2])}));
    skugga *= 1. - .6 * exp(-max(in2, 0.) / .016);${niva === 'latt' ? EGEN_SKUGGA : ''}
    diffuseColor.rgb *= clamp(skugga, 0., 1.);

    // Det som lyser själv, och det som bara får ljus på sig och därför behåller sin egen färg.
    float sken = 0.;
    float ljuset = (1.9 * exp(-max(in2, 0.) / .005) + .3 * exp(-max(in2, 0.) / .03)) * step(0., skal + .06);
    float kant = exp(-d * d / 1.1e-6);
    float glod = (exp(min(d, 0.) / .011) + .24) * smoothstep(.0012, -.0008, d) * ljus.x;
    sken += .9 * kant * ljus.x + .15 * glod * (1. - .8 * tryck.b) * (1. - tryck.r + linje);
    ljuset += 2.6 * glod * (1. - tryck.b);
    sken += .42 * kant * ljus.y;
    sken += .34 * vann * (1. - tryck.b) + .5 * kant * ljus.z;
    // Numret som vann lyser upp duken runt sig, ända in till blocket.
    float runt = max(tillBlock(p - uVinnare.xy, uVinnare.zw), 0.);
    ljuset += uSken * (4. * exp(-runt / .014) + 1.8 * exp(-runt / .055)) * (1. - vann);
    totalEmissiveRadiance += uLime * (sken + ljuset * diffuseColor.rgb) * (.45 + ull.b * .8);`;

export type Duken = {
  readonly nat: Mesh;
  peka(satsning: Satsning | null): void;
  vann(nummer: number | null): void;
  tick(dt: number): void;
  slapp(): void;
};

export function skapaDuken(niva: Niva, { bilder, medYta }: Hjulmaterial): Duken {
  const tryck = ritaTryck(niva);
  /** Ljuset i varje fält: under pekaren, täckt av satsningen under pekaren, och vinnaren. Tre tal per fält. */
  const ljus = new Float32Array(FALTEN.length * 3);
  const mal = new Float32Array(ljus.length);
  const uVinnare = { value: new Vector4(0, 0, 1, 1) };
  const uSken = { value: 0 };
  const ton = (hex: string) => ({ value: new Color(hex) });
  const material = medYta(new MeshStandardMaterial({ roughness: 1, envMap: bilder.spegling, envMapIntensity: SPEGELSTYRKA * 0.5 }), {
    namn: `duk-${niva}`, par: PAR, kod: kod(niva),
    uniforms: {
      uFibrer: { value: bilder.fibrer }, uTryck: { value: tryck }, uLjus: { value: ljus }, uVinnare, uSken,
      uFilt: ton('#2b2c2b'), uRod: ton('#8c0e1a'), uSvart: ton('#08090a'), uGron: ton('#0a5a31'), uElfen: ton('#f0e8d6'),
    },
  });
  const form = svarva([[FILT.radie, 0], [0, 0]], { delar: niva === 'latt' ? 72 : 96, isar: FILT.isar });
  form.translate(HJULMITT[0], HJULMITT[1], HJULMITT[2]);
  const nat = new Mesh(form, material);
  nat.receiveShadow = true;

  let vinnare = -1;
  let klocka = 0;
  return {
    nat,
    peka(satsning) {
      const nr = satsning ? faltnummer(satsning) : -1;
      for (const [i, { satsning: egen }] of FALTEN.entries()) {
        mal[i * 3] = i === nr ? 1 : 0;
        mal[i * 3 + 1] = satsning && i !== nr && egen.slag === 'nummer' && tacker(satsning, egen.tal) ? 1 : 0;
      }
    },
    vann(nummer) {
      const nr = nummer === null ? -1 : faltnummer({ slag: 'nummer', tal: nummer });
      if (nr === vinnare) return;
      if (vinnare >= 0) mal[vinnare * 3 + 2] = 0;
      vinnare = nr;
      if (nr < 0) return;
      mal[nr * 3 + 2] = 1;
      klocka = uSken.value = 0;
      uVinnare.value.set(...ram(FALTEN[nr]!));
    },
    tick(dt) {
      klocka += dt;
      for (let i = 0; i < ljus.length; i++) {
        const nu = ljus[i]!;
        const dit = mal[i]!;
        if (nu !== dit) ljus[i] = Math.abs(dit - nu) < MORKT ? dit : folj(nu, dit, dit > nu ? TAND : SLACK, dt);
      }
      const andas = 0.8 + 0.2 * Math.cos((klocka * Math.PI * 2) / ANDETAG);
      uSken.value = folj(uSken.value, vinnare < 0 ? 0 : andas, 5, dt);
    },
    slapp() {
      form.dispose();
      material.dispose();
      tryck.dispose();
    },
  };
}
