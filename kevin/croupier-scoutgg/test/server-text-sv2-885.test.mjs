// SV2-885 part 7 (Märta 31 Dec): every server message a blackjack player can see carries a fixed key beside the English
// (server fail(key, message, values)); the page looks the key up in texter.js (srv_<key>) and shows the English when it
// does not know the key. One check per key, and the table refusing real moves with the key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EN, SV, serverText } from '../public/texter.js';
import { createSharedTable } from '../server/shared-table.mjs';
import { createOperatorControls, MESSAGES } from '../server/operator-controls.mjs';

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const fill = (s, v = {}) => s.replace(/\{(\w+)\}/g, (a, n) => (n in v ? String(v[n]) : a));

const calls = [...src('server/shared-table.mjs').matchAll(/fail\('(\w+)',('[^']*'|`[^`]*`)/g)].map(([, key, msg]) => ({ key, msg }));

test('part 7: the server gives every refusal a key, and no player-facing throw is left without one', () => {
  assert.ok(calls.length >= 30, `only ${calls.length} keyed refusals`);
  assert.ok(!/throw new Error\(/.test(src('server/shared-table.mjs')), 'shared-table.mjs still throws a message without a key');
  assert.match(src('server/table-service.mjs'), /error\.key \? \{ key: error\.key \}/, 'the table route drops the key');
});

for (const key of [...new Set(calls.map((c) => c.key))]) {
  test(`part 7: srv_${key} exists in en and sv, en is the server's text, sv is Swedish`, () => {
    assert.ok(EN['srv_' + key], `no en text for ${key}`); assert.ok(SV['srv_' + key], `no sv text for ${key}`);
    assert.notEqual(SV['srv_' + key], EN['srv_' + key], `${key} is the same in sv`);
    for (const { msg } of calls.filter((c) => c.key === key)) {
      if (msg.startsWith("'")) assert.equal(EN['srv_' + key], msg.slice(1, -1), `en ${key} differs from the server text`);
      else assert.equal(EN['srv_' + key], msg.slice(1, -1).replace(/\$\{money\(L\.\w+\)\}/, '{amount}'), `en ${key} differs from the server template`);
    }
  });
}

test('part 7: the operator texts have keys whose en is the operator text', () => {
  assert.equal(EN.srv_op_player, MESSAGES.player); assert.equal(EN.srv_op_all, MESSAGES.all);
  assert.equal(fill(EN.srv_op_game, { game: 'Blackjack' }), MESSAGES.game('blackjack'));
  assert.equal(fill(EN.srv_op_feature, { feature: 'Perfect Pairs' }), MESSAGES.feature('perfect-pairs'));
  for (const k of ['op_player', 'op_all', 'op_game', 'op_feature', 'side_off_one', 'side_off_two', 'session_required']) assert.ok(SV['srv_' + k] && SV['srv_' + k] !== EN['srv_' + k], k);
});

test('part 7: serverText uses the key, falls back to the English for an unknown or missing key', () => {
  assert.equal(serverText({ key: 'max_bet', values: { amount: '$2,000' }, error: 'Maximum $2,000 per bet' }), 'Maximum $2,000 per bet');
  assert.equal(serverText({ key: 'no_such_key', error: 'Something new' }), 'Something new');
  assert.equal(serverText({ message: 'Old server text' }), 'Old server text');
  assert.equal(serverText(null), '');
  assert.equal(fill(SV.srv_max_bet, { amount: '$2,000' }), 'Högst $2,000 per insats');
});

test('part 7: the page shows server messages through serverText, and the join retry reads the key', () => {
  const st = src('public/shared-table.js');
  assert.match(st, /throw Object\.assign\(new Error\(serverText\(body\)/);
  assert.match(st, /serverText\(state\.featureNotice\)/); assert.match(st, /serverText\(state\.operator\)/); assert.match(st, /serverText\(state\?\.operator\)/);
  assert.match(st, /NAME_KEYS\.has\(noticeKey\)/);
});

function table() {
  const dir = mkdtempSync(join(tmpdir(), 'sv2-885-p7-')), file = join(dir, 't.sqlite'); let time = 100000;
  const manifest = JSON.parse(src('public/media/manifest.json'));
  const controls = createOperatorControls(file, { now: () => time, games: ['blackjack'] });
  const s = createSharedTable(file, { manifest, now: () => time, operator: controls.check, operatorFeature: controls.checkFeature });
  const state = (who) => s.run(who, { session: 'p7', op: 'state' });
  const send = (who, op, extra = {}) => s.run(who, { session: 'p7', op, version: state(who).version, requestId: crypto.randomUUID(), ...extra });
  const refused = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('not refused'); };
  return { s, send, state, controls, refused };
}

test('part 7: real refusals from the table carry their key and values', () => {
  const t = table(); const ADMIN = { user: 'ops@scout', role: 'admin' };
  assert.equal(t.refused(() => t.send('kevin', 'bet', { seat: 3, field: 'main', chip: 5 })).key, 'boxes_name_first');
  assert.equal(t.refused(() => t.send('kevin', 'join', { name: '!!', seats: [3] })).key, 'bad_name');
  t.send('kevin', 'join', { name: 'Kevin', seats: [3] });
  assert.equal(t.refused(() => t.send('kevin', 'fly')).key, 'unknown_command');
  assert.equal(t.refused(() => t.send('john', 'join', { name: 'kevin', seats: [4] })).key, 'name_taken');
  assert.equal(t.refused(() => t.send('kevin', 'bet', { seat: 3, field: 'main', chip: 7 })).key, 'bad_chip');
  assert.equal(t.refused(() => t.send('kevin', 'repeat')).key, 'no_repeat');
  t.controls.setGame({ game: '*', on: false, reason: 'p7' }, ADMIN);
  const off = t.refused(() => t.send('kevin', 'bet', { seat: 3, field: 'main', chip: 5 }));
  assert.equal(off.key, 'op_all'); assert.equal(off.message, MESSAGES.all);
  assert.equal(t.state('kevin').operator.key, 'op_all');
});
