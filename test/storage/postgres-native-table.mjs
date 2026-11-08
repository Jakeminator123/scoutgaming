import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPostgresNativeTableCommand } from '../../services/game/games/blackjack/native/postgres-native-table.mjs';
import { fakeNativeTablePool } from '../fixtures/native-table-fake-pool.mjs';
import { newGame, command as nativeCommand, OUTCOME_LOG } from '../../services/game/games/blackjack/native/shoe-game.mjs';
import { createPgliteStore } from '../fixtures/pglite-pool.mjs';
import { createStudioAdminData, OUTCOME_LOG_TYPES } from '../../apps/admin/lib/studio-admin-data.mjs';
import { readEconomyJournal, summarizeEconomyJournal, JOURNAL_LIMIT } from '../../apps/admin/components/admin/lib/economy-journal.mjs';
import { readPlayerResults } from '../../services/game/storage/async-player-results.mjs';

const bets = [{ main: 5, pp: 0, tp: 0 }, ...Array.from({ length: 6 }, () => ({ main: 0, pp: 0, tp: 0 }))];
// Ledger rows [player, type, amount, currency, meta, at]: money rows, and the outcome log
// (amount 0) that a dealt natural or a reshuffle adds in the same transaction.
const money = rows => rows.filter(row => row[4] === 'server blackjack');
const outcomeLog = (rows, type) => rows.filter(row => row[1] === type).map(row => { assert.equal(row[2], 0); return JSON.parse(row[4]); });

const scope = Object.freeze({ environment: 'native-log-test', workspaceId: 'isolated' });
const fixture = ({ failOn = '' } = {}) => fakeNativeTablePool({ failOn,
  state: { players: { p1: { id: 'p1', name: 'Fixture', currency: 'USD', balance: '1000.00' } } } });

test('Postgres command commits wallet, shoe, ledger and presentation together; replay is idempotent', async () => {
  const { pool, store } = fixture();
  const published = [];
  const command = createPostgresNativeTableCommand({ pool, publish: o => published.push(o) });
  const request = { id: 'p1', op: 'start', version: 0, requestId: 'round-1', bets };
  const first = await command(request);
  assert.equal(first.balance, 995);
  assert.equal(first.version, 1);
  assert.ok(first.presentation.length > 0);
  assert.deepEqual(money(store.state.transactions).map(row => row[2]), [-5]);
  const ledger = store.state.transactions.length;
  assert.equal(store.state.players.p1.balance, '995');
  assert.equal(JSON.parse(store.state.tables.p1).version, 1);
  assert.equal(published.length, 1);
  const replay = await command(request);
  assert.deepEqual(replay, first);
  assert.equal(store.state.transactions.length, ledger, 'a replay writes neither money nor outcome log');
  assert.equal(published.length, 1);
  assert.equal(store.releases, 2);
  assert.ok(store.queries.indexOf('SELECT id, name, currency, balance, status FROM players WHERE id=$1 FOR UPDATE') < store.queries.indexOf('UPDATE players SET balance=$1 WHERE id=$2'));
});

test('failed ledger write rolls back wallet and shoe, without publishing an observation', async () => {
  const { pool, store } = fixture({ failOn: 'INSERT INTO transactions' });
  let published = false;
  const command = createPostgresNativeTableCommand({ pool, publish: () => { published = true; } });
  await assert.rejects(command({ id: 'p1', op: 'start', version: 0, requestId: 'round-1', bets }), /synthetic SQL failure/);
  assert.equal(store.state.players.p1.balance, '1000.00');
  assert.equal(store.state.tables.p1, undefined);
  assert.equal(store.state.transactions.length, 0);
  assert.equal(published, false);
  assert.ok(store.queries.includes('ROLLBACK'));
  assert.equal(store.releases, 1);
});

