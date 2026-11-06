import test from 'node:test';
import assert from 'node:assert/strict';
import { ROULETTE_RULES, ROULETTE_POCKETS, describePocket, createSpinResult } from '../../services/game/games/roulette/index.mjs';
import { createRng, verifyJournal } from '../../packages/game-rng/index.mjs';
import { replayRandom } from '../fixtures/game-random.mjs';

const scope = { operatorId: 'sg-test', roomId: 'roulette-1', roundId: 'round-123' };
// Indexed by number, independently of the generator's red-number set.
const colors = 'g r b r b r b r b r b b r b r b r b r r b r b r b r b r b b r b r b r b r'.split(' ');
const colorNames = { g: 'green', r: 'red', b: 'black' };
// A port whose generator replays one recorded word: word w < 37·⌊(2³²−1)/37⌋ gives pocket w mod 37.
const forced = number => replayRandom(() => [number], `forced-${number}`);
// Counts generators and ids; a test fails if the port is used when it must not be.
function counted(random) {
  const calls = { rng: 0, uuid: 0 };
  return { calls, port: { rng: options => { calls.rng++; return random.rng(options); }, uuid: () => { calls.uuid++; return random.uuid(); }, nonce: random.nonce } };
}

test('all 37 European pockets have the correct fixed color, including zero', () => {
  assert.deepEqual(ROULETTE_RULES, {
    variant: 'european-single-zero', minNumber: 0, maxNumber: 36, pocketCount: 37,
  });
  for (let number = 0; number < colors.length; number++) {
    const pocket = describePocket(number);
    assert.deepEqual(pocket, { number, color: colorNames[colors[number]] });
    assert.ok(Object.isFrozen(pocket));
  }
  assert.equal(colors.length, 37);
  assert.equal(colors.filter(color => color === 'r').length, 18);
  assert.equal(colors.filter(color => color === 'b').length, 18);
  assert.ok(Object.isFrozen(ROULETTE_RULES));
  assert.deepEqual(ROULETTE_POCKETS, Array.from({ length: 37 }, (_, number) => number));
});

test('invalid pockets are rejected without coercion', () => {
  for (const value of [-1, -0, 37, 0.5, NaN, Infinity, '0', '00', null, undefined, true, {}, 1n]) {
    assert.throws(() => describePocket(value), RangeError);
  }
});

test('each spin is one journaled game-rng draw over 37 pockets and preserves every possible number', () => {
  for (let number = 0; number <= 36; number++) {
    const { calls, port } = counted(forced(number));
    const event = createSpinResult({ ...scope, roundId: `round-${number}` }, { random: port });
    assert.deepEqual(event.outcome, { number, color: colorNames[colors[number]] });
    assert.deepEqual(calls, { rng: 1, uuid: 1 });
    assert.equal(event.rng.op, 'rouletteSpin');
    assert.equal(event.rng.size, 37);
    assert.deepEqual(event.rng.outcome, { index: number, pocket: number });
  }
  // A word at or above the acceptance limit is rejected and the next word decides.
  const limit = 37 * Math.floor(0xFFFFFFFF / 37);
  const event = createSpinResult(scope, { random: replayRandom(() => [limit, 40]) });
  assert.equal(event.outcome.number, 3);
  assert.deepEqual([event.rng.words, event.rng.rejections, event.rng.samples], [2, 1, [limit, 40]]);
});

test('result is immutable, JSON-safe, scoped to operator, room and round, and carries its receipt', () => {
  const before = Date.now();
  const event = createSpinResult(Object.freeze({ ...scope }), { random: forced(0) });
  assert.deepEqual(Object.keys(event).sort(), [
    'schemaVersion', 'type', 'eventId', 'game', 'variant', 'operatorId', 'roomId', 'roundId', 'occurredAt', 'outcome', 'rng',
  ].sort());
  assert.equal(event.schemaVersion, 1);
  assert.equal(event.type, 'roulette.spin.resolved');
  assert.equal(event.game, 'roulette');
  assert.equal(event.variant, 'european-single-zero');
  for (const field of Object.keys(scope)) assert.equal(event[field], scope[field]);
  assert.match(event.eventId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Date(event.occurredAt).toISOString(), event.occurredAt);
  assert.ok(Date.parse(event.occurredAt) >= before && Date.parse(event.occurredAt) <= Date.now());
  assert.deepEqual(event.outcome, { number: 0, color: 'green' });
  assert.deepEqual(JSON.parse(JSON.stringify(event)), event);
  assert.throws(() => { event.roomId = 'other-room'; }, TypeError);
  assert.throws(() => { event.outcome.number = 10; }, TypeError);
  assert.throws(() => { event.rng.receipt = 'f'.repeat(64); }, TypeError);
  assert.equal(verifyJournal([event.rng]).verified, true);
});

