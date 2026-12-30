import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Kvittorad, type Kvittoval, laggTill } from '../kvittolista.ts';

const lagg = (...nya: Kvittoval[]) => nya.reduce<readonly Kvittorad[]>((lista, nytt, plats) => laggTill(lista, nytt, plats + 1), []);
const nummer = (lista: readonly Kvittorad[]) => lista.map(({ id }) => id);
const bra = { text: 'Sparat' };
const fel = { ton: 'fel', text: 'Det gick inte' } as const;

test('ett godkänt kvitto går av sig självt, och ett fel ligger kvar', () => {
  assert.deepEqual(lagg({ ...bra, rad: 'Salongen' }, fel), [
    { id: 1, ton: 'godkant', text: 'Sparat', rad: 'Salongen', tid: 5000 },
    { id: 2, ton: 'fel', text: 'Det gick inte', tid: null },
  ]);
});

test('högst tre syns, och det äldsta går först', () => {
  assert.deepEqual(nummer(lagg(bra, bra, bra, bra, bra)), [3, 4, 5]);
  assert.deepEqual(nummer(lagg(fel, fel, fel, fel)), [2, 3, 4]);
});

test('ett nytt kvitto ersätter det förra om samma sak, men inget annat och aldrig ett fel', () => {
  const om = (sak: string) => ({ ...bra, sak });
  assert.deepEqual(nummer(lagg(om('spel'), om('spel'))), [2]);
  assert.deepEqual(nummer(lagg(om('spel'), bra, om('bolag'))), [1, 2, 3]);
  assert.deepEqual(nummer(lagg(om('spel'), { ...fel, sak: 'spel' }, om('spel'))), [2, 3]);
});

test('ett fel trängs aldrig ut av ett godkänt', () => {
  assert.deepEqual(nummer(lagg(fel, bra, bra, bra)), [1, 3, 4]);
  assert.deepEqual(nummer(lagg(fel, fel, fel, bra)), [1, 2, 3]);
});
