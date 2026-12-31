// Knapparna i varje läge, och vad frågan före dem säger. Tryckningarna prövas mot databasen i bolagsskrivning.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installningar, spelet, taBort } from '../../../../texter/chef/kontroll.ts';
import { bolagsknappar, spelknappar } from '../atgarder.ts';

test('ett öppet spel pausas, ett pausat öppnas, och ett där dealern tas bort går bara att ta bort', () => {
  for (const [lage, pausadAv, knappar] of [
    ['live', null, ['pausa', 'ta-bort']], ['paused', 'operator', ['oppna', 'ta-bort']], ['paused', 'scout', ['oppna', 'ta-bort']],
    ['paused', 'erasure', ['ta-bort']], ['draft', null, ['ta-bort']], ['removed', null, []],
  ] as const) {
    assert.deepEqual(spelknappar('active', { lage, pausadAv }), knappar, `${lage} ${pausadAv}`);
    for (const bolag of ['suspended', 'removed'] as const) assert.deepEqual(spelknappar(bolag, { lage, pausadAv }), [], `${bolag} ${lage}`);
  }
});

test('ett bolag stängs innan det kan tas bort, och Scouts eget går varken att stänga eller ta bort', () => {
  assert.deepEqual(bolagsknappar({ lage: 'active', hus: false }), ['stang']);
  assert.deepEqual(bolagsknappar({ lage: 'suspended', hus: false }), ['oppna', 'ta-bort']);
  assert.deepEqual(bolagsknappar({ lage: 'removed', hus: false }), []);
  for (const lage of ['active', 'suspended', 'removed'] as const) assert.deepEqual(bolagsknappar({ lage, hus: true }), [], lage);
});

test('frågan före Pausa, Stäng och Ta bort säger vad som händer med insatsen, handen och saldot', () => {
  for (const foljder of [spelet.pausa('Bord 1').foljder, installningar.stang.fraga.foljder, taBort.spel.oppet]) {
    assert.match(foljder.join(' '), /inte har fått kort går tillbaka.*avgör bordet handen.*inte dra fler kort.*saldo är kvar/);
  }
  for (const { alltid } of [taBort.spel, taBort.bolag]) assert.match(alltid.join(' '), /går inte att ångra.*Resultatet, händelserna och .*namn är kvar/);
});
