import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exempel } from '../../../../texter/visning/exempel.ts';
import { spelHos } from '../spelurval.ts';

test('varje spel syns hos sitt bolag och ingen annanstans, och alla spel syns hos alla', () => {
  assert.deepEqual(spelHos(exempel.spel, 'alla'), exempel.spel);
  for (const { id } of exempel.bolag) {
    const hos = spelHos(exempel.spel, id);
    assert.ok(hos.length > 0, `${id} har inget spel att visa`);
    assert.deepEqual(hos, exempel.spel.filter(({ bolag }) => bolag === id));
  }
  const delade = exempel.bolag.flatMap(({ id }) => spelHos(exempel.spel, id));
  assert.deepEqual(new Set(delade), new Set(exempel.spel), 'ett spel kom inte med hos något bolag');
  assert.equal(delade.length, exempel.spel.length);
});
