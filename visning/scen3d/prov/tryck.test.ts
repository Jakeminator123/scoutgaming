// Tryckets typsnitt: vad bordet väntar på, och vad trycket skrivs med. Sidan är påhittad, så hur trycket ser ut syns bara i en
// webbläsare.
import './grafik.ts';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { provbord } from '@scout/prov-klick/provdocka';
import { type Group, type Material, Mesh, Scene } from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { laddaBord } from '../bord.ts';
import { LANGSTA_HAMTNING } from '../modell.ts';
import { LANGSTA_VANTAN, TRYCKTYPSNITT, vantaPaTypsnitt } from '../tryck.ts';
import type { Typsnitt } from '../typer.ts';

const adressen = (fil: Uint8Array<ArrayBuffer>): string => URL.createObjectURL(new Blob([fil]));
/** Låter allt som redan är avgjort hinna klart. */
const ettVarv = (): Promise<void> => new Promise((klart) => setImmediate(klart));

/** Meningen som den som väntar får, eller att det fortfarande är tyst när allt som är på väg har hunnit fram. */
const beskedet = (lofte: Promise<unknown>): Promise<string> =>
  Promise.race([
    lofte.then(() => 'klar', (fel: Error) => fel.message),
    new Promise<string>((klart) => setImmediate(() => setImmediate(klart, 'tyst'))),
  ]);

/** Tiderna på klockorna som går just nu, i ms. En klocka som har ringt eller stoppats går inte. Gäller tills provet är slut. */
function foljKlockor(t: TestContext): () => number[] {
  const gar = new Map<unknown, number>();
  const [stall, stoppa] = [globalThis.setTimeout, globalThis.clearTimeout];
  t.mock.method(globalThis, 'setTimeout', (gor: () => void, ms: number) => {
    const klocka = stall(() => {
      gar.delete(klocka);
      gor();
    }, ms);
    gar.set(klocka, ms);
    return klocka;
  });
  t.mock.method(globalThis, 'clearTimeout', (klocka: ReturnType<typeof setTimeout> | undefined) => {
    gar.delete(klocka);
    stoppa(klocka);
  });
  return () => [...gar.values()];
}

/** Hur många av modellens nät och material som är lämnade tillbaka, och hur många den har. */
function foljModell(modell: Group): () => { slappta: number; alla: number } {
  const delar = new Set<Mesh['geometry'] | Material>();
  modell.traverse((del) => {
    if (del instanceof Mesh) for (const sak of [del.geometry, del.material as Material | Material[]].flat()) delar.add(sak);
  });
  const slappta = new Set<unknown>();
  for (const del of delar) del.addEventListener('dispose', () => void slappta.add(del));
  return () => ({ slappta: slappta.size, alla: delar.size });
}

/** Väntar tills bordets fil nummer `nr` är läst, och svarar med modellen. */
async function lastModell(last: { mock: { callCount(): number; calls: { result?: unknown }[] } }, nr: number): Promise<Group> {
  for (let varv = 0; varv < 2000 && last.mock.callCount() <= nr; varv++) await ettVarv();
  const { scene } = await (last.mock.calls[nr]!.result as Promise<GLTF>);
  await ettVarv();
  return scene;
}

/** En sida som skriver upp vad som frågas om typsnitten och vilket typsnitt varje tecken skrivs med. Gäller tills provet är slut. */
function stallSida(t: TestContext, load: Typsnitt['load']): string[] {
  const hant: string[] = [];
  const satt: Record<string, unknown> = {};
  const pensel: unknown = new Proxy(satt, {
    get(_, namn: string) {
      if (namn in satt) return satt[namn];
      if (namn === 'measureText') return () => ({ width: 10 });
      return namn === 'fillText' ? () => void hant.push(`skrivet med ${String(satt.font)}`) : () => {};
    },
  });
  const fonts: Typsnitt = { load: (typsnitt, text) => (hant.push(`frågat om ${typsnitt} för ${text}`), load(typsnitt, text)) };
  const sida = { createElement: () => ({ width: 0, height: 0, getContext: () => pensel }), fonts };
  const forut = Object.getOwnPropertyDescriptor(globalThis, 'document')!;
  Object.defineProperty(globalThis, 'document', { value: sida, configurable: true });
  t.after(() => Object.defineProperty(globalThis, 'document', forut));
  return hant;
}

