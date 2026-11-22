// Server-side roulette (Kevin o1794935250962): the balance, the bets, the rounds, the draw and the settlement live in
// SQLite, never in the page and never only in memory; a restart picks up where the database is; the audit chain holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRouletteRounds, playerKey } from '../server/roulette-rounds.mjs';
import { BETS, BET_BY_ID, WHEEL, retur } from '../public/roulette/js/regler.mjs';
import { digest } from '../vendor/croupier/shoe-proof.mjs';
import { createGameAudit } from '../server/game-audit.mjs';

const T0 = 1_800_000_000_000;
const opt = { kast: 1, balance: 2500, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };
const ANN = 'a'.repeat(64), BO = 'b'.repeat(64);
const klocka = (t = T0) => { const c = { t, now: () => c.t }; return c; };
const tempDb = () => { const dir = mkdtempSync(path.join(tmpdir(), 'roulette-')); return { file: path.join(dir, 'demo.sqlite'), done: () => rmSync(dir, { recursive: true, force: true }) }; };
// rnd that draws `number` for the wheel and the lowest value otherwise (seed, throw clip)
const drawing = (number) => (a, b) => (b === 37 ? WHEEL.indexOf(number) : a);
const balanceOf = (db, player, room = 'demo') => db.prepare('SELECT balance_cents FROM roulette_wallets WHERE room=? AND player=?').get(room, playerKey(player))?.balance_cents;

test('a bet takes the stake from the server balance; a new list gives the old one back; never below zero', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  try {
    assert.equal(r.lage('demo', ANN, opt).saldo, 2500);
    assert.equal(r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 100 }] }, opt).saldo, 2400);
    assert.equal(r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 30 }, { id: 'straight-7', amount: 20 }] }, opt).saldo, 2450);
    assert.equal(r.satsa('demo', ANN, { insatser: [] }, opt).saldo, 2500);
    // the whole balance may be staked, not a cent more (maxPerBet 2000 per position, so two positions)
    assert.equal(r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 2000 }, { id: 'black', amount: 500 }] }, opt).saldo, 0);
    assert.throws(() => r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 2000 }, { id: 'black', amount: 500.01 }] }, opt), /Not enough balance/);
    assert.equal(r.lage('demo', ANN, opt).saldo, 0, 'a refused list leaves the balance and the bets as they were');
    assert.deepEqual(r.lage('demo', ANN, opt).rundor.at(-1).mina, [{ id: 'red', amount: 2000 }, { id: 'black', amount: 500 }]);
    // the limits still apply (roulette-rounds.test.mjs)
    assert.throws(() => r.satsa('demo', BO, { insatser: [{ id: 'red', amount: 2001 }] }, opt), /per bet/);
  } finally { r.close(); }
});

test('bets after the close are refused and the balance is untouched', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  try {
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    c.t = u.stangerAt + 300;
    assert.throws(() => r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 5 }], stanger: u.stangerAt }, opt), (e) => e.stangd === true);
    assert.equal(r.lage('demo', ANN, opt).saldo, 2500);
    // and the database itself refuses a bet on a drawn round
    assert.throws(() => r.db.prepare('INSERT INTO roulette_bets VALUES (?,?,?,?,?)').run(u.id, playerKey(ANN), 'red', 500, c.t), /Betting is closed/);
  } finally { r.close(); }
});

test('every one of the 157 bet types settles as 36/n - 1 and credits the wallet exactly as retur()', () => {
  for (const n of [0, 1, 17, 36]) {
    const c = klocka(), r = createRouletteRounds({ now: c.now, rnd: drawing(n) });
    try {
      // one unit on every bet type, split over two players so each stays inside the table's max total
      const half = Math.ceil(BETS.length / 2), a = BETS.slice(0, half), b = BETS.slice(half);
      r.satsa('demo', ANN, { insatser: a.map((x) => ({ id: x.id, amount: 1 })) }, opt);
      r.satsa('demo', BO, { insatser: b.map((x) => ({ id: x.id, amount: 1 })) }, opt);
      const u = r.lage('demo', null, opt).rundor.at(-1);
      c.t = u.stangerAt;
      const s = r.lage('demo', ANN, opt), done = s.rundor.find((x) => x.nr === u.nr);
      assert.equal(done.mal, n);
      const want = (list) => list.reduce((acc, x) => acc + retur(x.id, 1, n), 0);
      assert.equal(s.saldo, 2500 - a.length + want(a));
      assert.equal(r.lage('demo', BO, opt).saldo, 2500 - b.length + want(b));
      for (const x of BETS) assert.equal(BET_BY_ID[x.id].payout, 36 / x.numbers.length - 1);
    } finally { r.close(); }
  }
});

