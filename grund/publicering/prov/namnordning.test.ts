// Namnordningen som lobbyn, chefens listor och förkontrollen av ett bolag delar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iNamnordning, jamforNamn } from '../lagring/namnordning.ts';

test('namnordningen är svensk, räknar tal som tal och ändrar inte listan den får', () => {
  const namn = ['Öl', 'Bord 10', 'Äpple', 'zebra', 'Bord 2', 'Åker', 'Zorro'];
  assert.deepEqual(namn.toSorted(jamforNamn), ['Bord 2', 'Bord 10', 'zebra', 'Zorro', 'Åker', 'Äpple', 'Öl']);
  // Lika namn står i nyckelns ordning, vilken ordning de än kom i.
  const rader = [{ namn: 'Bord', id: 'b' }, { namn: 'Bord', id: 'a' }, { namn: 'Ask', id: 'c' }];
  const fore = structuredClone(rader);
  for (const lista of [rader, rader.toReversed()]) {
    assert.deepEqual(iNamnordning(lista, ({ id }) => id).map(({ id }) => id), ['c', 'a', 'b']);
  }
  assert.deepEqual(rader, fore);
});
