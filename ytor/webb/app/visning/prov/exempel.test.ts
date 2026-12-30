import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exempel } from '../../../texter/visning/exempel.ts';

const { scener, spel, bolag } = exempel;

test('ett bolags rundor är summan av dess spel', () => {
  for (const ett of bolag) {
    const summa = spel.filter((s) => s.bolag === ett.id).reduce((hittills, s) => hittills + s.rundor, 0);
    assert.equal(ett.rundor, summa, ett.namn);
    for (const kronor of [ett.insats, ett.utbetalning]) assert.ok(Number.isInteger(kronor) && kronor > 0, `${ett.namn}: ${kronor}`);
  }
});

test('varje spel har en scen och ett bolag som finns, och båda lägena syns', () => {
  assert.ok(scener.length >= 3);
  for (const lista of [scener, spel, bolag]) assert.equal(new Set(lista.map(({ id }) => id)).size, lista.length, 'två har samma id');
  for (const ett of spel) {
    assert.ok(scener.some(({ id }) => id === ett.scen), `${ett.namn}: scenen ${ett.scen} finns inte`);
    assert.ok(bolag.some(({ id }) => id === ett.bolag), `${ett.namn}: bolaget ${ett.bolag} finns inte`);
  }
  assert.deepEqual(new Set(spel.map(({ oppet }) => oppet)), new Set([true, false]));
});

test('namnen är neutrala', () => {
  for (const { dealer } of scener) assert.match(dealer, /^Dealer [A-Z]$/);
  for (const { namn } of bolag) assert.match(namn, /^(?:Scout|Bolag [A-Z])$/);
});