test('a stale request rolls back and cannot charge twice', async () => {
  const { pool, store } = fixture();
  const command = createPostgresNativeTableCommand({ pool });
  await command({ id: 'p1', op: 'start', version: 0, requestId: 'round-1', bets });
  const ledger = store.state.transactions.length;
  await assert.rejects(command({ id: 'p1', op: 'start', version: 0, requestId: 'round-2', bets }), /Table changed/);
  assert.equal(store.state.players.p1.balance, '995');
  assert.equal(store.state.transactions.length, ledger);
  assert.deepEqual(money(store.state.transactions).map(row => row[2]), [-5]);
  assert.equal(JSON.parse(store.state.tables.p1).version, 1);
});

test('fractional new stakes roll back without changing balance, ledger, shoe or presentation', async () => {
  for (const field of ['main', 'pp', 'tp']) for (const value of [5.01, 5.10, 5.5]) {
    const { pool, store } = fixture();
    const before = structuredClone(store.state), published = [];
    const command = createPostgresNativeTableCommand({ pool, publish: event => published.push(event) });
    await assert.rejects(command({ id: 'p1', op: 'start', version: 0, requestId: 'fractional-stake',
      bets: [{ ...bets[0], [field]: value }, ...bets.slice(1)] }), /Invalid stake/);
    assert.deepEqual(store.state, before);
    assert.deepEqual(published, []);
    assert.ok(store.queries.includes('ROLLBACK'));
  }
});

test('whole-chip natural and insurance keep half-chip accounting and idempotent settlement', async () => {
  for (const insurance of [false, true]) {
    const state = newGame(); nativeCommand(state, { op: 'state' }, 1000);
    const ranks = insurance ? ['8', 'A', '8', 'K'] : ['A', '9', 'K', '8'];
    state.shoe.cards.splice(-4, 4, ...ranks.map((r, i) => ({ r, s: ['♠', '♦', '♥', '♣'][i] })).reverse());
    const f = fakeNativeTablePool({ state: {
      players: { p1: { id: 'p1', name: 'Fixture', currency: 'USD', balance: '1000.00' } },
      tables: { p1: JSON.stringify(state) },
    } });
    const command = createPostgresNativeTableCommand({ pool: f.pool });
    let out = await command({ id: 'p1', op: 'start', version: 0, requestId: 'whole-start', bets });
    if (insurance) {
      out = await command({ id: 'p1', op: 'insurance', version: out.version, requestId: 'whole-insurance', take: true });
      assert.equal(out.balance, 992.5);
    }
    const collect = { id: 'p1', op: 'collect', version: out.version, requestId: 'whole-collect' };
    const settled = await command(collect);
    const deltas = money(f.store.state.transactions).map(row => row[2]);
    assert.deepEqual(deltas, insurance ? [-5, -2.5, 7.5] : [-5, 12.5]);
    // The round settled at the deal (natural) or at insurance (dealer blackjack): one log row,
    // written by that command, with the four cards at positions 2-5 after the burn.
    const [round] = outcomeLog(f.store.state.transactions, 'blackjack_round');
    assert.equal(outcomeLog(f.store.state.transactions, 'blackjack_round').length, 1);
    assert.equal(f.store.state.transactions.findIndex(row => row[1] === 'blackjack_round'), insurance ? 2 : 1);
    assert.deepEqual(round.draws.map(draw => [draw.position, draw.r]), ranks.map((r, i) => [i + 2, r]));
    assert.equal(round.roundId, `${state.shoe.id}:2`); assert.equal(round.shoeId, state.shoe.id);
    assert.deepEqual(round.rng, state.shoe.rng, 'the round carries its shoe\'s game-rng receipt');
    assert.deepEqual(round.hands.map(hand => hand.result), [insurance ? 7.5 : 12.5]);
    assert.equal(settled.balance, insurance ? 1000 : 1007.5);
    assert.equal(1000 + deltas.reduce((sum, delta) => sum + delta, 0), settled.balance);
    const committed = structuredClone(f.store.state);
    assert.deepEqual(await command(collect), settled);
    assert.deepEqual(f.store.state, committed);
  }
});

