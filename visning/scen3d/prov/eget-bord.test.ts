// Ett eget bord: mätningen, platsen i bilden, och det vanliga bordet som står kvar. Ritaren är påhittad och ytan syns inte. Bilden
// prövas i Chrome av prov/klick.
import { yta } from './grafik.ts';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Bord } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { medDokument } from '@scout/innehall-rigg/baka';
import { provbord, provdocka } from '@scout/prov-klick/provdocka';
import { Box3, type BufferGeometry, Mesh, type MeshStandardMaterial, type Object3D, Scene, SkinnedMesh } from 'three';
import { matBord } from '../bordsmatning.ts';
import { laddaEgetBord } from '../eget-bord.ts';
import { type Bordsplats, skapaUppspelare, type Uppspelare, type Uppspelarval } from '../index.ts';

type Dokument = any;
type Andra = (nod: Dokument, dok: Dokument) => void;
/** Provbordet med ett ändrat dokument. `nod` är den som bär bordet. */
const bordet = (andra: Andra = () => {}): Uint8Array<ArrayBuffer> =>
  medDokument(provbord(), (dok: Dokument) => andra(dok.nodes.find(({ mesh }: Dokument) => mesh !== undefined), dok));
const adressen = (fil: Uint8Array<ArrayBuffer>): string => URL.createObjectURL(new Blob([fil]));
const SOM_I_FILEN: Bordsplats = { skala: 1, flytt: [0, 0, 0] };
const nara = (fick: number, vantat: number, marginal = 1e-4): void => assert.ok(Math.abs(fick - vantat) <= marginal, `${fick} skulle vara ${vantat}`);

/** Bordets filt som syns: provbordets översta yta. */
const filtarna = (rot: Object3D): Mesh[] => {
  const ut: Mesh[] = [];
  rot.traverseVisible((del) => {
    if (del instanceof Mesh && (del.material as MeshStandardMaterial).name === 'filt') ut.push(del);
  });
  return ut;
};

/** Bordet på `plats`, och ett litet bord till som ligger löst på `lost`. */
const medLost = (plats: readonly number[], lost: readonly number[]): Andra => (nod, dok) => {
  dok.scenes[0].nodes.push(dok.nodes.length);
  dok.nodes.push({ name: 'lost', mesh: nod.mesh, translation: lost, scale: [0.1, 0.1, 0.1] });
  nod.translation = plats;
};
/** Bordet ritat som en kopia, flyttad dit det första hörnet i filen ligger. Noden flyttar tillbaka det. */
const somKopia: Andra = (nod, dok) => {
  const { POSITION } = dok.meshes[nod.mesh].primitives[0].attributes;
  dok.accessors.push({ ...dok.accessors[POSITION], count: 1, min: undefined, max: undefined });
  dok.extensionsUsed = ['EXT_mesh_gpu_instancing'];
  nod.extensions = { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: dok.accessors.length - 1 } } };
  const fil = provbord();
  const start = 28 + new DataView(fil.buffer).getUint32(12, true) + dok.bufferViews[dok.accessors[POSITION].bufferView].byteOffset;
  nod.translation = [0, 4, 8].map((plats) => -new DataView(fil.buffer).getFloat32(start + plats, true));
};

