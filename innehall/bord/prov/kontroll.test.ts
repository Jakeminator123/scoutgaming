import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bord, Tillbehor } from '../format.ts';
import { provaBord, provaTillbehor } from '../kontroll.ts';

const BORD: Bord = { id: 'bord-1', namn: 'Grönt bord', form: 'halvcirkel-1', filt: '#1a7f4b', tryck: '#F0E6C8', tra: '#3b2417' };
const SKO: Tillbehor = { id: 'sko-1', namn: 'Svart sko', slag: 'sko', form: 'halvcirkel-1' };

test('ett helt bord och tillbehör av alla tre slagen godkänns', () => {
  assert.deepEqual(provaBord(BORD), []);
  assert.deepEqual(provaBord({ ...BORD, id: '0b9f6c1e-1111-4222-8333-444455556666' }), []);
  for (const slag of ['sko', 'slask', 'stol']) assert.deepEqual(provaTillbehor({ ...SKO, slag }), []);
});

test('varje fält på bordet krävs, och bara det fältet får en brist', () => {
  for (const nyckel of Object.keys(BORD)) {
    for (const varde of [undefined, null, '', 7]) assert.equal(provaBord({ ...BORD, [nyckel]: varde }).length, 1, nyckel);
  }
});

test('gränserna för namn och form går vid 120 och 40 tecken', () => {
  assert.deepEqual(provaBord({ ...BORD, namn: 'å'.repeat(120), form: 'f'.repeat(40) }), []);
  assert.deepEqual(provaBord({ ...BORD, namn: 'å'.repeat(121) }), ['Bordet: namnet får ha högst 120 tecken.']);
  assert.deepEqual(provaBord({ ...BORD, form: 'f'.repeat(41) }), ['Bordet: formen får ha högst 40 tecken.']);
  assert.deepEqual(provaTillbehor({ ...SKO, namn: '♠️'.repeat(61) }), ['Skon: namnet får ha högst 120 tecken.']);
  assert.deepEqual(provaBord({ ...BORD, namn: '   ' }), ['Bordet: namnet saknas.']);
});

test('en färg som inte är #rrggbb och ett id med andra tecken nekas', () => {
  for (const filt of ['green', '#fff', '1a7f4b', '#1a7f4b00', '#1a7f4g', ' #1a7f4b', '#1a7f4b\n', 'url(x)']) {
    assert.deepEqual(provaBord({ ...BORD, filt }), ['Bordet: färgen på filten ska skrivas som #1a7f4b.'], filt);
  }
  for (const id of ['Bord-1', 'bord 1', '../bord', '-bord', 'b'.repeat(81)]) assert.equal(provaBord({ ...BORD, id }).length, 1, id);
});

test('okända och ärvda fält nekas', () => {
  for (const nyckel of ['person', 'constructor', '__proto__']) {
    const v: unknown = JSON.parse(`{"${nyckel}":{},${JSON.stringify(BORD).slice(1)}`);
    assert.deepEqual(provaBord(v), [`Bordet: "${nyckel}" får inte finnas här.`]);
  }
  assert.deepEqual(provaTillbehor({ ...SKO, vikt: 1 }), ['Skon: "vikt" får inte finnas här.']);
  assert.equal(provaBord(Object.create(BORD)).length, 6);
});

test('ett okänt slag och det som inte är en post nekas', () => {
  for (const slag of ['lampa', 'toString', 1, null, ['sko']]) {
    assert.deepEqual(provaTillbehor({ ...SKO, slag }), ['Tillbehöret: slaget ska vara sko, slask eller stol.']);
  }
  for (const v of [undefined, null, 'bord', 1, [BORD]]) {
    assert.deepEqual(provaBord(v), ['Bordet saknas eller har fel form.']);
    assert.deepEqual(provaTillbehor(v), ['Tillbehöret saknas eller har fel form.']);
  }
});
