import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createNativeObservationPublisher, NATIVE_OBSERVATION_EVENTS } from '../../../services/game/presentation/native-observation-publisher.mjs';
import { createPostgresNativeTableCommand } from '../../../services/game/games/blackjack/native/postgres-native-table.mjs';
import { command, newGame } from '../../../services/game/games/blackjack/native/shoe-game.mjs';
import { fakeNativeTablePool } from '../../fixtures/native-table-fake-pool.mjs';

function observation({ dealer = 'paow', op = 'collect', round = { phase: 'settled' }, partnerKeyId = 'partner-key-1' } = {}) {
  return { session: { playerId: 'player-1', partnerKeyId }, playerId: 'player-1', balance: 1010,
    previousView: { version: 6, shoe: { id: 'shoe-1' }, round }, view: { version: 7, shoe: { id: 'shoe-1' }, round: null },
    command: { op, dealer, version: 6, requestId: 'request-1' } };
}

function fixture({ publishNativeRound, partner, observeCommitted, warn } = {}) {
  const calls = [], warnings = [];
  let movingSpeech = { observeCommitted: value => { calls.push(['observeCommitted', value]); observeCommitted?.(); } };
  const publisher = createNativeObservationPublisher({
    partner: async () => { calls.push(['partner']); await partner?.(); return {
      async publishNativeRound(value) { calls.push(['publishNativeRound', value]); await publishNativeRound?.(); return true; } }; },
    movingSpeech: () => movingSpeech,
    warn: warn ?? (line => warnings.push(JSON.parse(line))),
  });
  return { ...publisher, calls, warnings, names: () => calls.map(([name]) => name),
    setMovingSpeech: value => { movingSpeech = value; } };
}

test('committed observations reach moving speech and the partner unchanged for every dealer', async () => {
  for (const dealer of ['paow', 'dragan', 'astrid', null]) {
    const f = fixture(), observed = observation({ dealer });
    if (dealer === null) delete observed.command.dealer;
    await f.publish(observed);
    assert.deepEqual(f.names(), ['observeCommitted', 'partner', 'publishNativeRound'], String(dealer));
    assert.equal(f.calls[0][1], observed);
    assert.equal(f.calls[2][1], observed);
    assert.deepEqual(f.warnings, []);
  }
});

test('ordinary sessions never load the partner API', async () => {
  for (const dealer of ['astrid', 'paow']) {
    const f = fixture(), observed = observation({ dealer, op: 'act', partnerKeyId: null });
    await f.publish(observed);
    await f.publish({ ...observed, session: null });
    assert.equal(f.names().includes('partner'), false, dealer);
    assert.deepEqual(f.warnings, []);
  }
});

test('a failed partner publication logs no free error text and never escapes publish', async () => {
  const lines = [];
  const f = fixture({ publishNativeRound: () => { throw Error('secret partner-key-1 player-1'); }, warn: line => lines.push(line) });
  await assert.doesNotReject(f.publish(observation()));
  assert.deepEqual(f.names(), ['observeCommitted', 'partner', 'publishNativeRound']);
  assert.deepEqual(lines.map(line => JSON.parse(line)), [{ event: NATIVE_OBSERVATION_EVENTS.partner, step: 'partner' }]);
  assert.doesNotMatch(lines.join('\n'), /secret|player-1|partner-key-1/);
  const install = fixture({ partner: () => { throw Object.assign(Error('partner_events_unavailable'), { statusCode: 503 }); } });
  await assert.doesNotReject(install.publish(observation({ dealer: 'paow' })));
  assert.deepEqual(install.warnings, [{ event: NATIVE_OBSERVATION_EVENTS.partner, step: 'partner', statusCode: 503, code: 'partner_events_unavailable' }]);
});

test('only integer statuses and code-shaped messages are logged', async () => {
  for (const [thrown, expected] of [[undefined, {}], [null, {}], ['player_memory_dealer_unavailable', {}],
    [{ message: 'player_memory_dealer_unavailable', statusCode: '403' }, { code: 'player_memory_dealer_unavailable' }],
    [{ message: 'a'.repeat(65), statusCode: 403.5 }, {}], [{ message: 'Player_Memory', statusCode: 409 }, { statusCode: 409 }],
    [{ message: 'player-1', statusCode: 0 }, { statusCode: 0 }]]) {
    const f = fixture({ publishNativeRound: () => { throw thrown; } });
    await f.publish(observation());
    assert.deepEqual(f.warnings, [{ event: NATIVE_OBSERVATION_EVENTS.partner, step: 'partner', ...expected }], JSON.stringify(thrown) ?? 'undefined');
  }
});

