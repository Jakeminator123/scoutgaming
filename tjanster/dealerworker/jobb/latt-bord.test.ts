// Ett litet bord skrivs i minnet på källans sätt: origo på golvet under dealerns kant, källans namn på delarna, kort och sko på
// filten. Det riktiga bordet är för stort för Git och prövas av kommandot självt varje gång det körs.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { Document, type Material, NodeIO, type vec3 } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { tillBild } from '@scout/innehall-bord/geometri';
import { HOGSTA_BORDSFIL } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import sharp from 'sharp';
import { lasBord, lattaBord, provaBordsfil } from './latt-bord.ts';

const { filt: FILT, sarg: SARG } = MATT;
const [MX, , MZ] = FILT.mitt;
const HALV = FILT.radie;
/** Vinkeln där bågen möter dealerns raka kant. */
const START = Math.asin((FILT.bakkant - MZ) / FILT.radie);
const STEG = 48;
const bage = (i: number): number => START + ((Math.PI - 2 * START) * i) / STEG;

type Val = {
  /** Flyttar allt som hör till bordet. */
  flytt?: vec3;
  kanthojd?: number;
  delar?: readonly string[];
  /** Bara filtens första trianglar, av 48. */
  filttrianglar?: number;
  /** Källbildernas sida i punkter. */
  bildsida?: number;
  /** En extra del: namn, material och plats. */
  extra?: { namn: string; material: string; y: number };
};

const bild = (sida: number) =>
  sharp({ create: { width: sida, height: sida, channels: 3, background: '#8a6a50' } }).png().toBuffer();

async function kallbord(val: Val): Promise<Uint8Array> {
  const { flytt = [0, 0, 0], kanthojd = SARG.over, delar = ['filt', 'lader_brun', 'tra_valnot', 'massing'], filttrianglar = STEG, bildsida = 32, extra } = val;
  const dok = new Document();
  const lager = dok.createBuffer();
  const scen = dok.createScene();
  const textur = dok.createTexture('kalla').setImage(new Uint8Array(await bild(bildsida))).setMimeType('image/png');
  const material = new Map<string, Material>();
  const hamta = (namn: string): Material => {
    const finns = material.get(namn);
    if (finns) return finns;
    const nytt = dok.createMaterial(namn);
    if (namn !== 'massing') nytt.setBaseColorTexture(textur).setNormalTexture(textur);
    material.set(namn, nytt);
    return nytt;
  };
  /** Hörnen skrivs i bordets koordinater och flyttas till källans. */
  const lagg = (nod: string, slag: string, horn: readonly vec3[], trianglar: readonly number[], uv = true): void => {
    const lista = (varden: number[], typ: 'VEC2' | 'VEC3') => dok.createAccessor().setBuffer(lager).setType(typ).setArray(new Float32Array(varden));
    const plats = horn.flatMap(([x, y, z]) => [x + flytt[0], y + 1.05 + flytt[1], z - FILT.bakkant + flytt[2]]);
    const yta = dok
      .createPrimitive()
      .setMaterial(hamta(slag))
      .setAttribute('POSITION', lista(plats, 'VEC3'))
      .setAttribute('NORMAL', lista(horn.flatMap(() => [0, -1, 0]), 'VEC3'))
      .setIndices(dok.createAccessor().setBuffer(lager).setType('SCALAR').setArray(new Uint16Array(trianglar)));
    if (uv) yta.setAttribute('TEXCOORD_0', lista(horn.flatMap(([x, , z]) => [x, z]), 'VEC2'));
    scen.addChild(dok.createNode(nod).setMesh(dok.createMesh(nod).addPrimitive(yta)));
  };
  const lada = (nod: string, slag: string, [x, y, z]: vec3, sida: number, uv = true): void => {
    const horn = [0, 1, 2, 3, 4, 5, 6, 7].map((i): vec3 => [x + (i & 1 ? sida : -sida), y + (i & 2 ? sida : 0), z + (i & 4 ? sida : -sida)]);
    lagg(nod, slag, horn, [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5], uv);
  };
  /** Kantens rulle: en halv ellips som sveps längs en linje. */
  const rulle = (nod: string, linje: readonly ((ut: number, y: number) => vec3)[]): void => {
    const varv = 16;
    const horn = linje.flatMap((punkt) => Array.from({ length: varv + 1 }, (_, j) => punkt((SARG.bredd * j) / varv, kanthojd * Math.sin((Math.PI * j) / varv))));
    const trianglar = linje.slice(1).flatMap((_, i) =>
      Array.from({ length: varv }, (_v, j) => {
        const a = i * (varv + 1) + j;
        return [a, a + 1, a + varv + 1, a + 1, a + varv + 2, a + varv + 1];
      }).flat(),
    );
    lagg(nod, 'lader_brun', horn, trianglar);
  };

  if (delar.includes('filt')) {
    const kant = Array.from({ length: STEG + 1 }, (_, i): vec3 => [MX + FILT.radie * Math.cos(bage(i)), 0, MZ + FILT.radie * Math.sin(bage(i))]);
    // Vänd nedåt, som i källan.
    const trianglar = Array.from({ length: filttrianglar }, (_, i) => [0, i + 1, i + 2]).flat();
    lagg('bord_filt', 'filt', [[MX, 0, FILT.bakkant], ...kant], trianglar);
  }
  if (delar.includes('lader_brun')) {
    rulle('bord_vaddering', Array.from({ length: STEG + 1 }, (_, i) => (ut: number, y: number): vec3 => [
      MX + (FILT.radie + ut) * Math.cos(bage(i)), y, MZ + (FILT.radie + ut) * Math.sin(bage(i)),
    ]));
    rulle('bord_kantrulle', [-HALV, 0, HALV].map((x) => (ut: number, y: number): vec3 => [MX + x, y, FILT.bakkant - ut]));
  }
  if (delar.includes('tra_valnot')) {
    lada('bord_sarg', 'tra_valnot', [0, -0.15, -1], 0.1);
    lada('bord_ben_h', 'tra_valnot', [0.5, -1, -1.2], 0.05, false);
  }
  if (delar.includes('massing')) lada('bord_massingslinje', 'massing', [0, -0.006, -0.9], 0.01, false);
  lada('kort_P1', 'kort', [0.2, 0, -1], 0.03);
  lada('giv_D.C1', 'filt', [0, 0, -1.3], 0.03);
  lada('markering_bet_P1', 'markering_guld', [0.4, 0, -1.1], 0.03);
  lada('sko_vagg', 'sko_akryl', [0.55, 0, -1.4], 0.1);
  lada('kassering_vagg', 'kassering_akryl', [-0.6, 0, -1.5], 0.1);
  if (extra) lada(extra.namn, extra.material, [0, extra.y, -1.2], 0.03);
  return new NodeIO().writeBinary(dok);
}

