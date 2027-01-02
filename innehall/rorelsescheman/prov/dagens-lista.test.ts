// Listan som låg i repot när delningen fick sin källhand ger samma schema och samma id:n som den gjorde innan. Avtrycken är
// räknade med koden före ändringen. En ny lista har andra rader, och då gäller provet inte längre: stryk filen när listan byts.
// De fasta id:na i rorelse-id.test.ts gäller alltid.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { STANDARD_1 } from '../blackjack/standard-1.ts';
import { rorelseId } from '../rorelse-id.ts';

const avtryck = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex');

test('dagens lista ger samma schema och samma id:n som före källhanden, rad för rad', () => {
  if (!KVITTO.paket.startsWith('91ae704affd6')) return;
  assert.equal(avtryck(STANDARD_1), 'b5cb45774214010a88a0dd2399dcc8d8576d6a8f01360e83e0e1e6f82048e7bd');
  assert.equal(avtryck(STANDARD_1.map(rorelseId)), 'a7d3bcb9d7de6279d161c466a881ae596acaac0a89437e10361ecd6b8fed298c');
});
