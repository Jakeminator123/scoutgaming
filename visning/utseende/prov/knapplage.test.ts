import assert from 'node:assert/strict';
import { test } from 'node:test';
import { medanLaddar, utanLank } from '../knapplage.ts';

test('en knapp som laddar stoppar trycket men är inte avstängd, så att den behåller fokus', () => {
  let tryck = 0;
  let stoppat = 0;
  const egenskaper = medanLaddar(true, () => (tryck += 1));
  assert.ok(!('disabled' in egenskaper));
  assert.equal('aria-disabled' in egenskaper && egenskaper['aria-disabled'], true);
  const handelse = { preventDefault: () => (stoppat += 1), stopPropagation: () => {} };
  (egenskaper.onClick as (h: typeof handelse) => void)(handelse);
  assert.deepEqual({ tryck, stoppat }, { tryck: 0, stoppat: 1 });
});

test('en knapp som inte laddar har bara sitt eget tryck', () => {
  const onClick = () => {};
  assert.deepEqual(medanLaddar(false, onClick), { onClick });
  // En sida på servern får inte skicka en funktion.
  assert.deepEqual(medanLaddar(false, undefined), { onClick: undefined });
});

test('en länk som inte finns än behåller namn och id, men varken adress eller tryck', () => {
  const lank = { id: 'spela', href: '/lobby', target: '_blank', onClick: () => {}, title: 'Bord', 'aria-describedby': 'rad' };
  assert.deepEqual(utanLank(lank, 'Kommer'), { id: 'spela', title: 'Bord', 'aria-describedby': 'rad' });
  assert.deepEqual(utanLank({ 'aria-label': 'Spela blackjack' }, 'Kommer'), { 'aria-label': 'Spela blackjack, Kommer' });
});
