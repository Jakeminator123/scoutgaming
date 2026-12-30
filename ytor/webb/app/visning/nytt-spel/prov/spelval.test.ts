import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exempel, type Exempelscen } from '../../../../texter/visning/exempel.ts';
import { bytScen, forval, namnfel } from '../spelval.ts';

const forsta: Exempelscen = { id: 'a', namn: 'Rum ett', dealer: 'Dealer A', bakgrund: 'gron', bord: 'gront' };
const andra: Exempelscen = { ...forsta, id: 'b', namn: 'Rum två' };
const scener = [forsta, andra] as const;

test('allt är ifyllt från början, och valet är bara fyra saker', () => {
  assert.deepEqual(forval(scener), { scen: 'a', namn: 'Rum ett', sprak: 'sv', grans: 'mellan' });
  assert.equal(namnfel(forval(exempel.scener).namn), null);
});

test('namnet följer med scenen, också när fältet är tomt', () => {
  assert.deepEqual(bytScen({ ...forval(scener), grans: 'hog' }, andra, scener), { scen: 'b', namn: 'Rum två', sprak: 'sv', grans: 'hog' });
  assert.equal(bytScen({ ...forval(scener), namn: '  ' }, andra, scener).namn, 'Rum två');
});

test('ett eget namn skrivs aldrig över', () => {
  const eget = { ...forval(scener), namn: 'Fredagsbordet' };
  assert.deepEqual(bytScen(eget, andra, scener), { ...eget, scen: 'b' });
});

test('ett tomt namn stoppas', () => {
  assert.equal(namnfel(''), 'saknas');
  assert.equal(namnfel('   '), 'saknas');
  assert.equal(namnfel('Rum ett'), null);
});
