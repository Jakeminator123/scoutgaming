// En egen 3D-fil bakom bordet. Ritaren är påhittad och ytan syns inte. Bilden prövas i Chrome av prov/klick.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { provbord, provdocka, PROVSPAR } from '@scout/prov-klick/provdocka';
import { Box3, BufferGeometry, Light, type Object3D, Scene, SkinnedMesh, Vector3 } from 'three';
import { laddaModell } from '../egen-modell.ts';
import { skapaUppspelare, type Uppspelare, type Uppspelarval } from '../index.ts';

/** Svarar på allt som three och trycket frågar grafiken om när en scen startar. */
const grafik: unknown = new Proxy({}, {
  get(_, namn: string) {
    if (namn === 'getParameter') return (vad: string) => (vad === 'VERSION' ? 'WebGL 2.0' : /BOX/.test(vad) ? [0, 0, 0, 0] : 16);
    if (namn === 'getShaderPrecisionFormat') return () => ({ precision: 23 });
    if (/^[A-Z]/.test(namn)) return namn;
    if (/^create|Attributes$|^measureText$/.test(namn)) return () => ({ width: 1 });
    return () => (/Info/.test(namn) ? '' : 0);
  },
  set: () => true,
});
const yta = { clientWidth: 0, clientHeight: 0, addEventListener() {}, removeEventListener() {}, getContext: () => grafik };
/** Det som väntar på skärmens nästa bild. */
const vantar = new Map<number, (nu: number) => void>();
let bildnummer = 0;
Object.assign(globalThis, {
  self: globalThis,
  devicePixelRatio: 1,
  document: { createElement: () => yta },
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame: (svara: (nu: number) => void) => (vantar.set(++bildnummer, svara), bildnummer),
  cancelAnimationFrame: (nr: number) => vantar.delete(nr),
});
const nastaBild = (nu: number): void => {
  const svaren = [...vantar.values()];
  vantar.clear();
  for (const svara of svaren) svara(nu);
};

type Dokument = any;
/** Provdockan med ett ändrat dokument. Talen i filen är desamma. */
function andrad(andra: (dok: Dokument) => void): Uint8Array<ArrayBuffer> {
  const fil = provdocka();
  const slut = 20 + new DataView(fil.buffer).getUint32(12, true);
  const dok = JSON.parse(new TextDecoder().decode(fil.subarray(20, slut)));
  andra(dok);
  const text = new TextEncoder().encode(JSON.stringify(dok));
  const langd = Math.ceil(text.length / 4) * 4;
  const ny = new Uint8Array(20 + langd + fil.length - slut).fill(0x20, 20, 20 + langd);
  ny.set(fil.subarray(0, 20));
  ny.set(text, 20);
  ny.set(fil.subarray(slut), 20 + langd);
  const vy = new DataView(ny.buffer);
  vy.setUint32(8, ny.length, true);
  vy.setUint32(12, langd, true);
  return ny;
}
const utanRorelser = (dok: Dokument): void => void delete dok.animations;
const adressen = (fil: Uint8Array<ArrayBuffer>): string => URL.createObjectURL(new Blob([fil]));
const DOCKAN = adressen(provdocka());
const STILLA = adressen(andrad(utanRorelser));
const TRASIG = adressen(provdocka().slice(0, 5000));
const nara = (fick: number, vantat: number, marginal = 1e-4): void => assert.ok(Math.abs(fick - vantat) <= marginal, `${fick} skulle vara ${vantat}`);

