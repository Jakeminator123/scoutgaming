// Vilka rörelser jobbet får när dealern har raderat klipp. Kön och rutten prövas mot en riktig databas i
// prov/klick/startat/studion/uppladdningen.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLEST_VALDA, lasBakjobb } from '@scout/innehall-dockor/bakjobb';
import type { Valrad } from '@scout/innehall-rorelsescheman/format';
import { valdaRorelser } from '../gor-klara.ts';

const id = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const lista = (antal: number) => Array.from({ length: antal }, (_, nr) => ({ id: id(antal - nr), version: 1 }));
const rad = (nr: number, lage: Valrad['lage'], version = 1): Pick<Valrad, 'klipp' | 'lage'> => ({ klipp: { slag: 'rorelse', id: id(nr), version }, lage });

test('utan raderade klipp är uppgiften tom, så jobbet är detsamma som förut', () => {
  const film: Pick<Valrad, 'klipp' | 'lage'> = { klipp: { slag: 'film', id: id(1) }, lage: 'raderad' };
  for (const val of [[], [rad(1, 'kvar'), rad(2, 'tillbakadragen')], [rad(9, 'raderad')], [rad(1, 'raderad', 2)], [film]]) {
    assert.deepEqual(valdaRorelser(lista(3), val), [], JSON.stringify(val));
  }
  assert.deepEqual(valdaRorelser(lista(FLEST_VALDA + 5), []), [], 'hela listan har ingen gräns');
});

test('de raderade är inte med, och resten är en uppgift som jobbet tar emot', () => {
  const rorelser = valdaRorelser(lista(4), [rad(2, 'raderad'), rad(3, 'kvar')]);
  assert.deepEqual(rorelser, [id(1), id(3), id(4)]);
  assert.ok(lasBakjobb({ dealer: id(99), version: 1, rorelser }));
});

test('är inget kvar, eller mer än jobbet tar emot, blir det ett nej i stället för alla eller några', () => {
  assert.equal(valdaRorelser(lista(2), [rad(1, 'raderad'), rad(2, 'raderad')]), null);
  assert.equal(valdaRorelser(lista(FLEST_VALDA + 1), [rad(1, 'raderad')])?.length, FLEST_VALDA);
  assert.equal(valdaRorelser(lista(FLEST_VALDA + 2), [rad(1, 'raderad')]), null);
});
