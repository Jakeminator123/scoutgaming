// Restart and recovery (eCOGRA, roulette): resolve, never void. A round that closed while the server was down is drawn
// and settled once at start (and on every tick), also when nobody opens that table again; it is in the audit as
// roulette.round.recovered; the guest who bet in it gets a receipt (lage().avbruten) for 15 minutes; a failure of the round
// store answers 503 with omstart, never a bare 500.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteRounds, playerKey, RECEIPT_MS } from '../server/roulette-rounds.mjs';
import { createRouletteRoutes } from '../server/roulette-routes.mjs';
import { WHEEL } from '../public/roulette/js/regler.mjs';

const T0 = 1_800_000_000_000;
const opt = { kast: 1, balance: 2500, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };
const ANN = 'a'.repeat(64), BO = 'b'.repeat(64);
const klocka = (t = T0) => { const c = { t, now: () => c.t }; return c; };
const tempDb = () => { const dir = mkdtempSync(path.join(tmpdir(), 'roulette-rec-')); return { file: path.join(dir, 'demo.sqlite'), done: () => rmSync(dir, { recursive: true, force: true }) }; };
const drawing = (number) => (a, b) => (b === 37 ? WHEEL.indexOf(number) : a);
const balanceOf = (db, player, room = 'demo') => db.prepare('SELECT balance_cents FROM roulette_wallets WHERE room=? AND player=?').get(room, playerKey(player))?.balance_cents;
const events = (db, roundId, type) => db.prepare('SELECT payload FROM audit_events WHERE round_id=? AND type=?').all(roundId, type).map((e) => JSON.parse(e.payload));

test('G1: a round that closed while the server was down is settled at start, before anybody opens the table', () => {
  const db = tempDb(), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, db: db.file });
    r.satsa('demo', ANN, { namn: 'Ann', insatser: [{ id: 'black', amount: 40 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    r.close();                                                        // the server stops before the close
    c.t = u.stangerAt + 5 * 60000;                                    // and comes back five minutes later
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(2) });   // nobody polls: the start alone settles it
    const row = r.db.prepare('SELECT result, drawn_at FROM roulette_rounds WHERE round_id=?').get(u.id);
    assert.equal(row.result, 2); assert.equal(row.drawn_at, c.t);
    assert.equal(balanceOf(r.db, ANN), (2500 - 40 + 80) * 100, 'black 2 pays 1:1');
    assert.equal(events(r.db, u.id, 'wallet.settlement').length, 1);
    const [rec] = events(r.db, u.id, 'roulette.round.recovered');
    assert.deepEqual({ ...rec, nr: undefined }, { nr: undefined, closedAt: u.stangerAt, drawnAt: c.t, lateMs: 5 * 60000, players: 1 });
    assert.equal(r._rooms.size, 0, 'recovery opens no round and caches no room');
    // the table opened later: its next round opens from then, the recovered one is the previous round with its number
    c.t += 60000;
    const s = r.lage('demo', ANN, opt);
    assert.equal(s.rundor.at(-1).oppnarAt, c.t); assert.equal(s.rundor[0].mal, 2);
    r.close();
    // a second start draws nothing again
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(0) });
    assert.equal(r.recover(), 0);
    assert.equal(r.db.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, 2);
    r.close();
  } finally { db.done(); }
});

test('G1: the tick settles a closed round of a table that is not cached (the server came back before the close)', () => {
  const db = tempDb(), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, db: db.file });
    r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 10 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    r.close();
    c.t = u.stangerAt - 3000;                                         // back before the close: nothing to recover yet
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(1) });
    assert.equal(r.db.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, null);
    c.t = u.stangerAt + 1000; r.tick();                               // nobody at the table: the tick alone settles it
    assert.equal(r.db.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, 1);
    assert.equal(balanceOf(r.db, ANN), (2500 - 10 + 20) * 100);
    assert.equal(events(r.db, u.id, 'roulette.round.recovered').length, 0, 'drawn within 2 s of the close: not a recovery');
    r.tick(); assert.equal(events(r.db, u.id, 'wallet.settlement').length, 1, 'once');
    r.close();
  } finally { db.done(); }
});

