import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ord } from '../ord.ts';
import { hittaForbjudnaOrd } from '../ordlista.ts';

test('komponenternas ord finns på båda språken och är inte tekniska', () => {
  for (const [namn, text] of Object.entries(ord.sv)) {
    const engelska = ord.en[namn as keyof typeof ord.sv];
    assert.ok(text.trim() && engelska.trim(), namn);
    assert.notEqual(text, engelska, namn);
    assert.deepEqual(hittaForbjudnaOrd(`${text} ${engelska}`), [], namn);
  }
});

test('ingen komponent skriver ett ord direkt', () => {
  const mapp = new URL('../', import.meta.url);
  const filer = readdirSync(mapp).filter((namn) => namn.endsWith('.tsx'));
  assert.ok(filer.length > 0, 'hittade inga komponenter');
  // Text mellan två taggar på samma rad, eller i en egenskap som en skärmläsare läser. Ordmärket får stå kvar.
  const direkt = /(?:<[a-z][^<>{}]*>|\/>)([^<>{}\n]*\p{L}[^<>{}\n]*)<\/|(?:aria-label|title|alt|namn)="([^"]+)"/giu;
  const brott = filer.flatMap((namn) =>
    [...readFileSync(new URL(namn, mapp), 'utf8').matchAll(direkt)].map((traff) => `${namn}: ${traff[1] ?? traff[2]}`),
  );
  assert.deepEqual(brott, []);
});
