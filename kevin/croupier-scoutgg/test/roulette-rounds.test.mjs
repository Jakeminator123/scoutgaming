// Shared roulette rounds (Emil 3 Nov): 20 s of betting with a countdown, the throw 5 s before the close (as on a real
// table), the number at the close; nobody bet: no throw and the 20 s start over. (Copied into kevin-staging as
// test/roulette-rounds.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouletteRounds, BETTING, LEAD, BESLUT, SNURR } from '../server/roulette-rounds.mjs';
import { planera, WHEEL, STEG, UPPHAMT, fickaVid } from '../public/roulette/3d/roulette-fysik.mjs';

const T0 = 1_800_000_000_000;                               // the table is opened here
function klocka(t = T0) { const c = { t, now: () => c.t }; return c; }
const opt = { kast: 3, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };

test('20 s of betting from the moment it opens, the throw 5 s before the close; nobody bet: no throw, 20 s more', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  let cur = r.lage('demo', 'g1', opt).rundor.at(-1);
  assert.equal(cur.nr, 1); assert.equal(cur.oppnarAt, T0); assert.equal(cur.stangerAt, T0 + BETTING);
  assert.equal(cur.kastAt, cur.stangerAt - LEAD); assert.equal(cur.beslutAt, cur.kastAt - BESLUT); assert.equal(cur.spelas, null);
  c.t = cur.beslutAt;                                       // nobody has bet: the round does not spin
  assert.equal(r.lage('demo', 'g1', opt).rundor.at(-1).spelas, false);
  c.t = T0 + BETTING;                                       // the countdown ran out: the next 20 s open now
  const s = r.lage('demo', 'g1', opt);
  assert.equal(s.rundor.find((x) => x.nr === 1).mal, null);
  cur = s.rundor.at(-1);
  assert.equal(cur.nr, 2); assert.equal(cur.oppnarAt, T0 + BETTING); assert.equal(cur.stangerAt, T0 + 2 * BETTING);
  // a table nobody played at for an hour: the window open now, not hundreds of empty rounds
  c.t = T0 + 3600_000 + 5000;
  cur = r.lage('demo', 'g1', opt).rundor.at(-1);
  assert.ok(cur.oppnarAt <= c.t && cur.stangerAt > c.t && cur.stangerAt - cur.oppnarAt === BETTING);
});

test('the number is drawn when betting closes, never shown before; the spin, then betting opens again', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now, rnd: (a, b) => (b === 37 ? WHEEL.indexOf(17) : a) });
  r.lage('demo', 'g1', opt);
  r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'straight-17', amount: 10 }, { id: 'red', amount: 5 }] }, opt);
  r.satsa('demo', 'g2', { namn: 'Bo', insatser: [{ id: 'black', amount: 50 }] }, opt);
  r.satsa('demo', 'g3', { namn: 'Cy', insatser: [{ id: 'odd', amount: 20 }] }, opt);
  r.satsa('demo', 'g4', { namn: 'Di', insatser: [{ id: 'odd', amount: 10 }, { id: 'red', amount: 100 }] }, opt);
  c.t = T0 + BETTING - LEAD - BESLUT;
  let s = r.lage('demo', 'g2', opt), cur = s.rundor.at(-1);
  assert.equal(cur.spelas, true); assert.equal(cur.spelare, 4);
  c.t = T0 + BETTING - 1;                                   // thrown, still open: no number yet
  s = r.lage('demo', 'g2', opt); cur = s.rundor.at(-1);
  assert.equal(cur.mal, null); assert.equal(cur.vinnare, null);
  assert.deepEqual(cur.mina, [{ id: 'black', amount: 50 }]);
  c.t = T0 + BETTING;
  s = r.lage('demo', 'g1', opt); cur = s.rundor.find((x) => x.nr === 1);
  assert.equal(cur.mal, 17);
  // 17 is black and odd: Ann's straight 10·36 (her red loses), Bo's black 50·2, Cy's odd 20·2; Di's odd pays 20 back on
  // 110 bet: a hit, but 90 down (netto, Emil 3 Nov: no congratulations for her)
  assert.deepEqual(cur.vinnare, [{ namn: 'Ann', belopp: 360, netto: 345 }, { namn: 'Bo', belopp: 100, netto: 50 }, { namn: 'Cy', belopp: 40, netto: 20 },
    { namn: 'Di', belopp: 20, netto: -90 }]);
  assert.equal(s.historik[0], 17);
  const nasta = s.rundor.at(-1);
  assert.equal(nasta.nr, 2); assert.equal(nasta.forra, 17);    // the next round starts from 17 in the pocket
  assert.equal(nasta.oppnarAt, cur.kastAt + SNURR);            // betting opens again when the spin is done
});

