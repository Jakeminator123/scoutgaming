// eCOGRA ON-042 (scope GB, MT, GR, SE): server-enforced timing per jurisdiction, with timed tests of the fastest repeat
// play and the shortest round per game: Greece at least 2 s between cycle starts, Sweden a round of at least 3 s. The rules
// are configuration (JURISDICTION, JURISDICTION_TABLES), and the games apply them on their own server clock, inside one
// process also on a monotonic clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { rulesFor, jurisdictionTiming, RULES } from '../server/jurisdiction-timing.mjs';
import { createRouletteRounds } from '../server/roulette-rounds.mjs';
import { createSharedTable } from '../server/shared-table.mjs';

const GR = rulesFor('GR'), SE = rulesFor('SE'), NONE = rulesFor(null);

test('the rules: GR 2 s between cycle starts, SE 3 s per round, GB and MT none; config per table; a typo is an error', () => {
  assert.deepEqual([GR.minCycleStartMs, GR.minRoundMs], [2000, 0]);
  assert.deepEqual([SE.minCycleStartMs, SE.minRoundMs], [0, 3000]);
  for (const c of ['GB', 'MT']) assert.deepEqual([rulesFor(c).minCycleStartMs, rulesFor(c).minRoundMs], [0, 0]);
  assert.deepEqual(Object.keys(RULES).sort(), ['GB', 'GR', 'MT', 'SE']);
  const both = rulesFor('gr, se');
  assert.deepEqual([both.minCycleStartMs, both.minRoundMs, both.codes], [2000, 3000, ['GR', 'SE']], 'the strictest of each');
  assert.throws(() => rulesFor('GRC'), /Unknown jurisdiction GRC/);
  const timing = jurisdictionTiming({ JURISDICTION: 'MT', JURISDICTION_TABLES: '{"athens":"GR","stockholm":"SE"}' });
  assert.equal(timing('athens').minCycleStartMs, 2000); assert.equal(timing('stockholm').minRoundMs, 3000);
  assert.deepEqual(timing('valletta').codes, ['MT']);
  assert.deepEqual(jurisdictionTiming({})('any'), NONE);
  assert.throws(() => jurisdictionTiming({ JURISDICTION_TABLES: '["GR"]' }), /JSON object/);
  assert.throws(() => jurisdictionTiming({ JURISDICTION_TABLES: '{"a":"XX"}' }), /Unknown jurisdiction XX/);
});

// a roulette with a fast cadence (0.5 s betting, the next opening 1 s after the last) so the rules, not the cadence, decide
const fastRoulette = (rules, c, mono = c.now) => createRouletteRounds({ now: c.now, mono, betting: 500, lead: 100, snurr: 600, timing: () => rules });
const klocka = (t = 1_800_000_000_000) => { const c = { t, now: () => c.t }; return c; };
const opened = (r) => r.db.prepare("SELECT nr, opens_at, closes_at, drawn_at FROM roulette_rounds WHERE room='demo' ORDER BY nr").all();

