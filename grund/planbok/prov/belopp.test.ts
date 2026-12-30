import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kravBelopp, kravBeloppEllerNoll, nyttSaldo } from '../belopp.ts';

const MAX = Number.MAX_SAFE_INTEGER;
// Bråken är det gamla fallet: ett belopp i kronor får aldrig rundas till ören.
const ALDRIG = [-1, 0.01, 1.001, 0.1 + 0.2, NaN, Infinity, -Infinity, MAX + 1, '100', 100n, null, undefined, true, [1], {}];

test('ett belopp är hela ören, och inget rundas eller tolkas om', () => {
  for (const varde of [1, 101, 115, 100_000, MAX]) {
    assert.equal(kravBelopp(varde), varde);
    assert.equal(kravBeloppEllerNoll(varde), varde);
  }
  for (const varde of ALDRIG) {
    assert.throws(() => kravBelopp(varde), TypeError, String(varde));
    assert.throws(() => kravBeloppEllerNoll(varde), TypeError, String(varde));
  }
});

test('noll godtas bara där det betyder något', () => {
  assert.equal(kravBeloppEllerNoll(0), 0);
  assert.throws(() => kravBelopp(0), TypeError);
});

test('det nya saldot är exakt, annars blir det ett fel', () => {
  assert.equal(nyttSaldo(100_000, -2_500), 97_500);
  assert.equal(nyttSaldo(MAX - 1, 1), MAX);
  for (const andring of [1, 2, MAX]) assert.throws(() => nyttSaldo(MAX, andring), RangeError, String(andring));
  assert.throws(() => nyttSaldo(100, 0.5), RangeError);
});