test('native reserve boundary survives SQL rollback, retry and idempotent receipt replay', async () => {
  for (const remaining of [218,219]) {
    const state = newGame(); nativeCommand(state, { op: 'state' }, 1000);
    state.shoe.cards = state.shoe.cards.slice(0, remaining); state.shoe.dealt = 416 - remaining;
    const oldId = state.shoe.id, serialized = JSON.stringify(state);
    const initial = { players: { p1: { id: 'p1', name: 'Fixture', currency: 'USD', balance: '1000.00' } }, tables: { p1: serialized } };
    const request = { id: 'p1', op: 'start', version: 0, requestId: 'reserve-start', bets: bets.map(() => ({ main: 5, pp: 0, tp: 0 })) };
    const failed = fakeNativeTablePool({ state: structuredClone(initial), failOn: 'INSERT INTO native_presentations' });
    await assert.rejects(createPostgresNativeTableCommand({ pool: failed.pool })(request), /synthetic SQL failure/);
    assert.equal(failed.store.state.tables.p1, serialized); assert.equal(failed.store.state.players.p1.balance, '1000.00');
    assert.equal(failed.store.state.transactions.length, 0);
    const f = fakeNativeTablePool({ state: structuredClone(initial) }), publications = [];
    const apply = createPostgresNativeTableCommand({ pool: f.pool, publish: value => publications.push(value) });
    const result = await apply(request), committed = structuredClone(f.store.state);
    assert.equal(result.balance, 965); assert.equal(result.shuffled, remaining < 219);
    assert.equal(JSON.parse(committed.tables.p1).shoe.id === oldId, remaining === 219);
    assert.deepEqual(await apply(request), result); assert.deepEqual(f.store.state, committed);
    assert.equal(publications.length, 1); assert.deepEqual(money(f.store.state.transactions).map(row => row[2]), [-35]);
    // A reshuffle logs the replaced shoe with its receipt and words, now that nobody draws from it.
    const closed = outcomeLog(f.store.state.transactions, 'blackjack_shoe');
    assert.deepEqual(closed.map(shoe => [shoe.shoeId, shoe.dealt]), remaining < 219 ? [[oldId, 416 - remaining]] : []);
    for (const shoe of closed) { assert.deepEqual(shoe.rng, state.shoe.rng); assert.deepEqual(shoe.samples, state.shoe.samples); }
    // A dealt dealer blackjack settles at once; its log names the new shoe from its first draw.
    const newShoe = JSON.parse(committed.tables.p1).shoe;
    for (const round of outcomeLog(f.store.state.transactions, 'blackjack_round')) assert.equal(round.roundId, `${newShoe.id}:${newShoe.id === oldId ? 416 - remaining + 1 : 2}`);
  }
});

