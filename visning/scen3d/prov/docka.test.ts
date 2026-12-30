// Dockan i scenen och övergången, på provdockan som byggs i kod. Bilden och grafikminnet prövas i Chrome av prov/klick.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Stallning } from '@scout/innehall-rigg/bakfil';
import { provdocka, PROVSPAR, type SparId } from '@scout/prov-klick/provdocka';
import { type Mesh, type Object3D, Scene, SkinnedMesh, Vector3 } from 'three';
import { laddaBord } from '../bord.ts';
import { laddaDocka } from '../docka.ts';
import { LANGSTA_HAMTNING } from '../modell.ts';
import { skapaOvergang } from '../overgang.ts';
import type { Overgang } from '../typer.ts';

const adressen = (fil: Uint8Array<ArrayBuffer>): string => URL.createObjectURL(new Blob([fil]));

async function ladda() {
  const scen = new Scene();
  const figur = await laddaDocka(scen, adressen(provdocka()));
  let hud: SkinnedMesh | undefined;
  scen.traverse((del) => {
    if (del instanceof SkinnedMesh) hud = del;
  });
  return { scen, figur, hud: hud! };
}

function stallningUr(id: SparId, ruta: number): Stallning {
  const leder = Object.entries(PROVSPAR[id].rutor[ruta]!.vridningar).map(([led, vridning]) => [led, { vridning: [...vridning] }]);
  return { leder: Object.fromEntries(leder), kort: null, former: {} };
}
const VILA = stallningUr('vila', 0);
/** Högra handens fingrar är krökta strax över filten. */
const KROKT = stallningUr('lag-hand', 15);

const nara = (fick: number, vantat: number, marginal: number): void => assert.ok(Math.abs(fick - vantat) <= marginal, `${fick} skulle vara ${vantat}`);

test('lederna heter som i 3D-filen, också med en punkt i namnet', async () => {
  const { figur, hud } = await ladda();
  const oga = figur.punkt('eye.L');
  assert.ok(oga, 'leden eye.L hittas inte');
  assert.equal(figur.punkt('eyeL'), null);
  assert.equal(figur.punkt('finns-inte'), null);
  // Roten är en egen led, och hela dockan följer med den.
  figur.stall({ leder: { '': { lage: [0, 0.25, 0] }, 'eye.L': { vridning: [0, 1, 0, 0], skala: [2, 2, 2] } }, kort: null, former: {} });
  nara(figur.punkt('eye.L')![1], oga[1] + 0.25, 1e-6);
  const led = hud.skeleton.bones.find(({ userData }) => userData.name === 'eye.L')!;
  assert.deepEqual([led.quaternion.toArray(), led.scale.toArray()], [[0, 1, 0, 0], [2, 2, 2]]);
});

test('hon syns först när hon har ställts, för i sin 3D-fil står hon framför bordet', async () => {
  const { figur, hud } = await ladda();
  const syns = (): boolean => {
    let ut = true;
    for (let del: Object3D | null = hud; del; del = del.parent) ut &&= del.visible;
    return ut;
  };
  assert.equal(syns(), false);
  figur.stall({ leder: {}, kort: null, former: {} });
  assert.equal(syns(), false);
  figur.stall(VILA);
  assert.equal(syns(), true);
  figur.stall({ leder: {}, kort: null, former: {} });
  assert.equal(syns(), false);
});

test('en okänd led nekas innan något har ändrats, och en okänd ansiktsform hoppas över', async () => {
  const { figur, hud } = await ladda();
  const fore = figur.punkt('LeftHand');
  const vridna = { ...stallningUr('ge-kort', 14).leder, svans: { vridning: [0, 0, 0, 1] } };
  assert.throws(() => figur.stall({ leder: vridna, kort: null, former: {} }), /saknar leden svans/);
  assert.deepEqual(figur.punkt('LeftHand'), fore);
  figur.stall({ leder: {}, kort: null, former: { finnsInte: 1, jawOpen: 0.5 } });
  assert.equal(hud.morphTargetInfluences![hud.morphTargetDictionary!.jawOpen!], 0.5);
  assert.deepEqual(Object.keys(hud.morphTargetInfluences!), ['0', '1', '2', '3', '4']);
});

test('handens höjd är den lägsta av all hud på händerna', async () => {
  const { figur, hud } = await ladda();
  const { position, skinIndex, skinWeight } = hud.geometry.attributes;
  const hand = hud.skeleton.bones.map(({ name }) => /^(Left|Right)Hand/.test(name));
  const iHanden = (i: number): boolean => [0, 1, 2, 3].reduce((del, k) => del + (hand[skinIndex!.getComponent(i, k)] ? skinWeight!.getComponent(i, k) : 0), 0) >= 0.25;
  for (const stallning of [VILA, KROKT, stallningUr('ge-kort', 14), stallningUr('ge-kort', 31)]) {
    figur.stall(stallning);
    let lagst = Infinity;
    for (let i = 0; i < position!.count; i++) {
      if (iHanden(i)) lagst = Math.min(lagst, hud.applyBoneTransform(i, new Vector3().fromBufferAttribute(position!, i)).applyMatrix4(hud.matrixWorld).y);
    }
    nara(figur.handhojd(), lagst, 1e-6);
  }
  // Bredvid bordet finns ingen filt att vara över.
  figur.stall({ leder: { '': { lage: [5, 0, 0] } }, kort: null, former: {} });
  assert.equal(figur.handhojd(), Infinity);
});

