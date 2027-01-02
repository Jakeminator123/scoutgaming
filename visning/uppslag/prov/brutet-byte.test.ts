import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arBrutetByte } from '../brutet-byte.ts';

test('bara ett sidbyte som webbläsaren bröt räknas som ofarligt', () => {
  const brutet = 'Transition was aborted because of invalid state';
  for (const mening of [brutet, `${brutet}. Viewport size changed`]) assert.ok(arBrutetByte(new DOMException(mening, 'InvalidStateError')), mening);
  for (const fel of [
    new DOMException('Transition was aborted because of timeout in DOM update', 'TimeoutError'),
    new DOMException('The object is in an invalid state', 'InvalidStateError'),
    new DOMException(brutet, 'AbortError'),
    new Error(brutet),
    brutet,
    null,
  ]) assert.ok(!arBrutetByte(fel), String(fel));
});
