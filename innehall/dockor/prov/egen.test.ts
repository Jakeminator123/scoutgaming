// En egen docka i fliken: en GLB per rad i planens tabell, alla gjorda i kod, och samma filer genom serverns väg.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Stallning } from '@scout/innehall-rigg/bakfil';
import { HANDPROFILER as HANDMATT } from '@scout/innehall-rigg/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { PROVSPAR } from '@scout/prov-klick/provdocka';
import { Bone, Group, MathUtils, Matrix4, type Object3D, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Egenbesked, Egenbrist } from '../format.ts';
import { provaEgenDocka, rorelsernaPassar, STORSTA_DOCKFIL } from '../kontroll.ts';
import { taEmotDocka } from '../ta-emot.ts';
import { docka, type Dokument, PREFIX } from './hjalp.ts';

const MAN = HANDMATT.profiler.man!;
const med = (andra: (dok: Dokument) => void): Uint8Array<ArrayBuffer> => docka(MAN, andra);
const noden = (dok: Dokument, namn: string): Dokument => dok.nodes.find((nod: Dokument) => nod.name === namn);
const utanRorelser = (dok: Dokument): void => void delete dok.animations;
const utanSkelett = (dok: Dokument): void => {
  delete dok.skins;
  delete dok.nodes.at(-1).skin;
};
const utanKake = (dok: Dokument): void => void (dok.meshes[0].extras.targetNames[0] = 'egenForm');
const bada = (...andringar: ((dok: Dokument) => void)[]) => (dok: Dokument): void => andringar.forEach((andra) => andra(dok));
const dokumentet = (fil: Uint8Array): Dokument =>
  JSON.parse(new TextDecoder().decode(fil.subarray(20, 20 + new DataView(fil.buffer, fil.byteOffset).getUint32(12, true))));

/** Beskedet och det som saknas, eller skälet. */
const svaret = (fil: Uint8Array): unknown => {
  const prov = provaEgenDocka(fil);
  return prov.besked === 'oppnas-inte' ? prov.skal : [prov.besked, prov.saknas];
};

test('varje besked följer det svar som steg 2 ger på samma fil', async () => {
  const fall: Record<string, readonly [Uint8Array, Egenbesked, readonly Egenbrist[]]> = {
    hel: [docka(), 'delar', []],
    'med prefix': [med((dok) => { for (const nod of dok.nodes) nod.name = PREFIX[0] + nod.name; noden(dok, `${PREFIX[0]}eye.L`).name = 'eye.L'; noden(dok, `${PREFIX[0]}eye.R`).name = 'eye.R'; }), 'delar', []],
    'okänd hand': [docka({ handrygg: 92, langd: 157.5 }), 'handprofil', ['handstorlek']],
    'okänd hand utan käke': [docka({ handrygg: 92, langd: 157.5 }, utanKake), 'handprofil', ['ogon-mun', 'handstorlek']],
    'utan käke': [med(utanKake), 'ror-sig', ['ogon-mun']],
    'utan käke och rörelser': [med(bada(utanKake, utanRorelser)), 'star', ['ogon-mun']],
    'annat skelett': [med((dok) => { for (const nod of dok.nodes) nod.name = `ben-${nod.name}`; }), 'ror-sig', ['overkropp', 'armar', 'hander', 'ben', 'ogon-mun']],
    'inget skelett': [med(bada(utanSkelett, utanRorelser)), 'star', ['skelett', 'ogon-mun']],
    trasig: [docka().slice(0, 5000), 'oppnas-inte', []],
    'yttre adress': [med((dok) => { dok.images = [{ uri: 'https://bilder.example/hud.png' }]; }), 'oppnas-inte', []],
  };
  for (const [namn, [fil, besked, saknas]] of Object.entries(fall)) {
    const prov = provaEgenDocka(fil);
    assert.deepEqual([prov.besked, prov.besked === 'oppnas-inte' ? [] : prov.saknas], [besked, saknas], namn);
    const server = await taEmotDocka({ fil, personensNamn: null, handprofil: null });
    const vantat = server.lage === 'klar' ? (server.ogonMun ? ['ror-sig', 'star'] : ['delar'])
      : server.lage === 'handstorlek' ? ['handprofil']
      : server.brist === 'olaslig' ? ['oppnas-inte'] : ['ror-sig', 'star'];
    assert.ok(vantat.includes(prov.besked), `${namn}: steg 2 svarar ${JSON.stringify([server.lage, 'brist' in server && server.brist])} och fliken ${prov.besked}`);
  }
});

