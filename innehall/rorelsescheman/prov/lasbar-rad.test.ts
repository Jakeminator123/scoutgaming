import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STANDARD_1 } from '../blackjack/standard-1.ts';
import { lasbarRad, tolkaRad, type Radfalt } from '../lasbar-rad.ts';

const falt = (stadium: string, fran: string, till: string, mal: Radfalt['mal'] = {}, slutord: string | null = null): Radfalt =>
  ({ stadium, fran, till, mal, slutord });

test('raden skrivs som i målbilden, och läses tillbaka till samma fält', () => {
  const KORT = { plats: 2, hand: 1, kort: 1 };
  const rader: readonly (readonly [string, Radfalt])[] = [
    ['GIV A2.3-P2H1C1-A2.3', falt('giv', 'A2.3', 'A2.3', KORT)],
    ['GIV A2.3-P2H1C1-A2.3-tappa-kort', falt('giv', 'A2.3', 'A2.3', KORT, 'tappa-kort')],
    ['GIV A2M-P2H1C1-A2M', falt('giv', 'A2M', 'A2M', KORT)],
    ['GIV A2.3-A2M', falt('giv', 'A2.3', 'A2M')],
    ['GIV A2.3-DC12-A2.3', falt('giv', 'A2.3', 'A2.3', { kort: 12 })],
    ['DELNING A1-P4H2-A2.3', falt('delning', 'A1', 'A2.3', { plats: 4, hand: 2 })],
    ['DELNING A1-P4H3F1-A2.3', falt('delning', 'A1', 'A2.3', { plats: 4, hand: 3, franHand: 1 })],
    ['TILLBAKA A2.3-P2C3-A2.3', falt('tillbaka', 'A2.3', 'A2.3', { plats: 2, kort: 3 })],
    ['DEALERNS TUR A1-A1-p1', falt('dealerns-tur', 'A1', 'A1', {}, 'p1')],
    ['FÖRSÄKRING A1-A1--2-', falt('försäkring', 'A1', 'A1', {}, '-2-')],
  ];
  for (const [rad, ur] of rader) {
    assert.equal(lasbarRad(ur), rad);
    assert.deepEqual(tolkaRad(rad), ur, rad);
  }
});

test('varje rad i standard-1 går fram och tillbaka', () => {
  for (const { handling, fran, till, mal, slutord } of STANDARD_1) {
    // Handlingen får stå för stadiet: speltypens prov prövar de riktiga stadierna.
    const ur = falt(handling, fran.namn, till.namn, mal, slutord);
    const { riktning: _riktning, ...utanRiktning } = mal;
    assert.deepEqual(tolkaRad(lasbarRad(ur)), { ...ur, mal: utanRiktning });
  }
});

test('riktningen skrivs inte och kommer inte tillbaka', () => {
  const rad = lasbarRad(falt('avslut', 'A1', 'A1', { plats: 2, riktning: 'ut' }));
  assert.equal(rad, 'AVSLUT A1-P2-A1');
  assert.deepEqual(tolkaRad(rad)?.mal, { plats: 2 });
});

test('ett tvetydigt ankare, en okänd placering, ett fel stadium och ett fel slutord nekas', () => {
  for (const namn of ['A2-3', 'P2', 'P2H1C1', 'DC1', 'P9', 'A 1', 'Å1', '', 'A'.repeat(41)]) {
    assert.throws(() => lasbarRad(falt('giv', namn, 'A1')), RangeError, `från ${namn}`);
    assert.throws(() => lasbarRad(falt('giv', 'A1', namn)), RangeError, `till ${namn}`);
  }
  for (const mal of [{ plats: 8 }, { plats: 0 }, { plats: 1, hand: 5 }, { hand: 1 }, { hand: 1, kort: 1 }, { kort: 0 }, { plats: 1, kort: 1.5 }, { plats: 1, hand: 3, franHand: 4 }, { plats: 1, franHand: 1 }, { franHand: 1 }]) {
    assert.throws(() => lasbarRad(falt('giv', 'A1', 'A1', mal)), RangeError, JSON.stringify(mal));
  }
  for (const stadium of ['', 'GIV', 'dealerns tur', '-giv']) assert.throws(() => lasbarRad(falt(stadium, 'A1', 'A1')), RangeError, stadium);
  for (const ord of ['', 'Tappa', 'tappa kort', 'släpp', 'a'.repeat(41)]) assert.throws(() => lasbarRad(falt('giv', 'A1', 'A1', {}, ord)), RangeError, ord);
});

test('en text som inte är en läsbar rad ger null', () => {
  for (const rad of ['', 'GIV', 'GIV ', 'GIV A1', 'A1-A1', ' A1-A1', 'giv A1-A1', 'GIV  A1-A1', 'GIV A1-A1 ', 'GIV A1-P2H1C1', 'GIV A1-P8-A1', 'GIV A1-P2H1C01-A1', 'GIV A1-A1-Ord', 'GIV A1-A1-']) {
    assert.equal(tolkaRad(rad), null, rad);
  }
});
