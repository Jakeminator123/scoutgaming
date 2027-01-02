import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AnimationMixer, Vector3 } from 'three';
import type { Bone, Mesh, MeshStandardMaterial, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { provbord, provdocka, PROVLEDER, PROVSPAR } from './index.ts';
import type { Provruta, Provspar, Punkt } from './index.ts';
import { FINGERNAMN, plats, SIDOR, TOPPAR } from './skelett.ts';
import { enhet, ganger, minus, plus } from './vektor.ts';

const MM = 0.001;
/** Ledkedjorna i standarden för riggade dealers: 45 leder, med halsen mellan ryggen och huvudet. */
const KEDJOR = [
  ['Hips', 'Spine', 'neck', 'Head'],
  ...['Left', 'Right'].flatMap((s) => [
    ['Spine', `${s}Arm`, `${s}ForeArm`, `${s}Hand`],
    ['Hips', `${s}UpLeg`, `${s}Leg`, `${s}Foot`],
    ...['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].map((f) => [`${s}Hand`, ...[1, 2, 3].map((n) => `${s}Hand${f}${n}`)]),
  ]),
];

async function oppna(glb: Uint8Array<ArrayBuffer>) {
  // En yttre adress skulle få laddaren att vänta på en fil som inte finns.
  assert.doesNotMatch(las(glb).text, /"uri"/);
  return new GLTFLoader().parseAsync(glb.buffer, '');
}

async function spela(spar: Provspar) {
  const { scene, animations } = await oppna(provdocka());
  const nat = scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  // three tar bort punkten i eye.L. Filens namn ligger i userData.
  const leder = new Map(nat.skeleton.bones.map((b): [string, Bone] => [(b.userData['name'] as string | undefined) ?? b.name, b]));
  const mixer = new AnimationMixer(scene);
  const klipp = animations.find((a) => a.name === spar.id);
  assert.ok(klipp, `animationen ${spar.id} saknas`);
  const spelning = mixer.clipAction(klipp).play();
  spelning.paused = true;
  const { skinIndex, skinWeight } = nat.geometry.attributes;
  const armhorn = Array.from({ length: skinIndex!.count }, (_, i) => i).filter((i) =>
    [0, 1, 2, 3].some((k) => skinWeight!.getComponent(i, k) > 0 && /Arm|Hand/.test(nat.skeleton.bones[skinIndex!.getComponent(i, k)]!.name)),
  );
  return {
    /** Ställer dockan. En halv ruta är läget mitt emellan två. */
    stall(ruta: number): void {
      spelning.time = ruta / spar.bilderPerSekund;
      mixer.update(0);
      scene.updateMatrixWorld(true);
    },
    /** Var en punkt i grundläget hamnar när den följer leden. */
    punkt(led: string, iGrundlaget: Punkt = plats(led)): Punkt {
      const ben = leder.get(led);
      assert.ok(ben, `leden ${led} saknas i filen`);
      return ben.localToWorld(new Vector3(...iGrundlaget).sub(new Vector3(...plats(led)))).toArray();
    },
    /** Ledens vridning runt underarmen, i radianer mellan -pi och pi. */
    vriden(led: string): number {
      const { x, w } = leder.get(led)!.quaternion;
      const vinkel = 2 * Math.atan2(x, w);
      return Math.atan2(Math.sin(vinkel), Math.cos(vinkel));
    },
    /** Hur mycket en ansiktsform syns, från 0 till 1. */
    form: (namn: string): number => nat.morphTargetInfluences![nat.morphTargetDictionary![namn]!]!,
    /** Den lägsta punkten på armarnas och händernas hud. */
    lagst: (): number => Math.min(...armhorn.map((i) => nat.localToWorld(nat.getVertexPosition(i, new Vector3())).y)),
  };
}

const avstand = (a: Punkt, b: Punkt): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const spetsar = (r: Provruta) => [r.hoger, r.vanster].flatMap((h) => h.punkter.filter((_, i) => i > 0 && i % 4 === 0));

/** GLB-filens innehåll, läst utan three. */
function las(glb: Uint8Array<ArrayBuffer>) {
  const vy = new DataView(glb.buffer);
  const textlangd = vy.getUint32(12, true);
  const text = new TextDecoder().decode(glb.subarray(20, 20 + textlangd));
  return {
    vy,
    text,
    textlangd,
    bin: 28 + textlangd,
    dokument: JSON.parse(text) as {
      buffers: { byteLength: number }[];
      bufferViews: { byteOffset: number; byteLength: number }[];
      accessors: { bufferView: number; componentType: number; count: number; type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4' }[];
      meshes: { primitives: { attributes: Record<string, number> }[] }[];
      skins: { joints: number[] }[];
    },
  };
}

test('standardens 45 leder och halsen finns, med rätt kedja', () => {
  const krav = new Set(KEDJOR.flat());
  assert.equal(krav.size, 46);
  const nr = new Map(PROVLEDER.map((l, i) => [l.namn, i]));
  assert.equal(nr.size, PROVLEDER.length, 'två leder har samma namn');
  assert.ok(PROVLEDER.every((l, i) => l.foralder < i && (l.foralder === -1) === (i === 0)));
  for (const kedja of KEDJOR) {
    for (const [i, namn] of kedja.entries()) {
      if (i === 0) continue;
      let led = nr.get(namn);
      assert.notEqual(led, undefined, `${namn} saknas`);
      while (led !== undefined && led >= 0 && led !== nr.get(kedja[i - 1]!)) led = PROVLEDER[led]!.foralder;
      assert.equal(led, nr.get(kedja[i - 1]!), `${namn} hänger inte under ${kedja[i - 1]}`);
    }
  }
});

test('varje hörn har hudvikter som blir ett, och varje led bär hud', () => {
  const { vy, bin, dokument } = las(provdocka());
  const { JOINTS_0, WEIGHTS_0 } = dokument.meshes[0]!.primitives[0]!.attributes;
  const [ledlista, viktlista] = [dokument.accessors[JOINTS_0!]!, dokument.accessors[WEIGHTS_0!]!];
  const start = (a: { bufferView: number }): number => bin + dokument.bufferViews[a.bufferView]!.byteOffset;
  const bar = new Set<number>();
  assert.equal(ledlista.count, viktlista.count);
  for (let i = 0; i < viktlista.count; i++) {
    let summa = 0;
    for (let k = 0; k < 4; k++) {
      const led = vy.getUint16(start(ledlista) + (i * 4 + k) * 2, true);
      const vikt = vy.getFloat32(start(viktlista) + (i * 4 + k) * 4, true);
      assert.ok(led < dokument.skins[0]!.joints.length && vikt >= 0);
      if (vikt > 0) bar.add(led);
      summa += vikt;
    }
    assert.ok(Math.abs(summa - 1) < 1e-6, `hörn ${i} har vikten ${summa}`);
  }
  assert.deepEqual(PROVLEDER.filter((_, i) => !bar.has(i)).map((l) => l.namn), []);
});

test('filen är hel, har inga yttre adresser och läses av GLTFLoader', async () => {
  const glb = provdocka();
  const { vy, textlangd, bin, dokument } = las(glb);
  assert.deepEqual([vy.getUint32(0, true), vy.getUint32(4, true), vy.getUint32(8, true)], [0x46546c67, 2, glb.length]);
  assert.equal(vy.getUint32(20 + textlangd, true), glb.length - bin);
  assert.equal(dokument.buffers[0]!.byteLength, glb.length - bin);
  for (const a of dokument.accessors) {
    const byte = a.count * { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type] * (a.componentType === 5126 ? 4 : 2);
    const vyn = dokument.bufferViews[a.bufferView]!;
    assert.ok(vyn.byteLength === byte && vyn.byteOffset % 4 === 0 && vyn.byteOffset + byte <= glb.length - bin);
  }
  const { scene, animations } = await oppna(glb);
  const nat = scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  assert.equal(nat.skeleton.bones.length, PROVLEDER.length);
  assert.deepEqual(Object.keys(nat.morphTargetDictionary!), ['jawOpen', 'eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight']);
  for (const form of nat.geometry.morphAttributes.position!) assert.ok([...form.array].some((v) => Math.abs(v) > MM));
  assert.deepEqual(animations.map((a) => a.name), Object.keys(PROVSPAR));
});

test('varje ruta i varje spår ligger högst 0,1 mm från animationen', async () => {
  for (const spar of Object.values(PROVSPAR)) {
    const docka = await spela(spar);
    for (const [i, ruta] of spar.rutor.entries()) {
      docka.stall(i);
      for (const [sida, hand] of [['Right', ruta.hoger], ['Left', ruta.vanster]] as const) {
        assert.equal(hand.punkter.length, 21);
        assert.deepEqual(hand.punkter[0], hand.handled);
        const facit: [string, Punkt, Punkt][] = [
          ['axeln', docka.punkt(`${sida}Arm`), hand.axel],
          ['armbågen', docka.punkt(`${sida}ForeArm`), hand.armbage],
          ['handleden', docka.punkt(`${sida}Hand`), hand.handled],
          ...FINGERNAMN.flatMap((f, n): [string, Punkt, Punkt][] => [
            ...[1, 2, 3].map((led): [string, Punkt, Punkt] => [`led ${led} i ${f}`, docka.punkt(`${sida}Hand${f}${led}`), hand.punkter[led + 4 * n]!]),
            [`${f} topp`, docka.punkt(`${sida}Hand${f}3`, TOPPAR[sida][f]), hand.punkter[4 + 4 * n]!],
          ]),
        ];
        for (const [vad, har, ska] of facit) assert.ok(avstand(har, ska) < 0.1 * MM, `${spar.id} ruta ${i}, ${sida}: ${vad}`);
      }
      assert.ok(avstand(docka.punkt('Hips'), spar.hoft) < 0.1 * MM, `${spar.id} ruta ${i}: höften`);
      const mellanOgonen = ganger(plus(docka.punkt('eye.L'), docka.punkt('eye.R')), 0.5);
      assert.ok(avstand(mellanOgonen, ruta.huvud) < 0.1 * MM, `${spar.id} ruta ${i}: huvudet`);
      // Blicken ligger på filten, rakt fram från ögonen.
      assert.ok(Math.abs(ruta.blick[1]) < 1e-9, `${spar.id} ruta ${i}: blicken är inte på filten`);
      for (const oga of ['eye.L', 'eye.R']) {
        const rakt = minus(docka.punkt(oga, plus(plats(oga), [0, 0, 1])), docka.punkt(oga));
        assert.ok(avstand(enhet(minus(ruta.blick, mellanOgonen)), rakt) < 1e-4, `${spar.id} ruta ${i}: blicken från ${oga}`);
      }
    }
  }
});

test('vridlederna har hälften av handens vridning och hela, i varje ruta', async () => {
  let mest = 0;
  for (const spar of Object.values(PROVSPAR)) {
    const docka = await spela(spar);
    for (const i of spar.rutor.keys()) {
      docka.stall(i);
      for (const sida of SIDOR) {
        const handen = docka.vriden(`${sida}Hand`);
        mest = Math.max(mest, Math.abs(handen));
        assert.ok(Math.abs(docka.vriden(`${sida}ForeArmTwist1`) - handen / 2) < 1e-5, `${spar.id} ruta ${i}, ${sida}: mitt på armen`);
        assert.ok(Math.abs(docka.vriden(`${sida}ForeArmTwist2`) - handen) < 1e-5, `${spar.id} ruta ${i}, ${sida}: vid handleden`);
      }
    }
  }
  // Utan vridning i spåren hade vridleder som står still också gått igenom.
  assert.ok(mest > 0.1, `handen vrids bara ${mest} radianer`);
});

test('Vila blinkar en gång, mitt i, och de andra rörelserna blinkar inte', async () => {
  for (const spar of Object.values(PROVSPAR)) {
    const docka = await spela(spar);
    const sista = spar.rutor.length - 1;
    for (const oga of ['eyeBlinkLeft', 'eyeBlinkRight']) {
      const slutet = [0, sista / 4, sista / 2, (sista * 3) / 4, sista].map((ruta) => {
        docka.stall(ruta);
        return docka.form(oga);
      });
      assert.deepEqual(slutet, [0, 0, spar.id === 'vila' ? 1 : 0, 0, 0], `${spar.id}: ${oga}`);
    }
  }
});

test('alla spår börjar och slutar i samma läge, och händerna rör sig däremellan', () => {
  const vila = PROVSPAR.vila.rutor[0]!;
  for (const { id, rutor } of Object.values(PROVSPAR)) {
    for (const r of [rutor[0]!, rutor.at(-1)!]) {
      for (const [led, q] of Object.entries(r.vridningar)) {
        for (const [k, v] of q.entries()) assert.ok(Math.abs(v - vila.vridningar[led]![k]!) < 1e-9, `${id}: ${led}`);
      }
    }
  }
  const vag = (id: 'ge-kort' | 'lag-hand', sida: 'hoger' | 'vanster') =>
    Math.max(...PROVSPAR[id].rutor.map((r) => avstand(r[sida].handled, vila[sida].handled)));
  assert.ok(vag('ge-kort', 'vanster') > 0.2 && vag('lag-hand', 'hoger') > 0.1);
});

test('Vila och Ge ett kort går aldrig under filten, inte heller mellan rutorna', async () => {
  for (const spar of [PROVSPAR.vila, PROVSPAR['ge-kort']]) {
    const docka = await spela(spar);
    for (let ruta = 0; ruta <= spar.rutor.length - 1; ruta += 0.5) {
      docka.stall(ruta);
      assert.ok(docka.lagst() > 0, `${spar.id} ruta ${ruta}: ${docka.lagst()} m`);
    }
  }
});

test('Handen för lågt är över filten i varje ruta men minst 3 mm under mellan två av dem', async () => {
  const spar = PROVSPAR['lag-hand'];
  const docka = await spela(spar);
  const under: number[] = [];
  for (let ruta = 0; ruta <= spar.rutor.length - 1; ruta += 0.5) {
    docka.stall(ruta);
    if (docka.lagst() <= 0) under.push(ruta);
  }
  assert.deepEqual(under, [14.5]);
  docka.stall(14.5);
  assert.ok(docka.lagst() < -3 * MM);
  assert.ok(docka.punkt('RightHandMiddle3', TOPPAR.Right.Middle)[1] < -3 * MM);
});

test('kortet finns bara från skon till släppet, följer handen och slutar platt på filten', () => {
  const { rutor, slapp } = PROVSPAR['ge-kort'];
  const med = rutor.flatMap((r, i) => (r.kort ? [i] : []));
  assert.ok(slapp !== null && med[0]! > 0 && slapp < rutor.length - 1);
  assert.deepEqual(med, Array.from({ length: slapp - med[0]! + 1 }, (_, i) => med[0]! + i));
  const hand = (i: number) => rutor[i]!.vanster;
  for (const i of med) {
    const { mitt, langs, normal } = rutor[i]!.kort!;
    assert.ok(Math.abs(avstand(mitt, hand(i).handled) - avstand(rutor[slapp]!.kort!.mitt, hand(slapp).handled)) < 1e-9);
    assert.ok(Math.min(...spetsar(rutor[i]!).map((p) => avstand(p, mitt))) < 0.03, `ruta ${i}: kortet är inte vid fingrarna`);
    // Kortets hörn: 63 gånger 88 mm.
    const tvars = [normal[1] * langs[2] - normal[2] * langs[1], normal[2] * langs[0] - normal[0] * langs[2], normal[0] * langs[1] - normal[1] * langs[0]];
    const lagst = mitt[1] - Math.abs(langs[1]) * 0.044 - Math.abs(tvars[1]!) * 0.0315;
    assert.ok(lagst > -1e-9, `ruta ${i}: kortet är ${lagst} m under filten`);
  }
  const sista = rutor[slapp]!.kort!;
  assert.ok(Math.abs(sista.mitt[1]) < 1e-9 && Math.abs(sista.normal[1] - 1) < 1e-9);
  assert.ok(avstand(rutor[med[0]!]!.kort!.mitt, sista.mitt) > 0.2);
  assert.ok([PROVSPAR.vila, PROVSPAR['lag-hand']].every((s) => s.slapp === null && s.rutor.every((r) => r.kort === null)));
});

test('bordets filt ligger på noll, och kortet släpps på den', async () => {
  const { scene } = await oppna(provbord());
  const ytor = new Map<string, Mesh>();
  scene.traverse((o) => {
    if ((o as Mesh).isMesh) ytor.set(((o as Mesh).material as MeshStandardMaterial).name, o as Mesh);
  });
  assert.deepEqual([...ytor.keys()], ['filt', 'kant']);
  const { geometry } = ytor.get('filt')!;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  assert.equal(max.y, 0);
  const [x, , z] = PROVSPAR['ge-kort'].rutor[PROVSPAR['ge-kort'].slapp!]!.kort!.mitt;
  assert.ok(x > min.x && x < max.x && z > min.z && z < max.z);
});

test('med ändmarkörer slutar varje finger i en led utan hud, i fingertoppen, och allt annat är detsamma', async () => {
  const [utan, med] = [provdocka(), provdocka({ andmarkorer: true })];
  assert.deepEqual(provdocka({}), utan);
  const a = las(utan);
  const b = las(med);
  // Markörerna ligger sist bland lederna och bär ingen hud: nätet och hörnens leder är desamma, byte för byte.
  assert.equal(b.dokument.skins[0]!.joints.length, PROVLEDER.length + 10);
  assert.deepEqual(b.dokument.meshes, a.dokument.meshes);
  const { JOINTS_0 } = a.dokument.meshes[0]!.primitives[0]!.attributes;
  const vyn = a.dokument.bufferViews[a.dokument.accessors[JOINTS_0!]!.bufferView]!;
  assert.deepEqual(vyn, b.dokument.bufferViews[b.dokument.accessors[JOINTS_0!]!.bufferView]);
  assert.deepEqual(med.subarray(b.bin + vyn.byteOffset, b.bin + vyn.byteOffset + vyn.byteLength), utan.subarray(a.bin + vyn.byteOffset, a.bin + vyn.byteOffset + vyn.byteLength));

  const { scene, animations } = await oppna(med);
  const nat = scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  const forut = (await oppna(utan)).scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  assert.deepEqual(nat.skeleton.bones.slice(0, PROVLEDER.length).map((l) => l.name), forut.skeleton.bones.map((l) => l.name));
  assert.deepEqual(animations.map((k) => k.name), Object.keys(PROVSPAR));
  scene.updateMatrixWorld(true);
  for (const sida of SIDOR) {
    for (const finger of FINGERNAMN) {
      const markor = scene.getObjectByName(`${sida}Hand${finger}4_End`) as Bone;
      assert.equal(markor.parent!.name, `${sida}Hand${finger}3`);
      assert.ok(nat.skeleton.bones.includes(markor));
      assert.ok(avstand(markor.getWorldPosition(new Vector3()).toArray(), TOPPAR[sida][finger]) < MM / 1000);
    }
  }
});

test('två anrop ger samma byte', () => {
  assert.deepEqual(provdocka(), provdocka());
  assert.deepEqual(provbord(), provbord());
  assert.notDeepEqual(provbord(), provdocka());
});
