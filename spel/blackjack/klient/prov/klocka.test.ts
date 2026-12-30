import assert from 'node:assert/strict';
import test from 'node:test';
import { korttider, nastaTid, skapaKlocka, turOppen, utfallSyns } from '../klocka.ts';
import { avgjortLage, giv, nyHand, nyPresentation, nyttLage, rundlage, vandning } from './lage.ts';

test('klockan följer servern, går aldrig bakåt inom en anslutning och börjar om vid en ny', () => {
  let lokalt = 100;
  const klocka = skapaKlocka(() => lokalt);
  klocka.stall(10_100, 100);
  assert.equal(klocka.nu(), 10_100);
  lokalt = 200;
  // Svaret var 80 ms längre på väg än det första. Då hade tiden hoppat bakåt.
  klocka.stall(10_120, 200);
  assert.equal(klocka.nu(), 10_200);
  // Ett snabbare svar är närmare sanningen och flyttar klockan framåt.
  klocka.stall(10_230, 200);
  assert.equal(klocka.nu(), 10_230);
  klocka.stall(Number.NaN, 200);
  assert.equal(klocka.nu(), 10_230);
  klocka.borjaOm();
  klocka.stall(9_000, 200);
  assert.equal(klocka.nu(), 9_000, 'en ny anslutning får ställa klockan bakåt');
  klocka.stall(8_000, 200);
  assert.equal(klocka.nu(), 9_000, 'bara det första svaret får det');
});

test('mellan en ny anslutning och dess första läge går serverns tid vidare, så att bordet ligger kvar', () => {
  let lokalt = 50_000;
  const klocka = skapaKlocka(() => lokalt);
  const start = 1_767_000_000_000;
  klocka.stall(start, lokalt);
  const lage = { ...avgjortLage([nyHand(3, { result: 0 })]), plan: { id: 'plan-1', startAt: start - 3, turnAt: start - 2, endAt: start - 1 } };
  assert.equal(utfallSyns(lage, klocka.nu()), true);
  klocka.borjaOm();
  lokalt += 700;
  assert.equal(klocka.nu(), start + 700);
  assert.equal(utfallSyns(lage, klocka.nu()), true, 'utfallet försvinner inte medan sidan ansluter');
  klocka.stall(Number.NaN, lokalt);
  klocka.stall(start - 5_000, lokalt);
  assert.equal(klocka.nu(), start - 5_000, 'ett trasigt svar räknas inte som det första');
});

test('det sista kortet ligger på planens slut och aldrig efter, för 0 till 12 kort och olika långa planer', () => {
  for (const [startAt, endAt] of [[0, 7_200], [1_000, 1_007], [1_767_000_000_123, 1_767_000_034_822]] as const) {
    for (let antal = 0; antal <= 12; antal++) {
      const tider = korttider(nyPresentation(Array.from({ length: antal }, (_, i) => giv(i + 2)), { startAt, endAt }));
      assert.deepEqual(tider.map(({ shoeDraw }) => shoeDraw), Array.from({ length: antal }, (_, i) => i + 2));
      if (antal > 0) assert.equal(tider.at(-1)!.syns, endAt, `${antal} kort`);
      tider.forEach(({ syns }, i) => assert.ok(syns > startAt && syns <= endAt && (i === 0 || syns >= tider[i - 1]!.syns), `${antal} kort, kort ${i}`));
    }
  }
});

test('korten ligger på bordets takt när planen har bordets längd', () => {
  const tider = korttider(nyPresentation([giv(2), giv(3), giv(4, null)], { startAt: 1_000, endAt: 1_000 + 4_700 + 3 * 2_500 }));
  assert.deepEqual(tider.map(({ syns }) => syns), [8_200, 10_700, 13_200]);
});

test('vändningen kommer med kortet före och aldrig efter dealerns extrakort', () => {
  // Spelaren drar ett kort, dealern vänder sitt dolda och drar två till.
  const plan = nyPresentation([giv(8), vandning(5), giv(9, null), giv(10, null)], { startAt: 0, endAt: 4_700 + 3 * 2_500 });
  assert.deepEqual(korttider(plan), [
    { shoeDraw: 8, vand: false, syns: 7_200 }, { shoeDraw: 5, vand: true, syns: 7_200 },
    { shoeDraw: 9, vand: false, syns: 9_700 }, { shoeDraw: 10, vand: false, syns: 12_200 },
  ]);
  const stannat = korttider(nyPresentation([vandning(5), giv(8, null)], { startAt: 0, endAt: 7_200 }));
  assert.deepEqual(stannat.map(({ syns }) => syns), [4_700, 7_200], 'utan kort före vänds det när dealern är framme');
  assert.deepEqual(korttider(nyPresentation([vandning(5)], { startAt: 0, endAt: 4_700 })), [{ shoeDraw: 5, vand: true, syns: 4_700 }]);
});

test('turen är öppen från turnAt till före tiden för beslutet, för drag och försäkring', () => {
  for (const phase of ['decisions', 'insurance'] as const) {
    const lage = rundlage([nyHand(3)], { mina: [3], runda: { phase } });
    assert.deepEqual([4_999, 5_000, 19_999, 20_000].map((nu) => turOppen(lage, nu)), [false, true, true, false], phase);
  }
  assert.equal(turOppen(rundlage([nyHand(3)], { runda: { phase: 'settled' } }), 6_000), false);
  assert.equal(turOppen(rundlage([nyHand(3)], { actionDeadline: null }), 6_000), false);
  assert.equal(turOppen(nyttLage(), 6_000), false);
});

test('utfallet syns från planens slut, och bara när rundan är avgjord', () => {
  const lage = avgjortLage([nyHand(3, { result: 0 })]);
  assert.deepEqual([4_999, 5_000, 90_000].map((nu) => utfallSyns(lage, nu)), [false, true, true]);
  // Dealerns sista kort delas: händerna har redan sitt resultat, men bordet är kvar i rundan.
  assert.equal(utfallSyns(rundlage([nyHand(3, { result: 0 })], { runda: { phase: 'settled' } }), 90_000), false);
  assert.equal(utfallSyns({ ...lage, plan: null }, 90_000), false);
});

test('nästa tid är den närmaste som återstår', () => {
  const lage = rundlage([nyHand(3)], { mina: [3], me: { pausedUntil: 30_000 } });
  const plan = nyPresentation([giv(2), giv(3)], { startAt: 0, endAt: 5_000 });
  const [forsta, andra] = korttider(plan).map(({ syns }) => syns);
  const nasta: [number, number | null][] = [[0, forsta!], [forsta!, andra!], [5_000, 20_000], [20_000, 30_000], [30_000, null]];
  for (const [nu, tid] of nasta) assert.equal(nastaTid(lage, plan, nu), tid, `vid ${nu}`);
  assert.equal(nastaTid(lage, null, 0), 5_000, 'utan presentation gäller bordets plan');
  assert.equal(nastaTid(nyttLage({ deadline: 21_000 }), null, 1_000), 21_000);
  assert.equal(nastaTid(nyttLage(), null, 1_000), null);
});
