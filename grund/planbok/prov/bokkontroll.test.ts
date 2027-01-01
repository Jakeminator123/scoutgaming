// Tolken för svaret om bokföringen: ett halvt svar är inget svar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tolkaBokkontroll } from '../bokkontroll.ts';

const HELT = { senast: { vid: 1_000, avvikelser: 0 }, misslyckad: null };

test('ett helt svar läses, och bara de kända fälten följer med', () => {
  for (const svar of [HELT, { senast: null, misslyckad: null }, { senast: null, misslyckad: 2_000 }, { senast: { vid: 1_000, avvikelser: 3 }, misslyckad: 2_000 }]) {
    assert.deepEqual(tolkaBokkontroll(JSON.parse(JSON.stringify(svar))), svar);
  }
  assert.deepEqual(tolkaBokkontroll({ ...HELT, senast: { ...HELT.senast, spelarId: 'x' }, mer: 1 }), HELT);
});

test('ett trasigt svar är null, aldrig en bokföring som stämmer', () => {
  for (const varde of [
    undefined, null, '', 0, [], {}, { senast: null }, { misslyckad: null }, { ...HELT, misslyckad: '2000' }, { ...HELT, misslyckad: -1 }, { ...HELT, senast: undefined },
    { ...HELT, senast: {} }, { ...HELT, senast: { vid: 1_000 } }, { ...HELT, senast: { vid: 1_000, avvikelser: null } }, { ...HELT, senast: { vid: 1_000, avvikelser: '0' } },
    { ...HELT, senast: { vid: 1_000, avvikelser: 0.5 } }, { ...HELT, senast: { vid: 1_000, avvikelser: -1 } }, { ...HELT, senast: { vid: null, avvikelser: 0 } },
  ]) assert.equal(tolkaBokkontroll(varde), null, JSON.stringify(varde));
});
