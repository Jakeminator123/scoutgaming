import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exempel, type Exempelscen } from '../../../../texter/visning/exempel.ts';
import { andrat, bytScen, forval, namnfel } from '../spelval.ts';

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

test('orörda förval är inte ändrade, inte heller efter att man bytt scen fram och tillbaka', () => {
  const val = forval(scener);
  assert.equal(andrat(val, forval(scener)), false);
  assert.equal(andrat(bytScen(bytScen(val, andra, scener), forsta, scener), val), false);
  assert.equal(andrat({ ...val, namn: 'Rum ett ' }, val), false);
});

test('varje val räknas som ändrat, tills det är publicerat', () => {
  const val = forval(scener);
  const andringar = [{ scen: 'b' }, { namn: 'Fredagsbordet' }, { namn: '' }, { sprak: 'en' }, { grans: 'hog' }] as const;
  for (const andring of andringar) {
    const nytt = { ...val, ...andring };
    assert.equal(andrat(nytt, val), true, JSON.stringify(andring));
    assert.equal(andrat(nytt, nytt), false, JSON.stringify(andring));
  }
});
