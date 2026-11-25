// A failed COMMIT in the roulette's tx() (review of !55): it decremented its nesting depth twice, left it at -1, and every
// later write ran with no transaction. A 4000 bet on a 2490 balance then answered "Not enough balance" but its bets stayed
// stored with no stake taken, and the close would have paid them. These tests force the failure on a temp database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRouletteRounds, BETTING } from '../server/roulette-rounds.mjs';
import { WHEEL } from '../public/roulette/3d/roulette-fysik.mjs';

const T0 = 1_800_000_000_000;
const opt = { kast: 3, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };

// an in-memory database whose next COMMIT (or ROLLBACK) throws as a busy or full disk would
function table(rnd = (a) => a) {
  const db = new DatabaseSync(':memory:'), exec = db.exec.bind(db), fail = { commit: 0, rollback: 0 };
  db.exec = (sql) => {
    if (sql === 'COMMIT' && fail.commit) { fail.commit--; throw Error('database is locked'); }   // the transaction stays open
    if (sql === 'ROLLBACK' && fail.rollback) { fail.rollback--; exec(sql); throw Error('rollback failed'); }
    return exec(sql);
  };
  const c = { t: T0 }, r = createRouletteRounds({ now: () => c.t, rnd, db });
  const allBets = () => db.prepare('SELECT bet_id, amount_cents FROM roulette_bets ORDER BY bet_id').all().map((b) => ({ ...b }));
  const balances = () => db.prepare('SELECT balance_cents FROM roulette_wallets').all().map((w) => w.balance_cents);
  const txRows = () => db.prepare('SELECT COUNT(*) n FROM roulette_tx').get().n;
  return { db, c, r, fail, allBets, balances, txRows };
}

test('after a failed COMMIT, a bet the balance does not cover stores nothing and takes nothing; later bets work', () => {
  const { db, r, fail, allBets, balances, txRows } = table();
  assert.equal(r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 10 }] }, opt).saldo, 2490);
  fail.commit = 1;
  assert.throws(() => r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 20 }] }, opt), /locked/);
  assert.equal(db.isTransaction ?? false, false, 'the failed COMMIT was rolled back');
  assert.deepEqual(allBets(), [{ bet_id: 'red', amount_cents: 1000 }]);
  assert.deepEqual(balances(), [249000]);
  const rows = txRows();
  // the reviewer's case: 4000 on 2490
  assert.throws(() => r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 2000 }, { id: 'black', amount: 2000 }] }, opt),
    /Not enough balance/);
  assert.equal(db.isTransaction ?? false, false);
  assert.deepEqual(allBets(), [{ bet_id: 'red', amount_cents: 1000 }], 'the refused bets are not stored');
  assert.deepEqual(balances(), [249000], 'nothing debited');
  assert.equal(txRows(), rows, 'no wallet movement recorded');
  // a normal bet afterwards is stored and debited in one transaction
  assert.equal(r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 100 }] }, opt).saldo, 2400);
  assert.deepEqual(allBets(), [{ bet_id: 'red', amount_cents: 10000 }]);
  assert.deepEqual(balances(), [240000]);
  // and a later refused one is rolled back as a transaction again (would have stayed stored with depth at -1)
  assert.throws(() => r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 2000 }, { id: 'black', amount: 2000 }] }, opt),
    /Not enough balance/);
  assert.deepEqual(allBets(), [{ bet_id: 'red', amount_cents: 10000 }]);
  assert.deepEqual(balances(), [240000]);
  r.close();
});

test('a failed COMMIT at the close leaves the round unsettled; the next pass settles and pays it exactly once', () => {
  const { c, r, fail, balances } = table((a, b) => (b === 37 ? WHEEL.indexOf(1) : a));   // 1 is red
  r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 100 }] }, opt);
  c.t = T0 + BETTING;
  fail.commit = 1;
  assert.throws(() => r.lage('demo', 'g1', opt), /locked/);
  assert.deepEqual(balances(), [240000], 'no payout from the failed close');
  const s = r.lage('demo', 'g1', opt);
  assert.equal(s.rundor.find((x) => x.nr === 1).mal, 1);
  assert.deepEqual(s.rundor.find((x) => x.nr === 1).vinnare, [{ namn: 'Ann', belopp: 200, netto: 100 }]);
  assert.equal(s.saldo, 2600);
  r.lage('demo', 'g1', opt);
  assert.deepEqual(balances(), [260000], 'paid once');
  r.close();
});

test('a ROLLBACK that throws still leaves later writes transactional', () => {
  const { db, r, fail, allBets, balances } = table();
  r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 10 }] }, opt);
  fail.rollback = 1;
  assert.throws(() => r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 2000 }, { id: 'black', amount: 2000 }] }, opt),
    /Not enough balance/);
  assert.equal(db.isTransaction ?? false, false);
  assert.throws(() => r.satsa('demo', 'g1', { namn: 'Ann', insatser: [{ id: 'red', amount: 2000 }, { id: 'black', amount: 2000 }] }, opt),
    /Not enough balance/);
  assert.deepEqual(allBets(), [{ bet_id: 'red', amount_cents: 1000 }]);
  assert.deepEqual(balances(), [249000]);
  r.close();
});