test('a failed moving-speech observer cannot skip the partner round', async () => {
  const f = fixture({ observeCommitted: () => { throw Error('moving_speech_input'); } });
  await f.publish(observation());
  assert.deepEqual(f.names(), ['observeCommitted', 'partner', 'publishNativeRound']);
  assert.deepEqual(f.warnings, [{ event: NATIVE_OBSERVATION_EVENTS.movingSpeech, step: 'movingSpeech', code: 'moving_speech_input' }]);
});

test('the moving-speech runtime is read when each observation is published', async () => {
  const f = fixture();
  f.setMovingSpeech(null);
  await f.publish(observation({ dealer: 'paow' }));
  f.setMovingSpeech({ observeCommitted: value => f.calls.push(['late', value]) });
  await f.publish(observation({ dealer: 'paow' }));
  assert.deepEqual(f.names(), ['partner', 'publishNativeRound', 'late', 'partner', 'publishNativeRound']);
  assert.deepEqual(f.warnings, []);
});

test('diagnostics never fail: every concern failing with a throwing logger still resolves', async () => {
  const fail = () => { throw Error('fail'); }, warn = () => { throw Error('logger down'); };
  const f = fixture({ publishNativeRound: fail, observeCommitted: fail, warn });
  await assert.doesNotReject(f.publish(observation()));
  assert.doesNotThrow(() => f.onPublishError());
  const lines = [], logged = fixture({ warn: line => lines.push(line) });
  assert.equal(logged.onPublishError(), undefined);
  assert.deepEqual(lines.map(line => JSON.parse(line)), [{ event: NATIVE_OBSERVATION_EVENTS.publish }]);
});

// The production Postgres table command over the shared fake pool proves which
// request field reaches the committed observation. No database is opened.
function nativeTable({ failPublication = false } = {}) {
  const calls = [], warnings = [];
  // Player 8+9 stands on 17; dealer 6+K draws 5.
  const game = newGame(); command(game, { op: 'state' }, 1000);
  const draws = [['8', '♠'], ['6', '♥'], ['9', '♣'], ['K', '♦'], ['5', '♠']].map(([r, s]) => ({ r, s }));
  game.shoe.cards.splice(-draws.length, draws.length, ...draws.reverse());
  const { pool, store } = fakeNativeTablePool({ state: {
    players: { 'player-1': { id: 'player-1', name: 'Fixture', currency: 'EUR', balance: '1000.00', status: 'active' } },
    tables: { 'player-1': JSON.stringify(game) } } });
  const publisher = createNativeObservationPublisher({
    partner: () => ({ publishNativeRound: value => {
      calls.push(['publishNativeRound', value.command.op]);
      if (failPublication) throw Object.assign(Error('partner_events_unavailable'), { statusCode: 503 });
    } }),
    warn: line => warnings.push(JSON.parse(line)) });
  const native = createPostgresNativeTableCommand({ pool, ...publisher });
  const bets = [{ main: 5, pp: 0, tp: 0 }, ...Array.from({ length: 6 }, () => ({ main: 0, pp: 0, tp: 0 }))];
  // The Postgres command awaits publish after COMMIT, so every call is recorded on return.
  const play = (op, dealer, fields = op === 'start' ? { bets } : {}) => native({ id: 'player-1', op, version: JSON.parse(store.state.tables['player-1']).version,
    requestId: randomUUID(), dealer, ...fields }, { playerId: 'player-1', partnerKeyId: 'partner-key-1' });
  return { play, calls, warnings, store };
}

test('committed table commands retain their result when partner publication fails', async () => {
  for (const failPublication of [false, true]) {
    const f = nativeTable({ failPublication });
    await f.play('start', 'paow');
    assert.equal((await f.play('act', 'paow', { action: 'stand' })).round.phase, 'settled');
    const paid = await f.play('collect', 'paow');
    assert.equal(paid.round, null);
    assert.equal(Number(f.store.state.players['player-1'].balance), 995);
    assert.deepEqual(f.calls, [['publishNativeRound', 'start'], ['publishNativeRound', 'act'], ['publishNativeRound', 'collect']]);
    const warning = { event: NATIVE_OBSERVATION_EVENTS.partner, step: 'partner', statusCode: 503, code: 'partner_events_unavailable' };
    assert.deepEqual(f.warnings, failPublication ? [warning, warning, warning] : []);
  }
});
