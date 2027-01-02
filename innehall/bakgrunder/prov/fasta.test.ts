import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FASTA } from '../fasta.ts';
import { provaBakgrund } from '../kontroll.ts';

test('de fasta bakgrunderna godkänns och har olika id och namn', () => {
  for (const bakgrund of FASTA) assert.deepEqual(provaBakgrund(bakgrund), [], bakgrund.id);
  assert.equal(new Set(FASTA.map(({ id }) => id)).size, FASTA.length);
  assert.equal(new Set(FASTA.map(({ namn }) => namn)).size, FASTA.length);
});

test('Grön kommer först och sedan Studio', () => {
  assert.deepEqual(FASTA.map(({ namn, visning }) => [namn, visning]), [
    ['Grön', { slag: 'farg', farg: '#02a83f' }],
    ['Studio', { slag: 'studio' }],
  ]);
});
