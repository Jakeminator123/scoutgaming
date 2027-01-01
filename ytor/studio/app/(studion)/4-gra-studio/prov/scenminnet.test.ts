import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lasPekaren, scenlank } from '../../../../scenadress.ts';
import { type Scenval, skrivValen } from '../../../../valen.ts';
import { medScenen, minnsScenen } from '../scenminnet.ts';

test('en ny scen har adressen som den alltid sett ut, och en sparad har scenen sist, också utan webbläsarens lagring', () => {
  const val: Scenval = { dealer: 'docka', bakgrund: 'farg-1a7f4b', bord: 'vinrod', sko: 'klar', slask: 'klar' };
  const scen = { id: '3f0c6a52-0d6b-4c1e-9a57-2b1f0e8d4c11', revision: 12 };
  assert.equal(medScenen(skrivValen(val)), skrivValen(val));
  minnsScenen(scen);
  assert.equal(medScenen(skrivValen(val)), scenlank(val, scen));
  assert.deepEqual(lasPekaren(new URLSearchParams(medScenen(skrivValen(val)))), scen);
  minnsScenen(null);
  assert.equal(medScenen(skrivValen(val)), skrivValen(val));
});
