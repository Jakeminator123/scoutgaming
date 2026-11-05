// Every game-deciding draw in the engine goes through packages/game-rng (docs/games/RNG.md):
// the production port refuses seeds, a seed reproduces shoes and pockets only in test mode,
// recorded words replay to the same outcome and receipt, and each outcome receipt is bound
// to its round id with a verifiable chain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RNG_VERSION, chainOf, createRng, genesisOf, verifyJournal } from '../../packages/game-rng/index.mjs';
import { secureRandom } from '../../services/game/games/secure-random.mjs';
import { newGame, step } from '../../services/game/games/blackjack/core.mjs';
import { RANKS, SUITS } from '../../services/game/games/blackjack/round.mjs';
import { digest, replayShuffle, verifyShoe } from '../../services/game/games/blackjack/shoe-proof.mjs';
import { OUTCOME_LOG, command as nativeCommand, newGame as newNativeGame } from '../../services/game/games/blackjack/native/shoe-game.mjs';
import { createSpinResult } from '../../services/game/games/roulette/index.mjs';
import { newRoom, roomCommand } from '../../services/game/games/roulette/room.mjs';
import { createTableCoordinator } from '../../services/game/games/blackjack/table/coordinator.mjs';
import { SHOE_RESERVE_POLICY } from '../../packages/shared/blackjack-shoe-rules.mjs';
import { createMemoryTableStore } from '../fixtures/blackjack/table-memory-store.mjs';
import { seededRandom } from '../fixtures/game-random.mjs';

const ONE_BOX = [{ main: 10, pp: 0, tp: 0 }, ...Array.from({ length: 6 }, () => ({ main: 0, pp: 0, tp: 0 }))];
const deck = (serial = true) => {
  const cards = [];
  for (let d = 0; d < 8; d++) for (const s of SUITS) for (const r of RANKS) cards.push(serial ? { r, s, serial: cards.length + 1 } : { r, s });
  return cards;
};
// Plays V3 rounds with fixed decisions: insurance declined, stand on every hand.
function playV3(random, rounds) {
  let { state, events } = newGame({ random });
  const log = [...events];
  const send = command => {
    const funding = { available: 1e6, reserved: { stake: command.op === 'start' ? { 0: 10 } : {}, insurance: {} } };
    const out = step(state, command, {}, { random, funding });
    state = out.state; log.push(...out.events);
    return out;
  };
  for (let i = 0; i < rounds; i++) {
    send({ op: 'start', bets: ONE_BOX });
    if (state.round.phase === 'insurance') send({ op: 'insurance', take: false, roundId: state.roundId });
    while (state.round.phase === 'decisions') {
      const r = state.round;
      send({ op: 'act', action: 'stand', roundId: state.roundId, turnSeq: state.turnSeq, handIndex: r.active, box: r.hands[r.active].box });
    }
    send({ op: 'collect', roundId: state.roundId });
  }
  return { state, log };
}

test('the production port is secure only: it refuses every seed, sample and deterministic flag', () => {
  assert.throws(() => secureRandom({ seed: 'lab' }), /takes no seed/);
  const port = secureRandom();
  for (const option of [{ seed: 'lab' }, { samples: [1] }, { allowDeterministic: true }, { mode: 'seeded' }]) {
    assert.throws(() => port.rng(option), TypeError, JSON.stringify(option));
  }
  assert.equal(port.rng().mode, 'secure');
  assert.throws(() => createRng({ mode: 'secure', seed: 'lab' }), /Secure mode takes no seed/);
  assert.throws(() => createRng({ mode: 'seeded', seed: 'lab' }), /allowDeterministic/);
  assert.throws(() => createRng({ mode: 'replay', samples: [1] }), /allowDeterministic/);
  // A production shoe names its source; a deterministic one could never pass as secure.
  const { state } = newGame({ random: port });
  assert.equal(state.shoe.proof.rng.mode, 'secure');
  assert.equal(state.shoe.proof.rng.seedHash, undefined);
  assert.equal(state.shoe.proof.rng.rngVersion, RNG_VERSION);
});

