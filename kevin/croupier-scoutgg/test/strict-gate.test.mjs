import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Kevin o1792873491724: the demo's strict gate, off unless DEMO_GATE_STRICT=1
test('the strict demo gate is only on with DEMO_GATE_STRICT=1 and answers 401 before the redirects, on the page, the room WS and the game API', () => {
  const src = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const DEMO_GATE_STRICT = process\.env\.DEMO_GATE_STRICT === "1";/);
  assert.match(src, /if\(DEMO_GATE_STRICT&&demoGate\.on&&\['table','chat'\]\.includes\(route\)\)/);
  assert.match(src, /if\(shared&&DEMO_GATE_STRICT&&demoGate\.on\)\{[^\n]*strictDenied\(res\);\}\n  if\(shared\)\{/);
  assert.match(src, /if\(file===path\.join\(PUBLIC,"index\.html"\)&&DEMO_GATE_STRICT&&demoGate\.on\)\{[^\n]*strictDenied\(res\);\}[^\n]*\n  if\(file===path\.join\(PUBLIC,"index\.html"\)\)\{/);
  assert.match(src, /if\(!\(DEMO_GATE_STRICT&&demoGate\.on\)\)return join\(\);/);
});

// solvifyab 24 Oct: the GPU workers' callbacks and the status the pod scripts read are never behind the demo gate
test('the strict gate leaves /lipsync-rorlig, /lipsync-worker and /api/lipsync-status open', () => {
  const src = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  const up = src.slice(src.indexOf('http.on("upgrade"'), src.indexOf('room.on("connection"'));
  const worker = up.indexOf('url.pathname === "/lipsync-worker"'), rorlig = up.indexOf('url.pathname === "/lipsync-rorlig"'), gate = up.indexOf('DEMO_GATE_STRICT');
  assert.ok(worker > 0 && rorlig > 0 && gate > rorlig && gate > worker, 'both worker routes are answered before the gated room branch');
  assert.ok(!/\['table','chat'\]\.includes\(route\)[^\n]*lipsync-status/.test(src) && !/lipsync-status[^\n]*DEMO_GATE_STRICT/.test(src), 'lipsync-status is not a gated route');
  assert.match(src, /if\(DEMO_GATE_STRICT&&demoGate\.on&&\['table','chat'\]\.includes\(route\)\)/);
});

// solvifyab 18 Nov: with the strict gate the roulette's JSON API follows its page (401 without the signed-in session),
// except /api/roulette/lip/status, as the blackjack's /api/lipsync-status (the pod scripts read it)
test('the strict gate answers 401 on the roulette API without a session, and lets a signed-in session through', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { createRouletteRoutes } = await import('../server/roulette-routes.mjs');
  const { createRouletteRounds } = await import('../server/roulette-rounds.mjs');
  const dir = mkdtempSync(path.join(tmpdir(), 'strict-roulette-'));
  const rounds = createRouletteRounds();
  const json = (res, status, obj) => { res.status = status; res.body = obj; };
  const make = (strict, signedIn) => createRouletteRoutes({ publicDir: new URL('../public', import.meta.url).pathname, tablesFile: path.join(dir, 't.json'),
    json, body: async () => ({ table: '', insatser: [] }), bo: { user: async () => (signedIn ? { user: 'kevin' } : null) },
    gate: { on: true, passwordPage: '/pw' }, strict, denied: (res) => { res.status = 401; }, rounds, guest: () => 'a'.repeat(64) });
  const call = async (routes, method, route) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, getHeader() {}, writeHead(s) { this.status = s; }, end() {} };
    const handled = await routes.api({ method, url: `/api/${route}?table=`, headers: { host: 'x' } }, res, route);
    return { handled, status: res.status };
  };
  try {
    const locked = make(true, false);
    for (const [method, route] of [['GET', 'roulette/round'], ['POST', 'roulette/bets'], ['POST', 'roulette/refill'], ['POST', 'roulette/chat'],
      ['POST', 'roulette/chat/forget'], ['POST', 'roulette/lip/warm'], ['GET', 'roulette/lip/rapporter'], ['GET', 'studio/roulette-table']])
      assert.deepEqual(await call(locked, method, route), { handled: true, status: 401 }, `${method} ${route} without a session`);
    assert.notEqual((await call(locked, 'GET', 'roulette/lip/status')).status, 401, 'lip/status stays open');
    assert.equal((await call(make(true, true), 'GET', 'roulette/round')).status, 200, 'a signed-in session plays');
    assert.equal((await call(make(false, false), 'GET', 'roulette/round')).status, 200, 'without DEMO_GATE_STRICT nothing changes');
    assert.equal(await routes_false(make(true, false)), false, 'a non-roulette route is not answered here');
  } finally { rounds.close(); rmSync(dir, { recursive: true, force: true }); }
  async function routes_false(routes) { return routes.api({ method: 'GET', url: '/api/table', headers: {} }, {}, 'table'); }
});
