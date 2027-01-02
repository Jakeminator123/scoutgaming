import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lageVid, narmast } from '../rullning.ts';

const TRE = [{ topp: 0, hojd: 900 }, { topp: 900, hojd: 900 }, { topp: 1800, hojd: 1400 }];

test('kameran står still när en plats fyller skärmen', () => {
  for (const [nr, { topp }] of TRE.entries()) assert.deepEqual(lageVid(TRE, topp, 900), { fran: nr, till: nr, t: 0 });
});

test('en lång plats har en enda vy medan man läser den', () => {
  assert.deepEqual(lageVid(TRE, 2200, 900), { fran: 2, till: 2, t: 0 });
});

test('flygningen går åt samma håll som rullningen, utan hopp', () => {
  let forra = 0;
  for (let y = 0; y <= 1800; y += 4) {
    const lage = lageVid(TRE, y, 900);
    const nu = lage.fran + (lage.till - lage.fran) * lage.t;
    assert.ok(nu >= forra - 1e-9 && nu - forra < 0.02, `hopp vid ${y}`);
    forra = nu;
  }
  assert.equal(forra, 2);
});

test('halvvägs är den nya platsen den som gäller', () => {
  assert.equal(narmast(lageVid(TRE, 440, 900)), 0);
  assert.equal(narmast(lageVid(TRE, 460, 900)), 1);
});

test('en sida med en enda plats flyger aldrig', () => {
  const en = [{ topp: 0, hojd: 700 }];
  for (const y of [-50, 0, 400]) assert.deepEqual(lageVid(en, y, 900), { fran: 0, till: 0, t: 0 });
});