test('ett eget bord som passar ligger som i filen, och ett annat ställs där korten är, med skälet ur filen', async () => {
  const fall: Record<string, readonly [Andra | undefined, readonly string[], flyttat: boolean, hojd?: number]> = {
    passar: [undefined, [], false, 0],
    'golvet på noll': [(nod) => void (nod.translation = [0, 1.05, 0]), ['hojd'], true, 1.05],
    'mitt i filen': [(nod) => void (nod.translation = [0, 0.8, 1.1]), ['plats', 'hojd'], true, 0.8],
    centimeter: [(nod) => void (nod.scale = [100, 100, 100]), ['storlek'], true],
    'halva djupet': [(nod) => void (nod.scale = [1, 1, 0.5]), ['plats', 'for-litet'], true],
    'lösa saker på golvet bredvid': [medLost([0, 0.8, 1.1], [-2.5, 0, 0.5]), ['plats', 'hojd'], true, 0.8],
    'passar, med något löst långt bort': [medLost([0, 0, 0], [-4, -1, 0]), [], false, 0],
    'så smalt att kort hamnar på sargen': [(nod) => void (nod.scale = [0.75, 1, 1]), ['ojamnt'], false],
    'ritat som en kopia': [somKopia, [], false, 0],
    'måtten i dokumentet stämmer inte': [(_, dok) => dok.accessors.forEach((en: Dokument) => en.max && (en.max = en.max.map(() => 50))), [], false, 0],
  };
  for (const [namn, [andra, brister, flyttat, hojd]] of Object.entries(fall)) {
    const fil = bordet(andra);
    const matt = await matBord(fil.buffer);
    assert.deepEqual([matt.prov.brister, matt.flyttat], [brister, flyttat], namn);
    if (hojd !== undefined) nara(matt.prov.hojd!, hojd);
    if (!flyttat) assert.deepEqual(matt.plats, SOM_I_FILEN, namn);

    const scen = new Scene();
    const bord = await laddaEgetBord(scen, adressen(fil), matt.plats, BORDEN[0]);
    assert.deepEqual([bord.fargas, filtarna(scen).length], [true, 0], `${namn}: bordet är dolt tills det visas`);
    bord.visa(true);
    if (namn === 'ritat som en kopia' || namn.startsWith('måtten')) continue;
    const [filt] = filtarna(scen);
    scen.updateMatrixWorld(true);
    nara(new Box3().setFromObject(filt!, true).max.y, 0);
    const ram = new Box3().setFromObject(filt!.parent!, true);
    assert.ok(Math.abs(ram.max.x - ram.min.x - 1.6) < 0.3, `${namn}: bordet är ${ram.max.x - ram.min.x} m brett i bilden`);
    if (flyttat && namn !== 'golvet på noll') nara(ram.max.z, MATT.filt.framkant + MATT.sarg.bredd, 1e-3);
  }
});

test('mätningen läser inga bilder, lämnar filen orörd, och nekar en fil som inte går att läsa eller saknar bredd', async () => {
  // Bilden finns inte i filen. Utan en sida hade läsningen av den gett ett fel.
  const fil = bordet((_, dok) => {
    dok.images = [{ bufferView: 0, mimeType: 'image/png' }];
    dok.textures = [{ source: 0 }];
    dok.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
  });
  const fore = fil.slice();
  assert.deepEqual((await matBord(fil.buffer)).prov.brister, []);
  assert.deepEqual(fil, fore);
  // En yta med ett skelett mäts där den ritas. Provdockan är inget bord, men hon går att mäta.
  assert.ok((await matBord(provdocka().buffer)).prov.brister.length > 0);
  await assert.rejects(matBord(provbord().slice(0, 900).buffer));
  await assert.rejects(matBord(bordet((nod) => void delete nod.mesh).buffer), /^Error: Bordet har ingen bredd\.$/);
});

async function starta(t: TestContext): Promise<{ scen: Uppspelare; rot: Object3D }> {
  const lagg = t.mock.method(Scene.prototype, 'add');
  const form = MATT.form;
  const scen = skapaUppspelare({
    yta: yta as Uppspelarval['yta'],
    niva: 'dator',
    filer: { bord: adressen(provbord()) },
    fel: (orsak) => assert.fail(orsak),
    scen: {
      sceneId: 'prov', version: 1, dealer: { slag: 'stillbild' }, bord: BORDEN[0], mattversion: MATT.version, platsversion: PLATSVERSION,
      bakgrund: { slag: 'studio' }, sko: { id: 'sko', namn: 'Sko', slag: 'sko', form }, slask: { id: 'slask', namn: 'Slask', slag: 'slask', form },
      stol: null, stillbild: null,
    },
  });
  await scen.klar;
  // Rummet som ger studions ljus är också en Scene, men av ett eget slag.
  const rot = lagg.mock.calls.map((anrop) => anrop.this as Scene).find(({ constructor }) => constructor === Scene)!;
  lagg.mock.restore();
  return { scen, rot };
}
const val = (fil: Uint8Array<ArrayBuffer> = bordet(), avbryt?: AbortSignal) => ({ fil: adressen(fil), plats: SOM_I_FILEN, ...(avbryt && { avbryt }) });

