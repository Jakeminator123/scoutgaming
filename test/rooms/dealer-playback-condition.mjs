import test from 'node:test';
import assert from 'node:assert/strict';
import { recordDealerPlaybackCondition, pendingDealerPlaybackCondition, consumeDealerPlaybackCondition } from '../../services/game/shared-room/room-playback-condition.mjs';
import { createTableCoordinator } from '../../services/game/games/blackjack/table/coordinator.mjs';
import { createMemoryTableStore } from '../fixtures/blackjack/table-memory-store.mjs';
import { deterministicRandom } from '../fixtures/blackjack/deterministic-random.mjs';

const scope = Object.freeze({ operatorId: 'company-a', operatorSlug: 'company-a', roomId: 'room-a', dealerId: 'kevin-v3',
  packageRevision: 7, configVersion: 'room-config-11111111-1111-4111-8111-111111111111', personaRevision: 'a'.repeat(64) });
const triggers = [{ id: 'played-ulf', path: 'context.chat.playedDealerPhrases', op: 'includes', value: 'Ulf Lundell' }];
const authority = () => ({ scope: structuredClone(scope), triggers: structuredClone(triggers), now: 2000 });
const evidence = (patch = {}) => ({ schemaVersion: 1, source: 'dealer-playback-ack', eventId: 'broadcast-a',
  scope: structuredClone(scope), textSha256: 'b'.repeat(64), triggerIds: ['played-ulf'],
  issuedAt: 1000, acknowledgedAt: 1500, expiresAt: 1801000, ...patch });
const room = () => ({ roomId: scope.roomId, configVersion: scope.configVersion, version: 4, game: { untouched: true } });

test('only a current acknowledged transcript with frozen dealer triggers records a condition', () => {
  const state = room(), before = structuredClone(state), input = evidence();
  assert.deepEqual(recordDealerPlaybackCondition(state, input, authority()), { accepted: true, reason: 'recorded' });
  input.triggerIds.push('external-mutation');
  const pending = pendingDealerPlaybackCondition(state, authority());
  assert.deepEqual(pending.context, { chat: { playedDealerPhrases: ['Ulf Lundell'] } });
  assert.deepEqual(pending.evidence.triggerIds, ['played-ulf']);
  const { presentationPlayback: _private, ...game } = state;
  assert.deepEqual(game, before);
});

test('every company, room, dealer and published revision mismatch refuses without mutation', () => {
  for (const key of Object.keys(scope)) {
    const other = { ...scope, [key]: typeof scope[key] === 'number' ? scope[key] + 1 : key === 'personaRevision' ? 'c'.repeat(64)
      : key === 'configVersion' ? 'room-config-22222222-2222-4222-8222-222222222222' : `${scope[key]}-other` };
    const state = room(), before = structuredClone(state);
    assert.equal(recordDealerPlaybackCondition(state, evidence({ scope: other }), authority()).accepted, false, key);
    assert.deepEqual(state, before, key);
  }
});

test('unacknowledged, expired, future and unknown-trigger signals never become pending', () => {
  for (const patch of [{ source: 'generated-text' }, { source: 'player-message' }, { triggerIds: ['other-dealer-trigger'] },
    { acknowledgedAt: 2100 }, { issuedAt: 2100, acknowledgedAt: 2200, expiresAt: 1802100 }, { expiresAt: 1801001 }]) {
    const state = room();
    assert.equal(recordDealerPlaybackCondition(state, evidence(patch), authority()).accepted, false);
    assert.equal(state.presentationPlayback, undefined);
  }
  assert.equal(recordDealerPlaybackCondition(room(), evidence(), { ...authority(), now: 1801000 }).accepted, false);
});

