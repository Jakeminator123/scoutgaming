// Dealer kommer in / går ut at a shared table: the room's snapshots start the clips (shared-room-scene-transitions.mjs).
// The dealer leaves a table that stood empty for a while and comes back for its first player; a room without the
// clips (play resolves false) keeps its dealer at the table as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_TABLE_EXIT_MS, createSceneTransitionDirector } from '../../services/game/public/shared-room-scene-transitions.mjs';

const table = count => ({ players: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, seats: [i], ready: false, leaving: false })) });
const settle = () => new Promise(done => setImmediate(done));
function fixture({ results = {}, hold = false } = {}) {
  const calls = [], timers = new Map(), pending = [];
  let next = 0;
  const director = createSceneTransitionDirector({ emptyMs: 1000,
    play: direction => { calls.push(direction);
      if (!hold) return Promise.resolve(results[direction] ?? true);
      return new Promise(resolve => pending.push(() => resolve(results[direction] ?? true))); },
    setTimer: (fn, ms) => { const id = ++next; timers.set(id, { fn, ms }); return id; },
    clearTimer: id => timers.delete(id) });
  const elapse = async () => { for (const [id, { fn }] of [...timers]) { timers.delete(id); fn(); } await settle(); };
  return { director, calls, timers, pending, elapse };
}

test('scene transitions: the dealer leaves a table that stood empty and comes back for its first player', async () => {
  assert.equal(EMPTY_TABLE_EXIT_MS, 30000, 'a while: half a minute without a player');
  const f = fixture();
  f.director.observe(table(1)); f.director.observe(table(0));
  assert.deepEqual(f.calls, [], 'the last player leaving starts no clip at once');
  assert.deepEqual([...f.timers.values()].map(timer => timer.ms), [1000]);
  await f.elapse(); assert.deepEqual(f.calls, ['exit']);
  f.director.observe(table(0)); await f.elapse(); assert.deepEqual(f.calls, ['exit'], 'an empty table leaves once');
  f.director.observe(table(1)); await settle(); assert.deepEqual(f.calls, ['exit', 'enter'], 'the first player brings the dealer');
  f.director.observe(table(2)); await settle(); assert.deepEqual(f.calls, ['exit', 'enter'], 'a second player changes nothing');
});

test('scene transitions: an empty table at first sight leaves after the same while; a player back in time keeps the dealer', async () => {
  const f = fixture();
  f.director.observe(table(0)); f.director.observe(table(1));
  assert.equal(f.timers.size, 0, 'a player sitting down within the while cancels the exit');
  await f.elapse(); assert.deepEqual(f.calls, []);
  f.director.observe(table(1)); assert.deepEqual(f.calls, [], 'a seated table never calls the dealer in: the dealer is there');
  f.director.observe(table(0)); await f.elapse(); assert.deepEqual(f.calls, ['exit']);
  f.director.close(); f.director.observe(table(1)); await settle(); assert.deepEqual(f.calls, ['exit'], 'closed: nothing more plays');
});

test('scene transitions: a room without the clips keeps its dealer, and a player during the exit gets the entry after it', async () => {
  const none = fixture({ results: { exit: false, enter: false } });
  none.director.observe(table(0)); await none.elapse(); none.director.observe(table(1)); await settle();
  assert.deepEqual(none.calls, ['exit'], 'no exit clip played, so the dealer never left and no entry is asked for');
  const f = fixture({ hold: true });
  f.director.observe(table(0)); await f.elapse(); assert.deepEqual(f.calls, ['exit']);
  f.director.observe(table(1)); await settle(); assert.deepEqual(f.calls, ['exit'], 'the entry waits for the exit that plays');
  f.pending.shift()(); await settle(); assert.deepEqual(f.calls, ['exit', 'enter']);
  f.pending.shift()(); await settle();
  // The player leaves again and the table stands empty: the dealer leaves again.
  f.director.observe(table(0)); await f.elapse(); assert.deepEqual(f.calls, ['exit', 'enter', 'exit']);
});

test('scene transitions: a snapshot without a player list changes nothing', async () => {
  const f = fixture();
  f.director.observe(null); f.director.observe({}); f.director.observe({ players: 'x' });
  assert.equal(f.timers.size, 0); assert.deepEqual(f.calls, []);
});
