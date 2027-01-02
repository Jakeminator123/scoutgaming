// Listan som låg i repot när delningen fick sin källhand ger samma graf som den gjorde innan. Avtrycket är räknat med koden före
// ändringen. En ny lista har en annan graf, och då gäller provet inte längre: stryk filen när listan byts. Att en delning utan
// källhand är som förut prövas på påhittade rader i graf.test.ts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { arAlternativ } from '../paket/delning.ts';
import { grafUr } from '../paket/graf.ts';
import { KVITTO } from '../paket/kvitto.ts';
import { LISTA } from '../paket/lista.ts';

test('dagens lista ger samma graf som före källhanden, kant för kant', () => {
  if (!KVITTO.paket.startsWith('91ae704affd6')) return;
  const { poser, ut } = grafUr(LISTA);
  const avtryck = createHash('sha256').update(JSON.stringify([poser, [...ut]])).digest('hex');
  assert.equal(avtryck, '4fef122f27fba15747605916616d8eb512ea8a5e0294b16f6f33f269c0c2a95f');
  assert.ok(LISTA.rader.every((rad) => !arAlternativ(rad)));
});