test('the result and the settlement are stored and in the audit before any response shows the number', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now, rnd: drawing(23) });
  try {
    r.satsa('demo', ANN, { namn: 'Ann', insatser: [{ id: 'straight-23', amount: 10 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    c.t = u.stangerAt - 1;
    assert.equal(r.lage('demo', ANN, opt).rundor.at(-1).mal, null, 'never shown before the close');
    assert.equal(r.db.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, null, 'never drawn before the close');
    c.t = u.stangerAt;
    const shown = r.lage('demo', ANN, opt).rundor.find((x) => x.nr === u.nr);
    assert.equal(shown.mal, 23);
    const row = r.db.prepare('SELECT * FROM roulette_rounds WHERE round_id=?').get(u.id);
    assert.equal(row.result, 23); assert.ok(row.drawn_at <= c.t && row.settled_at <= c.t);
    const types = r.db.prepare('SELECT type FROM audit_events WHERE round_id=? ORDER BY seq').all(u.id).map((e) => e.type);
    assert.deepEqual(types, ['roulette.round.opened', 'roulette.bets', 'roulette.result', 'wallet.settlement']);
    const settlement = JSON.parse(r.db.prepare("SELECT payload FROM audit_events WHERE round_id=? AND type='wallet.settlement'").get(u.id).payload);
    assert.deepEqual({ stake: settlement.stake, returned: settlement.returned, balance: settlement.balance }, { stake: 10, returned: 360, balance: 2850 });
    assert.deepEqual(shown.vinnare, [{ namn: 'Ann', belopp: 360, netto: 350 }]);
  } finally { r.close(); }
});

test('a restart before the close keeps the bets and the balance; the round goes on', () => {
  const db = tempDb(), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, db: db.file });
    r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 50 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    r.close();
    c.t += 3000;
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(1) });
    const s = r.lage('demo', ANN, opt), same = s.rundor.at(-1);
    assert.equal(same.id, u.id); assert.equal(same.stangerAt, u.stangerAt);
    assert.deepEqual(same.mina, [{ id: 'red', amount: 50 }]); assert.equal(s.saldo, 2450);
    c.t = u.stangerAt;
    assert.equal(r.lage('demo', ANN, opt).saldo, 2550, 'red 1 pays 1:1');
    r.close();
  } finally { db.done(); }
});

test('a restart after the close settles the round once, with the bets accepted before it', () => {
  const db = tempDb(), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, db: db.file });
    r.satsa('demo', ANN, { insatser: [{ id: 'black', amount: 40 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    r.close();                                                       // the server stops before the close
    c.t = u.stangerAt + 60000;                                       // and comes back a minute later
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(2) });
    const s = r.lage('demo', ANN, opt);
    assert.equal(s.saldo, 2500 - 40 + 80, 'black 2 pays 1:1, settled at boot');
    assert.equal(r.db.prepare('SELECT COUNT(*) n FROM audit_events WHERE round_id=? AND type=?').get(u.id, 'wallet.settlement').n, 1);
    assert.equal(s.rundor.at(-1).oppnarAt, c.t, 'the next round opens from the restart, no rounds are invented');
    r.close();
    // a second restart never draws it again
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(0) });
    assert.equal(r.lage('demo', ANN, opt).saldo, 2540);
    assert.equal(r.db.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, 2);
    assert.throws(() => r.db.prepare('UPDATE roulette_rounds SET result=0 WHERE round_id=?').run(u.id), /immutable/);
    r.close();
  } finally { db.done(); }
});

test('a crash inside the settlement leaves no half-settled round; the next start settles it once', () => {
  const db = tempDb(), c = klocka();
  try {
    let r = createRouletteRounds({ now: c.now, db: db.file });
    r.satsa('demo', ANN, { insatser: [{ id: 'straight-5', amount: 10 }] }, opt);
    const u = r.lage('demo', ANN, opt).rundor.at(-1);
    r.close();
    // an audit that fails on the settlement event: the whole close must roll back
    const real = new DatabaseSync(db.file);
    let fail = true;
    const audit = createGameAudit(real, c.now), crashing = { ...audit, event: (...a) => { if (fail && a[2] === 'wallet.settlement') throw Error('power cut'); return audit.event(...a); } };
    c.t = u.stangerAt;
    r = createRouletteRounds({ now: c.now, db: real, audit: crashing, rnd: drawing(5) });
    assert.throws(() => r.lage('demo', ANN, opt), /power cut/);
    assert.equal(real.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, null, 'no result without its settlement');
    assert.equal(balanceOf(real, ANN), 249000, 'no credit without its settlement (cents)');
    real.close();
    r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(5) });
    assert.equal(r.lage('demo', ANN, opt).saldo, 2490 + 360);
    assert.equal(r.db.prepare("SELECT COUNT(*) n FROM roulette_tx WHERE round_id=? AND kind='win'").get(u.id).n, 1);
    r.close();
  } finally { db.done(); }
});