test('det vanliga bordet står kvar tills det egna är klart och vid ett nej, färgas med, och kommer tillbaka', async (t) => {
  const { scen, rot } = await starta(t);
  const antal = rot.children.length;
  const [vanligt] = filtarna(rot);
  // Jämförs inte med deepEqual: ett rött prov hade skrivit ut hela scenen.
  const kvar = (): void => assert.ok(filtarna(rot).length === 1 && filtarna(rot)[0] === vanligt);
  await assert.rejects(scen.egetBord(val(provbord().slice(0, 900))), /^Error: Filen går inte att visa\.$/);
  await assert.rejects(scen.egetBord({ fil: 'https://filer.example/bord.glb', plats: SOM_I_FILEN }), /^Error: Bara en fil på den här datorn går att prova\.$/);
  const avbrott = new AbortController();
  const avbruten = scen.egetBord(val(bordet(), avbrott.signal));
  avbrott.abort();
  await assert.rejects(avbruten, /^Error: Bordet avbröts innan det var klart\.$/);
  kvar();

  const forst = scen.egetBord(val());
  const sist = scen.egetBord(val());
  kvar();
  // En docka som provas samtidigt är ett eget val och slår inte ut bordet.
  const modell = scen.modell({ fil: adressen(provdocka()), spela: false });
  await assert.rejects(forst, /^Error: Ett annat bord ställdes fram\.$/);
  const eget = await sist;
  await modell;
  const [filt, ...fler] = filtarna(rot);
  const figurer: Object3D[] = [];
  rot.traverseVisible((del) => void (del instanceof SkinnedMesh && figurer.push(del)));
  assert.deepEqual([filt === vanligt, fler.length, figurer.length], [false, 0, 1]);

  const nytt: Bord = BORDEN[2]!;
  scen.bytBord(nytt);
  const fargen = (nat: Mesh): string => `#${(nat.material as MeshStandardMaterial).color.getHexString()}`;
  assert.deepEqual([fargen(filt!), fargen(vanligt!)], [nytt.filt.toLowerCase(), nytt.filt.toLowerCase()]);

  // Utan filt behåller filen sina färger, och inget tryck läggs på den.
  const utan = await scen.egetBord(val(bordet((_, dok) => void (dok.materials[0].name = 'duk'))));
  const tryck: Object3D[] = [];
  rot.traverseVisible((del) => void (del.name === 'tryck' && tryck.push(del)));
  assert.deepEqual([utan.fargas, filtarna(rot).length, tryck.length], [false, 0, 0]);
  eget.stang();
  assert.equal(filtarna(rot).length, 0, 'det förra egna bordet är redan ersatt');

  utan.stang();
  kvar();
  // Bara dockan är kvar av det som har lagts till.
  assert.equal(rot.children.length, antal + 1);
  await scen.egetBord(val());
  const paVag = scen.egetBord(val());
  scen.stang();
  await assert.rejects(paVag, /^Error: Scenen stängdes innan/);
  assert.equal(scen.minne(), 0);
  await assert.rejects(scen.egetBord(val()), /förrän bordet är klart/);
});

test('ett eget bord flyttar varken korten, skon eller slasken, och släpps när scenen stängs', async (t) => {
  const { scen, rot } = await starta(t);
  const form = MATT.form;
  scen.bytTillbehor({ sko: { id: 'sko', namn: 'Sko', slag: 'sko', form }, slask: { id: 'slask', namn: 'Slask', slag: 'slask', form } });
  scen.lagg({ kort: [{ id: 'P1H1C1', motiv: { r: 'A', s: '♠' } }, { id: 'DC1', motiv: null }] });
  const fanns = new Set<Object3D>();
  rot.traverse((del) => void fanns.add(del));
  /** Var allt som redan stod i scenen är, och var varje korts hörn ligger. */
  const lagena = (): string => {
    rot.updateMatrixWorld(true);
    return JSON.stringify([...fanns].map((del) => [del.matrixWorld.elements, del.name === 'korten' && [...((del as Mesh).geometry.attributes.position!.array)]]));
  };
  const fore = lagena();
  const fil = bordet((nod) => void (nod.translation = [3, 2, 1]));
  await scen.egetBord({ fil: adressen(fil), plats: (await matBord(fil.buffer)).plats });

  const levande = new Set<BufferGeometry>();
  rot.traverse((del) => {
    if (fanns.has(del) || !(del instanceof Mesh)) return;
    levande.add(del.geometry);
    del.geometry.addEventListener('dispose', () => levande.delete(del.geometry));
  });
  assert.ok(levande.size > 0);
  assert.equal(lagena(), fore);
  // En ny hand läggs på samma platser som på det vanliga bordet.
  scen.lagg({ kort: [] });
  scen.lagg({ kort: [{ id: 'P1H1C1', motiv: { r: 'A', s: '♠' } }, { id: 'DC1', motiv: null }] });
  assert.equal(lagena(), fore);
  scen.stang();
  assert.equal(levande.size, 0);
});
