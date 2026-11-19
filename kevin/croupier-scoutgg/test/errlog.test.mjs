import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createErrlog, createErrorAlerts, entryOf, hashId, errorKind } from '../server/errlog.mjs';

// Kevin 19 Nov 2026: "error logging bakom varje function och action". One logger, JSON lines, global catchers and a
// rate-limited Slack alarm. These tests pin what a thrown error in a wrapped handler produces and that it alarms once.
const rig = ({ windowMs = 300_000 } = {}) => {
  const lines = [], posts = [];
  const out = { write: (s) => lines.push(JSON.parse(s)) };
  const fetchImpl = async (url, init) => { posts.push(JSON.parse(init.body).text); return { ok: true, status: 200 }; };
  let t = 1_700_000_000_000; const now = () => t; const tick = (ms) => { t += ms; };
  const timers = { set: (fn, ms) => ({ fn, at: t + ms }), clear: () => {} };
  const alerts = createErrorAlerts({ url: 'https://hooks.slack.com/services/x', fetchImpl, windowMs, now, timers, log: () => {} });
  const errlog = createErrlog({ service: 'astrid-test', env: 'test', out, now, alerts });
  return { errlog, alerts, lines, posts, tick };
};
const flush = () => new Promise((r) => setImmediate(r));

test('a thrown error in a wrapped route is one JSON line with the fields, the player hashed, and is rethrown', async () => {
  const { errlog, lines } = rig();
  const handler = errlog.wrap(async (req) => { throw Object.assign(new Error('table 12 exploded for guest abc'), { code: 'E_BOOM' }); },
    { fn: 'api:table', method: 'POST', ctx: (req) => ({ action: req.op, session: req.session, player: req.guest, requestId: req.rid, seat: 3 }) });
  await assert.rejects(handler({ op: 'hit', session: 'prive-blackjack-164', guest: 'guest-token-123', rid: 'r-1' }), /exploded/);
  assert.equal(lines.length, 1);
  const l = lines[0];
  assert.equal(l.severity, 'ERROR'); assert.equal(l.service, 'astrid-test'); assert.equal(l.env, 'test');
  assert.equal(l.fn, 'api:table'); assert.equal(l.action, 'hit'); assert.equal(l.method, 'POST');
  assert.equal(l.session, 'prive-blackjack-164'); assert.equal(l.seat, '3'); assert.equal(l.requestId, 'r-1'); assert.equal(l.code, 'E_BOOM');
  assert.equal(l.player, hashId('guest-token-123')); assert.doesNotMatch(JSON.stringify(l), /guest-token-123/, 'never the raw id');
  assert.match(l.message, /exploded/); assert.match(l.stack, /Error: table 12 exploded/); assert.match(l.time, /^\d{4}-\d\d-\d\dT/);
});

test('a sync handler and a job: guard swallows and returns the fallback, wrap rethrows', () => {
  const { errlog, lines } = rig();
  const job = errlog.guard(() => { throw new Error('tick broke'); }, 'tick:shared', { fallback: null });
  assert.equal(job(), null);
  assert.equal(lines[0].fn, 'tick:shared'); assert.equal(lines[0].severity, 'ERROR');
  const strict = errlog.wrap(() => { throw new Error('no'); }, { fn: 'x' });
  assert.throws(strict, /no/);
  assert.equal(lines.length, 2);
  const fine = errlog.wrap((a, b) => a + b, { fn: 'sum' });
  assert.equal(fine(2, 3), 5, 'a handler without an error is untouched'); assert.equal(lines.length, 2);
});

test('an expected game-rule error is WARNING: logged without a stack, not alarmed', async () => {
  const { errlog, lines, posts } = rig();
  const bet = errlog.wrap(() => { throw Object.assign(new Error('Betting is closed'), { status: 400 }); }, { fn: 'api:table', action: 'bet' });
  assert.throws(bet);
  const soft = errlog.wrap(() => { throw new Error('Not your turn'); }, { fn: 'api:table', action: 'hit', expected: true });
  assert.throws(soft);
  await flush();
  assert.deepEqual(lines.map((l) => l.severity), ['WARNING', 'WARNING']);
  assert.equal(lines[0].stack, undefined);
  assert.equal(posts.length, 0, 'no Slack for expected errors');
});