test('bordet väntar på typsnittet, och trycket skrivs med det först när det finns', async (t) => {
  let kom!: () => void;
  const hant = stallSida(t, () => new Promise((klart) => (kom = () => klart([{}]))));
  const last = t.mock.method(GLTFLoader.prototype, 'parseAsync');
  const scen = new Scene();
  const bordet = laddaBord(scen, adressen(provbord()), BORDEN[0]);
  assert.deepEqual(hant, [`frågat om 700 16px "${TRYCKTYPSNITT}" för BLACKJACK BETALAR 3 TILL 2Dealern stannar på 17`]);

  // Bordets fil är läst, men typsnittet har inte kommit.
  for (let varv = 0; varv < 2000 && last.mock.callCount() === 0; varv++) await ettVarv();
  await last.mock.calls[0]!.result;
  await ettVarv();
  assert.deepEqual([hant.length, scen.children.length], [1, 0]);

  kom();
  const lagt = await bordet;
  const skrivet = new Set(hant.slice(1));
  assert.equal(skrivet.size, 2, 'de två raderna har var sin storlek');
  for (const rad of skrivet) assert.match(rad, new RegExp(`^skrivet med 700 [\\d.]+px "${TRYCKTYPSNITT}", "Arial Narrow", "Roboto Condensed", sans-serif$`));
  assert.ok(scen.children.some(({ name }) => name === 'tryck'));
  lagt.slapp();
});

test('ett typsnitt som saknas, inte går att läsa eller hänger stoppar aldrig bordet', async (t) => {
  // Node har ingen sida, och den påhittade har inga typsnitt.
  await vantaPaTypsnitt(undefined);
  await vantaPaTypsnitt();
  // Sidan har inte typsnittet: svaret är tomt.
  await vantaPaTypsnitt({ load: async () => [] });
  await vantaPaTypsnitt({ load: () => Promise.reject(new DOMException('nätet', 'NetworkError')) });

  t.mock.timers.enable({ apis: ['setTimeout'] });
  let klart = false;
  const hanger = vantaPaTypsnitt({ load: () => new Promise(() => {}) }).then(() => void (klart = true));
  t.mock.timers.tick(LANGSTA_VANTAN - 1);
  await ettVarv();
  assert.equal(klart, false);
  t.mock.timers.tick(1);
  await hanger;

  // Hänger typsnittet läggs bordet ändå, med trycket.
  const hant = stallSida(t, () => new Promise(() => {}));
  const last = t.mock.method(GLTFLoader.prototype, 'parseAsync');
  const scen = new Scene();
  const bordet = laddaBord(scen, adressen(provbord()), BORDEN[0]);
  for (let varv = 0; varv < 2000 && last.mock.callCount() === 0; varv++) await ettVarv();
  await last.mock.calls[0]!.result;
  t.mock.timers.tick(LANGSTA_VANTAN);
  (await bordet).slapp();
  assert.ok(hant.length > 1, 'trycket skrevs');
});

test('ett avbrott slutar väntan på typsnittet genast, och ingen klocka går kvar', async (t) => {
  const klockor = foljKlockor(t);
  const stopp = new AbortController();
  const vantan = vantaPaTypsnitt({ load: () => new Promise(() => {}) }, stopp.signal);
  assert.equal(await beskedet(vantan), 'tyst');
  assert.deepEqual(klockor(), [LANGSTA_VANTAN]);
  stopp.abort(new Error('Scenen stängdes.'));
  assert.equal(await beskedet(vantan), 'klar', 'väntan nekas aldrig: den som väntar läser signalen');
  assert.deepEqual(klockor(), []);

  // Är det redan avbrutet frågas det inte om typsnittet.
  let fragat = 0;
  await vantaPaTypsnitt({ load: async () => (fragat++, []) }, stopp.signal);
  assert.deepEqual([fragat, klockor()], [0, []]);

  // Kommer typsnittet, eller går det inte att läsa, stoppas klockan också.
  await vantaPaTypsnitt({ load: async () => [{}] }, new AbortController().signal);
  await vantaPaTypsnitt({ load: () => Promise.reject(new DOMException('nätet', 'NetworkError')) }, new AbortController().signal);
  assert.deepEqual(klockor(), []);
});