test('the audit chain recomputes: every settlement from the stored bets and result, every hash from its row', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  try {
    for (let i = 0; i < 30; i++) {
      r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 5 }, { id: `straight-${i % 37}`, amount: 1 }] }, opt);
      if (i % 3 === 0) r.satsa('demo', BO, { insatser: [{ id: 'dozen-2', amount: 10 }] }, opt);
      c.t = r.lage('demo', null, opt).rundor.at(-1).stangerAt; r.tick();
      c.t = r.lage('demo', null, opt).rundor.at(-1).oppnarAt;
    }
    const events = r.db.prepare('SELECT * FROM audit_events ORDER BY seq').all();
    let previous = 'genesis';
    for (const e of events) {
      assert.equal(e.previous_hash, previous);
      assert.equal(e.hash, digest({ room: e.room, roundId: e.round_id, at: e.at, parent: e.parent, type: e.type, payload: e.payload, previous }));
      previous = e.hash;
    }
    const rounds = r.db.prepare('SELECT * FROM roulette_rounds WHERE result IS NOT NULL').all();
    for (const round of rounds) for (const s of r.db.prepare("SELECT payload FROM audit_events WHERE round_id=? AND type='wallet.settlement'").all(round.round_id)) {
      const p = JSON.parse(s.payload);
      const bets = r.db.prepare('SELECT bet_id, amount_cents FROM roulette_bets WHERE round_id=? AND player=?').all(round.round_id, p.player);
      assert.equal(Math.round(p.returned * 100), bets.reduce((a, b) => a + (BET_BY_ID[b.bet_id].numbers.includes(round.result) ? b.amount_cents * (BET_BY_ID[b.bet_id].payout + 1) : 0), 0));
    }
    // every wallet is the sum of its transactions
    for (const w of r.db.prepare('SELECT * FROM roulette_wallets').all())
      assert.equal(w.balance_cents, r.db.prepare('SELECT SUM(delta_cents) s FROM roulette_tx WHERE room=? AND player=?').get(w.room, w.player).s);
    assert.throws(() => r.db.prepare('UPDATE roulette_tx SET delta_cents=0').run(), /append-only/);
    assert.throws(() => r.db.prepare('DELETE FROM audit_events').run(), /append-only/);
  } finally { r.close(); }
});

test('refill: only on an empty balance with nothing staked; the demo break blocks bets and refills', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now, rnd: drawing(0) });
  try {
    assert.throws(() => r.fyll('demo', ANN, opt), /empty balance/);
    r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 2000 }, { id: 'black', amount: 500 }] }, opt);
    assert.throws(() => r.fyll('demo', ANN, opt), /bets back/);
    c.t = r.lage('demo', null, opt).rundor.at(-1).stangerAt;            // zero: both lose
    assert.equal(r.lage('demo', ANN, opt).saldo, 0);
    assert.equal(r.fyll('demo', ANN, opt).saldo, 2500);
    // the blackjack's 24-hour break (demo_breaks, the same guest token) also holds at the roulette
    r.db.exec('CREATE TABLE IF NOT EXISTS demo_breaks (token TEXT PRIMARY KEY, until_ms INTEGER NOT NULL)');
    r.db.prepare('INSERT INTO demo_breaks VALUES (?,?)').run(playerKey(ANN), c.t + 86400000);
    assert.equal(r.lage('demo', ANN, opt).paus, true);
    assert.throws(() => r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 5 }] }, opt), /demo break/);
    assert.equal(r.satsa('demo', ANN, { insatser: [] }, opt).antal, 0, 'taking bets back is allowed');
  } finally { r.close(); }
});

test('the tick settles a closed round when nobody polls', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now, rnd: drawing(14) });
  try {
    r.satsa('demo', ANN, { insatser: [{ id: 'straight-14', amount: 1 }] }, opt);
    const u = r.lage('demo', null, opt).rundor.at(-1);
    c.t = u.stangerAt; r.tick();
    assert.equal(r.db.prepare('SELECT result FROM roulette_rounds WHERE round_id=?').get(u.id).result, 14);
    assert.equal(balanceOf(r.db, ANN), (2500 - 1 + 36) * 100);
  } finally { r.close(); }
});

