import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arBolagsslug, begartBolag, UPPTAGNA } from '../slug.ts';

test('adressen: gemener och siffror i led med bindestreck, högst 63 tecken', () => {
  for (const ja of ['a', 'a1', 'bolag-a', 'bolag-1-2', 'scout', 'a'.repeat(63), `a-${'1'.repeat(61)}`]) {
    assert.equal(arBolagsslug(ja), true, ja);
  }
  for (const nej of [
    '', 'a'.repeat(64), 'Bolag', 'bolag_a', '-bolag', 'bolag-', 'bolag--a', '1bolag', 'bolag a', ' bolag', 'bolag\n',
    'bölag', 'bolag.a', 'bolag/a', '../bolag', 'bolag%20a',
    undefined, null, 7, {}, [], ['bolag-a'], new String('bolag-a'),
  ]) {
    assert.equal(arBolagsslug(nej), false, JSON.stringify(nej));
  }
});

test('ett bolag får inte heta som en sida', () => {
  assert.deepEqual([...UPPTAGNA].sort(), [
    '_next', 'api', 'chef', 'historik', 'lobby', 'logga-in', 'profil', 'shared-room', 'spelbolag', 'studio', 'visning',
  ]);
  assert.equal(Object.isFrozen(UPPTAGNA), true);
  for (const upptaget of UPPTAGNA) assert.equal(arBolagsslug(upptaget), false, upptaget);
  // Bara hela ordet är upptaget.
  for (const ledigt of ['chefen', 'lobby-a', 'min-studio']) assert.equal(arBolagsslug(ledigt), true, ledigt);
});

test('valet ur adressen: inget är undefined, och allt utom exakt ett giltigt namn är null', () => {
  assert.equal(begartBolag([]), undefined);
  assert.equal(begartBolag(['bolag-a']), 'bolag-a');
  for (const nej of [['bolag-a', 'bolag-b'], ['bolag-a', 'bolag-a'], [''], ['Bolag-A'], ['chef'], ['bolag-a', '']]) {
    assert.equal(begartBolag(nej), null, JSON.stringify(nej));
  }
});
