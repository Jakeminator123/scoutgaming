// eCOGRA ON-033: a roulette table switched off by the operator stops opening new rounds, not only new bets.
// The open round is settled at its close. While the table is off, no round opens. Switched on again, a round opens
// from then. The pause and the resume are events in the table's audit chain. A bet or refill refused by the operator's
// controls is an audit event too, written once per player and round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRouletteRounds, playerKey } from '../server/roulette-rounds.mjs';
import { createOperatorControls, MESSAGES } from '../server/operator-controls.mjs';
import { WHEEL } from '../public/roulette/js/regler.mjs';
import { createGameAudit } from '../server/game-audit.mjs';
import { LAST_PAUSE_SQL, SWITCHED_ON_SQL } from '../server/roulette-rounds.mjs';

const T0 = 1_800_000_000_000;
const opt = { kast: 1, balance: 2500, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };
const ADMIN = { user: 'ops@scout', role: 'admin' };
const drawing = (number) => (a, b) => (b === 37 ? WHEEL.indexOf(number) : a);
function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'roulette-pause-')), file = path.join(dir, 'demo.sqlite'), c = { t: T0, now: () => c.t };
  const controls = createOperatorControls(file, { now: c.now, games: ['blackjack', 'roulette'] });
  const make = () => createRouletteRounds({ db: file, now: c.now, rnd: drawing(3), gate: ({ room, player }) => controls.check({ game: 'roulette', room, player })?.message ?? null });
  const look = new DatabaseSync(file);
  const events = (type, room = 'roulette:demo') => look.prepare('SELECT payload FROM audit_events WHERE room=? AND type=? ORDER BY seq').all(room, type).map((e) => JSON.parse(e.payload));
  const rounds = (room = 'demo') => look.prepare('SELECT nr, opens_at, result FROM roulette_rounds WHERE room=? ORDER BY nr').all(room);
  return { c, controls, make, events, rounds, close(...rs) { for (const r of rs) r.close(); look.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('switched off mid-round: the open round settles at its close, then no new round opens until it is switched on again', () => {
  const t = setup(), r = t.make();
  try {
    r.satsa('demo', 'ann', { insatser: [{ id: 'straight-3', amount: 10 }] }, opt);
    const open = r.lage('demo', null, opt).rundor.at(-1);
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: false, reason: 'maintenance' }, ADMIN);
    // the round in play goes on to its close and pays
    t.c.t = open.stangerAt; r.tick();
    assert.equal(r.lage('demo', 'ann', opt).saldo, 2500 - 10 + 360, 'the accepted bet settled and paid');
    const before = t.rounds().length;
    // ten minutes of ticks while off: no new round, one paused event
    for (let i = 0; i < 600; i++) { t.c.t += 1000; r.tick(); }
    assert.equal(t.rounds().length, before, 'no round opens while the table is off');
    assert.equal(t.rounds().at(-1).nr, open.nr, 'the last round is the one that was open');
    assert.equal(t.events('roulette.paused').length, 1, 'one paused event, not one per tick');
    assert.equal(t.events('roulette.paused')[0].after, open.nr);
    // the settled round of a paused table is never touched: taking bets back answers as an empty list, nothing moves
    const saldo = r.lage('demo', 'ann', opt).saldo;
    assert.equal(r.satsa('demo', 'ann', { insatser: [] }, opt).antal, 0);
    assert.equal(r.lage('demo', 'ann', opt).saldo, saldo, 'no unstake on the settled round');
    // switched on: a round opens from now, one resumed event
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: true }, ADMIN);
    const now = t.c.t;
    const next = r.lage('demo', 'ann', opt).rundor.at(-1);
    assert.equal(next.nr, open.nr + 1);
    assert.equal(next.oppnarAt, now, 'the new round opens from the moment it is switched on');
    assert.deepEqual(t.events('roulette.resumed').map((e) => e.pausedMs), [now - open.stangerAt]);
    assert.equal(r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt).antal, 1, 'play goes on');
  } finally { t.close(r); }
});

