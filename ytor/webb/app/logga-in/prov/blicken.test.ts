import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blicken, type Synfalt } from '../blicken.ts';

const DATOR: Synfalt = { huvud: [0, 0.5, -1.7], ansikte: { x: 1000, y: 400 }, pekare: null, skarm: { bredd: 1440, hojd: 900 }, hemligt: false };
/** Formuläret står till vänster om ansiktet på en dator, och under på en telefon. */
const FORMULARET = { x: 300, y: 560 };
const TELEFON: Synfalt = { ...DATOR, ansikte: { x: 195, y: 180 }, skarm: { bredd: 390, hojd: 844 } };
const UNDER = { x: 195, y: 640 };

test('blicken följer pekaren åt rätt håll, och rakt fram när den är mitt i ansiktet', () => {
  const pa = (x: number, y: number) => blicken({ ...DATOR, pekare: { x, y } }) ?? assert.fail('ser inte på pekaren');
  const [x, y, z] = DATOR.huvud;
  const [hoger, upp, fram] = pa(1000, 400);
  assert.deepEqual([hoger, upp], [x, y]);
  assert.ok(fram > z);
  assert.ok(pa(300, 400)[0] < x && pa(1300, 400)[0] > x);
  // Skärmen räknar nedåt, och rummet uppåt.
  assert.ok(pa(1000, 100)[1] > y && pa(1000, 800)[1] < y);
});

test('huvudet vrids aldrig mer än en människa orkar, hur långt bort pekaren än är', () => {
  for (const pekare of [{ x: -9000, y: 9000 }, { x: 9000, y: -9000 }, { x: 0, y: 0 }]) {
    const [x, y, z] = blicken({ ...TELEFON, pekare }) ?? assert.fail('ser inte på pekaren');
    const fram = z - TELEFON.huvud[2];
    assert.ok(Math.abs(Math.atan2(x - TELEFON.huvud[0], fram)) < Math.PI / 6, JSON.stringify(pekare));
    assert.ok(Math.abs(Math.atan2(y - TELEFON.huvud[1], fram)) < Math.PI / 12, JSON.stringify(pekare));
  }
});

test('medan ett lösenord skrivs ser dealern bort från formuläret, var pekaren än är', () => {
  for (const [skarm, formularet] of [[DATOR, FORMULARET], [TELEFON, UNDER]] as const) {
    const [hitat, nedat] = blicken({ ...skarm, pekare: formularet }) ?? assert.fail('ser inte på formuläret');
    for (const pekare of [null, formularet]) {
      const [x, y] = blicken({ ...skarm, pekare, hemligt: true }) ?? assert.fail('ser rakt fram');
      assert.ok(x > skarm.huvud[0] && x > hitat);
      assert.ok(y > skarm.huvud[1] && y > nedat);
    }
  }
});

test('utan pekare, och när ansiktet inte syns, ser dealern på den som sitter vid skärmen', () => {
  assert.equal(blicken(DATOR), null);
  assert.equal(blicken({ ...DATOR, ansikte: null, pekare: FORMULARET }), null);
});