// The outcome log shares transactions with the money (no DDL), so every money read must
// filter it: Admin's journal (latest 100), its daily sums and the player's results.
test('outcome-log rows never crowd 100 money rows out of Admin journal or sums; the log reads separately', async t => {
  const store = await createPgliteStore(); t.after(() => store.close());
  assert.deepEqual(OUTCOME_LOG_TYPES, [OUTCOME_LOG.round, OUTCOME_LOG.shoe], 'Admin filters exactly the engine log types');
  const day = new Date().toISOString().slice(0, 10), at = i => `${day}T00:00:${String(i % 60).padStart(2, '0')}.000Z`;
  await store.db.prepare('INSERT INTO players (id,name,currency,balance,created_at) VALUES (?,?,?,?,?)').run('p1', 'Fixture', 'USD', 1000, at(0));
  const insert = (type, amount, meta, i) => store.db.prepare('INSERT INTO transactions (player_id,type,amount,currency,meta,at) VALUES (?,?,?,?,?,?)').run('p1', type, amount, 'USD', meta, at(i));
  for (let i = 0; i < 99; i++) await insert('start', -5, 'server blackjack', i);
  // One real command closes a shoe at the reserve boundary: money, blackjack_shoe (~5 KB of words), maybe a round.
  const state = newGame(); nativeCommand(state, { op: 'state' }, 1000);
  state.shoe.cards = state.shoe.cards.slice(0, 95); state.shoe.dealt = 416 - 95; state.shoe.cutReached = true;
  await store.db.prepare('INSERT INTO blackjack_tables (player_id,state) VALUES (?,?)').run('p1', JSON.stringify(state));
  await createPostgresNativeTableCommand({ pool: store.gamePool })({ id: 'p1', op: 'start', version: 0, requestId: 'close-shoe', bets });
  const real = await store.db.prepare(`SELECT type,meta FROM transactions WHERE type IN ('blackjack_round','blackjack_shoe') ORDER BY id`).all();
  const shoeMeta = real.find(row => row.type === OUTCOME_LOG.shoe).meta;
  assert.ok(shoeMeta.length > 4000, 'a closed shoe carries its recorded words');
  // Then 150 outcome-log rows, newer than every money row.
  const roundMeta = JSON.stringify({ log: OUTCOME_LOG.schema, game: 'blackjack', roundId: 'fixture:2', shoeId: 'fixture', rng: null, draws: [], hands: [], dealer: [] });
  for (let i = 0; i < 150; i++) await insert(i % 3 ? OUTCOME_LOG.round : OUTCOME_LOG.shoe, 0, i % 3 ? roundMeta : shoeMeta, 100 + i);
  const raw = await store.db.prepare('SELECT type FROM transactions ORDER BY id DESC LIMIT 100').all();
  assert.ok(raw.every(row => OUTCOME_LOG_TYPES.includes(row.type)), 'unfiltered, the latest 100 rows hold no money at all');

  const data = createStudioAdminData({ db: store.db, boDb: store.boDb, scope,
    repository: { readDocument: async () => ({ revision: 'r1', value: { tiers: {}, rooms: [] } }), saveDocument: async () => assert.fail('no document write') } });
  const read = (action, query = '') => data.handlers.get(`GET /admin-app/api/admin/${action}`)({ scope, actor: { user: 'operator', role: 'superadmin' },
    endpoint: { action }, request: new Request(`https://studio.example.invalid/admin-app/api/admin/${action}${query}`) });
  const journal = await read('transactions');
  assert.equal(journal.tx.length, JOURNAL_LIMIT);
  assert.ok(journal.tx.every(row => row.meta === 'server blackjack' && Number(row.amount) === -5), 'the latest 100 money rows, none crowded out');
  const summary = summarizeEconomyJournal(readEconomyJournal(journal));
  assert.equal(summary.count, 100); assert.equal(summary.debit, 500);
  assert.ok(summary.types.every(type => !/Utfallslogg|Sko stängd/.test(type.label)));
  // The log reads on its own, newest first, with its words intact.
  const log = await read('transactions', '?filter=utfallslogg');
  assert.equal(log.filter, 'utfallslogg'); assert.equal(log.tx.length, 100);
  assert.ok(log.tx.every(row => OUTCOME_LOG_TYPES.includes(row.type) && Number(row.amount) === 0 && JSON.parse(row.meta).log === OUTCOME_LOG.schema));
  assert.ok(log.tx.some(row => row.type === OUTCOME_LOG.shoe && JSON.parse(row.meta).samples.length >= 415));
  await assert.rejects(read('transactions', '?filter=allt'), error => error.statusCode === 400);
  // Daily sums count money only.
  const overview = await read('overview');
  assert.deepEqual(overview.tx.map(row => [row.type, Number(row.n), Number(row.sum)]), [['start', 100, -500]]);
  // The player's results never read the log either: 100 rounds of 5 each.
  const results = await readPlayerResults(store.db, 'p1', { round: null }, 'USD', { shared: false });
  assert.equal(results.currencies[0].rounds, 100); assert.equal(results.currencies[0].wagered, 500);
});
