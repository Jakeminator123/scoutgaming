// Klippets id: samma klipp får alltid samma, och ett annat snitt, led eller räknesätt ett annat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { framraknatId, klippId } from '../klippid.ts';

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

test('ett framräknat klipp får alltid samma id för samma källa, kort och generation, och aldrig en annans', () => {
  const ett = { klipp: '00000000-0000-4000-8000-00000000b721', mal: { plats: 4, hand: 1, kort: 2 }, generation: 'prov-1' } as const;
  // Skrivet för hand: ändras talet görs varje framräknat klipp en gång till.
  assert.equal(framraknatId(ett), '23b0ab07-36e7-83bd-97cb-3f5cb73eefc4');
  assert.equal(framraknatId({ ...ett, mal: { kort: 2, hand: 1, plats: 4 } }), framraknatId(ett), 'fältens ordning');
  const alla = [
    ett, { ...ett, klipp: '00000000-0000-4000-8000-00000000b722' }, { ...ett, generation: 'prov-2' }, { ...ett, mal: { ...ett.mal, kort: 3 } },
    { ...ett, mal: { ...ett.mal, plats: 1 } }, { ...ett, mal: { ...ett.mal, hand: 2 } }, { ...ett, mal: { plats: 1, hand: 4, kort: 2 } },
  ] as const;
  for (const id of alla.map(framraknatId)) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(alla.map(framraknatId)).size, alla.length);
});
