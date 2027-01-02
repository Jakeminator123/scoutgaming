// Paketets tre dörrar. Speltypen får bara den rena, och ytorna får bara de två uppslagen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as server from '@scout/grund-spelbord';
import * as portar from '@scout/grund-spelbord/portar';
import * as uppslag from '@scout/grund-spelbord/uppslag';

const RENA = [
  'GENESIS', 'LockSetExceeded', 'TICK_OUTCOMES', 'TableError', 'chainRow', 'fingerprint', 'tickAnchor', 'tickIdOf', 'verifyChain',
];
const UPPSLAG = ['lasBord', 'lasBordForSpel'];

test('den rena dörren har inget som bär en databas', () => {
  assert.deepEqual(Object.keys(portar).sort(), RENA);
});

test('ytornas dörr har bara de två uppslagen', () => {
  assert.deepEqual(Object.keys(uppslag).sort(), UPPSLAG);
});

test('serverns dörr har allt ur de två andra, lagret, körningen, skounderlaget och glömskans kö', () => {
  const egna = [
    'BordskorningsFel', 'FORSTA_VANTAN_MS', 'GLOMSKAN_SYNS_MS', 'lasSkounderlag', 'skapaBordskorning', 'skapaBordslager', 'skapaGlomskeko',
  ];
  assert.deepEqual(Object.keys(server).sort(), [...RENA, ...UPPSLAG, ...egna].sort());
});

test('ingen annan fil går att nå', () => {
  for (const vag of ['/enhet', '/enhet.ts', '/typer', '/publicering', '/package.json']) {
    assert.throws(() => import.meta.resolve(`@scout/grund-spelbord${vag}`), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, vag);
  }
});