test('a table that is off stays paused across a restart (no round, no second paused event) and resumes when switched on', () => {
  const t = setup(); let r = t.make(), r2;
  try {
    const open = r.lage('demo', null, opt).rundor.at(-1);
    t.controls.setGame({ game: 'roulette', on: false, reason: 'incident' }, ADMIN);
    t.c.t = open.stangerAt + 5000; r.tick();
    r.close();
    // the server restarts while roulette is off everywhere
    r2 = t.make(); t.c.t += 60_000; r2.tick();
    assert.equal(r2.lage('demo', null, opt).rundor.at(-1).nr, open.nr, 'no round opened by the restart');
    assert.equal(t.events('roulette.paused').length, 1, 'the pause is not written twice');
    // a table first visited while off opens no round at all
    assert.deepEqual(r2.lage('fresh', null, opt).rundor, []);
    assert.equal(t.rounds('fresh').length, 0);
    t.controls.setGame({ game: 'roulette', on: true }, ADMIN);
    assert.equal(r2.lage('demo', null, opt).rundor.at(-1).nr, open.nr + 1);
    assert.equal(r2.lage('fresh', null, opt).rundor.at(-1).nr, 1);
    assert.equal(t.events('roulette.resumed').length, 1);
  } finally { t.close(r2 ?? r); }
});

test('a bet or refill refused by the operator is an audit event, once per player and round, with the hashed player', () => {
  const t = setup(), r = t.make();
  try {
    t.controls.blockPlayer({ player: playerKey('ann'), reason: 'operator decision' }, ADMIN);
    for (let i = 0; i < 3; i++) assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt), { message: MESSAGES.player });
    const refused = t.events('roulette.bet.refused');
    assert.equal(refused.length, 1, 'a page retrying does not fill the chain');
    assert.equal(refused[0].player, playerKey('ann'));
    assert.equal(refused[0].reason, MESSAGES.player);
    assert.equal(refused[0].stake, 5);
    assert.ok(!JSON.stringify(refused).includes('"ann"'), 'never the guest token itself');
    assert.throws(() => r.fyll('demo', 'ann', opt), { message: MESSAGES.player });
    assert.equal(t.events('wallet.refill.refused').length, 1);
    // a refusal in the next round is written again
    t.c.t = r.lage('demo', null, opt).rundor.at(-1).stangerAt; r.tick(); t.c.t += 30_000; r.tick();
    assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt));
    assert.equal(t.events('roulette.bet.refused').length, 2);
  } finally { t.close(r); }
});

// Ian's review of !53 (SV2-904): each finding with its test
test('SV2-904: a bet on a paused table with the closed round\'s time is refused by the operator and audited (gate before the stale check)', () => {
  const t = setup(), r = t.make();
  try {
    const open = r.lage('demo', null, opt).rundor.at(-1);
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: false }, ADMIN);
    t.c.t = open.stangerAt + 10_000; r.tick();
    assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }], stanger: open.stangerAt }, opt), { message: MESSAGES.game('roulette') });
    const ev = t.events('roulette.bet.refused');
    assert.equal(ev.length, 1, 'the refusal is in the audit');
    assert.equal(ev[0].paused, true);
  } finally { t.close(r); }
});

test('SV2-904: during a pause the refusal is once per player and pause (no round), and again in the next pause', () => {
  const t = setup(), r = t.make();
  try {
    const open = r.lage('demo', null, opt).rundor.at(-1);
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: false }, ADMIN);
    t.c.t = open.stangerAt; r.tick();
    for (let i = 0; i < 3; i++) assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt));
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: true }, ADMIN); r.lage('demo', null, opt);
    const next = r.lage('demo', null, opt).rundor.at(-1);
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: false }, ADMIN);
    t.c.t = next.stangerAt; r.tick();
    assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt));
    assert.equal(t.events('roulette.bet.refused').length, 2, 'one per pause');
    assert.ok(t.events('roulette.bet.refused').every((e) => e.paused), 'written while paused');
  } finally { t.close(r); }
});

