// Ett ändrat facit kräver en ny kodversion. Annars kan en bakad fil få nytt innehåll under samma version.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skapaBakare } from '../baka.ts';
import { KVITTO } from '../figur/kvitto.ts';
import { FACIT } from './facit.ts';
import { facitavtryck } from './gor-facit.ts';
import { KODVERSIONER } from './kodversioner.ts';
import { docka } from './provrorelse.ts';

test('facit hör till kodversionen som bakningen skriver, och den är den sista i listan', async () => {
  const [version, avtryck] = Object.entries(KODVERSIONER).at(-1)!;
  assert.equal((await skapaBakare(docka('docka'))).rad.code_version, version, 'KODVERSION i baka.ts är inte den sista i prov/kodversioner.ts. Lägg till en rad.');
  assert.equal(facitavtryck(FACIT), avtryck, 'Facit är ändrat under samma kodversion. Höj siffran sist i KODVERSION i baka.ts och lägg till en rad i prov/kodversioner.ts. Ändra aldrig en rad som finns.');
});

test('varje kodversion börjar med riggens ursprung, och siffran stiger', () => {
  const siffror = Object.keys(KODVERSIONER).map((version) => {
    assert.equal(version.slice(0, -version.split('-').at(-1)!.length), `${KVITTO.fran}-`);
    return Number(version.split('-').at(-1));
  });
  assert.ok(siffror.every((siffra, i) => Number.isInteger(siffra) && siffra > (siffror[i - 1] ?? 0)), siffror.join(', '));
});