test('det som saknas räknas upp för sig', () => {
  const fall: Record<string, readonly [Uint8Array, readonly Egenbrist[]]> = {
    hals: [med((dok) => { noden(dok, 'neck').name = 'strupe'; }), ['overkropp']],
    underarm: [med((dok) => { noden(dok, 'LeftForeArm').name = 'Underarm'; }), ['armar']],
    fingerled: [med((dok) => { noden(dok, 'RightHandRing2').name = 'ring'; }), ['hander']],
    fot: [med((dok) => { noden(dok, 'RightFoot').name = 'sko'; }), ['ben']],
    'en yta utan hud': [med((dok) => { dok.nodes.push({ name: 'hatt', mesh: 0 }); dok.scenes[0].nodes.push(dok.nodes.length - 1); }), ['hud']],
    centimeter: [med((dok) => { noden(dok, 'Hips').scale = [100, 100, 100]; }), ['hojd']],
    'hud som inte går att mäta': [med((dok) => { dok.accessors[dok.meshes[0].primitives[0].attributes.POSITION].sparse = { count: 1, indices: { bufferView: 0, componentType: 5123 }, values: { bufferView: 0 } }; }), ['hud']],
    'två leder med samma namn': [med((dok) => { noden(dok, 'LeftForeArmTwist2').name = 'LeftForeArmTwist1'; }), ['skelett']],
  };
  for (const [namn, [fil, saknas]] of Object.entries(fall)) assert.deepEqual(svaret(fil), ['ror-sig', saknas], namn);
  // Vikten i det första hörnet blir 0,9, så summan stämmer inte.
  const vikter = docka();
  const dok = dokumentet(vikter);
  const vy = new DataView(vikter.buffer);
  const { bufferView } = dok.accessors[dok.meshes[0].primitives[0].attributes.WEIGHTS_0];
  vy.setFloat32(28 + vy.getUint32(12, true) + dok.bufferViews[bufferView].byteOffset, 0.9, true);
  assert.deepEqual(svaret(vikter), ['ror-sig', ['hud']]);
});

test('en fil som inte går att öppna säger varför', () => {
  const fall: Record<string, readonly [Uint8Array, string]> = {
    tom: [new Uint8Array(0), 'trasig'],
    'inte en GLB': [new TextEncoder().encode('{"asset":{"version":"2.0"}}'.padEnd(64)), 'trasig'],
    packad: [med((dok) => { dok.extensionsRequired = ['KHR_draco_mesh_compression']; }), 'packad'],
    'tal i en annan fil': [med((dok) => { dok.buffers[0].uri = 'kropp.bin'; }), 'annan-adress'],
    'bild på en annan adress': [med((dok) => { dok.images = [{ uri: '//bilder.example/hud.png' }]; }), 'annan-adress'],
    'inget att visa': [med((dok) => { delete dok.nodes.at(-1).mesh; }), 'trasig'],
    'ingen scen': [med((dok) => { dok.scene = 3; }), 'trasig'],
  };
  for (const [namn, [fil, skal]] of Object.entries(fall)) assert.equal(svaret(fil), skal, namn);
  const stor = { byteLength: STORSTA_DOCKFIL + 1, get buffer(): never { return assert.fail('filen läses'); } } as unknown as Uint8Array;
  assert.equal(svaret(stor), 'trasig');
});

