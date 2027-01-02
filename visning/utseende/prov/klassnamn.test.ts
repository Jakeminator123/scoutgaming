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

test('av två rörelser eller två skuggor gäller den sista, för varje namn i stil.css', () => {
  for (const [slag, antal] of [['animate', 10], ['shadow', 2]] as const) {
    const namn = [...stil.matchAll(new RegExp(`^\\s*--${slag}-([a-z-]+):`, 'gm'))].map((traff) => traff[1]);
    assert.equal(namn.length, antal, slag);
    for (const ett of namn) {
      for (const annat of namn) assert.equal(klassnamn(`${slag}-${ett}`, 'px-4', `${slag}-${annat}`), `px-4 ${slag}-${annat}`);
    }
  }
  // Skuggan och skuggans färg är två saker, och glasytan står kvar när ramen byter färg.
  assert.equal(klassnamn('shadow-djup', 'shadow-accent'), 'shadow-djup shadow-accent');
  assert.equal(klassnamn('glas border-skrift/15 shadow-djup', 'border-accent shadow-sken'), 'glas border-accent shadow-sken');
});

test('den sista av två lika vinner, och det som är falskt hoppas över', () => {
  assert.equal(klassnamn('text-sidrubrik', false, undefined, 'text-storrubrik'), 'text-storrubrik');
  assert.equal(klassnamn('text-skrift', { 'text-svag': true, hidden: false }), 'text-svag');
  assert.equal(klassnamn('rounded-md px-4', 'rounded-full'), 'px-4 rounded-full');
});
