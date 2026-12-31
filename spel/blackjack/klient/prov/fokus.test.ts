// Ett dubbeltryck träffar aldrig knappen som just kom, och fokus tappas aldrig till sidan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byttaPlats, fokusEfter, type Knappyta, oppnaKnappar, SPARR_MS, tarEmot } from '../fokus.ts';
import type { Konsolbild } from '../tryck.ts';

test('ett pektryck på en knapp som kom där en annan stod väntar i 400 ms, men tangentbordet hålls inte tillbaka', () => {
  assert.equal(SPARR_MS, 400);
  for (const [nu, tar] of [[1000, false], [1399, false], [1400, true], [9000, true]] as const) {
    assert.equal(tarEmot({ pekare: true, bytt: 1000, nu }), tar, `${nu - 1000} ms`);
    assert.equal(tarEmot({ pekare: false, bytt: 1000, nu }), true);
  }
  assert.equal(tarEmot({ pekare: true, bytt: -Infinity, nu: 0 }), true, 'en knapp som aldrig har bytt plats');
});

test('spärren gäller knappen som täcker en annans plats, också till en del, och ingen annan', () => {
  const yta = (nyckel: string, x: number, y = 0): Knappyta => ({ nyckel, x, y, b: 100, h: 44 });
  const fore = [yta('hit', 0), yta('stand', 108)];
  assert.deepEqual(byttaPlats(fore, [yta('nasta', 0), yta('lamna', 216)]), ['nasta']);
  assert.deepEqual(byttaPlats(fore, [yta('nasta', 60)]), ['nasta'], 'halva knappen');
  assert.deepEqual(byttaPlats(fore, [yta('lamna', 0, 44)]), [], 'raden under, kant mot kant');
  assert.deepEqual(byttaPlats(fore, fore), [], 'ingen har flyttat');
  assert.deepEqual(byttaPlats(fore, [yta('stand', 0)]), ['stand'], 'en knapp som gled in på grannens plats');
  assert.deepEqual(byttaPlats([], fore), []);
});

const TOM: Konsolbild = { rutor: [], marker: [], drag: [], angra: false, upprepa: false, redo: false, nasta: false, lamna: false };

test('fokus går till Ta kort, annars till den första öppna knappen', () => {
  const satsar = oppnaKnappar({ ...TOM, marker: [{ mark: 100, valbar: false }, { mark: 500, valbar: true }], angra: true, redo: true, lamna: true });
  assert.deepEqual(satsar, ['mark-500', 'angra', 'redo', 'lamna'], 'en stängd mark är inte öppen');
  assert.equal(fokusEfter('nasta', satsar), 'mark-500');
  assert.equal(fokusEfter('redo', oppnaKnappar({ ...TOM, drag: ['stand', 'hit'] })), 'hit');
  assert.equal(fokusEfter('stand', oppnaKnappar({ ...TOM, nasta: true, lamna: true })), 'nasta');
  assert.equal(fokusEfter('stand', oppnaKnappar(TOM)), null);
});

test('en knapp som kommer tillbaka efter ett avbrott får sitt fokus igen: Stanna blir aldrig Ta kort', () => {
  assert.equal(fokusEfter('stand', ['hit', 'stand']), 'stand');
});

test('Lämna bordet får aldrig fokus av sig självt, så ett andra Enter på Redo eller Stanna lämnar inte bordet', () => {
  assert.equal(fokusEfter('redo', ['lamna']), null);
  assert.equal(fokusEfter('lamna', ['lamna']), 'lamna', 'men den som själv gick dit får vara kvar');
});