test('en fil som skulle låsa sidan nekas innan något ritas', () => {
  /** Skriver en bild med bara ett PNG-huvud över provspårens tal. */
  const medPng = (bredd: number, hojd: number): Uint8Array => {
    const fil = med((dok) => { dok.images = [{ bufferView: dok.bufferViews.length - 1, mimeType: 'image/png' }]; });
    const vy = new DataView(fil.buffer);
    const start = 28 + vy.getUint32(12, true) + dokumentet(fil).bufferViews.at(-1).byteOffset;
    [[0, 0x89504e47], [4, 0x0d0a1a0a], [8, 13], [12, 0x49484452], [16, bredd], [20, hojd]].forEach(([plats, tal]) => vy.setUint32(start + plats!, tal!));
    return fil;
  };
  const utanPlats = (count: number) => (dok: Dokument): void => void dok.accessors.push({ type: 'VEC3', componentType: 5126, count });
  const kopior = (trianglar: number) => (dok: Dokument): void => {
    const antal = Math.ceil((3 * trianglar) / dok.accessors[dok.meshes[0].primitives[0].indices].count);
    for (let i = 0; i < antal; i++) dok.scenes[0].nodes.push(dok.nodes.push({ mesh: 0 }) - 1);
  };
  const fall: Record<string, readonly [Uint8Array, boolean]> = {
    'en ring utan skelett': [med((dok) => { utanSkelett(dok); const nr = dok.nodes.length; dok.nodes.push({ children: [nr + 1] }, { children: [nr] }); dok.scenes[0].nodes.push(nr); }), false],
    'sin egen förälder': [med((dok) => { utanSkelett(dok); dok.nodes.push({ children: [dok.nodes.length] }); }), false],
    'en lista utanför filen': [med((dok) => { dok.accessors[dok.meshes[0].primitives[0].indices].count = 1e9; }), false],
    'en glest skriven lista utanför filen': [med((dok) => {
      dok.accessors.push({ type: 'VEC3', componentType: 5126, count: 9, sparse: { count: 9, indices: { bufferView: 0, componentType: 5123 }, values: { bufferView: 0, byteOffset: 1e9 } } });
    }), false],
    'nollor för flera GB': [med(utanPlats(1e9)), false],
    'nollor för en vanlig form': [med(utanPlats(20_000)), true],
    'samma yta om och om igen': [med(kopior(10_000_000)), false],
    'samma yta några gånger': [med(kopior(100_000)), true],
    'för bred bild': [medPng(8193, 16), false],
    'för hög bild': [medPng(16, 8193), false],
    'den största bilden': [medPng(8192, 8192), true],
  };
  for (const [namn, [fil, gar]] of Object.entries(fall)) assert.equal(svaret(fil) !== 'trasig', gar, namn);
});

test('måtten är filens egna, och en rörelse med en enda ruta räknas inte', () => {
  const fil = docka();
  const dok = dokumentet(fil);
  const trianglar = dok.accessors[dok.meshes[0].primitives[0].indices].count / 3;
  const matt = (en: Uint8Array): unknown => {
    const prov = provaEgenDocka(en);
    return prov.besked === 'oppnas-inte' ? prov.skal : prov.matt;
  };
  assert.deepEqual(matt(fil), { byte: fil.byteLength, trianglar, leder: dok.skins[0].joints.length, rorelser: dok.animations.length });
  const stilla = med((ett) => {
    utanKake(ett);
    for (const { samplers } of ett.animations) for (const { input } of samplers) ett.accessors[input].count = 1;
  });
  assert.deepEqual(svaret(stilla), ['star', ['ogon-mun']]);
});

/** Dockans grundläge som en bakad ruta: varje led med sitt läge. */
const vilaUr = (fil: Uint8Array): Stallning => {
  const { nodes, skins } = dokumentet(fil);
  const leder = skins[0].joints.map((nr: number) => [nodes[nr].name, { vridning: [0, 0, 0, 1], lage: nodes[nr].translation ?? [0, 0, 0], skala: [1, 1, 1] }]);
  return { leder: { '': { lage: [0, 0, 0] }, ...Object.fromEntries(leder) }, kort: null, former: {} };
};

