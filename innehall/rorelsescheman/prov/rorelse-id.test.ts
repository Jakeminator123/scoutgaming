// Rörelsens id i databasen. De fasta id:na är räknade med den kod som skrev de första raderna, så de ändras aldrig: ett annat id
// hade gjort varje rörelse i databaserna och i de låsta schemana okänd. Raderna är påhittade.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kedjebit, Schemarad } from '../format.ts';
import { rorelseId } from '../rorelse-id.ts';
import { schemarad } from './hjalp.ts';

const bit = (tecken: string): Kedjebit => ({ ...schemarad('ge-kort', 'A2.3', 'A2.3', 9).kedja[0]!, avtryck: tecken.repeat(64) });
const GIVEN = schemarad('ge-kort', 'A2.3', 'A2.3', 17, { mal: { plats: 2, hand: 1, kort: 1 }, kedja: [bit('a'), bit('b')] });
const DELNINGEN = schemarad('dela', 'A1', 'A2.3', 9, { mal: { plats: 2, hand: 2 }, kedja: [bit('d')] });
const VILAN = schemarad('vila', 'A1', 'A1', 9, { kedja: [bit('c')] });

test('id:t är detsamma som alltid, för en kedja och för en hel film', () => {
  assert.equal(rorelseId(GIVEN), '03686b77-be61-89ea-8351-9265535098bd');
  assert.equal(rorelseId(VILAN), 'a986ed7b-f091-8f0f-8b7d-1fb9d37f3ba8');
  // En delning utan källhand, räknade innan källhanden fanns.
  assert.equal(rorelseId(DELNINGEN), '291d875a-d01f-8969-9bd4-90733764b949');
  assert.equal(rorelseId({ ...DELNINGEN, mal: { plats: 2, hand: 3 } }), '7a6ee8e6-34f6-884a-b85b-fd60b3e2dd58');
});

test('en annan film, en annan ordning och en annan väg är en annan rörelse, och inget annat i raden räknas', () => {
  const andra: readonly Schemarad[] = [
    { ...GIVEN, kedja: [bit('a'), bit('d')] }, { ...GIVEN, kedja: [bit('b'), bit('a')] }, { ...GIVEN, kedja: [bit('a')] }, { ...GIVEN, handling: 'hand-hem' },
    { ...GIVEN, mal: { plats: 3, hand: 1, kort: 1 } }, { ...GIVEN, fran: { ...GIVEN.fran, namn: 'A1' } }, { ...GIVEN, till: { ...GIVEN.till, namn: 'A1' } },
  ];
  assert.equal(new Set([GIVEN, ...andra].map(rorelseId)).size, andra.length + 1);
  const samma: readonly Schemarad[] = [
    { ...GIVEN, rutor: 99, niva: 4, val: 'bortvald', lugn: true }, { ...GIVEN, fran: { ...GIVEN.fran, version: 'en-annan' } },
    { ...GIVEN, kedja: [{ ...bit('a'), start: 3, rutor: 5 }, bit('b')] },
  ];
  assert.deepEqual(samma.map(rorelseId), samma.map(() => rorelseId(GIVEN)));
});