async function starta(t: TestContext, niva: Uppspelarval['niva'] = 'dator'): Promise<{ scen: Uppspelare; rot: Object3D }> {
  vantar.clear();
  const lagg = t.mock.method(Scene.prototype, 'add');
  const form = MATT.form;
  const scen = skapaUppspelare({
    yta: yta as Uppspelarval['yta'],
    niva,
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
/** Figurerna i scenen som syns. */
const framme = (rot: Object3D): SkinnedMesh[] => {
  const ut: SkinnedMesh[] = [];
  rot.traverseVisible((del) => {
    if (del instanceof SkinnedMesh) ut.push(del);
  });
  return ut;
};

test('modellen står bakom bordet med fötterna på golvet, vänd mot spelarna, och en ovanlig storlek visas som en person', async () => {
  const ramen = async (skala: number) => {
    const scen = new Scene();
    const figur = await laddaModell(scen, adressen(andrad((dok) => {
      utanRorelser(dok);
      const hoft = dok.nodes.find((nod: Dokument) => nod.name === 'Hips');
      hoft.scale = [skala, skala, skala];
      // En lampa i filen hade lyst på bordet.
      dok.extensionsUsed = ['KHR_lights_punctual'];
      dok.extensions = { KHR_lights_punctual: { lights: [{ type: 'point' }] } };
      hoft.extensions = { KHR_lights_punctual: { light: 0 } };
    })));
    assert.equal(framme(scen).length, 0, 'hon syns inte förrän visa');
    figur.visa();
    const [hud] = framme(scen);
    scen.traverse((del) => assert.ok(!(del instanceof Light)));
    const led = (namn: string) => hud!.skeleton.bones.find(({ name }) => name === namn)!.getWorldPosition(new Vector3());
    return { figur, ram: new Box3().setFromObject(scen), tar: led('eyeL').z - led('Head').z };
  };
  const [vanlig, liten, stor] = [await ramen(1), await ramen(0.1), await ramen(100)];
  const hojd = vanlig.figur.hojd;
  assert.ok(hojd > 1.5 && hojd < 1.9, `provdockan är ${hojd} m`);
  nara(liten.figur.hojd, hojd * 0.1);
  nara(stor.figur.hojd, hojd * 100, 1e-2);
  for (const [{ ram, tar }, vantad] of [[vanlig, hojd], [liten, 1.73], [stor, 1.73]] as const) {
    nara(ram.max.y - ram.min.y, vantad);
    nara(ram.min.y, -MATT.golv.underFilten);
    nara(ram.min.x + ram.max.x, 0);
    assert.ok(ram.max.z < MATT.filt.bakkant, 'hela modellen är bakom filten');
    assert.ok(tar > 0, 'ögonen är på den sida som vetter mot spelarna');
  }
});

test('egna rörelser spelas efter varandra om och om igen, och en modell som ska stå stilla rör sig aldrig', async (t) => {
  const { scen, rot } = await starta(t);
  const modell = await scen.modell({ fil: DOCKAN, spela: true });
  const spar = Object.values(PROVSPAR);
  assert.equal(modell.rorelser, spar.length);
  const handen = framme(rot)[0]!.skeleton.bones.find(({ name }) => name === 'RightArm')!;
  const langd = (nr: number): number => ((spar[nr]!.rutor.length - 1) / spar[nr]!.bilderPerSekund) * 1000;
  /** Ledens vridning i den ruta som ska synas. */
  const skaVara = (nr: number, ms: number): void => {
    const { rutor, bilderPerSekund } = spar[nr]!;
    const vridning = rutor[Math.round((ms / 1000) * bilderPerSekund)]!.vridningar.RightArm!;
    const lika = Math.abs(handen.quaternion.toArray().reduce((summa, tal, i) => summa + tal * vridning[i]!, 0));
    nara(lika, 1, 1e-4);
  };
  let nu = 1000;
  nastaBild(nu);
  skaVara(0, 0);
  for (const nr of [...spar.keys(), 0]) {
    for (let ms = 100; ms < langd(nr); ms += 100) {
      nastaBild((nu += 100));
      if (ms % 500 === 0) skaVara(nr, ms);
    }
    nastaBild((nu += 100));
    skaVara((nr + 1) % spar.length, 0);
  }
  // En flik som har varit dold hoppar inte fram.
  nastaBild((nu += 60_000));
  skaVara(1, 100);
  modell.stang();
  assert.equal(vantar.size, 0);

  const lederna = (): number[][] => framme(rot)[0]!.skeleton.bones.map(({ position, quaternion }) => [...position, ...quaternion]);
  const utan = await scen.modell({ fil: STILLA, spela: true });
  assert.deepEqual([utan.rorelser, vantar.size, framme(rot).length], [0, 0, 1]);
  const grundlaget = lederna();
  // Filen har rörelser, men ska stå stilla: samma läge som filen utan dem, och inget väntar på nästa bild.
  const stilla = await scen.modell({ fil: DOCKAN, spela: false });
  assert.deepEqual([stilla.rorelser, vantar.size, framme(rot).length], [spar.length, 0, 1]);
  assert.deepEqual(lederna(), grundlaget);
  // Provet ser skillnaden: med rörelserna står hon annorlunda redan från början.
  await scen.modell({ fil: DOCKAN, spela: true });
  assert.notDeepEqual(lederna(), grundlaget);
  assert.equal(vantar.size, 1);
  scen.stang();
});

test('den förra dealern står kvar tills den nya är klar, och vid ett fel, ett avbrott eller ett nyare val', async (t) => {
  const { scen, rot } = await starta(t);
  const vridningar = PROVSPAR.vila.rutor[0]!.vridningar;
  const docka = await scen.docka({ fil: DOCKAN, vila: null });
  // Utan vila syns hon först när hon har ställts.
  scen.visaPose({ stallning: { leder: Object.fromEntries(Object.entries(vridningar).map(([led, v]) => [led, { vridning: [...v] }])), kort: null, former: {} } });
  const [dealern] = framme(rot);
  const kvar = (): void => assert.deepEqual(framme(rot), [dealern]);

  await assert.rejects(scen.modell({ fil: TRASIG, spela: true }), /^Error: Filen går inte att visa\.$/);
  await assert.rejects(scen.modell({ fil: 'https://filer.example/docka.glb', spela: true }), /^Error: Bara en fil på den här datorn går att prova\.$/);
  const avbrott = new AbortController();
  const avbruten = scen.modell({ fil: DOCKAN, spela: true, avbryt: avbrott.signal });
  avbrott.abort();
  await assert.rejects(avbruten, /^Error: Dealern avbröts innan den var klar\.$/);
  kvar();
  assert.ok(docka.punkt('Head'));

  const forst = scen.modell({ fil: DOCKAN, spela: true });
  const sist = scen.modell({ fil: STILLA, spela: true });
  kvar();
  await assert.rejects(forst, /^Error: En annan docka ställdes fram\.$/);
  const modell = await sist;
  assert.equal(framme(rot).length, 1);
  assert.notEqual(framme(rot)[0], dealern);
  assert.equal(scen.punkt('hand', 'R'), null);
  // Den gamla dockan är stängd, så att stänga den igen rör inte modellen.
  docka.stang();
  assert.equal(framme(rot).length, 1);

  const nasta = await scen.docka({ fil: DOCKAN, vila: null });
  assert.equal(framme(rot).length, 0, 'modellen är borta, och dockan syns när hon har ställts');
  modell.stang();
  assert.ok(nasta.punkt('Head'));
  scen.stang();
});

test('allt släpps när modellen stängs, när scenen stängs och när något går fel', async (t) => {
  const levande = new Set<BufferGeometry>();
  const { scen, rot } = await starta(t);
  /** Näten som modellen har lagt i scenen. */
  const folj = (): SkinnedMesh => {
    const [hud] = framme(rot);
    levande.add(hud!.geometry);
    hud!.geometry.addEventListener('dispose', () => levande.delete(hud!.geometry));
    return hud!;
  };
  const antal = rot.children.length;
  const modell = await scen.modell({ fil: DOCKAN, spela: true });
  const hud = folj();
  const slappt: string[] = [];
  (hud.material as unknown as { addEventListener(namn: 'dispose', svara: () => void): void }).addEventListener('dispose', () => slappt.push('materialet'));
  hud.skeleton.computeBoneTexture();
  hud.skeleton.boneTexture!.addEventListener('dispose', () => slappt.push('skelettet'));
  modell.stang();
  modell.stang();
  assert.deepEqual([slappt.sort(), levande.size, rot.children.length, vantar.size], [['materialet', 'skelettet'], 0, antal, 0]);

  // Går den inte att rita är den borta igen.
  const nekas = t.mock.method(SkinnedMesh.prototype, 'computeBoundingBox', () => assert.fail('trasig hud'));
  await assert.rejects(scen.modell({ fil: DOCKAN, spela: true }), /^Error: Filen går inte att visa\.$/);
  nekas.mock.restore();
  assert.equal(rot.children.length, antal);

  await scen.modell({ fil: DOCKAN, spela: true });
  folj();
  const paVag = scen.modell({ fil: STILLA, spela: true });
  scen.stang();
  await assert.rejects(paVag, /^Error: Scenen stängdes innan/);
  assert.deepEqual([levande.size, vantar.size, scen.minne()], [0, 0, 0]);
  await assert.rejects(scen.modell({ fil: DOCKAN, spela: true }), /förrän bordet är klart/);
});