test('consumption retains replay protection, including delayed receipts after a newer broadcast', () => {
  const state = room(), first = evidence();
  recordDealerPlaybackCondition(state, first, authority());
  assert.equal(consumeDealerPlaybackCondition(state, first, { now: 2000 }), true);
  assert.equal(pendingDealerPlaybackCondition(state, authority()), null);
  assert.equal(consumeDealerPlaybackCondition(state, first, { now: 2000 }), false);
  assert.deepEqual(recordDealerPlaybackCondition(state, first, authority()), { accepted: false, reason: 'duplicate' });
  const second = evidence({ eventId: 'broadcast-b', issuedAt: 1100, expiresAt: 1801100 });
  assert.equal(recordDealerPlaybackCondition(state, second, authority()).accepted, true);
  assert.equal(consumeDealerPlaybackCondition(state, first, { now: 2000 }), false);
  assert.equal(consumeDealerPlaybackCondition(state, second, { now: 2000 }), true);
  assert.equal(recordDealerPlaybackCondition(state, first, authority()).reason, 'stale');
  assert.equal(state.presentationPlayback.pending, null);
});

test('stale revisions and expired pending conditions are never offered to the selector', () => {
  const state = room(); recordDealerPlaybackCondition(state, evidence(), authority());
  assert.equal(pendingDealerPlaybackCondition(state, { ...authority(), now: 1801000 }), null);
  assert.equal(pendingDealerPlaybackCondition(state, { ...authority(), scope: { ...scope, packageRevision: 8 } }), null);
  assert.equal(pendingDealerPlaybackCondition(state, { ...authority(), triggers: [] }), null);
  assert.equal(state.presentationPlayback.pending.eventId, 'broadcast-a');
});

async function tableFixture({ afterWork, authorize } = {}) {
  const base = createMemoryTableStore(); base.test.fund('alice', 1000); base.test.publish(scope.configVersion);
  let activeTx = null, failAfter = false;
  const store = { ...base, runLocked: (plan, work) => base.runLocked(plan, async tx => {
    activeTx = tx;
    try { const result = await work(tx); if (failAfter) await afterWork?.(); return result; }
    finally { activeTx = null; }
  }) };
  const table = createTableCoordinator({ store, clock: { now: () => 2000 }, random: deterministicRandom('played-condition'),
    authorizeDealerPlayback: async (tx, context) => {
      assert.equal(tx, activeTx); assert.ok(context.lockedPlayers.includes('alice'));
      if (authorize) return authorize(tx, context);
      assert.equal(context.configVersion, scope.configVersion);
      return authority();
    } });
  await table.command({ actorId: 'alice' }, { roomId: scope.roomId, op: 'join', commandId: 'join', seats: [3], seatGens: { 3: 0 }, memberGen: 0 });
  return { base, table, failAfter: () => { failAfter = true; },
    ack: value => table.acknowledgeDealerPlayback({ actorId: 'alice', roomId: scope.roomId }, value) };
}
const durableGame = async base => ({ room: await base.read.room(scope.roomId), balance: base.test.balance('alice'),
  ledger: base.test.ledger(), audit: base.test.audit(), outbox: base.test.outbox(), receipts: base.test.receipts() });

test('concurrent acknowledgements commit once, preserving all game, wallet and outbox state', async () => {
  const h = await tableFixture(), before = await durableGame(h.base);
  const results = await Promise.all([h.ack(evidence()), h.ack(evidence()), h.ack(evidence())]);
  assert.equal(results.filter(result => result.accepted).length, 1);
  assert.equal(results.filter(result => result.reason === 'duplicate').length, 2);
  const after = await durableGame(h.base);
  delete after.room.presentationPlayback;
  assert.deepEqual(after, before);
});

test('failure after the condition write rolls it back; retry can record the same receipt', async () => {
  let shouldFail = true;
  const h = await tableFixture({ afterWork: () => { if (shouldFail) throw Error('commit-failed'); } });
  const before = await durableGame(h.base); h.failAfter();
  await assert.rejects(h.ack(evidence()), /commit-failed/);
  assert.deepEqual(await durableGame(h.base), before);
  shouldFail = false;
  assert.equal((await h.ack(evidence())).accepted, true);
});

test('fresh authority is required even for a duplicate and can revoke the callback', async () => {
  let allowed = true;
  const h = await tableFixture({ authorize: () => { if (!allowed) throw Error('session-revoked'); return authority(); } });
  await h.ack(evidence()); const before = await durableGame(h.base); allowed = false;
  await assert.rejects(h.ack(evidence()), /session-revoked/);
  assert.deepEqual(await durableGame(h.base), before);
});