test('roulette, fastest repeat play: without a rule cycles start 1 s apart; in GR never under 2 s, also after a restart', () => {
  for (const [rules, gap] of [[NONE, 1000], [GR, 2000]]) {
    const c = klocka(), r = fastRoulette(rules, c);
    try {
      r.lage('demo', null, { kast: 1 });
      for (let i = 0; i < 40; i++) { c.t += 100; r.tick(); }        // 4 s of play, ticking every 100 ms
      const rows = opened(r), gaps = rows.slice(1).map((x, i) => x.opens_at - rows[i].opens_at);
      assert.ok(rows.length >= 2);
      assert.equal(Math.min(...gaps), gap, `fastest repeat ${rules.codes.join() || 'none'}`);
    } finally { r.close(); }
  }
  // GR across a restart: the stored last opening counts (a new process, an empty cache)
  const dir = mkdtempSync(join(tmpdir(), 'on042-')), file = join(dir, 'demo.sqlite'), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, mono: c.now, db: file, timing: () => GR, betting: 500, lead: 100, snurr: 600 });
    r.lage('demo', null, { kast: 1 }); const first = opened(r).at(-1); r.close();
    c.t = first.closes_at + 10;                                     // back just after the close: recovery settles it
    r = createRouletteRounds({ now: c.now, mono: c.now, db: file, timing: () => GR, betting: 500, lead: 100, snurr: 600 });
    const s = r.lage('demo', null, { kast: 1 }), next = s.rundor.at(-1);
    assert.ok(next.oppnarAt - first.opens_at >= 2000, 'not sooner than 2 s after the opening before the restart');
    assert.equal(next.oppnarAt, first.opens_at + 2000);
    r.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('roulette, shortest round: 0.5 s of betting without a rule; in SE the close and its draw never under 3 s after the opening', () => {
  for (const [rules, min] of [[NONE, 500], [SE, 3000]]) {
    const c = klocka(), r = fastRoulette(rules, c);
    try {
      r.lage('demo', null, { kast: 1 });
      for (let i = 0; i < 100; i++) { c.t += 100; r.tick(); }
      const done = opened(r).filter((x) => x.drawn_at !== null);
      assert.ok(done.length >= 2);
      assert.equal(Math.min(...done.map((x) => x.closes_at - x.opens_at)), min);
      assert.ok(done.every((x) => x.drawn_at - x.opens_at >= min), 'drawn no sooner than the minimum after the opening');
    } finally { r.close(); }
  }
  // the opening's audit event carries the rules the round was played under
  const c = klocka(), r = fastRoulette(SE, c);
  try {
    r.lage('demo', null, { kast: 1 });
    const ev = JSON.parse(r.db.prepare("SELECT payload FROM audit_events WHERE type='roulette.round.opened' ORDER BY seq LIMIT 1").get().payload);
    assert.deepEqual([ev.jurisdiction, ev.minRoundMs], [['SE'], 3000]);
  } finally { r.close(); }
});

test('roulette, monotonic: a wall-clock jump forward does not close an SE round before 3 s have really passed', () => {
  const c = klocka(), steady = { t: 0 }, r = fastRoulette(SE, c, () => steady.t);
  try {
    const u = r.lage('demo', null, { kast: 1 }).rundor.at(-1);
    c.t += 60_000; steady.t += 1000; r.tick();                     // the wall clock jumps a minute, 1 s really passed
    assert.equal(opened(r)[0].drawn_at, null, 'not drawn after 1 real second');
    steady.t += 2000; r.tick();                                    // 3 s really passed
    assert.notEqual(opened(r)[0].drawn_at, null);
    assert.equal(opened(r)[0].closes_at - u.oppnarAt, 3000);
  } finally { r.close(); }
});

// the blackjack's shared table with 0.1 s clips (manifest), so a round could end long before 3 s without the rule
const manifest = { deal: [1, 2, 3, 4, 5, 6, 7, 'dealer'].map((i) => ({ id: `deal_pos${i}`, url: `/${i}.mp4`, dur: .1 })).concat(['hole', 'flip'].map((i) => ({ id: `deal_${i}`, url: `/${i}.mp4`, dur: .1 }))),
  repliker: ['goodluck', 'insurance', 'bust', 'win', 'lose', 'push', 'blackjack', 'dealer_bust', 'double', 'split', 'shuffle', 'next', 'bets', 'turn'].map((event) => ({ id: event, event, url: `/${event}.mp4`, dur: .1 })), idle: [] };
function blackjack(rules, mono) {
  const dir = mkdtempSync(join(tmpdir(), 'on042-bj-')), file = join(dir, 'table.sqlite'), c = { t: 100000 };
  const s = createSharedTable(file, { manifest, now: () => c.t, timingFor: () => rules, mono: mono ?? (() => c.t) });
  const state = (who = 'kevin') => s.run(who, { session: 'party', op: 'state' });
  const send = (who, op, extra = {}) => s.run(who, { session: 'party', op, version: state(who).version, requestId: crypto.randomUUID(), ...extra });
  const tick = (ms) => { c.t += ms; s.tick(); };
  const events = (type) => { const db = new DatabaseSync(file); try { return db.prepare('SELECT at, payload FROM audit_events WHERE type=? ORDER BY seq').all(type); } finally { db.close(); } };
  // play the round out as fast as the server lets it: stand, no insurance, ticking every 50 ms
  const playOut = () => {
    for (let i = 0; i < 400 && state().phase !== 'settled'; i++) {
      tick(50);
      const st = state();
      try { if (st.insuranceDue) send('kevin', 'insurance', { take: false }); else if (st.phase === 'round') send('kevin', 'act', { action: 'stand' }); } catch {}
    }
    assert.equal(state().phase, 'settled');
  };
  return { c, s, state, send, tick, events, playOut, close() { s.close(); rmSync(dir, { recursive: true, force: true }); } };
}