test('standardens rörelser passar en docka med mindre händer, längre armar eller prefix', () => {
  const vila = vilaUr(docka());
  const armar = (skala: number) => (dok: Dokument): void => {
    for (const sida of ['Left', 'Right']) for (const led of ['ForeArm', 'Hand']) noden(dok, sida + led).translation[0] *= skala;
  };
  const vriden = (grader: number) => (dok: Dokument): void => {
    const hand = noden(dok, 'LeftHand');
    const [x] = hand.translation;
    hand.translation = [x * Math.cos((grader * Math.PI) / 180), x * Math.sin((grader * Math.PI) / 180), 0];
  };
  const fall: Record<string, readonly [Uint8Array, boolean]> = {
    'samma docka': [docka(), true],
    'mindre händer': [docka(HANDMATT.profiler.kvinna!), true],
    '15 % längre armar': [med(armar(1.15)), true],
    'dubbelt så långa armar': [med(armar(2)), false],
    'halva armar': [med(armar(0.5)), false],
    'underarmen 10 grader': [med(vriden(10)), true],
    'underarmen 20 grader': [med(vriden(20)), false],
    'står någon annanstans i filen': [med((dok) => { noden(dok, 'Hips').translation = [3, 1, 0]; }), true],
    'läget i en matris': [med((dok) => { const led = noden(dok, 'LeftHand'); led.matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...led.translation, 1]; delete led.translation; }), true],
    centimeter: [med((dok) => { for (const nod of dok.nodes) if (nod.translation) nod.translation = nod.translation.map((x: number) => x * 100); noden(dok, 'Hips').scale = [0.01, 0.01, 0.01]; }), false],
    prefix: [med((dok) => { for (const nod of dok.nodes) nod.name = PREFIX[3] + nod.name; }), true],
    'ett annat namn bland de extra uppgifterna': [med((dok) => { noden(dok, 'LeftHand').extras = { name: 'hand' }; }), false],
  };
  for (const [namn, [fil, passar]] of Object.entries(fall)) assert.equal(rorelsernaPassar(fil, vila), passar, namn);
});

/** Lägger en ny nod mellan leden och det som är ovanför den, och svarar med dess nummer. */
const over = (led: string, nod: object) => (dok: Dokument): number => {
  const under = dok.nodes.indexOf(noden(dok, led));
  const nr = dok.nodes.length;
  for (const lista of [dok.scenes[0].nodes, ...dok.nodes.map(({ children }: Dokument) => children ?? [])]) {
    if (lista.includes(under)) lista[lista.indexOf(under)] = nr;
  }
  return dok.nodes.push({ name: 'Armature', ...nod, children: [under] }) - 1;
};
/** Så skriver Blender och Mixamo ofta noden ovanför skelettet. */
const LIGGER = { rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2], scale: [0.01, 0.01, 0.01] };

/** Lägger en ny nod under leden, och svarar med dess nummer. */
const under = (led: string, nod: object) => (dok: Dokument): number => {
  const nr = dok.nodes.push({ ...nod }) - 1;
  (noden(dok, led).children ??= []).push(nr);
  return nr;
};

/** En led till i skelettet, ovanför `led` och utan hud. */
const medLedOver = (led: string, nod: object, andra: (dok: Dokument) => void = () => {}): Uint8Array<ArrayBuffer> => medLed(over(led, nod), andra);

