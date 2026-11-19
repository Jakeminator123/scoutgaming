import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createErrlog, hashId } from '../server/errlog.mjs';
import { createSharedTable } from '../server/shared-table.mjs';
import { createRouletteRounds } from '../server/roulette-rounds.mjs';

// Kevin 19 Nov 2026: error logging behind every function and action. The game's own functions stay unchanged.
// server.mjs wraps them once at their boundaries:
//   - the table's run(token, input), with fn table:run and the table rules (rule)
//   - the roulette's bet, rounds.satsa (fn roulette:bet)
//   - the prat/chat promises, with errlog.catcher
// These tests pin what each boundary writes, using the same options as server.mjs, and the source test pins that
// server.mjs still wires them.
const rig = () => {
  const lines = [], alarms = [];
  const errlog = createErrlog({ service: 'astrid-test', env: 'test', out: { write: (s) => lines.push(JSON.parse(s)) }, alerts: { error: (e) => alarms.push(e) } });
  return { errlog, lines, alarms };
};
// exactly as server.mjs passes the table to createTableService
const tableRun = (errlog, run) => errlog.wrap(run, { fn: 'table:run', rule: true,
  ctx: (token, input) => ({ action: input?.op ?? 'state', session: input?.session, seat: input?.seat ?? input?.seats?.[0], player: token, requestId: input?.requestId }) });

test('a table rule error in run(op) is one WARNING line with the action, table, seat and hashed player, no alarm', () => {
  const { errlog, lines, alarms } = rig();
  const dir = mkdtempSync(join(tmpdir(), 'errlog-'));
  const s = createSharedTable(join(dir, 't.sqlite'), { manifest: { deal: [], repliker: [], idle: [] }, now: () => 100_000 });
  try {
    const run = tableRun(errlog, s.run);
    run('guest-token-1', { session: 'prive-blackjack-164', op: 'state' });   // a state poll that works writes nothing
    assert.equal(lines.length, 0);
    // a bet by someone who has not sat down: the table refuses it with its own rule text
    assert.throws(() => run('guest-token-1', { session: 'prive-blackjack-164', op: 'bet', seat: 3, field: 'main', chip: 5, requestId: 'req-1' }));
    assert.equal(lines.length, 1);
    const [l] = lines;
    assert.equal(l.severity, 'WARNING');
    assert.equal(l.fn, 'table:run');
    assert.equal(l.action, 'bet');
    assert.equal(l.session, 'prive-blackjack-164');
    assert.equal(l.seat, '3');
    assert.equal(l.requestId, 'req-1');
    assert.equal(l.player, hashId('guest-token-1'));
    assert.ok(!JSON.stringify(l).includes('guest-token-1'), 'the guest token itself is never in the line');
    assert.equal(l.stack, undefined, 'a rule error carries no stack');
    assert.equal(alarms.length, 0, 'a rule error is not alarmed');
  } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a programmer\'s error in run(op) (TypeError, SQLite) is an ERROR with a stack and one alarm; it is rethrown for the 400 as before', () => {
  const { errlog, lines, alarms } = rig();
  const run = tableRun(errlog, () => { throw new TypeError("Cannot read properties of undefined (reading 'hands')"); });
  assert.throws(() => run('guest-token-2', { session: 'bord', op: 'act', action: 'hit', seat: 1, requestId: 'r2' }), TypeError);
  const sqlite = tableRun(errlog, () => { throw Object.assign(new Error('database is locked'), { code: 'ERR_SQLITE_ERROR' }); });
  assert.throws(() => sqlite('guest-token-2', { session: 'bord', op: 'ready', requestId: 'r3' }), /locked/);
  assert.deepEqual(lines.map((l) => [l.severity, l.action]), [['ERROR', 'act'], ['ERROR', 'ready']]);
  assert.ok(lines[0].stack?.includes('TypeError'));
  assert.equal(alarms.length, 2);
});

test('the roulette bet: a refused bet is a WARNING with fn roulette:bet, the table and the hashed guest', () => {
  const { errlog, lines, alarms } = rig();
  const r = createRouletteRounds();
  const satsa = errlog.wrap(r.satsa, { fn: 'roulette:bet', action: 'bet', rule: true, ctx: (key, guest) => ({ table: key, player: guest }) });
  assert.throws(() => satsa('demo', 'g1', { namn: 'Ann', insatser: 'not a list' }), /Invalid bets/);
  assert.throws(() => satsa('demo', 'g1', { namn: 'Ann', insatser: [], stanger: 0 }), /Betting is closed/);
  assert.equal(satsa('demo', 'g1', { namn: 'Ann', insatser: [] }).antal, 0, 'a bet that works writes nothing');
  assert.deepEqual(lines.map((l) => [l.severity, l.fn, l.action, l.table, l.player]),
    [['WARNING', 'roulette:bet', 'bet', 'demo', hashId('g1')], ['WARNING', 'roulette:bet', 'bet', 'demo', hashId('g1')]]);
  assert.equal(alarms.length, 0);
});

test('a prat/chat promise that fails is logged and still swallowed: WARNING for a refusal, ERROR for a programmer\'s error', async () => {
  const { errlog, lines, alarms } = rig();
  const ctx = { fn: 'prat:valkommen', session: 'prive-blackjack-164', player: 'g9' };
  assert.equal(await Promise.reject(new Error('no worker ready')).catch(errlog.catcher(ctx)), undefined, 'swallowed as before');
  assert.equal(await Promise.reject(new TypeError('say is not a function')).catch(errlog.catcher(ctx)), undefined);
  assert.deepEqual(lines.map((l) => [l.severity, l.fn, l.session, l.player]),
    [['WARNING', 'prat:valkommen', 'prive-blackjack-164', hashId('g9')], ['ERROR', 'prat:valkommen', 'prive-blackjack-164', hashId('g9')]]);
  assert.equal(alarms.length, 1, 'only the programmer\'s error is alarmed');
});

test('server.mjs and roulette-routes.mjs wire the boundaries (no silent .catch(() => {}) left on prat, chat or the round reply)', () => {
  const server = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  const routes = readFileSync(new URL('../server/roulette-routes.mjs', import.meta.url), 'utf8');
  assert.match(server, /createTableService\(tableDb, \{ shared: \{ \.\.\.shared, run: errlog\.wrap\(shared\.run, \{ fn: "table:run", rule: true/);
  assert.match(server, /satsa: errlog\.wrap\(r\.satsa, \{ fn: "roulette:bet", action: "bet", rule: true/);
  const routesCall = server.slice(server.indexOf('createRouletteRoutes({'), server.indexOf('createRouletteRoutes({') + 2000);
  assert.match(routesCall, /^createRouletteRoutes\(\{ errlog,/, 'the routes get the errlog');
  assert.equal((routesCall.match(/rounds: rouletteRounds/g) ?? []).length, 1, 'and the wrapped rounds, once');
  assert.match(server, /requestId: req\.rid, \.\.\.req\.errctx \}\)/, 'the api error line names the table of the body');
  for (const call of ['bjPrat.valkommen(', 'roundResultReply(ws', 'bjChatt.say(ws', 'chat(ws.name']) {
    const line = server.split('\n').find((l) => l.includes(call) && l.includes('.catch('));
    assert.ok(line, `${call} has a .catch`);
    assert.match(line, /\.catch\(errlog\.catcher\(/, `${call} is logged`);
  }
  assert.match(routes, /prat\.valkommen\([^\n]*\.catch\(errlog\?\.catcher\(\{ fn: "prat:roulette-valkommen"/);
});