const lattat = kallbord({ bildsida: 1500 }).then(lattaBord);

test('ett nät per material, utan kort, sko, slask och markeringar', async () => {
  const fil = await lattat;
  assert.deepEqual(await provaBordsfil(fil), []);
  const { dok, ytor } = await lasBord(fil);
  assert.deepEqual(ytor.map(({ material }) => material).sort(), ['filt', 'lader', 'massing', 'tra']);
  assert.equal(dok.getRoot().listNodes().length, 4);
  const material = Object.fromEntries(dok.getRoot().listMaterials().map((m) => [m.getName(), m]));
  assert.equal(material.filt?.getBaseColorTexture(), null);
  assert.deepEqual(material.filt?.getBaseColorFactor(), [1, 1, 1, 1]);
  assert.ok(material.filt?.getNormalTexture(), 'filtens struktur är kvar');
  assert.ok(material.lader!.getBaseColorFactor().slice(0, 3).every((v) => v < 0.05), 'lädret är mörkt');
  assert.ok(material.massing!.getEmissiveFactor()[1] > 0.5, 'listen lyser');
  for (const textur of dok.getRoot().listTextures()) {
    assert.equal(textur.getMimeType(), 'image/webp');
    assert.ok(Math.max(...textur.getSize()!) <= 1024);
  }
});

test('filten täcker måtten och inget mer, ligger på y = 0 och vänder uppåt', async () => {
  const { dok, ytor } = await lasBord(await lattat);
  const { horn, trianglar } = ytor.find(({ material }) => material === 'filt')!;
  const nara = (a: number, b: number, vad: string, fel = 1e-4) => assert.ok(Math.abs(a - b) <= fel, `${vad}: ${a} mot ${b}`);
  for (const [x, y, z] of horn) {
    nara(y, 0, 'höjden');
    assert.ok(Math.hypot(x - MX, z - MZ) <= FILT.radie + 1e-4 && z >= FILT.bakkant - 1e-4, `${x}, ${z} ligger på filten`);
  }
  nara(Math.max(...horn.map((p) => p[2])), FILT.framkant, 'framkanten', 5e-4); // måttet är avrundat till en millimeter
  nara(Math.min(...horn.map((p) => p[2])), FILT.bakkant, 'bakkanten');
  nara(Math.max(...horn.map((p) => p[0])) - Math.min(...horn.map((p) => p[0])), 2 * FILT.radie * Math.cos(START), 'bredden');
  assert.equal(trianglar.length, STEG);
  for (const [a, b, c] of trianglar) assert.ok((b[2] - a[2]) * (c[0] - a[0]) > (b[0] - a[0]) * (c[2] - a[2]), 'triangeln vänder uppåt');
  const normaler = dok.getRoot().listMeshes().find((m) => m.getName() === 'filt')!.listPrimitives()[0]!.getAttribute('NORMAL')!;
  for (let i = 0; i < normaler.getCount(); i++) assert.ok(normaler.getElement(i, [])[1]! > 0.99, 'normalen pekar uppåt');
});

