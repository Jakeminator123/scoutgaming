import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bildton } from '../bildton.ts';

const NYCKLAR = ['', 'a', 'b', 'kvallsbordet', 'höga bordet', '🂡', ...Array.from({ length: 30 }, (_, nr) => `bord-${nr + 1}`)];

test('samma nyckel ger samma ton, och olika nycklar ger olika', () => {
  for (const nyckel of NYCKLAR) {
    const ton = bildton(nyckel);
    assert.equal(ton, bildton(nyckel), nyckel);
    assert.ok(Number.isInteger(ton) && ton >= 0 && ton < 360, `${nyckel}: ${ton}`);
  }
  assert.notEqual(bildton('provbolaget'), bildton('scout'));
  // Nästan lika namn ska också gå att skilja åt: tonerna sprids över hela hjulet.
  const bord = NYCKLAR.filter((nyckel) => nyckel.startsWith('bord-')).map(bildton);
  assert.ok(new Set(bord).size >= 25, `${new Set(bord).size} toner av 30`);
  assert.equal(new Set(bord.map((ton) => Math.floor(ton / 90))).size, 4);
});
