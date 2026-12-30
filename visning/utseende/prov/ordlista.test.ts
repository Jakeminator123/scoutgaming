import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORBJUDNA_ORD, hittaForbjudnaOrd } from '../ordlista.ts';

test('varje ord i listan hittas, också böjt och med versaler', () => {
  assert.ok(FORBJUDNA_ORD.length >= 22);
  for (const ord of FORBJUDNA_ORD) {
    assert.deepEqual(hittaForbjudnaOrd(`Välj ${ord}, tack`), [ord]);
    assert.deepEqual(hittaForbjudnaOrd(ord.toUpperCase()), [ord.toUpperCase()]);
  }
  assert.deepEqual(hittaForbjudnaOrd('Sessionen är slut. Byt kanalerna!'), ['Sessionen', 'kanalerna']);
});

test('ett långt ord hittas också sist och mitt i ett sammansatt ord', () => {
  assert.deepEqual(hittaForbjudnaOrd('Din spelsession är slut'), ['spelsession']);
  assert.deepEqual(hittaForbjudnaOrd('Välj version. Scenversionen är ny'), ['version', 'Scenversionen']);
  assert.deepEqual(hittaForbjudnaOrd('scenpaketet, Bolagskanalen, ljudkanal'), ['scenpaketet', 'Bolagskanalen', 'ljudkanal']);
});

test('ett kort ord inuti ett vanligt ord går bra', () => {
  // \b i ett vanligt uttryck tror att ordet börjar efter ett å, ä eller ö.
  for (const text of ['planera kvällen', 'triggar', 'tankare', 'Vi bygger om', 'plånboken', 'ett ölane', '']) {
    assert.deepEqual(hittaForbjudnaOrd(text), [], text);
  }
});

test('svenska bokstäver hittas, också när å och ä är delade i två tecken', () => {
  assert.deepEqual(hittaForbjudnaOrd('Åtaganden och TÄCKNING'), ['Åtaganden', 'TÄCKNING']);
  assert.deepEqual(hittaForbjudnaOrd('Täckningen'.normalize('NFD')), ['Täckningen']);
});

test('studions arbetsord går bra i studion, och faller för alla andra', () => {
  const orden = ['ankare', 'stadium', 'stadier', 'överlapp', 'tagning'];
  const text = `Varje ${orden.join(' och ')}, Ankaret, Stadiet, överlappet och TAGNINGEN`;
  assert.deepEqual(hittaForbjudnaOrd(text), [...orden, 'Ankaret', 'Stadiet', 'överlappet', 'TAGNINGEN']);
  assert.deepEqual(hittaForbjudnaOrd(text, 'studio'), []);
  assert.deepEqual(hittaForbjudnaOrd('Överlappet'.normalize('NFD')), ['Överlappet']);
});

test('studion slipper bara sina egna ord', () => {
  for (const ord of ['session', 'version', 'slug', 'rigg', 'täckning']) {
    assert.deepEqual(hittaForbjudnaOrd(`Tagningen har ${ord}`, 'studio'), [ord]);
  }
});

test('mottagning och stadig går överallt', () => {
  for (const text of ['Mottagningen är öppen', 'avtagning', 'stadigt ljus']) {
    assert.deepEqual(hittaForbjudnaOrd(text), [], text);
    assert.deepEqual(hittaForbjudnaOrd(text, 'studio'), [], text);
  }
});
