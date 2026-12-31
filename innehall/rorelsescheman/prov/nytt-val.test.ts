import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippval } from '../format.ts';
import { type Kortval, nyttVal } from '../kontroll.ts';

const val = (klipp: string, vad: Klippval): Kortval => ({ klipp, val: vad });
/** Kortets val efter klicket. */
const efter = (pa: readonly Kortval[], klick: Kortval): Record<string, Klippval | null> =>
  Object.fromEntries([...pa, ...nyttVal(pa, klick)].map((en) => [en.klipp, en.val]));

test('samma val igen tar bort det, och ett annat ersätter det', () => {
  for (const vad of ['forval', 'variant', 'bortvald'] as const) {
    assert.deepEqual(nyttVal([val('ett', vad), val('tva', 'variant')], val('ett', vad)), [{ klipp: 'ett', val: null }], vad);
  }
  assert.deepEqual(nyttVal([], val('ett', 'variant')), [val('ett', 'variant')]);
  assert.deepEqual(nyttVal([val('ett', 'variant')], val('ett', 'forval')), [val('ett', 'forval')]);
  assert.deepEqual(nyttVal([val('ett', 'forval')], val('ett', 'bortvald')), [val('ett', 'bortvald')]);
});

test('ett nytt förval gör det gamla till variant, och kortet får aldrig två', () => {
  const pa = [val('ett', 'forval'), val('tva', 'variant'), val('tre', 'bortvald')];
  // Det gamla först, för databasen har aldrig två förval på ett kort.
  assert.deepEqual(nyttVal(pa, val('tva', 'forval')), [val('ett', 'variant'), val('tva', 'forval')]);
  for (const klipp of ['ett', 'tva', 'tre', 'nytt']) {
    const forval = Object.entries(efter(pa, val(klipp, 'forval'))).filter(([, vad]) => vad === 'forval');
    assert.deepEqual(forval, klipp === 'ett' ? [] : [[klipp, 'forval']], klipp);
  }
});

test('en variant eller ett bortval rör inte kortets förval', () => {
  const pa = [val('ett', 'forval'), val('tva', 'bortvald')];
  assert.deepEqual(nyttVal(pa, val('tva', 'variant')), [val('tva', 'variant')]);
  assert.deepEqual(nyttVal(pa, val('nytt', 'bortvald')), [val('nytt', 'bortvald')]);
});
