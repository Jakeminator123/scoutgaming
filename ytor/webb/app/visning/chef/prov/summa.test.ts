import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exempel, type Exempelbolag } from '../../../../texter/visning/exempel.ts';
import { summa } from '../summa.ts';

const bolag = (insats: number, utbetalning: number, rundor: number): Exempelbolag => ({ id: 'x', namn: 'Bolag A', insats, utbetalning, rundor });

test('resultatet är insats minus utbetalning, också när det är minus', () => {
  assert.deepEqual(summa([bolag(100, 90, 3), bolag(50, 80, 4)]), { insats: 150, utbetalning: 170, resultat: -20, rundor: 7 });
  assert.deepEqual(summa([]), { insats: 0, utbetalning: 0, resultat: 0, rundor: 0 });
});

test('talen överst stämmer med raderna för bolagen', () => {
  const rader = exempel.bolag.map((ett) => summa([ett]));
  const hela = summa(exempel.bolag);
  for (const falt of ['insats', 'utbetalning', 'resultat', 'rundor'] as const) {
    assert.equal(hela[falt], rader.reduce((hittills, rad) => hittills + rad[falt], 0), falt);
  }
});
