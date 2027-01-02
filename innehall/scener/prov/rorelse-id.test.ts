// Räkningen av en rörelses id står två gånger, för innehall/rorelsescheman får inte läsa scenerna. Här jämförs de på hela listan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { vagen } from '@scout/innehall-rorelsescheman/kontroll';
import { rorelseId } from '@scout/innehall-rorelsescheman/rorelse-id';
import { fastId } from '../rader.ts';

test('varje rad i listan har id:t som startinnehållet ger den, och inget id finns två gånger', () => {
  assert.ok(STANDARD_1.length > 0);
  const idn = STANDARD_1.map((rad) => rorelseId(rad));
  assert.deepEqual(idn, STANDARD_1.map((rad) => fastId('rorelse', [vagen(rad), ...rad.kedja.map(({ avtryck }) => avtryck)].join(' '))));
  assert.equal(new Set(idn).size, idn.length);
});