test('bets after a window decided not to spin wait for the next 20 s; during the spin to the next round; after the close refused', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  const u = r.lage('demo', 'g1', opt).rundor.at(-1);
  c.t = u.beslutAt + 10;
  r.lage('demo', 'g1', opt);
  const a = r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 5 }] }, opt);
  assert.equal(a.nr, 2); assert.equal(a.stangerAt, u.stangerAt + BETTING);
  c.t = u.stangerAt;                                        // the next window has Ann's bet from its start
  const v = r.lage('demo', 'g1', opt).rundor.at(-1);
  assert.equal(v.nr, 2); assert.equal(v.spelare, 1);
  c.t = v.beslutAt;
  assert.equal(r.lage('demo', 'g1', opt).rundor.at(-1).spelas, true);
  c.t = v.stangerAt + 3000;                                 // round 2 spins: bets go to round 3
  assert.equal(r.satsa('demo', 'g2', { namn: 'Bo', insatser: [{ id: 'odd', amount: 5 }] }, opt).nr, 3);
  const st = r.lage('demo', 'g1', opt).rundor.at(-1).stangerAt;
  c.t = st + 400;
  assert.throws(() => r.satsa('demo', 'g2', { namn: 'Bo', insatser: [], stanger: st }, opt), /closed/);
});

test('bets are checked against the table\'s limits', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  assert.throws(() => r.satsa('demo', 'g', { insatser: [{ id: 'nope', amount: 5 }] }, opt), /Invalid bet/);
  assert.throws(() => r.satsa('demo', 'g', { insatser: [{ id: 'red', amount: 0.5 }] }, opt), /Invalid bet/);
  assert.throws(() => r.satsa('demo', 'g', { insatser: [{ id: 'red', amount: 2001 }] }, opt), /per bet/);
  assert.throws(() => r.satsa('demo', 'g', { insatser: ['red', 'black', 'odd', 'even', 'low', 'high'].map((id) => ({ id, amount: 2000 })) }, opt), /per round/);
  assert.equal(r.satsa('demo', 'g', { namn: '<b>x</b>', insatser: [{ id: 'red', amount: 5 }] }, opt).antal, 1);
});

test('turning the rotor a whole number of pockets before the ball reaches it lands the ball in the drawn number', () => {
  // the page plans towards a neutral pocket (from the seed) and adds k·STEG to the rotor; the ball's path is unchanged
  for (const [seed, mal] of [[11, 5], [222, 0], [3333, 36]]) {
    const neutral = WHEEL[seed % 37];
    const p = planera({ mal: neutral, rotorStart: UPPHAMT - WHEEL.indexOf(32) * STEG, impulsMs: 2000, slappMs: 2208, slappTheta: 150, slappFart: 300, banFriktion: 0.5, seed });
    let k = (WHEEL.indexOf(neutral) - WHEEL.indexOf(mal)) % 37; if (k < 0) k += 37; if (k > 18) k -= 37;
    const slut = p.vid(p.info.stoppMs + 500);
    assert.equal(fickaVid(slut.rotorGrader, slut.boll.theta), neutral);
    assert.equal(fickaVid(slut.rotorGrader + k * STEG, slut.boll.theta), mal);
    assert.ok(p.info.lamnaBanaMs - LEAD > 5000, 'the ball stays on the track at least 5 s after the close');
  }
});
