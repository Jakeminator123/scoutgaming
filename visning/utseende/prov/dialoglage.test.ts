import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stangning } from '../dialoglage.ts';

/** Som Radix gör: först frågas onEscapeKeyDown eller onInteractOutside, och stoppas inget stängs dialogen. */
function prova(arbetar: boolean, satt: 'onEscapeKeyDown' | 'onInteractOutside' | 'knapp'): number {
  let stangd = 0;
  const lage = stangning(arbetar, () => (stangd += 1));
  let stoppad = false;
  if (satt !== 'knapp') lage[satt]({ preventDefault: () => (stoppad = true) });
  if (satt !== 'knapp') assert.equal(stoppad, arbetar, satt);
  if (!stoppad) lage.onOpenChange(false);
  return stangd;
}

test('medan något pågår stänger varken Escape, ett tryck bredvid eller Avbryt', () => {
  for (const satt of ['onEscapeKeyDown', 'onInteractOutside', 'knapp'] as const) assert.equal(prova(true, satt), 0, satt);
});

test('annars stänger alla tre, en gång var, och en dialog som öppnas stänger inte', () => {
  for (const satt of ['onEscapeKeyDown', 'onInteractOutside', 'knapp'] as const) assert.equal(prova(false, satt), 1, satt);
  stangning(false, () => assert.fail('stängde')).onOpenChange(true);
});