/** En led till i skelettet, utan hud, där `laggIn` lägger den. Dess bindmatris läggs sist i filen, efter de andra. */
function medLed(laggIn: (dok: Dokument) => number, andra: (dok: Dokument) => void = () => {}): Uint8Array<ArrayBuffer> {
  const fil = med((dok) => {
    const [skin] = dok.skins;
    skin.joints.push(laggIn(dok));
    const grund = dok.accessors[skin.inverseBindMatrices];
    const vy = dok.bufferViews[grund.bufferView];
    assert.equal(vy.byteOffset + vy.byteLength, dok.buffers[0].byteLength, 'bindmatriserna ligger sist');
    grund.count += 1;
    vy.byteLength += 64;
    dok.buffers[0].byteLength += 64;
    andra(dok);
  });
  const ny = new Uint8Array(fil.length + 64);
  ny.set(fil);
  new Matrix4().elements.forEach((tal, i) => new DataView(ny.buffer).setFloat32(fil.length + i * 4, tal, true));
  const tal = new DataView(ny.buffer);
  for (const plats of [8, 20 + tal.getUint32(12, true)]) tal.setUint32(plats, tal.getUint32(plats, true) + 64, true);
  return ny;
}

/** Vrider leden `grader` runt z utan att flytta någon led i sin förälder: i noden, i bindmatriserna (ledens egen, eller också de under) eller båda. */
function medBindrotation(led: string, grader: number, { nod = true, bundna }: { nod?: boolean; bundna: 'ingen' | 'leden' | 'alla' }): Uint8Array {
  const halv = MathUtils.degToRad(grader / 2);
  const fil = med((dok) => { if (nod) noden(dok, led).rotation = [0, 0, Math.sin(halv), Math.cos(halv)]; });
  const dok = dokumentet(fil);
  const [skin] = dok.skins;
  const nr = dok.nodes.indexOf(noden(dok, led));
  const under = (en: number): number[] => [en, ...(dok.nodes[en].children ?? []).flatMap(under)];
  const vrids = bundna === 'alla' ? under(nr) : bundna === 'leden' ? [nr] : [];
  const vy = new DataView(fil.buffer);
  const start = 28 + vy.getUint32(12, true) + dok.bufferViews[dok.accessors[skin.inverseBindMatrices].bufferView].byteOffset;
  const plats = (en: number): number => start + skin.joints.indexOf(en) * 64;
  const matris = (en: number): Matrix4 => new Matrix4().fromArray(Array.from({ length: 16 }, (_, i) => vy.getFloat32(plats(en) + i * 4, true)));
  // Runt ledens plats i grundläget, och åt andra hållet: en bindmatris är inversen av ledens läge.
  const mitt = new Vector3().setFromMatrixPosition(matris(nr).invert());
  const tillbaka = new Matrix4().makeRotationZ(-2 * halv).setPosition(mitt).multiply(new Matrix4().makeTranslation(mitt.negate()));
  for (const en of vrids) matris(en).multiply(tillbaka).elements.forEach((tal, i) => vy.setFloat32(plats(en) + i * 4, tal, true));
  return fil;
}

/** En ruta med böjda armar. Dess vridningar är en ställning och säger inget om filens bindrotation. */
const bojdVila = (fil: Uint8Array): Stallning => {
  const { leder, ...resten } = vilaUr(fil);
  const vridningar = PROVSPAR.vila.rutor[0]!.vridningar;
  return { ...resten, leder: Object.fromEntries(Object.entries(leder).map(([led, lagen]) => [led, { ...lagen, vridning: [...(vridningar[led] ?? [0, 0, 0, 1])] }])) };
};

