import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exempel } from '../../../texter/visning/exempel.ts';
import { scenfraga, scennamn, scenUrAdress } from '../scen.ts';

test('scenen har rummets namn, och ett bytt bord syns i namnet', () => {
  for (const scen of exempel.scener) assert.equal(scennamn(scen), scen.namn);
  const [forsta] = exempel.scener;
  const bytt = scennamn({ ...forsta, bord: forsta.bord === 'blatt' ? 'vinrott' : 'blatt' });
  assert.ok(bytt.startsWith(forsta.namn) && bytt !== forsta.namn, bytt);
});

test('valen följer med i adressen, och ett okänt värde ger den första scenen', () => {
  const val = { bakgrund: 'gron', bord: 'blatt' } as const;
  assert.deepEqual(scenUrAdress(new URLSearchParams(scenfraga(val))), val);
  const [{ bakgrund, bord }] = exempel.scener;
  // toString finns på alla objekt i JavaScript, men är ingen bakgrund.
  for (const rad of ['', 'bakgrund=studio', 'bakgrund=rymden&bord=vinrott', 'bakgrund=studio&bord=lila', 'bakgrund=toString&bord=vinrott']) {
    assert.deepEqual(scenUrAdress(new URLSearchParams(rad)), { bakgrund, bord }, rad);
  }
});