test('repeated numbers are legal and each call draws anew, with no hidden round cache', () => {
  const { calls, port } = counted(forced(17));
  const first = createSpinResult(scope, { random: port });
  const second = createSpinResult(scope, { random: port });
  const otherRoom = createSpinResult({ ...scope, operatorId: 'other-operator', roomId: 'other-room' }, { random: port });
  assert.deepEqual(first.outcome, second.outcome);
  assert.deepEqual(first.outcome, otherRoom.outcome);
  assert.notEqual(first.eventId, second.eventId);
  assert.equal(otherRoom.operatorId, 'other-operator');
  assert.equal(otherRoom.roomId, 'other-room');
  assert.equal(calls.rng, 3);
});

test('invalid scope and outcome-control fields fail before consuming entropy', () => {
  const { calls, port } = counted({ rng() { throw Error('must not draw'); }, uuid() { throw Error('must not create event'); } });
  for (const context of [undefined, null, [], 'room', 123]) {
    assert.throws(() => createSpinResult(context, { random: port }), TypeError);
  }
  for (const field of Object.keys(scope)) {
    for (const value of [undefined, null, '', ' room', 'room ', 'a/b', 'a\nb', 'å', 'x'.repeat(101), 1, {}]) {
      assert.throws(() => createSpinResult({ ...scope, [field]: value }, { random: port }), TypeError);
    }
  }
  for (const field of ['seed', 'number', 'outcome', 'weights', 'variant']) {
    assert.throws(() => createSpinResult({ ...scope, [field]: 0 }, { random: port }), /Unknown roulette context field/);
  }
  assert.throws(() => createSpinResult(scope, { random: {} }), /game-rng random port/);
  assert.deepEqual(calls, { rng: 0, uuid: 0 });
});

test('valid boundary-length IDs and existing ID punctuation are preserved', () => {
  const input = { operatorId: 'a', roomId: 'r'.repeat(100), roundId: 'round.1:part_2-3' };
  const event = createSpinResult(input, { random: forced(36) });
  for (const field of Object.keys(input)) assert.equal(event[field], input[field]);
});

test('entropy failure and unverifiable draws abort without emitting an event or falling back', () => {
  const failure = new Error('entropy unavailable');
  const failing = counted({ rng() { throw failure; }, uuid() { throw Error('must not create event'); } });
  assert.throws(() => createSpinResult(scope, { random: failing.port }), error => error === failure);
  assert.equal(failing.calls.uuid, 0);
  // A generator that is not game-rng, or that draws without a journal entry, is refused.
  const fake = counted({ rng: () => ({ mode: 'secure', rouletteSpin: () => ({ index: 7, pocket: 7 }) }), uuid() { throw Error('must not create event'); } });
  assert.throws(() => createSpinResult(scope, { random: fake.port }), /verifiable game-rng journal entry/);
  assert.equal(fake.calls.uuid, 0);
  const silent = { rng: () => createRng({ mode: 'replay', samples: [7], allowDeterministic: true }), uuid() { throw Error('must not create event'); } };
  assert.throws(() => createSpinResult(scope, { random: silent }), /verifiable game-rng journal entry/);
});

test('the production port draws from the secure source and its receipt verifies', () => {
  const event = createSpinResult(scope);
  assert.deepEqual(event.outcome, describePocket(event.outcome.number));
  assert.equal(event.rng.mode, 'secure');
  assert.equal(event.rng.outcome.pocket, event.outcome.number);
  assert.equal(verifyJournal([event.rng]).verified, true);
});
