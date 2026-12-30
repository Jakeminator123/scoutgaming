// Provdockan är klossar utan bilder. En person görs av den i kod: samma skelett, och en tät kropp som filens andra yta.
// Den riktiga dockan ligger aldrig i Git och prövas av prova-docka.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Accessor, type Document, NodeIO, type Primitive, type vec3 } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { provdocka, PROVLEDER } from '@scout/prov-klick/provdocka';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import sharp from 'sharp';
import { lattaDocka } from '../latt.ts';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const PROVFORMER = ['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight'];
const led = (namn: string): number => PROVLEDER.findIndex((l) => l.namn === namn);
const DEL: Readonly<Record<string, string>> = { LeftHand: 'hand', neck: 'hals', Head: 'huvud', Spine: 'kropp' };

const ytorna = (dok: Document): Primitive[] => dok.getRoot().listMeshes().flatMap((nat) => nat.listPrimitives());
const trianglar = (yta: Primitive): number => yta.getIndices()!.getCount() / 3;
const ledernas = (dok: Document): string[] => dok.getRoot().listSkins()[0]!.listJoints().map((nod) => nod.getName());

type Val = {
  /** Varv runt kroppen och steg längs den. */
  varv?: number;
  steg?: number;
  farg?: Uint8Array;
  normal?: Uint8Array;
  /** Var käkens form flyttar ytan, som del av kroppens höjd. */
  ror?: readonly [fran: number, till: number];
};

/** Lägger en sluten, äggformad kropp efter klossarna. Nederst hör den till en hand, sedan till ryggen, halsen och huvudet. */
async function person({ varv = 96, steg = 120, farg, normal, ror = [0.85, 0.9] }: Val = {}): Promise<Document> {
  const dok = await io.readBinary(provdocka());
  const nat = dok.getRoot().listMeshes()[0]!;
  const lager = dok.getRoot().listBuffers()[0]!;
  const [plats, norm, uv, leder, vikter, haka]: number[][] = [[], [], [], [], [], []];
  for (let j = 0; j <= steg; j++) {
    for (let i = 0; i <= varv; i++) {
      // Första och sista hörnet i varje varv ligger på samma plats men har olika bildkoordinater: en söm.
      const [a, b] = [(2 * Math.PI * (i % varv)) / varv, (Math.PI * j) / steg];
      const pol = j === 0 || j === steg;
      const n: vec3 = pol ? [0, j === 0 ? -1 : 1, 0] : [Math.sin(b) * Math.cos(a), -Math.cos(b), Math.sin(b) * Math.sin(a)];
      plats!.push(n[0] * 0.4, 0.9 + n[1] * 0.9, n[2] * 0.4);
      norm!.push(...n);
      uv!.push(i / varv, j / steg);
      const h = j / steg;
      leder!.push(led(h < 0.15 ? 'LeftHand' : h < 0.7 ? 'Spine' : h < 0.8 ? 'neck' : 'Head'), 0, 0, 0);
      vikter!.push(1, 0, 0, 0);
      haka!.push(0, h > ror[0] && h < ror[1] && i > 10 && i < 20 ? -0.02 : 0, 0);
    }
  }
  const nr: number[] = [];
  for (let j = 0; j < steg; j++) {
    for (let i = 0; i < varv; i++) {
      const a = j * (varv + 1) + i;
      const b = a + varv + 1;
      if (j > 0) nr.push(a, b, a + 1);
      if (j < steg - 1) nr.push(a + 1, b, b + 1);
    }
  }
  const lista = (typ: 'VEC2' | 'VEC3' | 'VEC4', tal: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>): Accessor =>
    dok.createAccessor().setBuffer(lager).setType(typ).setArray(tal);
  const material = dok.createMaterial('tyg');
  if (farg) material.setBaseColorTexture(dok.createTexture('farg').setImage(farg).setMimeType('image/png'));
  if (normal) material.setNormalTexture(dok.createTexture('normal').setImage(normal).setMimeType('image/png'));
  const yta = dok
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', lista('VEC3', new Float32Array(plats!)))
    .setAttribute('NORMAL', lista('VEC3', new Float32Array(norm!)))
    .setAttribute('TEXCOORD_0', lista('VEC2', new Float32Array(uv!)))
    .setAttribute('JOINTS_0', lista('VEC4', new Uint16Array(leder!)))
    .setAttribute('WEIGHTS_0', lista('VEC4', new Float32Array(vikter!)))
    .setIndices(dok.createAccessor().setBuffer(lager).setType('SCALAR').setArray(new Uint32Array(nr)));
  for (const form of PROVFORMER) {
    const flytt = form === 'jawOpen' ? new Float32Array(haka!) : new Float32Array(haka!.length);
    yta.addTarget(dok.createPrimitiveTarget(form).setAttribute('POSITION', lista('VEC3', flytt)));
  }
  nat.addPrimitive(yta);
  return dok;
}

