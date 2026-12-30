// Dörren när en hämtning hänger. Ritaren är påhittad och ytan syns inte, så inget ritas. Bilden prövas i Chrome av prov/klick.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { provbord } from '@scout/prov-klick/provdocka';
import { skapaUppspelare, type Uppspelare, type Uppspelarval } from '@scout/visning-scen3d';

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
