// Nycklarna som gör ett kommando och en klockhändelse unika, och felen som dörren släpper ut.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LockSetExceeded, TableError } from '../fel.ts';
import { fingerprint, tickAnchor, tickIdOf } from '../nycklar.ts';

test('avtrycket bryr sig inte om fältens ordning, men om allt annat', () => {
  const avtryck = fingerprint({ op: 'bet', falt: { a: 1, b: [1, 2] } });
  assert.match(avtryck, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint({ falt: { b: [1, 2], a: 1 }, op: 'bet' }), avtryck);
  assert.notEqual(fingerprint({ op: 'bet', falt: { a: 1, b: [2, 1] } }), avtryck);
  assert.notEqual(fingerprint({ op: 'bet', falt: { a: '1', b: [1, 2] } }), avtryck);
});

test('två olika listor ger aldrig samma ankare, och ankaret har inget kolon', () => {
  assert.notEqual(tickAnchor(['a,b', 'c']), tickAnchor(['a', 'b,c']));
  assert.ok(!tickAnchor(['a:b', 3]).includes(':'));
  assert.equal(tickAnchor(['fonster', 'stangt']), 'fonster,stangt');
});

test('klockhändelsens id kommer ur bordet, slaget, ankaret och den sparade tiden', () => {
  assert.equal(tickIdOf({ roomId: 'bord', kind: 'round.next', anchor: 'runda', scheduledAt: 5 }), 'bord:round.next:runda:5');
});

test('felen bär sin kod och de lås som saknades', () => {
  assert.equal(new TableError('LIMITS', 'Fel insats').code, 'LIMITS');
  assert.deepEqual(new LockSetExceeded({ players: ['p'] }).need, { players: ['p'] });
});