test('läderkantens topp syns på rad 400 till 405 av 720 mitt på bordet, så att den inte skymmer dealern', async () => {
  const { ytor } = await lasBord(await lattat);
  const { horn } = ytor.find(({ material }) => material === 'lader')!;
  const mitt = horn.filter(([x, , z]) => Math.abs(x) < 0.01 && z <= FILT.bakkant + 1e-4);
  assert.ok(mitt.length > 0);
  const topp = Math.min(...mitt.map((p) => tillBild(p, MATT.kamera)!.y)) * (720 / MATT.kamera.bild.hojd);
  assert.ok(topp > 400 && topp < 405, `rad ${topp.toFixed(1)}`);
});

test('en källa som inte stämmer med måtten nekas, och felet säger vad', async () => {
  const fall: [string, Val, RegExp][] = [
    ['utan filt', { delar: ['lader_brun', 'tra_valnot'] }, /Filten saknas/],
    ['två mm för högt', { flytt: [0, 0.002, 0] }, /inte på y = 0/],
    ['en cm åt sidan', { flytt: [0.01, 0, 0] }, /Filten når utanför måtten/],
    ['en cm mot dealern', { flytt: [0, 0, -0.01] }, /Filten når utanför måtten/],
    ['en halv filt', { filttrianglar: STEG / 2 }, /täcker inte måtten/],
    ['för hög kant', { kanthojd: 0.03 }, /Läderkanten är 30\.0 mm hög/],
    ['ett okänt material på bordet', { extra: { namn: 'bord_logga', material: 'neon', y: 0 } }, /"neon"/],
    ['ett kort med bordets namn och material', { extra: { namn: 'bord_kort', material: 'tra_valnot', y: 0 } }, /sticker upp/],
  ];
  for (const [vad, val, fel] of fall) await assert.rejects(kallbord(val).then(lattaBord), fel, vad);
});

test('en färdig fil med kort eller sko kvar, fel bilder eller för många byte nekas', async () => {
  const brister = async (andra: (dok: Document) => unknown): Promise<string> => {
    const { dok } = await lasBord(await lattat);
    await andra(dok);
    // Packningen spelar ingen roll för kontrollen, och utan den räcker en vanlig skrivare.
    for (const tillagg of dok.getRoot().listExtensionsUsed()) if (tillagg.extensionName === 'EXT_meshopt_compression') tillagg.dispose();
    return (await provaBordsfil(await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(dok))).join('\n');
  };
  assert.equal(await brister(() => undefined), '');
  const material = (dok: Document, namn: string) => dok.getRoot().listMaterials().find((m) => m.getName() === namn)!;
  for (const namn of ['kort', 'sko_akryl']) {
    assert.match(await brister((dok) => material(dok, 'massing').setName(namn)), new RegExp(`"${namn}" hör inte till bordet`));
  }
  assert.match(await brister((dok) => material(dok, 'tra').setName('lader')), /fler än ett nät/);
  assert.match(await brister((dok) => material(dok, 'filt').setBaseColorTexture(dok.getRoot().listTextures()[0]!)), /egen färgbild/);
  assert.match(await brister(async (dok) => dok.getRoot().listTextures()[0]!.setImage(new Uint8Array(await bild(64))).setMimeType('image/png')), /ska vara WebP/);
  assert.match(await brister((dok) => dok.getRoot().setExtras({ fyll: 'x'.repeat(HOGSTA_BORDSFIL) })), /får vara högst 1\.5 MB/);
});

test('kommandot vägrar skriva i repot', async () => {
  const mapp = join(import.meta.dirname, 'ut');
  await assert.rejects(promisify(execFile)(process.execPath, [join(import.meta.dirname, 'latt-bord.ts'), 'finns-inte.glb', mapp]), /Mappen ligger i repot/);
  assert.equal(existsSync(mapp), false);
});
