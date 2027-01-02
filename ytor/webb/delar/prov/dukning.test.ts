import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dukningen } from '../dukning.ts';

test('ett spelbord har samma filt varje gång, och ett bolags första bord ser olika ut', () => {
  const borden = ['kvallsbordet', 'nattbordet', 'dealerbordet'].map(dukningen);
  assert.deepEqual(borden, ['kvallsbordet', 'nattbordet', 'dealerbordet'].map(dukningen));
  assert.equal(new Set(borden.map(({ bord }) => bord)).size, 3);
  for (const { dealer } of borden) assert.match(dealer, /^(?:grafit|elfenben)$/);
});