test('the page draws nothing: off localhost there is no solo play, and its balance comes from the server', () => {
  const spel = readFileSync(new URL('../public/roulette/js/spel.mjs', import.meta.url), 'utf8');
  assert.match(spel, /const SOLO = INSPELNING \|\| \(LOKAL_DATOR && \(Q\.has\("solo"\) \|\| Q\.has\("mal"\)\)\);/);
  assert.doesNotMatch(spel, /svarar inte, spelar ensam/, 'no fallback to a page-drawn game when the server does not answer');
  assert.match(spel, /ui\.saldoFranServer\(s\.saldo/);
  const ui = readFileSync(new URL('../public/roulette/js/ui.mjs', import.meta.url), 'utf8');
  assert.match(ui, /saldoFranServer\(saldo, mina = \[\]\)/);
});


test('the operator gate blocks new bets and refills; accepted bets stay and settle at the close', () => {
  let stopped = null;
  const c = klocka(), r = createRouletteRounds({ now: c.now, rnd: drawing(3), gate: ({ room }) => (room === stopped ? 'This game is suspended' : null) });
  try {
    r.satsa('demo', ANN, { insatser: [{ id: 'straight-3', amount: 10 }] }, opt);
    stopped = 'demo';
    assert.equal(r.lage('demo', ANN, opt).stopp, 'This game is suspended');
    assert.throws(() => r.satsa('demo', BO, { insatser: [{ id: 'red', amount: 5 }] }, opt), /suspended/);
    assert.throws(() => r.satsa('demo', ANN, { insatser: [{ id: 'straight-3', amount: 20 }] }, opt), /suspended/);
    assert.throws(() => r.fyll('demo', BO, opt), /suspended/);
    c.t = r.lage('demo', null, opt).rundor.at(-1).stangerAt;
    assert.equal(r.lage('demo', ANN, opt).saldo, 2500 - 10 + 360, 'the accepted bet settles as usual');
    assert.equal(r.satsa('demo', ANN, { insatser: [] }, opt).antal, 0, 'taking bets back is never blocked');
  } finally { r.close(); }
});

test('polling the round writes nothing: the wallet is created by the first bet or refill (root, !47)', () => {
  const c = klocka(), r = createRouletteRounds({ now: c.now });
  try {
    for (let i = 0; i < 5; i++) assert.equal(r.lage('demo', ANN, opt).saldo, 2500);
    assert.equal(r.db.prepare('SELECT COUNT(*) n FROM roulette_wallets').get().n, 0);
    assert.equal(r.db.prepare('SELECT COUNT(*) n FROM roulette_tx').get().n, 0);
    r.satsa('demo', ANN, { insatser: [{ id: 'red', amount: 5 }] }, opt);
    assert.equal(r.db.prepare('SELECT COUNT(*) n FROM roulette_wallets').get().n, 1);
    assert.equal(r.lage('demo', ANN, opt).saldo, 2495);
  } finally { r.close(); }
});


// the demo 18 Nov 21:53 UTC: a database copied from staging had the earlier roulette's roulette_rounds; the server must start
test('a database with the earlier roulette tables: the old roulette_rounds is kept as roulette_rounds_v1 and the server starts', () => {
  const db = tempDb(), c = klocka();
  try {
    const old = new DatabaseSync(db.file);
    old.exec(`CREATE TABLE roulette_rooms (id TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE roulette_players (room TEXT NOT NULL, token TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, balance REAL NOT NULL, seen REAL NOT NULL, PRIMARY KEY(room,token));
      CREATE TABLE roulette_requests (room TEXT NOT NULL, token TEXT NOT NULL, id TEXT NOT NULL, input TEXT NOT NULL, PRIMARY KEY(room,token,id));
      CREATE TABLE roulette_rounds (room TEXT NOT NULL, round_id TEXT NOT NULL, number INTEGER NOT NULL, at INTEGER NOT NULL, bets TEXT NOT NULL, PRIMARY KEY(room,round_id));
      CREATE TABLE roulette_transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, player_id TEXT NOT NULL,
        name TEXT NOT NULL, round_id TEXT, at INTEGER NOT NULL, kind TEXT NOT NULL, amount_cents INTEGER NOT NULL, before_cents INTEGER NOT NULL, after_cents INTEGER NOT NULL);
      CREATE TRIGGER roulette_transactions_no_update BEFORE UPDATE ON roulette_transactions BEGIN SELECT RAISE(ABORT,'Transactions are append-only'); END;
      INSERT INTO roulette_rounds VALUES ('demo','old-1',17,1,'[]'),('demo','old-2',3,2,'[]');`);
    old.close();
    let r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(9) });
    r.satsa('demo', ANN, { insatser: [{ id: 'straight-9', amount: 1 }] }, opt);
    c.t = r.lage('demo', null, opt).rundor.at(-1).stangerAt;
    assert.equal(r.lage('demo', ANN, opt).saldo, 2500 - 1 + 36);
    assert.deepEqual(r.db.prepare('SELECT round_id, number FROM roulette_rounds_v1 ORDER BY at').all().map((x) => ({ ...x })), [{ round_id: 'old-1', number: 17 }, { round_id: 'old-2', number: 3 }]);
    assert.equal(r.db.prepare('SELECT COUNT(*) n FROM roulette_players').get().n, 0, 'the earlier tables are left as they were');
    r.close();
    // a second start leaves everything as it is (idempotent)
    r = createRouletteRounds({ now: c.now, db: db.file });
    assert.equal(r.db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'roulette_rounds_v1%'").get().n, 1);
    assert.equal(r.lage('demo', ANN, opt).saldo, 2535);
    r.close();
  } finally { db.done(); }
});

