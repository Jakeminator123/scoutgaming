// Menyn på varje sida: båda avdelningarna och Dina scener från alla fem stegen, och bara den egna avdelningens steg.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menyFor } from '../delar/meny.ts';
import { SIDOR } from '../sidor.ts';
import { studioadress } from '../steg.ts';

const SIDORNA = new Set<string>(SIDOR.map(({ vag }) => studioadress(vag)));

test('varje steg har vägen till båda avdelningarna och Dina scener, och bara den egna avdelningens steg', () => {
  const vantat = [[1, 'Skapa dealer', [1, 2]], [2, 'Skapa dealer', [1, 2]], [3, 'Studion', [3, 4, 5]], [4, 'Studion', [3, 4, 5]], [5, 'Studion', [3, 4, 5]]] as const;
  for (const [nr, avdelning, stegen] of vantat) {
    const { rader, steg } = menyFor(nr);
    assert.deepEqual(rader.map(({ namn }) => namn), ['Skapa dealer', 'Studion', 'Dina scener'], String(nr));
    assert.deepEqual(rader.filter(({ aktuell }) => aktuell).map(({ namn }) => namn), [avdelning], String(nr));
    assert.equal(steg?.namn, avdelning);
    assert.deepEqual(steg?.steg.map((ett) => ett.nr), stegen);
    for (const { href } of [...rader, ...steg!.steg]) assert.ok(SIDORNA.has(href), href);
  }
  assert.deepEqual(menyFor(1).rader.map(({ href }) => href), ['/studio/1-input', '/studio/3-rorelser', '/studio/bibliotek/scener']);
});

test('på första sidan är ingen rad markerad, och på Dina scener bara den. Ingen av dem visar steg', () => {
  for (const [lage, markerad] of [[undefined, []], ['scener', ['Dina scener']]] as const) {
    const { rader, steg } = menyFor(lage);
    assert.deepEqual(rader.map(({ namn, href }) => [namn, href]), menyFor(1).rader.map(({ namn, href }) => [namn, href]));
    assert.deepEqual(rader.filter(({ aktuell }) => aktuell).map(({ namn }) => namn), markerad);
    assert.equal(steg, null);
  }
});