test('avbryts bordet medan det väntar på typsnittet nekas det genast, och filen lämnas tillbaka', async (t) => {
  const klockor = foljKlockor(t);
  stallSida(t, () => new Promise(() => {}));
  const last = t.mock.method(GLTFLoader.prototype, 'parseAsync');
  const scen = new Scene();
  const stopp = new AbortController();
  const bordet = laddaBord(scen, adressen(provbord()), BORDEN[0], stopp.signal);

  // Bordets fil är läst, men typsnittet kommer aldrig. Bara dess klocka går.
  const modell = foljModell(await lastModell(last, 0));
  assert.equal(await beskedet(bordet), 'tyst');
  assert.deepEqual(klockor(), [LANGSTA_VANTAN]);
  assert.equal(modell().slappta, 0);

  stopp.abort(new Error('Scenen stängdes innan allt var hämtat.'));
  assert.equal(await beskedet(bordet), 'Scenen stängdes innan allt var hämtat.');
  assert.deepEqual(klockor(), [], 'ingen klocka går kvar');
  assert.ok(modell().alla > 0);
  assert.equal(modell().slappta, modell().alla, 'filens nät och material är lämnade tillbaka');
  assert.equal(scen.children.length, 0);
});

test('ett avbrott före filen, en fil som inte går att läsa och ett lagt bord lämnar ingen klocka och ingen fil kvar', async (t) => {
  const klockor = foljKlockor(t);
  let kom = (): void => {};
  stallSida(t, () => new Promise((klart) => (kom = () => klart([{}]))));
  const last = t.mock.method(GLTFLoader.prototype, 'parseAsync');
  const scen = new Scene();
  const skal = new Error('Scenen stängdes innan allt var hämtat.');

  // Före filen: hämtningen hänger tills den avbryts, och typsnittet har inte kommit.
  const riktig = globalThis.fetch;
  const hamtning = t.mock.method(globalThis, 'fetch', (vad: string, val?: RequestInit) =>
    vad === '/hanger.glb' ? new Promise((_, neka) => val?.signal?.addEventListener('abort', () => neka(new Error('avbruten')))) : riktig(vad, val));
  const fore = new AbortController();
  const hanger = laddaBord(scen, '/hanger.glb', BORDEN[0], fore.signal);
  assert.equal(await beskedet(hanger), 'tyst');
  assert.deepEqual(klockor().sort(), [LANGSTA_VANTAN, LANGSTA_HAMTNING].sort());
  fore.abort(skal);
  assert.equal(await beskedet(hanger), skal.message);
  assert.deepEqual(klockor(), [], 'avbrott före filen');

  // Filen går inte att hämta medan typsnittet väntar.
  hamtning.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  assert.match(await beskedet(laddaBord(scen, '/saknas.glb', BORDEN[0], new AbortController().signal)), /Servern svarade 404\.$/);
  assert.deepEqual(klockor(), [], 'en fil som inte går att hämta');
  hamtning.mock.restore();

  // Filen är trasig medan typsnittet väntar.
  const trasig = provbord();
  await assert.rejects(laddaBord(scen, adressen(trasig.slice(0, trasig.length / 2)), BORDEN[0]), /^Error: Bordets 3D-fil är trasig\.$/);
  assert.deepEqual(klockor(), [], 'en trasig fil');
  assert.equal(scen.children.length, 0);

  // Ett lagt bord: ett avbrott efteråt rör det inte, och slapp lämnar tillbaka allt.
  const efter = new AbortController();
  const [lyssnar, slutar] = [t.mock.method(efter.signal, 'addEventListener'), t.mock.method(efter.signal, 'removeEventListener')];
  const nasta = last.mock.callCount();
  const bordet = laddaBord(scen, adressen(provbord()), BORDEN[0], efter.signal);
  const modell = foljModell(await lastModell(last, nasta));
  kom();
  const lagt = await bordet;
  assert.deepEqual(klockor(), [], 'ett lagt bord');
  assert.ok(lyssnar.mock.callCount() > 0);
  assert.equal(slutar.mock.callCount(), lyssnar.mock.callCount(), 'ingen lyssnar kvar på avbrottet');
  const ilagt = scen.children.length;
  assert.ok(ilagt > 0);
  efter.abort(skal);
  await ettVarv();
  assert.deepEqual([scen.children.length, modell().slappta, klockor()], [ilagt, 0, []]);
  lagt.slapp();
  assert.deepEqual([scen.children.length, modell().slappta], [0, modell().alla]);
});
