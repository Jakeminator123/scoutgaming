// Tryckets typsnitt: vad bordet väntar på, och vad trycket skrivs med. Sidan är påhittad, så hur trycket ser ut syns bara i en
// webbläsare.
import './grafik.ts';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { provbord } from '@scout/prov-klick/provdocka';
import { Scene } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { laddaBord } from '../bord.ts';
import { LANGSTA_VANTAN, TRYCKTYPSNITT, vantaPaTypsnitt } from '../tryck.ts';
import type { Typsnitt } from '../typer.ts';

const adressen = (fil: Uint8Array<ArrayBuffer>): string => URL.createObjectURL(new Blob([fil]));
/** Låter allt som redan är avgjort hinna klart. */
const ettVarv = (): Promise<void> => new Promise((klart) => setImmediate(klart));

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
