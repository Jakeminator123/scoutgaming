import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { andas, sidbytetSlut } from '../rum/andrum.ts';

type Byte = { finished: Promise<void> };
/** Webbläsarens sida, med det sidbyte som pågår. */
const sidan = (byte: Byte | null | undefined): { activeViewTransition: Byte | null | undefined } => {
  const ny = { activeViewTransition: byte };
  Object.assign(globalThis, { document: ny });
  return ny;
};
afterEach(() => void Reflect.deleteProperty(globalThis, 'document'));

/** Ett byte som tar slut när provet säger till. */
function nyttByte(): { byte: Byte; slut: () => void; brutet: () => void } {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  return { byte: { finished: promise }, slut: () => resolve(), brutet: () => reject(new Error('avbrutet')) };
}
/** Om löftet är klart efter en stund. */
const klart = (lofte: Promise<void>): Promise<boolean> =>
  Promise.race([lofte.then(() => true), new Promise<boolean>((svar) => void setTimeout(svar, 20, false))]);

test('utan sidbyte, utan stöd i webbläsaren och utan sida fortsätter bygget genast', async () => {
  assert.equal(await klart(andas()), true);
  for (const byte of [null, undefined]) {
    sidan(byte);
    assert.equal(await klart(andas()), true);
  }
});

test('bygget väntar ut ett sidbyte, också det som börjar direkt efter', async () => {
  const [forsta, andra] = [nyttByte(), nyttByte()];
  const sida = sidan(forsta.byte);
  const bygget = andas();
  assert.equal(await klart(bygget), false);
  sida.activeViewTransition = andra.byte;
  forsta.slut();
  assert.equal(await klart(bygget), false);
  sida.activeViewTransition = null;
  andra.slut();
  assert.equal(await klart(bygget), true);
});

test('ett avbrutet sidbyte, och ett som webbläsaren inte har städat, håller aldrig upp bygget', async () => {
  const avbrutet = nyttByte();
  sidan(avbrutet.byte);
  avbrutet.brutet();
  assert.equal(await klart(sidbytetSlut()), true);
});