// MR !51 review: a rename takes the table's indexes and triggers with it; one named as the new schema's would make its
// CREATE ... IF NOT EXISTS a no-op and the new roulette_rounds would go without it (DELETE FROM roulette_rounds succeeded)
test('an earlier roulette_rounds with indexes and triggers named as the new schema: the new table still gets its own', () => {
  const db = tempDb(), c = klocka();
  try {
    const old = new DatabaseSync(db.file);
    old.exec(`CREATE TABLE roulette_rounds (room TEXT NOT NULL, round_id TEXT NOT NULL, number INTEGER NOT NULL, at INTEGER NOT NULL, bets TEXT NOT NULL, PRIMARY KEY(room,round_id));
      CREATE INDEX roulette_rounds_room ON roulette_rounds(room, at DESC);
      CREATE TRIGGER "roulette_rounds_no_delete" BEFORE DELETE ON roulette_rounds BEGIN SELECT RAISE(ABORT,'old: kept'); END;
      CREATE TRIGGER roulette_result_fixed BEFORE UPDATE ON roulette_rounds BEGIN SELECT RAISE(ABORT,'old: fixed'); END;
      CREATE TRIGGER roulette_rounds_old_other BEFORE INSERT ON roulette_rounds WHEN NEW.number > 36 BEGIN SELECT RAISE(ABORT,'old: range'); END;
      INSERT INTO roulette_rounds VALUES ('demo','old-1',17,1,'[]');`);
    old.close();
    const r = createRouletteRounds({ now: c.now, db: db.file, rnd: drawing(9) });
    try {
      const objekt = Object.fromEntries(r.db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type IN ('index','trigger') AND tbl_name LIKE 'roulette_rounds%'").all().map((o) => [o.name, o.tbl_name]));
      assert.equal(objekt.roulette_rounds_room, 'roulette_rounds');
      assert.equal(objekt.roulette_rounds_no_delete, 'roulette_rounds');
      assert.equal(objekt.roulette_result_fixed, 'roulette_rounds');
      // the earlier ones are kept on the moved table under its name; a non-clashing one keeps its own name
      assert.equal(objekt.roulette_rounds_v1_roulette_rounds_room, 'roulette_rounds_v1');
      assert.equal(objekt.roulette_rounds_v1_roulette_rounds_no_delete, 'roulette_rounds_v1');
      assert.equal(objekt.roulette_rounds_v1_roulette_result_fixed, 'roulette_rounds_v1');
      assert.equal(objekt.roulette_rounds_old_other, 'roulette_rounds_v1');
      assert.throws(() => r.db.exec('DELETE FROM roulette_rounds_v1'), /old: kept/);
      // the new table's triggers are enforced: a round is never deleted, a drawn result never changes
      r.satsa('demo', ANN, { insatser: [{ id: 'straight-9', amount: 1 }] }, opt);
      c.t = r.lage('demo', null, opt).rundor.at(-1).stangerAt;
      assert.equal(r.lage('demo', ANN, opt).saldo, 2500 - 1 + 36);
      assert.throws(() => r.db.exec('DELETE FROM roulette_rounds'), /Roulette rounds are kept/);
      assert.throws(() => r.db.exec('UPDATE roulette_rounds SET result = 0 WHERE result IS NOT NULL'), /A drawn roulette result is immutable/);
      assert.ok(r.db.prepare("SELECT 1 FROM roulette_rounds WHERE result IS NOT NULL").get(), 'a drawn round exists');
    } finally { r.close(); }
  } finally { db.done(); }
});