test('the same seed in deterministic mode gives the same shoes and outcomes; another seed does not', () => {
  const a = playV3(seededRandom('lab-seed'), 6), b = playV3(seededRandom('lab-seed'), 6), c = playV3(seededRandom('other-seed'), 6);
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.log, a.log);
  assert.equal(a.state.shoe.proof.rng.mode, 'seeded');
  assert.match(a.state.shoe.proof.rng.seedHash, /^[a-f0-9]{64}$/);
  assert.notDeepEqual(c.state.shoe.cards, a.state.shoe.cards);
  // Native table and roulette draw through the same port.
  const native = seed => {
    const g = newNativeGame();
    nativeCommand(g, { op: 'state' }, 0, { random: seededRandom(seed) });
    return g.shoe;
  };
  assert.deepEqual(native('lab-seed').cards, native('lab-seed').cards);
  assert.notDeepEqual(native('other-seed').cards, native('lab-seed').cards);
  const pockets = seed => {
    const random = seededRandom(seed);
    return Array.from({ length: 20 }, (_, i) => createSpinResult({ operatorId: 'lab', roomId: 'r', roundId: `round-${i}` }, { random }).outcome.number);
  };
  assert.deepEqual(pockets('lab-seed'), pockets('lab-seed'));
  assert.notDeepEqual(pockets('other-seed'), pockets('lab-seed'));
});

test('recorded words replay a secure shoe, native shoe and pocket to the same outcome and receipt', () => {
  const replay = (samples, operation) => {
    let entry = null;
    const result = operation(createRng({ mode: 'replay', samples, allowDeterministic: true, recordSamples: true, journal: e => { entry = e; } }));
    return { result, entry };
  };
  // V3: proof.samples are the shoe proof's transcript and the game-rng journal's words.
  const { state } = newGame({ random: secureRandom() }), proof = state.shoe.proof;
  const v3 = replay(proof.samples, rng => rng.shuffle(deck()));
  assert.equal(v3.entry.receipt, proof.rng.receipt, 'same receipt from the recorded words alone');
  assert.deepEqual(v3.result.slice(0, 415), state.shoe.cards);
  assert.deepEqual(v3.result[415], proof.draws[0].card, 'the burn card is the last word of the order');
  assert.deepEqual([...replayShuffle(proof.samples)].reverse(), v3.result, 'game-rng and the shoe proof agree');
  // Native: the stored words and receipt replay the same way.
  const g = newNativeGame();
  nativeCommand(g, { op: 'state' }, 0);
  const native = replay(g.shoe.samples, rng => rng.shuffle(deck()));
  assert.equal(native.entry.receipt, g.shoe.rng.receipt);
  assert.deepEqual(native.result.slice(0, 415).map(({ r, s }) => ({ r, s })), g.shoe.cards, 'saved native cards keep { r, s }');
  assert.notEqual(replay(g.shoe.samples, rng => rng.shuffle(deck(false))).entry.receipt, g.shoe.rng.receipt, 'the receipt covers serial');
  // Roulette: the event carries its words.
  const event = createSpinResult({ operatorId: 'lab', roomId: 'r', roundId: 'round-1' });
  const spin = replay([...event.rng.samples], rng => rng.rouletteSpin(Array.from({ length: 37 }, (_, n) => n)));
  assert.equal(spin.result.pocket, event.outcome.number);
  assert.equal(spin.entry.receipt, event.rng.receipt);
});

