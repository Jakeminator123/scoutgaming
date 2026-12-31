// Filmens bild i scenen: en yta i kamerans siktlinjer, så att varje punkt hamnar där filmkameran såg den. Det gröna tas bort
// i grafikkortet, med nivån som mättes i filmen. Se nyckel.ts för gränserna. En film med mask har bilden överst och masken under.
import type { Kamera, Punkt } from '@scout/innehall-bord/format';
import { kameraram } from '@scout/innehall-bord/geometri';
import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, VideoTexture } from 'three';
import { KANT, TOLERANS } from './nyckel.ts';
import type { Filmklipp, SkapaFilmyta } from './typer.ts';

/** Ytans avstånd från kameran i meter. Det syns inte: ytan ritas utan djupprov, och storleken följer avståndet. */
const AVSTAND = 1;

/** Ett huvud som inte syns blir en enda punkt. Då laddas bilden ändå upp när scenen ritas, och inget fylls. */
const HORN = `
varying vec2 lage;
uniform bool syns;
void main() {
  lage = uv;
  gl_Position = syns ? projectionMatrix * modelViewMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

/**
 * I kanten har punkten blandats med bakgrunden. Ljuset som bakgrunden stod för räknas bort, och grönt dras ner: annars till
 * det största av rött och blått, och bredvid något grönt till deras medel, så att en röd sak inte får en olivgrön rand.
 *
 * Med mask är färgen ritad på svart och ska inte räknas om. Halvorna läses en halv punkt innanför skarven, så att de aldrig
 * blandas.
 */
const PUNKT = `
varying vec2 lage;
uniform sampler2D bild;
uniform float niva;
uniform bool mask;
float gronhet(vec3 f) { return max(f.g - max(f.r, f.b), 0.0) / niva; }
float bredvid(vec2 steg) { return gronhet(texture2D(bild, lage + steg).rgb); }
void medMask() {
  float skarv = 0.5 / float(textureSize(bild, 0).y);
  float vitt = texture2D(bild, vec2(lage.x, min(lage.y * 0.5, 0.5 - skarv))).g;
  float tackning = smoothstep(0.02, 0.98, vitt);
  if (tackning <= 0.0) discard;
  vec3 film = texture2D(bild, vec2(lage.x, max(0.5 + lage.y * 0.5, 0.5 + skarv))).rgb;
  gl_FragColor = vec4(min(film, vec3(tackning)), tackning);
}
void utanGront() {
  vec3 film = texture2D(bild, lage).rgb;
  float gront = gronhet(film);
  float tackning = 1.0 - smoothstep(${KANT.toFixed(3)}, ${(1 - TOLERANS).toFixed(3)}, gront);
  if (tackning <= 0.0) discard;
  // Filmen sparar färgen i varannan punkt, så blandningen når två punkter in.
  vec2 steg = 2.0 / vec2(textureSize(bild, 0));
  float kant = max(
    max(bredvid(vec2(steg.x, 0.0)), bredvid(vec2(-steg.x, 0.0))),
    max(bredvid(vec2(0.0, steg.y)), bredvid(vec2(0.0, -steg.y))));
  float tak = mix(max(film.r, film.b), (film.r + film.b) * 0.5, min(kant, 1.0));
  vec3 ren = min(vec3(film.r, min(film.g, tak), film.b) / (1.0 - gront), 1.0);
  gl_FragColor = vec4(ren * tackning, tackning);
}
void main() {
  if (mask) medMask();
  else utanGront();
}`;

/** Utsnittets hörn i scenen: nere till vänster, nere till höger, uppe till höger, uppe till vänster. */
function hornen({ x, y, bredd, hojd }: Filmklipp['utsnitt'], k: Kamera): readonly Punkt[] {
  const { lage, fram, hoger, upp } = kameraram(k);
  // Kameran räknar från mitten av den första punkten, så bildens kant ligger en halv punkt utanför.
  const [vanster, ovan] = [x - 0.5, y - 0.5];
  const horn = (bx: number, by: number): Punkt => {
    const at = ((bx - k.mitt.x) / k.brannvidd) * AVSTAND;
    const ned = ((by - k.mitt.y) / k.brannvidd) * AVSTAND;
    const axel = (i: 0 | 1 | 2): number => lage[i] + fram[i] * AVSTAND + hoger[i] * at - upp[i] * ned;
    return [axel(0), axel(1), axel(2)];
  };
  return [
    horn(vanster, ovan + hojd),
    horn(vanster + bredd, ovan + hojd),
    horn(vanster + bredd, ovan),
    horn(vanster, ovan),
  ];
}

function skapaHuvud(nr: number) {
  // En vanlig bild läser bredden ur `width`, som är 0 på ett videoelement. Ytan säger själv till när bilden är ny, så
  // texturen får aldrig se videon vid starten och aldrig uppdatera sig själv.
  const bild = new VideoTexture({} as never);
  bild.update = () => {};
  const form = new BufferGeometry();
  const lagen = new BufferAttribute(new Float32Array(12), 3);
  form.setAttribute('position', lagen);
  form.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  form.setIndex([0, 1, 2, 0, 2, 3]);
  const syns = { value: false };
  const niva = { value: 1 };
  const mask = { value: false };
  const material = new ShaderMaterial({
    vertexShader: HORN,
    fragmentShader: PUNKT,
    uniforms: { bild: { value: bild }, niva, mask, syns },
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    // Filmens färger är redan färdiga för skärmen och skrivs som de är.
    toneMapped: false,
  });
  const nat = new Mesh(form, material);
  nat.name = `filmen-${nr}`;
  // Efter korten, så att handen täcker kort på bordet.
  nat.renderOrder = 100;
  nat.frustumCulled = false;
  nat.visible = false;
  return { nat, bild, form, lagen, material, syns, niva, mask };
}

export const skapaFilmyta: SkapaFilmyta = (scen, kamera) => {
  const huvuden = [skapaHuvud(0), skapaHuvud(1)] as const;
  for (const { nat } of huvuden) scen.add(nat);
  return {
    forbered(huvud, bild, klipp, gront) {
      const detta = huvuden[huvud];
      for (const del of huvuden) {
        // Det andra huvudet lånar bilden tills det får en egen, så att båda tar sitt minne från början.
        if (del !== detta && del.nat.visible) continue;
        del.bild.image = bild as never;
        del.bild.needsUpdate = true;
        del.nat.visible = true;
      }
      detta.mask.value = klipp.genomskinlighet === 'mask';
      if (gront) detta.niva.value = gront.niva;
      detta.lagen.set(hornen(klipp.utsnitt, kamera).flat());
      detta.lagen.needsUpdate = true;
    },
    visa(huvud) {
      for (const [nr, { syns }] of huvuden.entries()) syns.value = nr === huvud;
      huvuden[huvud].bild.needsUpdate = true;
    },
    slapp() {
      for (const { nat, bild, form, material } of huvuden) {
        nat.removeFromParent();
        bild.dispose();
        form.dispose();
        material.dispose();
      }
    },
  };
};