test('en led som huden är bunden vid med en annan vridning passar inte, fast alla leder sitter på samma plats', () => {
  const vila = bojdVila(docka());
  const fall: Record<string, readonly [Uint8Array, boolean]> = {
    'samma docka': [docka(), true],
    'mindre händer': [docka(HANDMATT.profiler.kvinna!), true],
    'armen och allt under den': [medBindrotation('LeftArm', 90, { bundna: 'alla' }), false],
    'bara armens egen bindmatris': [medBindrotation('LeftArm', 90, { nod: false, bundna: 'leden' }), false],
    'underarmen och allt under den': [medBindrotation('RightForeArm', 90, { bundna: 'alla' }), false],
    'ett finger': [medBindrotation('RightHandIndex1', 90, { bundna: 'alla' }), false],
    'ett ben': [medBindrotation('LeftUpLeg', 90, { bundna: 'alla' }), false],
    'halsen': [medBindrotation('neck', 90, { bundna: 'alla' }), false],
    'bara armens egen bindmatris, 10 grader': [medBindrotation('LeftArm', 10, { nod: false, bundna: 'leden' }), true],
    'armen och allt under den, en avrundning': [medBindrotation('LeftArm', 0.1, { bundna: 'alla' }), true],
    // Scenen skriver över nodens vridning, så huden hamnar på samma ställe som standardens.
    'bara noden': [medBindrotation('LeftArm', 90, { bundna: 'ingen' }), true],
    // Scenen skriver bara över lederna, så noden ovanför dem gör dockan liten och lägger henne ned.
    'hela dockan vriden och i en annan skala': [med(over('Hips', LIGGER)), false],
  };
  for (const [namn, [fil, passar]] of Object.entries(fall)) assert.equal(rorelsernaPassar(fil, vila), passar, namn);
});

test('en ändmarkör säger inte åt vilket håll huden ligger', () => {
  /** En led utan hud bakom hälen. Fotens hud ligger åt andra hållet, mot tårna. */
  const bakomHalen = (name: string) => medLed(under('LeftFoot', { name, translation: [0, -0.05, -0.15] }));
  const fall: Record<string, readonly [Uint8Array, boolean]> = {
    'en led bakom hälen': [bakomHalen('LeftHeel'), false],
    'en ändmarkör bakom hälen': [bakomHalen('LeftHeel_End'), true],
    'huvudets markör på hjässan': [medLed(under('Head', { name: 'HeadTop_End', translation: [0, 0.22, 0] })), true],
  };
  // Vilan är dockans egen, med markören: som när en docka med standardens skelett prövas mot sina egna bakningar.
  for (const [namn, [fil, passar]] of Object.entries(fall)) assert.equal(rorelsernaPassar(fil, vilaUr(fil)), passar, namn);
});

/** Händerna och all hud i världen när vilan är ställd som i scenen: bara skelettets leder och dockans rot skrivs över. */
async function iScenen(fil: Uint8Array<ArrayBuffer>, vila: Stallning): Promise<{ hander: Vector3[]; hud: Vector3[] }> {
  const rot = new Group();
  rot.add((await new GLTFLoader().parseAsync(fil.buffer, '')).scene);
  const leder = new Map<string, Object3D>([['', rot]]);
  let nat: SkinnedMesh | undefined;
  rot.traverse((del) => {
    if (del instanceof Bone) leder.set((del.userData as { name?: string }).name ?? del.name, del);
    if (del instanceof SkinnedMesh) nat = del;
  });
  for (const [namn, { vridning, lage, skala }] of Object.entries(vila.leder)) {
    const led = leder.get(namn)!;
    if (vridning) led.quaternion.fromArray(vridning);
    if (lage) led.position.fromArray(lage);
    if (skala) led.scale.fromArray(skala);
  }
  rot.updateMatrixWorld(true);
  return {
    hander: ['LeftHand', 'RightHand'].map((led) => leder.get(led)!.getWorldPosition(new Vector3())),
    hud: Array.from({ length: nat!.geometry.attributes.position!.count }, (_, i) => nat!.getVertexPosition(i, new Vector3()).applyMatrix4(nat!.matrixWorld)),
  };
}