test('blackjack outcome receipts carry the round id, verify their chain and stay private until the shoe closes', () => {
  const random = seededRandom('receipt'), { state: opened, events } = newGame({ random });
  const receipt = opened.shoe.proof.rng;
  assert.deepEqual(events[0].payload.rng, receipt, 'shoe.opened records the shuffle receipt');
  const start = step(opened, { op: 'start', bets: ONE_BOX }, {}, { random, funding: { available: 100, reserved: { stake: { 0: 10 }, insurance: {} } } });
  const engine = start.events.find(e => e.type === 'engine.start');
  assert.equal(engine.roundId, start.state.roundId);
  assert.match(engine.roundId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(engine.payload.rng, receipt, 'the round names the receipt of the shoe it draws from');
  assert.ok(!JSON.stringify([start.publicEvents, start.view]).includes(receipt.receipt), 'players do not see an open shoe receipt');
  // The chain: one journal entry from genesis; verifyJournal recomputes receipt and chain.
  const outcome = [...replayShuffle(opened.shoe.proof.samples)].reverse();
  assert.equal(receipt.chain, chainOf(genesisOf(receipt.mode, receipt.seedHash), receipt.receipt));
  assert.deepEqual(verifyJournal([{ ...receipt, outcome }]), { verified: true, entries: 1, receipt: receipt.chain, problems: [] });
  const swapped = [...outcome]; [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  assert.equal(verifyJournal([{ ...receipt, outcome: swapped }]).verified, false, 'another order fails the receipt');
});

test('a closed shoe proves its game-rng receipt; a changed receipt fails verification', () => {
  const { state, log } = playV3(seededRandom('closing'), 90);
  const closed = log.find(e => e.type === 'shoe.closed');
  assert.ok(closed, 'the cut card closed the first shoe');
  const commandDraws = log.filter(e => e.type.startsWith('engine.') && e.payload.shoeId === closed.payload.shoeId).flatMap(e => e.payload.draws);
  const proof = { ...closed.payload.proof, commandDraws };
  const closing = proofValue => ({ status: 'verified', proofDigest: digest(proofValue), reason: proofValue.reason, policy: SHOE_RESERVE_POLICY, boxes: 1 });
  const verified = verifyShoe(proof, proof.commitment, closing(proof));
  assert.equal(verified.status, 'verified');
  assert.ok(verified.checks.some(c => c.name === 'game-rng receipt matches the replayed shuffle' && c.pass));
  const tampered = { ...proof, rng: { ...proof.rng, receipt: 'f'.repeat(64) } };
  assert.equal(verifyShoe(tampered, proof.commitment, closing(tampered)).status, 'failed');
  assert.notEqual(state.shoe.id, proof.shoeId);
});

test('the coordinator writes the receipt into the audit chain with the round id, never into the public outbox', async () => {
  const store = createMemoryTableStore();
  store.test.fund('kevin', 1000);
  const clock = { now: () => 100000 }, table = createTableCoordinator({ store, clock, random: seededRandom('audit') });
  let n = 0;
  const snap = () => table.snapshot('party', 'kevin');
  const send = (op, extra = {}) => table.command({ actorId: 'kevin' }, { roomId: 'party', op, commandId: `c${++n}`, ...extra });
  const before = await snap();
  await send('join', { seats: [0], seatGens: { 0: before?.seatGen[0] ?? 0 }, memberGen: before?.me.memberGen ?? 0 });
  await send('bet', { seat: 0, field: 'main', chip: 25, windowId: (await snap()).windowId });
  await send('ready', { windowId: (await snap()).windowId });
  const roundId = (await snap()).roundId, audit = store.test.audit();
  const opened = audit.find(row => row.type === 'shoe.opened'), start = audit.find(row => row.type === 'engine.start');
  const receipt = JSON.parse(opened.payload).rng;
  assert.equal(receipt.op, 'shuffle');
  assert.equal(start.round_id ?? start.roundId, roundId);
  assert.deepEqual(JSON.parse(start.payload).rng, receipt);
  assert.equal((await store.audit.verifyChain()).ok, true, 'the receipts sit inside the verified audit hash chain');
  assert.ok(!JSON.stringify(store.test.outbox()).includes(receipt.receipt), 'the outbox to players has no open shoe receipt');
});

test('a roulette round keeps its outcome receipt with the round id', () => {
  const state = newRoom(), random = seededRandom('roulette-receipt');
  const result = roomCommand(state, { op: 'spin', requestId: '00000000-0000-4000-8000-000000000001', version: 0, bets: [{ id: 'red', amount: 5 }] }, 100, { random });
  const { event } = result.round;
  assert.equal(event.roundId, result.round.id);
  assert.equal(event.rng.mode, 'seeded');
  assert.equal(event.rng.outcome.pocket, event.outcome.number);
  assert.equal(verifyJournal([event.rng]).verified, true);
  assert.equal(verifyJournal([{ ...event.rng, outcome: { index: 0, pocket: (event.outcome.number + 1) % 37 } }]).verified, false);
});

test('the native table logs every settled round and every closed shoe so a lab can replay them from the ledger', () => {
  const random = seededRandom('native-outcome-log'), g = newNativeGame(), ledger = [];
  let balance = 1000;
  const send = req => {
    const out = nativeCommand(g, { ...req, version: g.version, requestId: `r${g.version}` }, balance, { random });
    balance += out.delta; ledger.push(...out.log);
    return out.view;
  };
  nativeCommand(g, { op: 'state' }, balance, { random });
  // Two rounds in the first shoe, a third after the cut card, then rounds in a new shoe.
  const play = () => {
    let view = send({ op: 'start', bets: ONE_BOX });
    if (view.round.phase === 'insurance') view = send({ op: 'insurance', take: false });
    while (view.round.phase === 'decisions') view = send({ op: 'act', action: view.round.legalActions.includes('hit') && view.round.hands[view.round.active].cards.length < 3 ? 'hit' : 'stand' });
    send({ op: 'collect' });
  };
  play(); play();
  const first = { ...g.shoe };
  // Skip ahead past the cut card with a consistent tail (draws pop from the end): one more round, then a reshuffle.
  g.shoe.cards = g.shoe.cards.slice(0, 95); g.shoe.dealt = 416 - 95;
  for (let i = 0; i < 6 && ledger.every(row => row.type !== OUTCOME_LOG.shoe); i++) play();
  play();
  const shoes = ledger.filter(row => row.type === OUTCOME_LOG.shoe).map(row => row.meta);
  const rounds = ledger.filter(row => row.type === OUTCOME_LOG.round).map(row => row.meta);
  assert.deepEqual(shoes.map(shoe => shoe.shoeId), [first.id], 'the replaced shoe is logged once, with its words');
  assert.ok(rounds.length >= 4 && rounds.some(round => round.shoeId === g.shoe.id), 'rounds in both shoes are logged');
  // The lab's replay: the closed shoe's words from the ledger, the open shoe's from the table state.
  const words = new Map([...shoes.map(shoe => [shoe.shoeId, shoe]), [g.shoe.id, { rng: g.shoe.rng, samples: g.shoe.samples }]]);
  for (const [shoeId, { rng, samples }] of words) {
    const order = replayShuffle(samples); // order[position - 1], with serial as replayed
    assert.equal(verifyJournal([{ ...rng, outcome: [...order].reverse() }]).verified, true, `receipt of ${shoeId}`);
    const own = rounds.filter(round => round.shoeId === shoeId);
    assert.ok(own.length > 0);
    for (const round of own) {
      assert.deepEqual(round.rng, rng, 'every round names its shoe receipt');
      assert.equal(round.roundId, `${shoeId}:${round.draws[0].position}`);
      assert.ok(!('samples' in round) && !('samples' in round.rng), 'a round row never carries the words');
      round.draws.forEach((draw, i) => {
        assert.equal(draw.position, round.draws[0].position + i, 'a round draws contiguous positions');
        assert.deepEqual({ r: draw.r, s: draw.s }, { r: order[draw.position - 1].r, s: order[draw.position - 1].s }, `${round.roundId} position ${draw.position}`);
      });
      const positions = new Set(round.draws.map(draw => draw.position));
      assert.ok([...round.hands.flatMap(hand => hand.cards), ...round.dealer].every(position => positions.has(position)));
    }
  }
  // Rounds follow each other in the shoe without gaps after the burn (position 1).
  const firstShoe = rounds.filter(round => round.shoeId === first.id);
  assert.equal(firstShoe[0].draws[0].position, 2);
  assert.equal(firstShoe[1].draws[0].position, firstShoe[0].draws.at(-1).position + 1);
  assert.equal(firstShoe.at(-1).draws[0].position, 416 - 95 + 1);
  assert.equal(shoes[0].dealt, firstShoe.at(-1).draws.at(-1).position, 'the closed shoe counts every logged draw');
  // A state read or an idempotent replay of the last request logs nothing.
  assert.deepEqual(nativeCommand(g, { op: 'state' }, balance, { random }).log, []);
  assert.deepEqual(nativeCommand(g, JSON.parse(g.last.input), balance, { random }).log, []);
});

test('verifyJournal over a replayed native shoe matches its receipt: receipt and replay cover { r, s, serial }', () => {
  for (const random of [secureRandom(), seededRandom('native-replay')]) {
    const g = newNativeGame();
    nativeCommand(g, { op: 'state' }, 0, { random });
    const outcome = [...replayShuffle(g.shoe.samples)].reverse();
    assert.ok(outcome.every(card => Object.keys(card).sort().join() === 'r,s,serial'));
    assert.deepEqual(verifyJournal([{ ...g.shoe.rng, outcome }]), { verified: true, entries: 1, receipt: g.shoe.rng.chain, problems: [] }, g.shoe.rng.mode);
    // The same order without serial, or with two cards swapped, is not what the receipt covers.
    assert.equal(verifyJournal([{ ...g.shoe.rng, outcome: outcome.map(({ r, s }) => ({ r, s })) }]).verified, false);
    const swapped = [...outcome]; [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    assert.equal(verifyJournal([{ ...g.shoe.rng, outcome: swapped }]).verified, false);
  }
});

test('production refuses deterministic generators even when one is wired in', t => {
  const previous = process.env.NODE_ENV;
  t.after(() => { if (previous === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous; });
  process.env.NODE_ENV = 'production';
  assert.throws(() => nativeCommand(newNativeGame(), { op: 'state' }, 0, { random: seededRandom('wired') }), /refused in production/);
  assert.throws(() => createSpinResult({ operatorId: 'lab', roomId: 'r', roundId: 'round-1' }, { random: seededRandom('wired') }), /refused in production/);
  const g = newNativeGame();
  nativeCommand(g, { op: 'state' }, 0);
  assert.equal(g.shoe.rng.mode, 'secure', 'the secure port still deals');
});