test('den raka vägen går genom filten, och övergången gör det aldrig', async () => {
  const { figur } = await ladda();
  const lagst = (overgang: Overgang): number => {
    let hojd = Infinity;
    for (let steg = 0; steg <= 200; steg++) {
      figur.stall(overgang(steg / 200));
      hojd = Math.min(hojd, figur.handhojd());
    }
    return hojd;
  };
  for (const [fran, till] of [[VILA, KROKT], [KROKT, VILA], [stallningUr('ge-kort', 31), KROKT]] as const) {
    const rak = lagst(skapaOvergang(fran, till, []));
    assert.ok(rak < -0.02, `den raka vägen är ${rak} m över filten, så provet visar inget`);
    figur.stall(fran);
    const forst = figur.handhojd();
    figur.stall(till);
    const golv = Math.min(forst, figur.handhojd());
    assert.ok(golv > 0);
    const hojd = lagst(figur.overgang(fran, till));
    assert.ok(hojd >= golv - 1e-6, `handen går ner till ${hojd} m, och ändarna är på ${golv} m`);
  }
});

test('övergångens ändar är exakt ställningarna, den är mjuk, och räkningen lämnar dockan som hon stod', async () => {
  const { figur } = await ladda();
  figur.stall(stallningUr('ge-kort', 22));
  const fore = figur.punkt('LeftHandMiddle3');
  const overgang = figur.overgang(VILA, KROKT);
  figur.punkt('LeftHandMiddle3')!.forEach((tal, i) => nara(tal, fore![i]!, 1e-9));
  assert.deepEqual([overgang(0), overgang(1)], [VILA, KROKT]);
  // Nästan samma par igen: lyftet är sparat, men ändarna är de nya.
  const nastan: Stallning = { ...KROKT, leder: { ...KROKT.leder, Head: { vridning: KROKT.leder.Head!.vridning!.map((x) => x + 1e-6) } } };
  assert.deepEqual(figur.overgang(VILA, nastan)(1), nastan);

  const topp = (andel: number): Vector3 => {
    figur.stall(overgang(andel));
    return new Vector3(...figur.punkt('RightHandMiddle3')!);
  };
  const steg = Array.from({ length: 100 }, (_, i) => topp(i / 100).distanceTo(topp((i + 1) / 100)));
  const storst = Math.max(...steg);
  assert.ok(steg[0]! < storst / 10 && steg.at(-1)! < storst / 10, 'handen ska börja och sluta långsamt');
  const ryck = Math.max(...steg.slice(1).map((s, i) => Math.abs(s - steg[i]!)));
  assert.ok(ryck < storst / 5, `farten hoppar ${ryck} m mellan två steg`);
});

test('en fil som inte går att hämta eller läsa nekas i klartext, och scenen är orörd', async (t) => {
  const scen = new Scene();
  const trasig = provdocka().slice(0, 5000);
  await assert.rejects(laddaDocka(scen, adressen(trasig)), /^Error: Dockans 3D-fil är trasig\.$/);
  const hamtning = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(laddaDocka(scen, '/docka.glb'), /gick inte att hämta\. Servern svarade 404\./);
  hamtning.mock.mockImplementation(() => Promise.reject(new TypeError('nätet')));
  await assert.rejects(laddaDocka(scen, '/docka.glb'), /Kontrollera nätet/);
  assert.equal(scen.children.length, 0);
});

test('en hämtning som hänger nekas när tiden är ute, för dockan och för bordet, och scenen är orörd', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const scen = new Scene();
  const filer = {
    Dockans: () => laddaDocka(scen, '/docka.glb'),
    Bordets: () => laddaBord(scen, '/bord.glb', BORDEN[0]),
  };
  /** Som nätet när det hänger: inget händer förrän den som frågade avbryter. */
  const avbrott = (signal: AbortSignal | null | undefined) =>
    new Promise<never>((_, neka) => signal?.addEventListener('abort', () => neka(new DOMException('avbruten', 'AbortError'))));
  const hanger: Record<string, typeof fetch> = {
    'inget svar': (_, val) => avbrott(val?.signal),
    'svar utan innehåll': async (_, val) => new Response(new ReadableStream({ start: (strom) => void avbrott(val?.signal).catch((fel) => strom.error(fel)) })),
  };
  for (const [hur, svara] of Object.entries(hanger)) {
    const hamtning = t.mock.method(globalThis, 'fetch', svara);
    for (const [vems, ladda] of Object.entries(filer)) {
      let svaret = 'väntar';
      ladda().then(() => (svaret = 'klar'), (fel: Error) => (svaret = fel.message));
      const ga = async (ms: number): Promise<void> => {
        await new Promise(setImmediate);
        t.mock.timers.tick(ms);
        await new Promise(setImmediate);
      };
      await ga(LANGSTA_HAMTNING - 1);
      assert.equal(svaret, 'väntar', hur);
      await ga(1);
      assert.equal(svaret, `${vems} 3D-fil tog för lång tid att hämta. Kontrollera nätet och försök igen.`, hur);
    }
    hamtning.mock.restore();
  }
  assert.equal(scen.children.length, 0);
});

test('dockan ger skugga och syns alltid, och slapp lämnar tillbaka allt', async () => {
  const { scen, figur, hud } = await ladda();
  assert.deepEqual([hud.castShadow, hud.frustumCulled], [true, false]);
  const slappta: string[] = [];
  hud.geometry.addEventListener('dispose', () => slappta.push('nätet'));
  (hud as Mesh & { material: { addEventListener(namn: 'dispose', svara: () => void): void } }).material.addEventListener('dispose', () => slappta.push('materialet'));
  // Skelettets bild finns först när grafikkortet har ritat dockan.
  hud.skeleton.computeBoneTexture();
  hud.skeleton.boneTexture!.addEventListener('dispose', () => slappta.push('skelettet'));
  figur.slapp();
  assert.deepEqual(slappta.sort(), ['materialet', 'nätet', 'skelettet']);
  assert.equal(scen.children.length, 0);
});
