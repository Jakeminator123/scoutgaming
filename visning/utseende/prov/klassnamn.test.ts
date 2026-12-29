import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { klassnamn } from '../klassnamn.ts';

const stil = readFileSync(new URL('../stil.css', import.meta.url), 'utf8');
const storlekar = [...stil.matchAll(/^\s*--text-([a-z0-9]+):/gm)].map((traff) => traff[1]);

test('en färg och en storlek slår inte ut varandra, för varje storlek i stil.css', () => {
  assert.equal(storlekar.length, 11);
  for (const storlek of storlekar) {
    assert.equal(klassnamn(`text-${storlek}`, 'text-skrift'), `text-${storlek} text-skrift`);
    assert.equal(klassnamn('text-skrift', `text-${storlek}`), `text-skrift text-${storlek}`);
  }
});

test('den sista av två lika vinner, och det som är falskt hoppas över', () => {
  assert.equal(klassnamn('text-sidrubrik', false, undefined, 'text-storrubrik'), 'text-storrubrik');
  assert.equal(klassnamn('text-skrift', { 'text-svag': true, hidden: false }), 'text-svag');
  assert.equal(klassnamn('rounded-md px-4', 'rounded-full'), 'px-4 rounded-full');
});
