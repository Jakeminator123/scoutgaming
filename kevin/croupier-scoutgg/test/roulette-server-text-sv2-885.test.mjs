// SV2-885 part 8 (Märta 31 Dec): the roulette server's refusals carry a fixed key beside the English, as the blackjack's
// (part 7); the page looks it up in roulette/js/text.mjs (srv) and shows the English when the key is unknown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TEXTER, serverText } from '../public/roulette/js/text.mjs';
import { createRouletteRounds, playerKey } from '../server/roulette-rounds.mjs';
import { createOperatorControls, MESSAGES } from '../server/operator-controls.mjs';
import { WHEEL } from '../public/roulette/js/regler.mjs';

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const { en, sv } = TEXTER;
const calls = [...src('server/roulette-rounds.mjs').matchAll(/fel\("(\w+)", ("[^"]*"|`[^`]*`)/g)].map(([, key, msg]) => ({ key, msg }));

test('part 8: every roulette refusal has a key, and none is left without', () => {
  assert.ok(calls.length >= 14, `only ${calls.length} keyed refusals`);
  assert.ok(!/throw Error\(/.test(src('server/roulette-rounds.mjs')), 'roulette-rounds.mjs still throws a message without a key');
  const routes = src('server/roulette-routes.mjs');
  assert.match(routes, /const keyed = \(e\) => \(\{ error: e\.message, \.\.\.\(e\.key \? \{ key: e\.key \} : \{\}\)/);
  assert.equal((routes.match(/keyed\(e\)/g) ?? []).length, 2, 'the bet and the refill answers carry the key');
  assert.match(routes, /error: "Slow down a little", key: "slow_down"/);
  assert.match(src('server/server.mjs'), /gate: \(\{ room, player \}\) => operatorControls\.check\(\{ game: 'roulette', room, player \}\) \?\? null \}\)/, 'the operator reason goes to the roulette with its key');
});

for (const key of [...new Set([...calls.map((c) => c.key), 'slow_down', 'invalid_body', 'table_unreadable', 'op_player', 'op_game', 'op_all'])]) {
  test(`part 8: srv.${key} in en and sv, en is the server's text, sv is Swedish`, () => {
    assert.ok(en.srv[key], `no en text for ${key}`); assert.ok(sv.srv[key], `no sv text for ${key}`);
    assert.notEqual(sv.srv[key], en.srv[key], `${key} is the same in sv`);
    for (const { msg } of calls.filter((c) => c.key === key))
      assert.equal(en.srv[key], msg.slice(1, -1).replace(/\$\{L\.\w+\}/, '{n}'), `en ${key} differs from the server text`);
  });
}

test('part 8: the operator texts match operator-controls', () => {
  const fill = (s, v) => s.replace(/\{(\w+)\}/g, (a, n) => v[n] ?? a);
  assert.equal(en.srv.op_player, MESSAGES.player); assert.equal(en.srv.op_all, MESSAGES.all);
  assert.equal(fill(en.srv.op_game, { game: 'Roulette' }), MESSAGES.game('roulette'));
});

test('part 8: serverText uses the key in sv, falls back to the English', () => {
  assert.equal(serverText({ key: 'max_per_bet', values: { n: 2000 }, error: 'Max 2000 per bet' }, 'sv'), 'Högst 2000 per insats');
  assert.equal(serverText({ key: 'betting_closed', error: 'Betting is closed' }, 'en'), 'Betting is closed');
  assert.equal(serverText({ key: 'no_such', error: 'New text' }, 'sv'), 'New text');
  assert.equal(serverText({ error: 'Old server' }, 'sv'), 'Old server');
});

test('part 8: the page shows refusals, top-ups and the operator stop through serverText', () => {
  const b = src('public/roulette/js/bordet.mjs');
  assert.match(b, /import \{ serverText \} from "\.\/text\.mjs";/);
  assert.match(b, /j\?\.key === "betting_closed" \|\| STANGD\.test/, 'a closed bet is told by its key');
  assert.match(b, /serverText\(j, LANG\) : `HTTP/); assert.match(b, /serverText\(j, LANG\) : `refill/);
  assert.match(b, /serverText\(\{ key: s\.stoppKey, values: s\.stoppValues, error: s\.stopp \}, LANG\)/);
});

const T0 = 1_800_000_000_000, opt = { kast: 1, balance: 2500, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } }, ADMIN = { user: 'ops@scout', role: 'admin' };
function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'p8-roulette-')), file = path.join(dir, 'demo.sqlite'), c = { t: T0, now: () => c.t };
  const controls = createOperatorControls(file, { now: c.now, games: ['blackjack', 'roulette'] });
  // as server.mjs: the whole operator answer {key, values, message}
  const r = createRouletteRounds({ db: file, now: c.now, rnd: (a, b) => (b === 37 ? WHEEL.indexOf(3) : a), gate: ({ room, player }) => controls.check({ game: 'roulette', room, player }) ?? null });
  return { c, controls, r, close() { r.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const refused = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('not refused'); };

test('part 8: real refusals from the roulette carry their key and values; the operator text stays where it was', () => {
  const t = setup();
  try {
    let e = refused(() => t.r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 2500 }] }, opt));
    assert.equal(e.key, 'max_per_bet'); assert.deepEqual(e.values, { n: 2000 });
    e = refused(() => t.r.satsa('demo', 'ann', { insatser: [{ id: 'nope', amount: 5 }] }, opt)); assert.equal(e.key, 'invalid_bet');
    e = refused(() => t.r.fyll('demo', 'ann', opt)); assert.equal(e.key, 'refill_not_empty');
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: false, reason: 'p8' }, ADMIN);
    e = refused(() => t.r.satsa('demo', 'bo', { insatser: [{ id: 'red', amount: 5 }] }, opt));
    assert.equal(e.key, 'op_game'); assert.deepEqual(e.values, { game: 'Roulette' }); assert.equal(e.message, MESSAGES.game('roulette')); assert.equal(e.stangd, true);
    const l = t.r.lage('demo', 'ann', opt);
    assert.equal(l.stopp, MESSAGES.game('roulette'), 'the state keeps the English text'); assert.equal(l.stoppKey, 'op_game'); assert.deepEqual(l.stoppValues, { game: 'Roulette' });
    assert.equal(serverText({ key: l.stoppKey, values: l.stoppValues, error: l.stopp }, 'sv'), 'Roulette är stängt av operatören. Rundor som redan pågår spelas klart.');
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: true }, ADMIN);
    t.controls.blockPlayer({ player: playerKey('ann'), reason: 'p8' }, ADMIN);
    e = refused(() => t.r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt)); assert.equal(e.key, 'op_player');
  } finally { t.close(); }
});
