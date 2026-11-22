// SV2-901 (Ian's review of !50): under the operator's gate a player can still take money out of the open round (a list
// that raises no stake); only known roulette tables can be switched off one by one; and the 409 for bets and refills is
// checked through the real HTTP wiring (server.mjs, roulette-routes.mjs, operator-routes.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createHTTPServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRouletteRounds, playerKey } from '../server/roulette-rounds.mjs';
import { createOperatorControls, MESSAGES } from '../server/operator-controls.mjs';

const T0 = 1_800_000_000_000;
const opt = { kast: 1, balance: 2500, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };
const ADMIN = { user: 'ops@scout', role: 'admin' };

test('under the gate a list that raises no stake is accepted (take one back, lower one, all back); a raise or a new bet is refused', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sv2-901-')), file = path.join(dir, 'demo.sqlite'), c = { t: T0, now: () => c.t };
  const controls = createOperatorControls(file, { now: c.now, games: ['blackjack', 'roulette'] });
  const r = createRouletteRounds({ db: file, now: c.now, gate: ({ room, player }) => controls.check({ game: 'roulette', room, player })?.message ?? null });
  try {
    r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 100 }, { id: 'black', amount: 100 }] }, opt);
    controls.blockPlayer({ player: playerKey('ann'), reason: 'review' }, ADMIN);
    assert.equal(r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 100 }] }, opt).antal, 1, 'black taken back');
    assert.equal(r.lage('demo', 'ann', opt).saldo, 2500 - 100, 'its stake is back in the balance');
    assert.equal(r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 40 }] }, opt).antal, 1, 'red lowered');
    assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 50 }] }, opt), { message: MESSAGES.player }, 'a raise is refused');
    assert.throws(() => r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 40 }, { id: 'odd', amount: 5 }] }, opt), { message: MESSAGES.player }, 'a new bet is refused');
    assert.equal(r.satsa('demo', 'ann', { insatser: [] }, opt).antal, 0, 'all back');
    assert.equal(r.lage('demo', 'ann', opt).saldo, 2500);
    // the same for a table switched off
    r.satsa('demo', 'bo', { insatser: [{ id: 'red', amount: 10 }, { id: 'even', amount: 10 }] }, opt);
    controls.setGame({ game: 'roulette', scope: 'demo', on: false }, ADMIN);
    assert.equal(r.satsa('demo', 'bo', { insatser: [{ id: 'even', amount: 5 }] }, opt).antal, 1);
    assert.throws(() => r.satsa('demo', 'bo', { insatser: [{ id: 'even', amount: 10 }] }, opt), { message: MESSAGES.game('roulette') });
  } finally { r.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('only a known roulette table (or all) can be switched off; the state lists them; blackjack takes any room', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sv2-901-t-')), file = path.join(dir, 'demo.sqlite');
  const controls = createOperatorControls(file, { games: ['blackjack', 'roulette'], tables: (g) => (g === 'roulette' ? ['demo', 'vip-wheel'] : null) });
  try {
    assert.throws(() => controls.setGame({ game: 'roulette', scope: 'astrid', on: false }, ADMIN), (e) => e.status === 400 && /Unknown roulette table: astrid\. Known: demo, vip-wheel/.test(e.message));
    assert.ok(controls.setGame({ game: 'roulette', scope: 'vip-wheel', on: false }, ADMIN).event);
    assert.ok(controls.setGame({ game: 'roulette', scope: '*', on: false }, ADMIN).event);
    assert.ok(controls.setGame({ game: 'blackjack', scope: 'any-room', on: false }, ADMIN).event, 'blackjack rooms are made by visiting them');
    assert.deepEqual(controls.state().tables, { roulette: ['demo', 'vip-wheel'] });
    assert.ok(controls.setGame({ game: 'roulette', scope: 'vip-wheel', on: true }, ADMIN).event, 'switching on is never refused');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('through the real HTTP wiring: 409 for a bet raise and a refill under the gate, 200 for a partial take-back, 400 for an unknown table', { timeout: 30000 }, async () => {
  const free = createServer(); await new Promise((r) => free.listen(0, '127.0.0.1', r)); const port = free.address().port; await new Promise((r) => free.close(r));
  const dir = mkdtempSync(path.join(tmpdir(), 'sv2-901-http-')), base = `http://127.0.0.1:${port}`;
  // the BO's /api/bo/me: the cookie bo_jwt=admin is an admin
  const bo = createHTTPServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(/bo_jwt=admin/.test(req.headers.cookie ?? '') ? { user: 'ops@scout', role: 'admin' } : {})); });
  await new Promise((r) => bo.listen(0, '127.0.0.1', r));
  const child = spawn(process.execPath, ['server/server.mjs'], { cwd: new URL('..', import.meta.url), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), BIND_HOST: '127.0.0.1', BO_AUTH_URL: `http://127.0.0.1:${bo.address().port}`, BO_DESIGN_URL: `http://127.0.0.1:${bo.address().port}`, TABLE_DB: path.join(dir, 'test.db'),
      API_TOKEN: 'test-only-token', GAME_AUDIT_TOKEN: 'audit-test-token', DEALER_LLM_PROVIDER: 'gemini', RUNPOD_API_KEY: 'local-qa-disabled', RUNPOD_ENDPOINT_ID: 'disabled', CARTESIA_API_KEY: 'disabled', GEMINI_API_KEY: 'disabled', SESSION_URL: '', RORLIG: '0' } });
  try {
    let ready = false; for (let i = 0; i < 100 && !ready; i++) { try { ready = (await fetch(base + '/api/health')).ok; } catch {} if (!ready) await new Promise((r) => setTimeout(r, 100)); }
    assert.ok(ready, 'the game server answers');
    // a guest: the cookie the first answer sets
    const first = await fetch(base + '/api/roulette/round?table=demo'); assert.equal(first.status, 200);
    const guest = (first.headers.get('set-cookie') ?? '').split(';')[0];
    const post = (route, body, cookie = guest) => fetch(base + '/api/' + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, cookie }, body: JSON.stringify(body) });
    assert.equal((await post('roulette/bets', { table: 'demo', insatser: [{ id: 'red', amount: 10 }, { id: 'black', amount: 10 }] })).status, 200);
    // the operator switches the table off through the BO route
    const off = await post('operator/games', { game: 'roulette', scope: 'demo', on: false, reason: 'test' }, 'bo_jwt=admin');
    assert.equal(off.status, 200, await off.clone().text());
    const unknown = await post('operator/games', { game: 'roulette', scope: 'astrid', on: false }, 'bo_jwt=admin');
    assert.equal(unknown.status, 400); assert.match((await unknown.json()).error, /Unknown roulette table: astrid/);
    assert.equal((await post('roulette/bets', { table: 'demo', insatser: [{ id: 'red', amount: 10 }] })).status, 200, 'partial take-back');
    const raise = await post('roulette/bets', { table: 'demo', insatser: [{ id: 'red', amount: 20 }] });
    assert.equal(raise.status, 409); assert.equal((await raise.json()).error, MESSAGES.game('roulette'));
    const refill = await post('roulette/refill', { table: 'demo' });
    assert.equal(refill.status, 409); assert.equal((await refill.json()).error, MESSAGES.game('roulette'));
    const st = await (await fetch(base + '/api/operator/state', { headers: { cookie: 'bo_jwt=admin' } })).json();
    assert.ok(st.tables.roulette.includes('demo'), 'the BO state lists the known roulette tables');
  } finally { child.kill(); bo.close(); rmSync(dir, { recursive: true, force: true }); }
});
