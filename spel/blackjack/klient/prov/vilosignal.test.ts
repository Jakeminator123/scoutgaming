import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vilosignal, viloslump } from '../vilosignal.ts';
import { avgjortLage, nyHand, nyttLage, rundlage } from './lage.ts';

test('varför dealern vilar: null medan ett kort är på väg och innan utfallet får synas', () => {
  const runda = rundlage([nyHand(3)]), avgjord = avgjortLage([nyHand(3)]);
  assert.deepEqual([4_999, 5_000, 19_999, 20_000].map((nu) => vilosignal(runda, nu)), [null, 'val', 'val', null]);
  assert.deepEqual([4_999, 5_000].map((nu) => vilosignal(avgjord, nu)), [null, 'slut']);
  // Läget kom vid 1 000. En insats på bordet är aldrig en lång väntan.
  assert.deepEqual([1_000, 30_999, 31_000].map((nu) => vilosignal(nyttLage(), nu)), ['ledig', 'ledig', 'lang']);
  assert.equal(vilosignal(nyttLage({ mina: [3], insatser: { 3: { main: 500 } } }), 31_000), 'insats');
});

test('slumpen i vilan är lika på två skärmar, och byts med tidsluckan och insatsfönstret', () => {
  const min = nyttLage({ mina: [3], me: { available: 100 } }), din = nyttLage({ andras: [2], serverNow: 9_000 });
  const tal = (lage: typeof min, nu: number): number[] => [0, 1, 2, 3].map(viloslump(lage, nu));
  assert.deepEqual(tal(min, 40_000), tal(din, 49_999));
  assert.notDeepEqual(tal(min, 40_000), tal(min, 50_000));
  assert.notDeepEqual(tal(min, 40_000), tal({ ...min, windowId: 'fonster-2' }, 40_000));
  // Jämnt fördelat, så att Sällan, Ibland och Ofta betyder det de säger.
  const alla = Array.from({ length: 2_000 }, (_, i) => viloslump(min, i * 10_000)(0));
  const tiondelar = Array.from({ length: 10 }, (_, i) => alla.filter((ett) => Math.floor(ett * 10) === i).length);
  assert.ok(tiondelar.every((antal) => antal > 140 && antal < 260), tiondelar.join(' '));
});