const enfargad = (sida: number): Promise<Uint8Array> =>
  sharp({ create: { width: sida, height: sida, channels: 3, background: '#8a6a50' } }).png().toBuffer();
const brus = (sida: number): Promise<Uint8Array> =>
  sharp({ create: { width: sida, height: sida, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).png().toBuffer();

/** Trianglarna per del, räknade som i latt.ts: den högsta delen bland hörnen. */
function perDel(dok: Document, yta: Primitive): Record<string, number> {
  const namn = ledernas(dok);
  const [leder, nr] = [yta.getAttribute('JOINTS_0')!, yta.getIndices()!];
  const ordning = ['kropp', 'hand', 'hals', 'huvud'];
  const antal: Record<string, number> = { kropp: 0, hand: 0, hals: 0, huvud: 0 };
  for (let i = 0; i < nr.getCount(); i += 3) {
    const del = [0, 1, 2].map((k) => ordning.indexOf(DEL[namn[leder.getElement(nr.getScalar(i + k), [])[0]!]!]!));
    antal[ordning[Math.max(...del)]!]! += 1;
  }
  return antal;
}

/** Kanterna som inte delas av precis två trianglar. Hörn på samma plats räknas som ett. */
function sprickor(yta: Primitive): number {
  const [platser, nr] = [yta.getAttribute('POSITION')!, yta.getIndices()!];
  const horn = (i: number): string => platser.getElement(nr.getScalar(i), []).join();
  const kanter = new Map<string, number>();
  for (let i = 0; i < nr.getCount(); i += 3) {
    const tre = [horn(i), horn(i + 1), horn(i + 2)];
    for (const k of [0, 1, 2]) {
      const kant = [tre[k]!, tre[(k + 1) % 3]!].sort().join('|');
      kanter.set(kant, (kanter.get(kant) ?? 0) + 1);
    }
  }
  return [...kanter.values()].filter((antal) => antal !== 2).length;
}

test('lederna är kvar med samma namn och ordning, och bara formerna i mimiken', async () => {
  const kalla = await io.readBinary(provdocka());
  // Den mittersta formen får ett namn som ingen spelar. De andra ska behålla sina egna rörelser.
  ytorna(kalla)[0]!.listTargets()[2]!.setName('egenForm');
  // En fingertopp utanför skelettets lista bär ingen hud, och är ändå en led.
  const TOPP = 'LeftHandIndex4_End';
  kalla.getRoot().listNodes().find((nod) => nod.getName() === 'LeftHandIndex3')!.addChild(kalla.createNode(TOPP));
  const { fil, matt } = await lattaDocka(await io.writeBinary(kalla), { lage: 'docka' });
  const dok = await io.readBinary(fil);
  assert.deepEqual(ledernas(dok), PROVLEDER.map((l) => l.namn));
  assert.equal(dok.getRoot().listNodes().find((nod) => nod.getName() === TOPP)?.getParentNode()?.getName(), 'LeftHandIndex3');
  const kvar = PROVFORMER.filter((_, i) => i !== 2);
  assert.deepEqual(dok.getRoot().listMeshes()[0]!.getExtras(), { targetNames: kvar });
  assert.deepEqual([matt.leder, matt.former], [PROVLEDER.length, kvar.length]);
  /** Så långt varje form flyttar det hörn den flyttar mest i höjdled, i hela millimeter. */
  const flyttar = (d: Document): number[] => {
    // Den lätta filens tal går från -1 till 1. Skalan tillbaka till meter ligger i skelettets matriser.
    const skala = Math.hypot(...d.getRoot().listSkins()[0]!.getInverseBindMatrices()!.getElement(0, []).slice(0, 3));
    return ytorna(d)[0]!.listTargets().map((form) => {
      const lista = form.getAttribute('POSITION')!;
      const hojder = Array.from({ length: lista.getCount() }, (_, i) => lista.getElement(i, [])[1]!);
      return Math.round(hojder.reduce((mest, y) => (Math.abs(y) > Math.abs(mest) ? y : mest), 0) * skala * 1000);
    });
  };
  assert.deepEqual(flyttar(dok), flyttar(kalla).filter((_, i) => i !== 2));
  // Klossarnas vikter är 1 eller 0,5. Med 8 bitar blir 0,5 till 0,502, och då flyttas fingrarna.
  const vikter = ytorna(dok)[0]!.getAttribute('WEIGHTS_0')!;
  const fel = Array.from({ length: vikter.getCount() }, (_, i) => vikter.getElement(i, []).map((v) => Math.abs(v - Math.round(v * 2) / 2))).flat();
  assert.ok(Math.max(...fel) < 1e-4, `en hudvikt är ${Math.max(...fel)} fel`);
});

test('en docka utan bilder går igenom i båda lägena, och den neutrala förenklas inte', async () => {
  const kalla = trianglar(ytorna(await io.readBinary(provdocka()))[0]!);
  const docka = await lattaDocka(provdocka(), { lage: 'docka' });
  assert.deepEqual([docka.matt.storstaBild, docka.matt.trianglar], [0, kalla]);
  assert.equal(docka.matt.byte, docka.fil.byteLength);
  const utan = await lattaDocka(await io.writeBinary(await person()), { lage: 'person' });
  assert.equal(utan.matt.storstaBild, 0);
});

test('kroppen som andra yta förenklas, och en bild på 4096 blir 2048 i WebP', async () => {
  const kalla = await person({ farg: await enfargad(4096), normal: await enfargad(512) });
  const [klossar, kropp] = ytorna(kalla).map(trianglar);
  const { fil, matt } = await lattaDocka(await io.writeBinary(kalla), { lage: 'person' });
  const dok = await io.readBinary(fil);
  const [nyaKlossar, nyKropp] = ytorna(dok).map(trianglar);
  assert.equal(nyaKlossar, klossar);
  assert.ok(nyKropp! < kropp! * 0.5, `kroppen har ${nyKropp} av ${kropp} trianglar kvar`);
  assert.equal(matt.trianglar, nyaKlossar! + nyKropp!);
  const bilder = dok.getRoot().listTextures().map((b) => [b.getMimeType(), ...b.getSize()!]);
  // Källans storlek läses ur bilden: den lilla förstoras inte.
  assert.deepEqual(bilder, [['image/webp', 2048, 2048], ['image/webp', 512, 512]]);
  assert.equal(matt.storstaBild, 2048);
});

test('händer, hals och huvud hålls tätare än kroppen, utan sprickor där delarna möts', async () => {
  const kalla = await person();
  const fore = perDel(kalla, ytorna(kalla)[1]!);
  assert.equal(sprickor(ytorna(kalla)[1]!), 0);
  const { fil } = await lattaDocka(await io.writeBinary(kalla), { lage: 'person' });
  const dok = await io.readBinary(fil);
  const kropp = ytorna(dok)[1]!;
  const efter = perDel(dok, kropp);
  const kvar = (del: string): number => efter[del]! / fore[del]!;
  assert.ok(kvar('kropp') < 0.2, `kroppen: ${kvar('kropp')}`);
  assert.ok(kvar('hand') > 0.85 && kvar('hand') < 1, `handen: ${kvar('hand')}`);
  assert.ok(kvar('hals') > 0.4 && kvar('hals') < 0.7, `halsen: ${kvar('hals')}`);
  assert.ok(kvar('huvud') > 0.85 && kvar('huvud') < 1, `huvudet: ${kvar('huvud')}`);
  assert.equal(sprickor(kropp), 0);
});

test('hörnen som ansiktet rör ligger kvar, också där ytan annars blir gles', async () => {
  // Formen flyttar en fläck mitt på kroppen, där ungefär ett hörn av åtta annars är kvar.
  const kalla = await person({ ror: [0.4, 0.45] });
  const rorda = (dok: Document): number => {
    const form = ytorna(dok)[1]!.listTargets()[PROVFORMER.indexOf('jawOpen')]!.getAttribute('POSITION')!;
    const flytt = Array.from({ length: form.getCount() }, (_, i) => Math.hypot(...form.getElement(i, [])));
    return flytt.filter((x) => x > Math.max(...flytt) / 2).length;
  };
  assert.equal(rorda(kalla), 45);
  const { fil } = await lattaDocka(await io.writeBinary(kalla), { lage: 'person' });
  assert.equal(rorda(await io.readBinary(fil)), 45);
});

test('en docka över en gräns nekas med en mening om vad som är för stort', async () => {
  const tat = await io.writeBinary(await person({ varv: 250, steg: 210 }));
  await assert.rejects(lattaDocka(tat, { lage: 'person', kropp: 1 }), /^Error: Dockan har 10\d \d{3} trianglar\. Den får ha högst 100 000\.$/);
  const stor = await io.writeBinary(await person({ farg: await enfargad(2100) }));
  await assert.rejects(lattaDocka(stor, { lage: 'person', bild: 4096 }), /^Error: En bild är 2100 punkter\. Den får vara högst 2048\.$/);
  const tung = await io.writeBinary(await person({ farg: await brus(2048) }));
  await assert.rejects(lattaDocka(tung, { lage: 'person' }), /^Error: Filen är \d,\d\d MB\. Den får vara högst 3 MB\.$/);
});

test('källans rörelser, kort, extra uppgifter och egna namn följer inte med', async () => {
  const kalla = await person({ farg: await enfargad(64) });
  const rot = kalla.getRoot();
  const MARKE = 'uppgift-ur-kallan';
  Object.assign(rot.getAsset(), { copyright: MARKE, generator: MARKE, extras: { vem: MARKE } });
  const nat = rot.listMeshes()[0]!;
  nat.setExtras({ ...nat.getExtras(), vem: MARKE }).setName(MARKE);
  const natnod = rot.listNodes().find((nod) => nod.getMesh())!;
  const allt = [...rot.listScenes(), ...rot.listSkins(), ...rot.listMaterials(), ...rot.listTextures(), ...rot.listAccessors(), ...rot.listBuffers(), natnod];
  for (const del of allt) del.setName(MARKE).setExtras({ vem: MARKE });
  for (const nod of rot.listNodes()) nod.setExtras({ vem: MARKE });
  for (const yta of nat.listPrimitives()) yta.setExtras({ vem: MARKE });
  const kortyta = kalla.createPrimitive().setAttribute('POSITION', ytorna(kalla)[0]!.getAttribute('POSITION')).setIndices(ytorna(kalla)[0]!.getIndices());
  rot.listScenes()[0]!.addChild(kalla.createNode('kortet').setMesh(kalla.createMesh('Spelkort').addPrimitive(kortyta)));
  assert.ok(rot.listAnimations().length > 0);

  const { fil } = await lattaDocka(await io.writeBinary(kalla), { lage: 'person' });
  assert.equal(Buffer.from(fil).includes(MARKE), false);
  const text = new TextDecoder().decode(fil.subarray(20, 20 + new DataView(fil.buffer, fil.byteOffset).getUint32(12, true)));
  const json = JSON.parse(text) as { animations?: unknown; meshes: { primitives: { attributes: object; indices: number; targets: object[] }[] }[]; accessors: unknown[] };
  assert.equal(json.animations, undefined);
  assert.equal(json.meshes.length, 1);
  // Inga tal utan ägare: varje lista hör till en yta eller är skelettets matriser.
  const anvanda = new Set(json.meshes[0]!.primitives.flatMap((p) => [p.indices, ...Object.values(p.attributes), ...p.targets.flatMap((t) => Object.values(t))]));
  assert.equal(json.accessors.length, anvanda.size + 1);
});

test('fel fil och fel val nekas med en mening', async () => {
  await assert.rejects(lattaDocka(new Uint8Array(40), { lage: 'docka' }), /^Error: Filen går inte att läsa\./);
  const medBild = await io.writeBinary(await person({ farg: await enfargad(16) }));
  await assert.rejects(lattaDocka(medBild, { lage: 'docka' }), /Välj läget person\.$/);
  const utanHud = await io.readBinary(provdocka());
  for (const nod of utanHud.getRoot().listNodes()) nod.setSkin(null);
  await assert.rejects(lattaDocka(await io.writeBinary(utanHud), { lage: 'docka' }), /sitter fast i ett skelett\.$/);
  for (const kropp of [0, 1.1, Number.NaN]) await assert.rejects(lattaDocka(provdocka(), { lage: 'docka', kropp }), /Andelen för kroppen/);
  await assert.rejects(lattaDocka(provdocka(), { lage: 'docka', bild: 0 }), /Bildens storlek/);
});
