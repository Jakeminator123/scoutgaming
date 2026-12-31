// Filmens yta och det gröna. Skuggaren prövas i Chrome av provsidans klickprov.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Punkt } from '@scout/innehall-bord/format';
import { tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { Mesh, Scene, ShaderMaterial, Vector3 } from 'three';
import { skapaFilmyta } from '../filmyta.ts';
import { KANT, matGront, matMask, TOLERANS } from '../nyckel.ts';
import type { Filmklipp } from '../typer.ts';

const { kamera } = MATT;
const GRONT = { niva: 0.5, spridning: 0, andel: 1 };
type Farg = readonly [r: number, g: number, b: number];

const klipp = (utsnitt: Filmklipp['utsnitt']): Filmklipp => ({
  adress: '/prov.mp4',
  bilderPerSekund: 24,
  // Med flit en annan storlek än utsnittet: bara filmens andel av bilden räknas.
  bild: { bredd: 640, hojd: 360 },
  utsnitt,
  genomskinlighet: 'gron',
});

/** En bild med så många punkter av varje färg. Bruset flyttar varje färg högst så många steg, lika varje gång. */
function bild(delar: readonly (readonly [antal: number, farg: Farg])[], brus = 0): number[] {
  let nr = 0;
  return delar.flatMap(([antal, farg]) =>
    Array.from({ length: antal }, () => [...farg.map((v) => v + ((nr++ * 7) % (2 * brus + 1)) - brus), 255]).flat(),
  );
}

const nara = (fick: number | undefined, vantat: number, marginal: number): void =>
  assert.ok(fick !== undefined && Math.abs(fick - vantat) <= marginal, `${fick} skulle vara ${vantat}`);

/** Var i kamerans bild ytans hörn och bildens hörn hamnar: uv (0, 0) är filmens nedre vänstra hörn. */
function hornen(utsnitt: Filmklipp['utsnitt']) {
  const scen = new Scene();
  const yta = skapaFilmyta(scen, kamera);
  yta.forbered(1, {}, klipp(utsnitt), GRONT);
  const nat = scen.getObjectByName('filmen-1');
  assert.ok(nat instanceof Mesh);
  const { position, uv } = nat.geometry.attributes;
  return Array.from({ length: 4 }, (_, i) => {
    const ute = tillBild(new Vector3().fromBufferAttribute(position, i).toArray() as Punkt, kamera);
    assert.ok(ute);
    return { ...ute, u: uv.getX(i), v: uv.getY(i) };
  });
}

for (const [namn, utsnitt] of [
  ['hela kamerabilden', { x: 0, y: 0, ...kamera.bild }],
  ['ett utsnitt', { x: 432, y: 120, bredd: 608, hojd: 800 }],
] as const) {
  test(`${namn} hamnar där filmkameran såg den`, () => {
    const horn = hornen(utsnitt);
    assert.equal(new Set(horn.map(({ u, v }) => `${u} ${v}`)).size, 4);
    for (const { x, y, u, v } of horn) {
      // Kameran räknar från mitten av punkten, så kanten ligger en halv punkt utanför.
      nara(x, utsnitt.x + u * utsnitt.bredd - 0.5, 0.001);
      nara(y, utsnitt.y + (1 - v) * utsnitt.hojd - 0.5, 0.001);
    }
  });
}

test('ett huvud förbereds utan att synas, bytet visar bara ett, och allt lämnas tillbaka', () => {
  const scen = new Scene();
  const yta = skapaFilmyta(scen, kamera);
  const material = scen.children.map((nat) => {
    assert.ok(nat instanceof Mesh && nat.material instanceof ShaderMaterial);
    assert.ok(!nat.castShadow && nat.material.premultipliedAlpha && !nat.material.depthTest && !nat.material.toneMapped);
    return nat.material;
  });
  const syns = () => material.map(({ uniforms }) => uniforms.syns!.value);
  const versioner = () => material.map(({ uniforms }) => uniforms.bild!.value.version);
  const [forsta, andra] = [{}, {}];

  yta.forbered(0, forsta, klipp({ x: 0, y: 0, ...kamera.bild }), GRONT);
  assert.deepEqual(syns(), [false, false]);
  assert.deepEqual(versioner(), [1, 1], 'båda bilderna laddas upp från början');
  yta.visa(0);
  yta.forbered(1, andra, klipp({ x: 0, y: 0, ...kamera.bild }), { ...GRONT, niva: 0.3 });
  assert.deepEqual(syns(), [true, false]);
  assert.deepEqual(versioner(), [2, 2], 'bilden som syns rörs inte');
  assert.deepEqual(material.map(({ uniforms }) => uniforms.niva!.value), [0.5, 0.3]);
  assert.ok(material[0]!.uniforms.bild!.value.image === forsta && material[1]!.uniforms.bild!.value.image === andra);
  yta.visa(1);
  assert.deepEqual(syns(), [false, true]);

  let slappta = 0;
  for (const del of material) del.addEventListener('dispose', () => slappta++);
  yta.slapp();
  assert.deepEqual([scen.children.length, slappta], [0, 2]);
});

test('nivån följer filmens eget gröna, också med brus', () => {
  for (const [gront, niva] of [[[20, 200, 40], 160], [[60, 130, 50], 70]] as const) {
    const matt = matGront(bild([[900, gront], [100, [180, 130, 110]]], 4));
    nara(matt?.niva, niva / 255, 6 / 255);
    nara(matt?.andel, 0.9, 0.001);
    assert.ok(matt!.spridning < 0.15, `spridningen är ${matt!.spridning}`);
  }
});

test('en skuggad filt ryms i toleransen, och ett helt annat grönt gör det inte', () => {
  const bakgrund = [700, [20, 200, 40]] as const;
  const skugga = matGront(bild([bakgrund, [300, [10, 100, 20]]]));
  nara(skugga?.niva, 160 / 255, 0.001);
  nara(skugga?.spridning, 0.5, 0.01);
  assert.ok(skugga!.spridning <= TOLERANS && KANT < 1 - TOLERANS);
  const annat = matGront(bild([bakgrund, [300, [10, 60, 20]]]));
  assert.ok(annat!.spridning > TOLERANS, `spridningen är ${annat!.spridning}`);
});

test('en bild utan grön bakgrund ger null', () => {
  assert.equal(matGront([]), null);
  assert.equal(matGront(bild([[500, [128, 128, 128]], [500, [200, 150, 120]]], 8)), null);
  assert.equal(matGront(bild([[980, [90, 90, 90]], [20, [20, 200, 40]]])), null, 'en grön detalj är ingen bakgrund');
});

const [VITT, SVART] = [[245, 245, 245], [10, 10, 10]] as const;
/** Överst en bild i färg på svart, 160 punkter bred som i lasPunkter, och under den det som skickas in. Lika många rader. */
const overst = (under: readonly (readonly [antal: number, farg: Farg])[], brus = 0): number[] =>
  bild([[160 * 30, [10, 10, 10]], [160 * 15, [190, 60, 140]], ...under], brus);

test('en mask under bilden känns igen, också med mjuka kanter och brus', () => {
  assert.equal(matMask(overst([[160 * 30, SVART], [160 * 15, VITT]], 8), 160), true);
  assert.equal(matMask(overst([[160 * 30, SVART], [160 * 4, [128, 128, 128]], [160 * 11, VITT]]), 160), true);
  assert.equal(matMask(overst([[160 * 44, SVART], [160, VITT]]), 160), true, 'bara en hand i bilden');
});

test('grönt, brus och en bild i färg är ingen mask', () => {
  const gront = [20, 200, 40] as const;
  assert.equal(matMask(bild([[160 * 70, gront], [160 * 20, [180, 130, 110]]], 4), 160), false);
  assert.equal(matMask(overst([[160 * 45, [128, 128, 128]]], 120), 160), false, 'brus');
  assert.equal(matMask(overst([[160 * 25, SVART], [160 * 10, [190, 60, 140]], [160 * 10, VITT]]), 160), false, 'färg i nedre halvan');
  // Masken ska ligga underst, aldrig överst.
  assert.equal(matMask(bild([[160 * 30, SVART], [160 * 15, VITT], [160 * 45, gront]]), 160), false);
});

test('en svart eller vit bild är ingen mask', () => {
  assert.equal(matMask([], 160), false);
  assert.equal(matMask(bild([[160 * 90, [0, 0, 0]]]), 160), false);
  assert.equal(matMask(overst([[160 * 45, VITT]]), 160), false);
});

test('samma huvud går från grön film till mask och tillbaka', () => {
  const scen = new Scene();
  const yta = skapaFilmyta(scen, kamera);
  const nat = scen.getObjectByName('filmen-0');
  assert.ok(nat instanceof Mesh && nat.material instanceof ShaderMaterial);
  const { uniforms } = nat.material;
  const gron = klipp({ x: 432, y: 120, bredd: 608, hojd: 800 });
  const laget = () => ({ mask: uniforms.mask!.value, horn: [...nat.geometry.attributes.position.array] });

  yta.forbered(0, {}, gron, GRONT);
  const forst = laget();
  assert.equal(forst.mask, false);
  yta.forbered(0, {}, { ...gron, genomskinlighet: 'mask' }, null);
  assert.deepEqual(laget(), { ...forst, mask: true }, 'masken gör inte ytan högre');
  yta.forbered(1, {}, gron, GRONT);
  assert.equal(uniforms.mask!.value, true, 'det andra huvudet har sitt eget sätt');
  yta.forbered(0, {}, gron, { ...GRONT, niva: 0.3 });
  assert.deepEqual([laget(), uniforms.niva!.value], [forst, 0.3]);
});