test('the same error three times in five minutes alarms once, then one summary with the count; a new kind alarms again', async () => {
  const { errlog, alerts, lines, posts, tick } = rig();
  const h = errlog.wrap(() => { throw new Error('RunPod answered 502 for job 9f0a'); }, { fn: 'lipsync', action: 'order' });
  for (let i = 0; i < 3; i++) { assert.throws(h); tick(1000); }
  await flush();
  assert.equal(lines.length, 3, 'every failure is logged');
  assert.equal(posts.length, 1, 'posted once');
  assert.match(posts[0], /astrid-test: lipsync order: RunPod answered 502/);
  const other = errlog.wrap(() => { throw new Error('sqlite locked'); }, { fn: 'tick:shared' });
  assert.throws(other); await flush();
  assert.equal(posts.length, 2, 'a different kind posts at once');
  alerts.flush(); await flush();
  assert.equal(posts.length, 3, 'the window summary');
  assert.match(posts[2], /\(3×\)/, 'with the count of the repeated one');
  assert.equal(errorKind('RunPod answered 502 for job 9f0a'), errorKind('RunPod answered 503 for job 1b2c'), 'numbers and ids do not split a group');
});

test('at most 20 posts a window: the rest are counted into one line', async () => {
  const { errlog, alerts, posts } = rig();
  for (let i = 0; i < 25; i++) { const h = errlog.wrap(() => { throw new Error(`kind ${'x'.repeat(i + 1)} failed`); }, { fn: 'f' + i }); assert.throws(h); }
  await flush();
  assert.equal(posts.length, 20);
  alerts.flush(); await flush();
  assert.match(posts.at(-1), /5 more error line\(s\) held back/);
});

test('without a webhook nothing is posted; the log line is still written', async () => {
  const lines = [], calls = [];
  const alerts = createErrorAlerts({ url: '', fetchImpl: async () => { calls.push(1); return { ok: true }; }, log: () => {} });
  const errlog = createErrlog({ service: 's', env: 'e', out: { write: (s) => lines.push(s) }, alerts });
  assert.throws(errlog.wrap(() => { throw new Error('x'); }, { fn: 'f' }));
  await flush();
  assert.equal(lines.length, 1); assert.equal(calls.length, 0); assert.equal(alerts.on, false);
});

test('global catchers: an unhandled rejection is logged; an uncaught exception is logged and ends the process after the line', async () => {
  const { errlog, lines, posts } = rig();
  const proc = new EventEmitter(); proc.exit = (code) => { proc.exited = code; };
  errlog.installGlobal({ process: proc, exitDelayMs: 1 });
  proc.emit('unhandledRejection', new Error('nobody awaited me'));
  proc.emit('uncaughtException', new Error('boom in a timer'));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(lines.map((l) => l.fn), ['process.unhandledRejection', 'process.uncaughtException']);
  assert.equal(proc.exited, 1, 'systemd/k8s start it again');
  await flush();
  assert.equal(posts.length, 2, 'both alarmed');
});

test('a game-rule boundary (ctx.rule): a plain Error is WARNING, a TypeError or an SQLite error is ERROR; catcher() for .catch', async () => {
  const { errlog, lines, posts } = rig();
  const run = errlog.wrap((input) => { if (input.op === 'bet') throw new Error('Betting is closed'); if (input.op === 'hit') throw new TypeError("Cannot read properties of undefined (reading 'cards')"); throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' }); },
    { fn: 'table:run', rule: true, ctx: (input) => ({ action: input.op, session: input.session, player: input.token }) });
  assert.throws(() => run({ op: 'bet', session: 't', token: 'tok' })); assert.throws(() => run({ op: 'hit', session: 't', token: 'tok' })); assert.throws(() => run({ op: 'stand', session: 't', token: 'tok' }));
  await flush();
  assert.deepEqual(lines.map((l) => [l.severity, l.action]), [['WARNING', 'bet'], ['ERROR', 'hit'], ['ERROR', 'stand']]);
  assert.equal(lines[1].player, hashId('tok')); assert.equal(lines[2].code, 'SQLITE_BUSY');
  assert.equal(posts.length, 2, 'the two programmer errors alarm, the rule error does not');
  await Promise.reject(new Error('welcome not said')).catch(errlog.catcher({ fn: 'prat:valkommen', session: 't' }));
  await Promise.reject(new TypeError('x is not a function')).catch(errlog.catcher({ fn: 'prat:valkommen' }));
  assert.deepEqual(lines.slice(3).map((l) => [l.severity, l.fn]), [['WARNING', 'prat:valkommen'], ['ERROR', 'prat:valkommen']]);
});

test('entryOf never carries an e-mail, an ip or a body: only the named fields', () => {
  const e = entryOf(new Error('x'), { fn: 'f', email: 'a@b.c', ip: '1.2.3.4', body: { secret: 1 }, player: 'tok' }, { service: 's', env: 'e' });
  assert.deepEqual(Object.keys(e).sort(), ['env', 'fn', 'message', 'player', 'service', 'severity', 'stack', 'time']);
  assert.equal(e.player, hashId('tok'));
});
