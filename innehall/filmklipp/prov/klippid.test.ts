// Klippets id: samma klipp får alltid samma, och ett annat snitt, led eller räknesätt ett annat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { klippId } from '../klippid.ts';

const KLIPPET = { tagning: '00000000-0000-4000-8000-00000000b701', version: 1, led: 1, generation: 'prov-1' };

test('id:t är alltid detsamma för samma klipp', () => {
  // Skrivet för hand: ändras talet får klipp som redan är sparade nya id:n, och ett omförsök gör dem en gång till.
  assert.equal(klippId(KLIPPET), 'b62aaa56-cef1-829b-b28a-e3992b2de93c');
  const { tagning, version, led, generation } = KLIPPET;
  assert.equal(klippId({ generation, led, version, tagning }), klippId(KLIPPET), 'fältens ordning');
  const bokstaver = { ...KLIPPET, tagning: 'abcdef00-0000-4000-8000-00000000b701' };
  assert.equal(klippId({ ...bokstaver, tagning: bokstaver.tagning.toUpperCase() }), klippId(bokstaver), 'samma tagning med stora bokstäver');
});

test('varje ändrat värde ger ett annat id, och alla är ett UUID av version 8 med rätt variant', () => {
  const alla = [
    KLIPPET, { ...KLIPPET, tagning: '00000000-0000-4000-8000-00000000b702' }, { ...KLIPPET, version: 2 }, { ...KLIPPET, led: 2 },
    { ...KLIPPET, generation: 'prov-2' },
    // Ihopskrivna utan skiljetecken hade de här varit samma.
    { ...KLIPPET, led: 11 }, { ...KLIPPET, version: 11 }, { ...KLIPPET, generation: '1prov-1' },
    ...Array.from({ length: 64 }, (_, i) => ({ ...KLIPPET, version: 100 + i })),
  ].map(klippId);
  for (const id of alla) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(alla).size, alla.length);
});