// the blackjack's own cadence (its clip timeline) already gives about 3.6 s per round, so a stricter rule shows that the
// server holds the time and not the cadence: STRICT = 8 s between deals, 6 s per round
const STRICT = Object.freeze({ minCycleStartMs: 8000, minRoundMs: 6000, codes: Object.freeze(['TEST']) });
function playRounds(rules, n) {
  const t = blackjack(rules);
  try {
    t.send('kevin', 'join', { name: 'Kevin', seats: [3] });
    for (let round = 0; round < n; round++) {
      if (t.state().phase === 'settled') t.send('kevin', 'next');
      t.send('kevin', 'bet', { seat: 3, field: 'main', chip: 5 }); t.send('kevin', 'ready');   // everyone (one player) ready at once
      for (let i = 0; i < 400 && t.state().phase === 'bets'; i++) t.tick(50);                    // a deferred deal starts on the tick
      t.playOut();
    }
    const started = t.events('round.started'), settled = t.events('wallet.settlement');
    const at = started.map((e) => e.at);
    return { gaps: at.slice(1).map((x, i) => x - at[i]), rounds: settled.map((e, i) => e.at - at[i]), payload: JSON.parse(started[0].payload) };
  } finally { t.close(); }
}

test('blackjack, fastest repeat play: "everyone ready" never deals sooner than the rule after the last deal (GR 2 s)', () => {
  const free = playRounds(NONE, 3), gr = playRounds(GR, 3), strict = playRounds(STRICT, 3);
  assert.ok(gr.gaps.every((g) => g >= 2000), `GR: ${gr.gaps}`);
  assert.ok(strict.gaps.every((g) => g >= 8000 && g < 8100), `the server waits for the rule, to the tick: ${strict.gaps} (no rule: ${free.gaps})`);
  assert.ok(Math.max(...free.gaps) < 8000, 'without the rule the next deal comes sooner');
  assert.deepEqual(gr.payload.jurisdiction, ['GR']); assert.equal(gr.payload.minCycleStartMs, 2000);
});

test('blackjack, shortest round: never settled sooner than the rule after the deal started (SE 3 s)', () => {
  const free = playRounds(NONE, 2), se = playRounds(SE, 2), strict = playRounds(STRICT, 2);
  assert.ok(se.rounds.every((ms) => ms >= 3000), `SE: ${se.rounds}`);
  assert.ok(strict.rounds.every((ms) => ms >= 6000 && ms < 6100), `the settlement waits for the rule, to the tick: ${strict.rounds} (no rule: ${free.rounds})`);
  assert.ok(Math.max(...free.rounds) < 6000, 'without the rule the round settles sooner');
  assert.deepEqual(se.payload.jurisdiction, ['SE']); assert.equal(se.payload.minRoundMs, 3000);
});

test('blackjack, monotonic: a wall-clock jump forward does not settle an SE round before 3 s have really passed', () => {
  const steady = { t: 0 }, t = blackjack(SE, () => steady.t);
  try {
    t.send('kevin', 'join', { name: 'Kevin', seats: [3] });
    t.send('kevin', 'bet', { seat: 3, field: 'main', chip: 5 }); t.send('kevin', 'ready');
    for (let i = 0; i < 40; i++) {                                // play it out with the wall clock jumping ahead
      t.c.t += 60_000; steady.t += 50; t.s.tick();
      const st = t.state();
      try { if (st.insuranceDue) t.send('kevin', 'insurance', { take: false }); else if (st.phase === 'round') t.send('kevin', 'act', { action: 'stand' }); } catch {}
    }
    assert.equal(t.events('wallet.settlement').length, 0, 'not settled after 2 real seconds');
    for (let i = 0; i < 40 && t.state().phase !== 'settled'; i++) { steady.t += 50; t.s.tick(); }
    assert.equal(t.state().phase, 'settled');
    assert.ok(steady.t >= 3000);
  } finally { t.close(); }
});
