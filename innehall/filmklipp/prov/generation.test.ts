// Generationen avgör vilka klipp som får spelas i följd.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kapgeneration, KAPSATT } from '../generation.ts';

const [EN, EN_TILL] = ['00000000-0000-4000-8000-00000000b701', '00000000-0000-4000-8000-00000000b702'];

test('samma tagning har alltid samma generation, och två tagningar aldrig samma', () => {
  // Skrivet för hand: ändras talet utan att KAPSATT höjs görs varje klipp en gång till.
  assert.deepEqual([KAPSATT, kapgeneration(EN)], [1, 'kapad-1-b73e9f3177c7e6e1d10a095b']);
  assert.notEqual(kapgeneration(EN), kapgeneration(EN_TILL));
  const bokstaver = 'abcdef00-0000-4000-8000-00000000b701';
  assert.equal(kapgeneration(bokstaver.toUpperCase()), kapgeneration(bokstaver));
});

test('den ryms i databasens 40 tecken, bär räknesättets nummer och är aldrig tagningens id', () => {
  for (let nr = 0; nr < 50; nr++) {
    const id = `00000000-0000-4000-8000-0000000000${String(nr).padStart(2, '0')}`;
    assert.match(kapgeneration(id), new RegExp(`^kapad-${KAPSATT}-[0-9a-f]{24}$`));
    assert.ok(kapgeneration(id).length <= 40 && !kapgeneration(id).includes(id.replaceAll('-', '').slice(0, 12)));
  }
});
