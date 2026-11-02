// Shared roulette rounds (Emil 2 Nov): one round every 30 s per table, only with bets, the number drawn when betting closes.
// (Copied into kevin-staging as test/roulette-rounds.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouletteRounds, PERIOD, LEAD, BESLUT } from '../server/roulette-rounds.mjs';
import { planera, WHEEL, STEG, UPPHAMT, fickaVid } from '../public/roulette/3d/roulette-fysik.mjs';

const T0 = 1000 * PERIOD;                                   // round 1000's throw starts here
function klocka(t = T0 - 20000) { const c = { t, now: () => c.t }; return c; }
const opt = { kast: 3, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };

test('a round spins only when someone has bets on the table at the decision point', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  let s = r.lage('demo', 'g1', opt);
  const cur = s.rundor.at(-1);
  assert.equal(cur.nr, 1000);
  assert.equal(cur.kastAt, T0); assert.equal(cur.beslutAt, T0 - BESLUT); assert.equal(cur.stangerAt, T0 + LEAD);
  assert.equal(cur.spelas, null);
  c.t = T0 - BESLUT;                                        // nobody has bet: the round does not spin
  s = r.lage('demo', 'g1', opt);
  assert.equal(s.rundor.at(-1).spelas, false);
  c.t = T0 + LEAD + 1;
  s = r.lage('demo', 'g1', opt);
  assert.equal(s.rundor.find((x) => x.nr === 1000).mal, null);
  assert.equal(s.rundor.at(-1).nr, 1001);
});

test('the number is drawn when betting closes, never shown before, and the winners are everyone\'s', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now, rnd: (a, b) => (b === 37 ? WHEEL.indexOf(17) : a) });
  r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'straight-17', amount: 10 }, { id: 'red', amount: 5 }] }, opt);
  r.satsa('demo', 'g2', { namn: 'Bo', insatser: [{ id: 'black', amount: 50 }] }, opt);
  r.satsa('demo', 'g3', { namn: 'Cy', insatser: [{ id: 'odd', amount: 20 }] }, opt);
  c.t = T0 - BESLUT;
  let s = r.lage('demo', 'g1', opt), cur = s.rundor.at(-1);
  assert.equal(cur.spelas, true); assert.equal(cur.spelare, 3);
  c.t = T0 + LEAD - 1;
  s = r.lage('demo', 'g2', opt); cur = s.rundor.at(-1);
  assert.equal(cur.mal, null); assert.equal(cur.vinnare, null);
  assert.deepEqual(cur.mina, [{ id: 'black', amount: 50 }]);
  c.t = T0 + LEAD;
  s = r.lage('demo', 'g1', opt); cur = s.rundor.find((x) => x.nr === 1000);
  assert.equal(cur.mal, 17);
  // 17 is black and odd: Ann's straight 10·36 (her red loses), Bo's black 50·2, Cy's odd 20·2
  assert.deepEqual(cur.vinnare, [{ namn: 'Ann', belopp: 360 }, { namn: 'Bo', belopp: 100 }, { namn: 'Cy', belopp: 40 }]);
  assert.equal(s.historik[0], 17);
  assert.equal(s.rundor.at(-1).forra, 17);                  // the next round starts from 17 in the pocket
});

test('bets placed after a round decided not to spin go to the next round; bets after the close are refused', () => {
  const c = klocka(T0 - BESLUT + 10), r = createRouletteRounds({ now: c.now });
  r.lage('demo', 'g1', opt);
  const a = r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 5 }] }, opt);
  assert.equal(a.nr, 1001);
  // a round that spins takes bets until it closes, and refuses a list that arrives after the close the page believed in
  c.t = T0 + PERIOD - BESLUT;
  assert.equal(r.lage('demo', 'g1', opt).rundor.at(-1).spelas, true);
  c.t = T0 + PERIOD + LEAD - 100;
  assert.equal(r.satsa('demo', 'g2', { namn: 'Bo', insatser: [{ id: 'odd', amount: 5 }], stanger: T0 + PERIOD + LEAD }, opt).nr, 1001);
  c.t = T0 + PERIOD + LEAD + 400;
  assert.throws(() => r.satsa('demo', 'g2', { namn: 'Bo', insatser: [], stanger: T0 + PERIOD + LEAD }, opt), /closed/);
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
    assert.ok(p.info.lamnaBanaMs - (2000 + 3000) > 5000, 'the ball stays on the track at least 5 s after the close');
  }
});