test('G2: the guest who bet in a recovered round gets its receipt for 15 minutes; nobody else, and never an on-time round', () => {
  const db = tempDb(), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, db: db.file });
    r.satsa('demo', ANN, { namn: 'Ann', insatser: [{ id: 'black', amount: 10 }, { id: 'odd', amount: 5 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    assert.equal(r.lage('demo', ANN, opt).avbruten, null, 'an open round has no receipt');
    r.close();
    c.t = u.stangerAt + 90_000;
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(28) });   // 28: black and even
    const drawnAt = c.t;
    c.t += 4000;
    const s = r.lage('demo', ANN, opt);
    assert.deepEqual(s.avbruten, { id: u.id, nr: u.nr, resultat: 28, insats: 15, utbetalt: 20, netto: 5,
      insatser: [{ id: 'black', amount: 10 }, { id: 'odd', amount: 5 }], stangdeAt: u.stangerAt, avgjordAt: drawnAt });
    assert.equal(s.saldo, 2500 - 15 + 20, 'the balance in the same answer already has the payout');
    assert.equal(r.lage('demo', BO, opt).avbruten, null, 'a guest who did not bet in it');
    assert.equal(r.lage('demo', null, opt).avbruten, undefined, 'no guest, no wallet fields');
    c.t = drawnAt + RECEIPT_MS + 1;
    assert.equal(r.lage('demo', ANN, opt).avbruten, null, 'after 15 minutes');
    // a later round with bets, settled on time: no receipt (they have seen the table since)
    c.t = drawnAt + 1000;
    r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 5 }] }, opt);
    assert.equal(r.lage('demo', ANN, opt).avbruten, null);
    const next = r.lage('demo', ANN, opt).rundor.at(-1);
    c.t = next.stangerAt; r.tick();
    assert.equal(r.lage('demo', ANN, opt).avbruten, null, 'an on-time round never has a receipt');
    r.close();
  } finally { db.done(); }
});

test('G2: reading the receipt writes nothing (a poll never writes)', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  try {
    r.lage('demo', ANN, opt);
    const count = () => ['roulette_wallets', 'roulette_tx', 'audit_events'].map((t) => r.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n);
    const before = count();
    for (let i = 0; i < 3; i++) r.lage('demo', ANN, opt);
    assert.deepEqual(count(), before);
  } finally { r.close(); }
});

test('G4: a failure of the round store answers 503 with omstart; the player\'s own errors keep 400/409', async () => {
  const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const dir = mkdtempSync(path.join(tmpdir(), 'roulette-rec-routes-'));
  const sqlite = () => Object.assign(Error('database is locked'), { code: 'ERR_SQLITE_ERROR' });
  let fail = sqlite;
  const rounds = { lage: () => { throw fail(); }, satsa: () => { throw fail(); }, fyll: () => { throw fail(); }, tick() {}, close() {} };
  const r = createRouletteRoutes({ publicDir: PUBLIC, tablesFile: path.join(dir, 't.json'), rounds, guest: () => 'gast',
    sendFile: () => {}, json: (res, code, o) => { res.status = code; res.body = o; }, body: async (req) => req.body, bo: { user: async () => null } });
  const call = async (method, route, body) => { const res = {}; await r.api({ method, url: `/api/${route}?table=demo`, headers: {}, body }, res, route); return res; };
  try {
    for (const [m, route, body] of [['GET', 'roulette/round'], ['POST', 'roulette/bets', { table: 'demo', insatser: [] }], ['POST', 'roulette/refill', { table: 'demo' }]]) {
      const res = await call(m, route, body);
      assert.equal(res.status, 503, route); assert.equal(res.body.omstart, true); assert.match(res.body.error, /restarting.*bets are safe/);
    }
    fail = () => Error('Round already drawn');
    assert.equal((await call('POST', 'roulette/bets', { table: 'demo', insatser: [] })).status, 503);
    fail = () => Object.assign(Error('Betting is closed'), { stangd: true });
    const closed = await call('POST', 'roulette/bets', { table: 'demo', insatser: [] });
    assert.equal(closed.status, 409); assert.equal(closed.body.omstart, undefined);
    // SV2-904 (Ian): any other error of the round poll is a 500, never the restart text with its "bets are safe"
    fail = () => new TypeError("Cannot read properties of undefined (reading 'stangerAt')");
    const other = await call('GET', 'roulette/round');
    assert.equal(other.status, 500); assert.equal(other.body.omstart, undefined); assert.doesNotMatch(other.body.error, /bets are safe/);
    fail = () => Error('Invalid bet');
    assert.equal((await call('POST', 'roulette/bets', { table: 'demo', insatser: [] })).status, 400);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('SV2-904: one room that fails in the tick neither stops the other rooms nor the recovery of uncached tables', () => {
  const c = klocka(), gate = ({ room }) => { if (room === 'bad' && c.broken) throw Error('gate store unavailable'); return null; };
  const r = createRouletteRounds({ now: c.now, gate });
  try {
    r.lage('bad', null, opt);                                         // cached first: the tick meets it first
    r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 10 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    c.broken = true; c.t = u.stangerAt + 500;
    const errors = []; const orig = console.error; console.error = (...a) => errors.push(a.join(' '));
    try { r.tick(); } finally { console.error = orig; }
    assert.notEqual(r.db.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, null, 'the good table settled');
    assert.ok(errors.some((e) => /"event":"tick.failed","table":"bad","reason":"gate store unavailable"/.test(e)), 'the failing room is logged');
  } finally { r.close(); }
});

test('SV2-904: the receipt reads the guest\'s bets once', () => {
  const real = new DatabaseSync(':memory:'), db = Object.create(real);
  let reads = 0;
  db.exec = (sql) => real.exec(sql);
  db.prepare = (sql) => {
    const st = real.prepare(sql);
    if (!/^SELECT bet_id, amount_cents FROM roulette_bets WHERE round_id=\? AND player=\?/.test(sql)) return st;
    const w = Object.create(st); w.all = (...a) => { reads++; return st.all(...a); }; return w;
  };
  Object.defineProperty(db, 'isTransaction', { get: () => real.isTransaction });
  const c = klocka();
  let r = createRouletteRounds({ now: c.now, db });
  r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 10 }] }, opt);
  const u = r.lage('demo', ANN, opt).rundor.at(-1);
  r.close();
  c.t = u.stangerAt + 60_000;
  r = createRouletteRounds({ now: c.now, db, rnd: drawing(1) });      // recovery draws it: a receipt is due
  reads = 0;
  const s = r.lage('demo', ANN, opt);
  assert.equal(s.avbruten.insats, 10); assert.equal(s.avbruten.utbetalt, 20);
  assert.equal(reads, 1, 'one read of the bets per receipt');
  r.close(); real.close();
});