test('SV2-904: a failed audit write is retried: a refusal is remembered only once written, a pause only once its event is in', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'roulette-pause-fail-')), file = path.join(dir, 'demo.sqlite'), c = { t: T0, now: () => c.t };
  const controls = createOperatorControls(file, { now: c.now, games: ['blackjack', 'roulette'] });
  const db = new DatabaseSync(file), real = createGameAudit(db, c.now), fail = new Map();
  const audit = { ...real, event: (...a) => { if ((fail.get(a[2]) ?? 0) > 0) { fail.set(a[2], fail.get(a[2]) - 1); throw Error('disk full'); } return real.event(...a); } };
  const r = createRouletteRounds({ db, now: c.now, audit, rnd: drawing(3), gate: ({ room, player }) => controls.check({ game: 'roulette', room, player })?.message ?? null });
  const count = (type) => db.prepare("SELECT COUNT(*) n FROM audit_events WHERE type=?").get(type).n;
  try {
    const open = r.lage('demo', null, opt).rundor.at(-1);
    controls.blockPlayer({ player: playerKey('ann'), reason: 'x' }, ADMIN);
    fail.set('roulette.bet.refused', 1);
    assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt), /disk full/);
    assert.equal(count('roulette.bet.refused'), 0);
    assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt), { message: MESSAGES.player });
    assert.equal(count('roulette.bet.refused'), 1, 'the failed write was not remembered: the next refusal wrote it');
    controls.setGame({ game: 'roulette', scope: 'demo', on: false }, ADMIN);
    fail.set('roulette.paused', 1);
    c.t = open.stangerAt;
    // !55 (SV2-904, Ian): tick() runs each room in its own try, so the failed write is logged, not thrown (one room never stops
    // the others); the pause is still not marked without its event, and the next tick writes it
    const logged = []; const orig = console.error; console.error = (...x) => logged.push(x.join(' '));
    try { r.tick(); } finally { console.error = orig; }
    assert.ok(logged.some((x) => /"area":"roulette","event":"tick.failed","table":"demo","reason":"disk full"/.test(x)), 'the failed write is logged');
    assert.equal(r._rooms.get('demo').paused ?? null, null, 'not marked paused without its event');
    r.tick();
    assert.equal(count('roulette.paused'), 1, 'written on the next tick');
    assert.ok(r._rooms.get('demo').paused);
  } finally { r.close?.(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('SV2-904: the last-pause and switch-on lookups use the audit index, not a scan of the chain', () => {
  const t = setup(), r = t.make();
  try {
    for (const [sql, args] of [[LAST_PAUSE_SQL, ['roulette:demo']], [SWITCHED_ON_SQL, [0, 'demo']]]) {
      const plan = r.db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map((p) => p.detail).join(' | ');
      // an index lookup, not a scan of the chain (with !56's audit_events_type_at the planner may pick that one instead)
      assert.match(plan, /SEARCH audit_events USING INDEX audit_events_/, plan);
    }
  } finally { t.close(r); }
});

test('SV2-904: a paused table that left the cache names the real switch-on time when it is next visited', () => {
  const t = setup(), r = t.make();
  try {
    const open = r.lage('demo', null, opt).rundor.at(-1);
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: false }, ADMIN);
    t.c.t = open.stangerAt; r.tick();
    const pausedAt = t.c.t;
    r._rooms.delete('demo');   // nobody looked at it for a while: out of the cache, no tick resumes it
    t.c.t += 60_000; t.controls.setGame({ game: 'roulette', scope: 'demo', on: true }, ADMIN); const onAt = t.c.t;
    t.c.t += 600_000;          // the next visitor comes ten minutes later
    r.lage('demo', null, opt);
    const [ev] = t.events('roulette.resumed');
    assert.equal(ev.switchedOnAt, onAt);
    assert.equal(ev.resumedAt, t.c.t);
    assert.equal(ev.pausedMs, onAt - pausedAt, 'the pause is measured to the switch-on, not to the visit');
  } finally { t.close(r); }
});
