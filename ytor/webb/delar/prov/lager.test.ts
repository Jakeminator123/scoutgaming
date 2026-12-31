import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bildadress, lageradress } from '../lager.ts';

const PATH = `scener/00000000-0000-4000-8000-000000000301/${'a'.repeat(64)}.webp`;

test('bara en fil i det publika lagret får en adress, i den form som scenen kräver, och bara https blir en bild', () => {
  const adress = lageradress({ store: 'public', path: PATH });
  assert.equal(adress, `/${PATH}`);
  for (const store of ['blob', 'repo'] as const) assert.equal(lageradress({ store, path: PATH }), null, store);

  const hel = `https://lager.example/${PATH}`;
  assert.equal(bildadress(hel), hel);
  // Till dess värden finns har adressen ingen. Då ritas filten i stället för en trasig bild.
  for (const annan of [adress, null, `//lager.example/${PATH}`, `http://lager.example/${PATH}`, 'data:image/webp;base64,AA', '']) assert.equal(bildadress(annan), null, String(annan));
});
