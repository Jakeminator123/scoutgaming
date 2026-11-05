import test from 'node:test';
import assert from 'node:assert/strict';
import {companyListGroups,operatorLifecycleGroups} from './studio-resource-lifecycle.mjs';

const operators=[
  {id:'johns-bet',name:'Johns Bet',status:'active',archivedAt:null},
  {id:'nord',name:'Nord',status:'suspended',archivedAt:null},
  {id:'gammal',name:'Gammalt bolag',status:'suspended',archivedAt:'2026-10-20T10:00:00.000Z'},
];
const rooms=[{id:'a',operatorId:'johns-bet',state:'live'},{id:'b',operatorId:'nord',state:'pending'},{id:'c',operatorId:'johns-bet',state:'archived'}];

test('every company is listed under Bolag; rooms archived before Ta bort are listed apart and there is no trash count', () => {
  const groups=companyListGroups(operators,rooms);
  assert.deepEqual(groups.companies.map(row=>row.id),['johns-bet','nord','gammal'],'an archived company is listed (marked arkiverat) so it can be removed');
  assert.deepEqual(groups.rooms.map(row=>row.id),['a','b']);assert.deepEqual(groups.archivedRooms.map(row=>row.id),['c']);
  assert.deepEqual(groups.counts,{bolag:3,spelbord:2});
  assert.equal('trashCompanies' in groups||'trashRooms' in groups||'papperskorg' in groups.counts,false);
  // Elsewhere an archived company is still not an active one.
  assert.deepEqual(operatorLifecycleGroups(operators).active.map(row=>row.id),['johns-bet']);
});
