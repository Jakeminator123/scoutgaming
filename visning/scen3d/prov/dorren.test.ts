// Dörren när en hämtning hänger. Ritaren är påhittad och ytan syns inte, så inget ritas. Bilden prövas i Chrome av prov/klick.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { provbord, provdocka, PROVSPAR } from '@scout/prov-klick/provdocka';
import { type Pose, skapaUppspelare, type Uppspelare, type Uppspelarval } from '@scout/visning-scen3d';
import { tillSkarm } from '../platser.ts';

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
  requestAnimationFrame: () => 1,
  cancelAnimationFrame() {},
});

const BORDSFIL = URL.createObjectURL(new Blob([provbord()]));

function starta(bord: string): Uppspelare {
  const form = MATT.form;
  return skapaUppspelare({
    yta: yta as Uppspelarval['yta'],
    niva: 'enkel',
    filer: { bord },
    fel: (orsak) => assert.fail(orsak),
    scen: {
      sceneId: 'prov',
      version: 1,
      dealer: { slag: 'stillbild' },
      bord: BORDEN[0],
      mattversion: MATT.version,
      platsversion: PLATSVERSION,
      bakgrund: { slag: 'studio' },
      sko: { id: 'sko', namn: 'Sko', slag: 'sko', form },
      slask: { id: 'slask', namn: 'Slask', slag: 'slask', form },
      stol: null,
      stillbild: null,
    },
  });
}

/** Hämtningen av `adress` hänger tills den avbryts. Allt annat hämtas som vanligt. */
function hang(t: TestContext, adress: string): void {
  const riktig = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (vad: string, val?: RequestInit) =>
    vad === adress ? new Promise((_, neka) => val?.signal?.addEventListener('abort', () => neka(new Error('avbruten')))) : riktig(vad, val));
}

/** Meningen som den som väntar får, eller att det fortfarande är tyst när allt som är på väg har hunnit fram. */
const beskedet = (lofte: Promise<unknown>): Promise<string> =>
  Promise.race([
    lofte.then(() => 'klar', (fel: Error) => fel.message),
    new Promise<string>((klart) => setImmediate(() => setImmediate(klart, 'tyst'))),
  ]);

test('stängs scenen medan bordet hämtas får den som väntar svar genast', async (t) => {
  hang(t, '/bord.glb');
  const { klar, stang } = starta('/bord.glb');
  assert.equal(await beskedet(klar), 'tyst');
  stang();
  assert.equal(await beskedet(klar), 'Scenen stängdes innan allt var hämtat.');
});

test('stängs scenen medan dockan hämtas får den som väntar svar genast', async (t) => {
  hang(t, '/docka.glb');
  const { klar, docka, stang } = starta(BORDSFIL);
  await klar;
  const dockan = docka({ fil: '/docka.glb', vila: null });
  assert.equal(await beskedet(dockan), 'tyst');
  stang();
  assert.equal(await beskedet(dockan), 'Scenen stängdes innan allt var hämtat.');
});

test('stängs scenen medan rummets bild hämtas blir löftet klart genast, och rummet visas aldrig', async (t) => {
  hang(t, '/rum.jpg');
  const { klar, bytBakgrund, minne, stang } = starta(BORDSFIL);
  await klar;
  const rummet = bytBakgrund(
    { slag: 'rum', bild: 'fil-1', telefonbild: null, horisont: 0, ljusstyrka: 1, oskarpa: 0, ljus: null, vridning: 0, speglad: false },
    '/rum.jpg',
  );
  assert.equal(await beskedet(rummet), 'tyst');
  stang();
  assert.equal(await beskedet(rummet), 'klar');
  assert.equal(minne(), 0);
});

/** Provdockan i en ruta ur ett provspår, med platserna som spåret säger att lederna har. */
function posen(nr: number): { pose: Pose; platser: Record<string, readonly [number, number, number]> } {
  const { vridningar, hoger, vanster, blick } = PROVSPAR['ge-kort'].rutor[nr]!;
  const leder = Object.fromEntries(Object.entries(vridningar).map(([led, vridning]) => [led, { vridning: [...vridning] }]));
  return {
    pose: { stallning: { leder, kort: null, former: {} }, blick },
    platser: { 'hand R': hoger.handled, 'hand L': vanster.handled, 'armbage R': hoger.armbage, 'armbage L': vanster.armbage, 'blick null': blick },
  };
}
const DELAR = [['hand', 'R'], ['hand', 'L'], ['armbage', 'R'], ['armbage', 'L'], ['blick', null]] as const;

/** Ytan har mått medan `gor` körs. Den påhittade grafiken kan inte rita, så resten av tiden syns den inte. */
function medYta<T>(bredd: number, hojd: number, gor: () => T): T {
  Object.assign(yta, { clientWidth: bredd, clientHeight: hojd });
  try {
    return gor();
  } finally {
    Object.assign(yta, { clientWidth: 0, clientHeight: 0 });
  }
}

test('punkt säger var handen, armbågen och blicken syns, på dator och telefon, och annars null', async () => {
  const { klar, docka, visaPose, punkt, stang } = starta(BORDSFIL);
  await klar;
  const { pose, platser } = posen(20);
  const alla = () => DELAR.map(([del, sida]) => punkt(del, sida));
  const inget = DELAR.map(() => null);
  assert.throws(() => visaPose(pose), /^Error: Ingen dealer står vid bordet, så posen går inte att visa\.$/);
  assert.deepEqual(medYta(1280, 800, alla), inget);

  const dockan = await docka({ fil: URL.createObjectURL(new Blob([provdocka()])), vila: null });
  // Den som har dockan når inte posen den vägen.
  assert.deepEqual(['visaPose', 'pose', 'tick'].filter((namn) => namn in dockan), []);
  visaPose(pose);
  assert.deepEqual(alla(), inget, 'ytan har inga mått');
  for (const [bredd, hojd] of [[1280, 800], [390, 844]] as const) {
    for (const [del, sida] of DELAR) {
      const fick = medYta(bredd, hojd, () => punkt(del, sida))!;
      const vantat = tillSkarm(platser[`${del} ${sida}`]!, { bredd, hojd }, MATT.kamera)!;
      assert.ok(Math.hypot(fick.x - vantat.x, fick.y - vantat.y) < 0.1, `${del} ${sida}: ${fick.x}, ${fick.y} skulle vara ${vantat.x}, ${vantat.y}`);
      assert.ok(fick.meter > 0);
    }
  }
  assert.equal(medYta(390, 844, () => punkt('hand', null)), null);

  const blicken = (): unknown => medYta(390, 844, () => punkt('blick', null));
  visaPose({ ...pose, blick: [0, 0, 5] });
  assert.equal(blicken(), null, 'blicken är bakom kameran');
  visaPose({ stallning: pose.stallning });
  assert.equal(blicken(), null, 'posen har ingen blick');
  visaPose(pose);
  assert.ok(blicken());
  assert.throws(() => visaPose({ stallning: { leder: { svans: {} }, kort: null, former: {} } }), /saknar leden svans/);
  assert.ok(blicken(), 'en nekad pose tog bort den förra');
  dockan.stall(0);
  assert.equal(blicken(), null, 'posen syns inte längre');

  visaPose(pose);
  dockan.stang();
  assert.deepEqual(medYta(390, 844, alla), inget);
  assert.throws(() => visaPose(pose), /Ingen dealer/);
  stang();
  visaPose(pose);
  assert.deepEqual(medYta(390, 844, alla), inget);
});
