import assert from 'node:assert/strict';
import test from 'node:test';
import type { Atgard } from '@scout/spel-blackjack/kontrakt/lage';
import { dragForTangent, TANGENTER, type Tangenttryck } from '../genvagar.ts';

const ALLA: readonly Atgard[] = ['hit', 'stand', 'double', 'split'];
const tryck = (over: Partial<Tangenttryck>): Tangenttryck => ({
  key: 'h', code: 'KeyH', repeat: false, isComposing: false, defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over,
});
const drag = (over: Partial<Tangenttryck>, tillatna = ALLA, iPanelen = true) => dragForTangent(tryck(over), { iPanelen, tillatna });

test('H, S, D och P ger sina drag, också med skiftlåset på', () => {
  for (const atgard of ALLA) {
    const key = TANGENTER[atgard];
    assert.deepEqual([drag({ key }), drag({ key: key.toLowerCase() })], [atgard, atgard]);
  }
  assert.deepEqual([drag({ key: 'x', code: 'KeyX' }), drag({ key: 'Enter', code: 'Enter' }), drag({ key: ' ', code: 'Space' })], [null, null, null]);
});

test('ett drag som inte är tillåtet ger inget', () => {
  assert.equal(drag({ key: 'd' }, ['hit', 'stand']), null);
  assert.equal(drag({ key: 'p' }, ['hit', 'stand', 'double']), null);
  assert.equal(drag({ key: 'h' }, []), null);
});

test('utanför panelen, med en hjälptangent, vid upprepning, inmatning eller ett hanterat tryck händer inget', () => {
  assert.equal(drag({}, ALLA, false), null);
  for (const falt of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'repeat', 'isComposing', 'defaultPrevented'] as const) {
    assert.equal(drag({ [falt]: true }), null, falt);
  }
  assert.equal(drag({ key: undefined as unknown as string }), null, 'ett tryck utan tangent');
  assert.equal(drag({}), 'hit');
});

test('utan latinska bokstäver gäller tangentens plats, annars alltid bokstaven', () => {
  assert.deepEqual(
    [drag({ key: 'р', code: 'KeyH' }), drag({ key: 'ы', code: 'KeyS' }), drag({ key: 'в', code: 'KeyD' }), drag({ key: 'з', code: 'KeyP' })],
    ['hit', 'stand', 'double', 'split'],
  );
  assert.equal(drag({ key: 'x', code: 'KeyH' }), null);
  assert.equal(drag({ key: 'd', code: 'KeyH' }), 'double', 'ett annat latinskt tangentbord');
  assert.deepEqual([drag({ key: 'ф', code: 'KeyA' }), drag({ key: 'Dead', code: 'KeyH' })], [null, null]);
});
