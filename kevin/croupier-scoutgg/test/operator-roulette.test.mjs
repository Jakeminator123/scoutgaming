// Operator controls with codex3's server-side roulette (o1794936117430 + o1794935250962): the real controls as the gate.
// Roulette switched off (one table or everywhere) and a blocked player stop new bets and refills; accepted bets settle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRouletteRounds, playerKey } from '../server/roulette-rounds.mjs';
import { createOperatorControls, MESSAGES } from '../server/operator-controls.mjs';
import { WHEEL } from '../public/roulette/js/regler.mjs';

const T0 = 1_800_000_000_000;
const opt = { kast: 1, balance: 2500, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };
const ADMIN = { user: 'ops@scout', role: 'admin' };
const drawing = (number) => (a, b) => (b === 37 ? WHEEL.indexOf(number) : a);
function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'op-roulette-')), file = path.join(dir, 'demo.sqlite'), c = { t: T0, now: () => c.t };
  const controls = createOperatorControls(file, { now: c.now, games: ['blackjack', 'roulette'] });
  const r = createRouletteRounds({ db: file, now: c.now, rnd: drawing(3), gate: ({ room, player }) => controls.check({ game: 'roulette', room, player })?.message ?? null });
  return { c, controls, r, close() { r.close(); rmSync(dir, { recursive: true, force: true }); } };
}
test('roulette switched off for one table: accepted bets settle at the close, new bets and refills are refused, other tables play', () => {
  const t = setup();
  try {
    t.r.satsa('demo', 'ann', { insatser: [{ id: 'straight-3', amount: 10 }] }, opt);
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: false, reason: 'maintenance' }, ADMIN);
    assert.equal(t.r.lage('demo', 'ann', opt).stopp, MESSAGES.game('roulette'));
    assert.throws(() => t.r.satsa('demo', 'bo', { insatser: [{ id: 'red', amount: 5 }] }, opt), { message: MESSAGES.game('roulette') });
    assert.throws(() => t.r.satsa('demo', 'ann', { insatser: [{ id: 'straight-3', amount: 20 }] }, opt), { message: MESSAGES.game('roulette') });
    assert.equal(t.r.satsa('other', 'bo', { insatser: [{ id: 'red', amount: 5 }] }, opt).antal, 1, 'another table is not touched');
    t.c.t = t.r.lage('demo', null, opt).rundor.at(-1).stangerAt;
    assert.equal(t.r.lage('demo', 'ann', opt).saldo, 2500 - 10 + 360, 'the accepted bet settled and paid');
    t.controls.setGame({ game: 'roulette', scope: 'demo', on: true }, ADMIN);
    assert.equal(t.r.lage('demo', 'ann', opt).stopp, null);
  } finally { t.close(); }
});
test('a blocked player cannot bet or refill at any roulette table; lifting restores play; roulette off everywhere stops all tables', () => {
  const t = setup();
  try {
    t.controls.blockPlayer({ player: playerKey('ann'), reason: 'operator decision' }, ADMIN);
    assert.throws(() => t.r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt), { message: MESSAGES.player });
    assert.throws(() => t.r.satsa('other', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt), { message: MESSAGES.player });
    assert.equal(t.r.satsa('demo', 'bo', { insatser: [{ id: 'red', amount: 5 }] }, opt).antal, 1, 'other players play on');
    t.controls.liftPlayer({ player: playerKey('ann') }, ADMIN);
    assert.equal(t.r.satsa('demo', 'ann', { insatser: [{ id: 'red', amount: 5 }] }, opt).antal, 1);
    t.controls.setGame({ game: 'roulette', on: false }, ADMIN);
    for (const room of ['demo', 'other', 'any-table']) assert.throws(() => t.r.satsa(room, 'bo', { insatser: [{ id: 'black', amount: 5 }] }, opt), { message: MESSAGES.game('roulette') });
  } finally { t.close(); }
});
