// Scenens plats i adressen till steg 4.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lasPekaren, scenlank } from '../scenadress.ts';
import { skrivValen } from '../valen.ts';

const VALEN = { dealer: 'docka', bakgrund: 'farg-1a2b3c', bord: 'grafit', sko: 'sko', slask: 'slask' };
const ID = '00000000-0000-4000-8000-0000000019ab';
const las = (fraga: string) => lasPekaren(new URLSearchParams(fraga));

test('länken bär valen och pekaren fram och tillbaka, och en trasig pekare ger null', () => {
  for (const revision of [1, 12, Number.MAX_SAFE_INTEGER]) {
    const lank = scenlank(VALEN, { id: ID, revision });
    assert.equal(lank, `${skrivValen(VALEN)}&scen=${ID}.${revision}`);
    assert.deepEqual(las(lank), { id: ID, revision });
    assert.deepEqual(Object.fromEntries(new URLSearchParams(lank)), { ...VALEN, scen: `${ID}.${revision}` });
  }
  assert.equal(scenlank(VALEN, null), skrivValen(VALEN));
  assert.equal(las(scenlank(VALEN, null)), null);
  const trasiga = [
    '', ID, `${ID}.`, `${ID}.0`, `${ID}.01`, `${ID}.-1`, `${ID}.1.5`, `${ID}.1e3`, `${ID}.${'9'.repeat(16)}`, `${ID}.${'1'.repeat(17)}`, `${ID.toUpperCase()}.1`, `x${ID}.1`, '.1',
  ];
  for (const varde of trasiga) assert.equal(las(`scen=${varde}`), null, varde);
  assert.equal(las(`scen=${ID}.1&scen=${ID}.1`), null, 'två');
});
