import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byggKarta, rutnatet } from '../karta.ts';
import { nastaCell } from '../tangenter.ts';

// Hand 2: kolumnen för kort 1 är tom för platserna, och bara dealern på sista raden har en ruta där.
const { nat } = rutnatet(byggKarta([], { bilderPerSekund: 25, metod: 'rorelse' }), 'giv', 2);
assert.ok(nat);

test('pilarna går en ruta, hoppar över tomma och stannar i kanten', () => {
  assert.deepEqual(nastaCell(nat, [2, 3], 'ArrowRight'), [2, 4]);
  assert.deepEqual(nastaCell(nat, [2, 3], 'ArrowLeft'), [2, 2]);
  assert.deepEqual(nastaCell(nat, [2, 3], 'ArrowDown'), [3, 3]);
  assert.deepEqual(nastaCell(nat, [2, 3], 'ArrowUp'), [1, 3]);
  // Bara tomma celler åt det hållet, eller ingen alls.
  assert.deepEqual(nastaCell(nat, [2, 1], 'ArrowLeft'), [2, 1]);
  assert.deepEqual(nastaCell(nat, [7, 0], 'ArrowUp'), [7, 0]);
  assert.deepEqual(nastaCell(nat, [0, 6], 'ArrowRight'), [0, 6]);
  assert.deepEqual(nastaCell(nat, [7, 6], 'ArrowDown'), [7, 6]);
  // En tom cell mitt i raden hoppas över.
  const hal = { ...nat, rader: nat.rader.map((rad, r) => (r === 2 ? { ...rad, rutor: rad.rutor.with(4, null) } : rad)) };
  assert.deepEqual(nastaCell(hal, [2, 3], 'ArrowRight'), [2, 5]);
  assert.deepEqual(nastaCell(hal, [1, 4], 'ArrowDown'), [3, 4]);
});

test('Home och End går till radens första och sista ruta, och andra tangenter gör inget', () => {
  assert.deepEqual(nastaCell(nat, [2, 4], 'Home'), [2, 1]);
  assert.deepEqual(nastaCell(nat, [7, 4], 'Home'), [7, 0]);
  assert.deepEqual(nastaCell(nat, [2, 4], 'End'), [2, 6]);
  for (const tangent of ['Tab', 'Enter', ' ', 'a', 'toString']) assert.equal(nastaCell(nat, [2, 4], tangent), null);
});