test('!61 + recovery: a COMMIT that fails while recover() settles leaves no cache; the next tick settles exactly once', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'roulette-rec-commit-')), file = path.join(dir, 'demo.sqlite'), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, db: file });
    r.satsa('demo', ANN, { insatser: [{ id: 'black', amount: 40 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    r.close();
    c.t = u.stangerAt + 60_000;                                       // the server comes back a minute after the close
    const real = new DatabaseSync(file), db = Object.create(real);
    let failCommits = 1;
    // only the COMMIT of the settlement fails (the one whose transaction has drawn this round), not another start-up
    // transaction (the legacy migration of !51 commits too)
    const drawnHere = () => real.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id)?.result != null;
    db.exec = (sql) => { if (failCommits > 0 && /^\s*COMMIT/i.test(sql) && drawnHere()) { failCommits--; throw Object.assign(Error('disk I/O error'), { code: 'ERR_SQLITE_ERROR' }); } return real.exec(sql); };
    db.prepare = (sql) => real.prepare(sql);
    Object.defineProperty(db, 'isTransaction', { get: () => real.isTransaction });
    const logged = []; const orig = console.error; console.error = (...x) => logged.push(x.join(' '));
    try { r = createRouletteRounds({ now: c.now, db, rnd: drawing(2) }); } finally { console.error = orig; }   // the start's recover(): its COMMIT fails
    assert.ok(logged.some((x) => /"event":"recover.failed","room":"demo","round":1,"reason":"disk I\/O error"/.test(x)), 'logged, the start goes on');
    const row = () => real.prepare('SELECT result, drawn_at FROM roulette_rounds WHERE round_id=?').get(u.id);
    const events = (type) => real.prepare('SELECT COUNT(*) n FROM audit_events WHERE round_id=? AND type=?').get(u.id, type).n;
    assert.equal(row().result, null, 'rolled back: not drawn'); assert.equal(events('roulette.result'), 0);
    assert.equal(r._rooms.size, 0, 'nothing cached as settled');
    assert.equal(real.isTransaction, false);
    c.t += 1000; r.tick();                                            // the next pass draws it, once
    assert.equal(row().result, 2); assert.equal(events('roulette.result'), 1); assert.equal(events('wallet.settlement'), 1);
    assert.equal(events('roulette.round.recovered'), 1, 'the recovered event committed with its result');
    r.tick(); c.t += 1000; r.tick();
    assert.equal(events('roulette.result'), 1, 'never drawn again'); assert.equal(events('wallet.settlement'), 1);
    assert.equal(real.prepare('SELECT balance_cents FROM roulette_wallets WHERE room=? AND player=?').get('demo', playerKey(ANN)).balance_cents, (2500 - 40 + 80) * 100, 'paid once');
    assert.equal(r.lage('demo', ANN, opt).avbruten.resultat, 2, 'and the guest gets its receipt');
    r.close(); real.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