test('en docka som vilan ställer på en annan plats, åt ett annat håll eller i en annan storlek än standarden passar inte', async () => {
  const ovanfor = (nod: object) => med(over('Hips', nod));
  /** Den förra standarddockan hade leden rot överst, och en nod ovanför den som flyttade henne. Nu räknas den som vilken nod som helst. */
  const medRot = (translation: number[] | null) => medLedOver('Hips', { name: 'rot' }, (dok) => void (translation && over('rot', { name: 'rigg', translation })(dok)));
  const prov = docka();
  const fall: Record<string, readonly [standard: Uint8Array<ArrayBuffer>, fil: Uint8Array<ArrayBuffer>, passar: boolean]> = {
    'samma docka': [prov, prov, true],
    'en nod utan egna tal': [prov, ovanfor({}), true],
    'flyttad 1 mm': [prov, ovanfor({ translation: [0, 0.001, 0] }), true],
    'flyttad 2 cm': [prov, ovanfor({ translation: [0, 0.02, 0] }), false],
    'liggande i centimeter': [prov, ovanfor(LIGGER), false],
    'vänd åt andra hållet': [prov, ovanfor({ rotation: [0, 1, 0, 0] }), false],
    'samma vridning i en matris': [prov, ovanfor({ matrix: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1] }), false],
    'noden är en led som vilan inte har': [prov, medLedOver('Hips', LIGGER), false],
    'en skalad nod mellan två leder': [prov, med((dok) => void over('Spine', { scale: [1.2, 1.2, 1.2] })(dok)), false],
    // En yta som följer ett skelett hamnar där lederna är, var nätets egen nod än är.
    'nätets nod vriden och skalad': [prov, med((dok) => void Object.assign(dok.nodes.at(-1), LIGGER)), true],
    'en led rot överst, utan egna tal': [prov, medRot(null), true],
    'en led rot överst och en nod som flyttar henne 2 mm': [prov, medRot([0.002, 0, 0]), true],
    'den förra standardens nod över leden rot': [prov, medRot([0.0379, 0, -0.2]), false],
  };
  for (const [namn, [ur, fil, passar]] of Object.entries(fall)) {
    const vila = bojdVila(ur);
    const [ska, star] = [await iScenen(ur, vila), await iScenen(fil, vila)];
    const ifran = (['hander', 'hud'] as const).map((del) => Math.max(...ska[del].map((punkt, i) => punkt.distanceTo(star[del][i]!))));
    assert.deepEqual(ifran.map((meter) => meter < 0.005), [passar, passar], `${namn}: i scenen är händerna och huden ${ifran.join(' och ')} m ifrån`);
    assert.equal(rorelsernaPassar(fil, vila), passar, namn);
  }
});

test('standarddockan står utan en nod som flyttar henne: det gäller den basdocka som paketet är gjort med', () => {
  const GALLER = '485583a0c171e6aefacb21ddeae6feb96cbccd4a496d016f66dd3403d7b975f7';
  assert.equal(KVITTO.basdocka, GALLER, 'basdockan är utbytt: se efter om den nya har en nod ovanför skelettet som flyttar henne, rätta starSomStandarden i så fall och byt avtrycket här');
});

test('en led som dockan saknar ger nej, och en vila utan lägen prövas bara på namnen', () => {
  const vila = vilaUr(docka());
  const utanOga = med((dok) => { noden(dok, 'eye.L').name = 'hjalp'; });
  assert.equal(rorelsernaPassar(utanOga, vila), false);
  const baraNamn: Stallning = { ...vila, leder: Object.fromEntries(Object.keys(vila.leder).map((led) => [led, { vridning: [0, 0, 0, 1] }])) };
  const langa = med((dok) => { noden(dok, 'LeftHand').translation[0] *= 3; });
  assert.deepEqual([rorelsernaPassar(langa, vila), rorelsernaPassar(langa, baraNamn), rorelsernaPassar(utanOga, baraNamn)], [false, true, false]);
  // En nod med rätt namn utanför skelettet rör ingen hud, och en trasig fil passar inget.
  const utanfor = med((dok) => { const nr = dok.nodes.indexOf(noden(dok, 'eye.L')); dok.skins[0].joints = dok.skins[0].joints.filter((led: number) => led !== nr); });
  assert.deepEqual([rorelsernaPassar(utanfor, vila), rorelsernaPassar(new Uint8Array(40), vila)], [false, false]);
});
