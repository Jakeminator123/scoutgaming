import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BlackjackCoreError, CONTRACT_VERSION, SHOE_RULES, newGame, publicView, step } from '../../services/game/games/blackjack/core.mjs';
import { handValue } from '../../services/game/games/blackjack/round.mjs';
import { digest, openProof, replayShuffle, verifyShoe } from '../../services/game/games/blackjack/shoe-proof.mjs';
import { SHOE_RESERVE_POLICY, roundCardReserve } from '../../packages/shared/blackjack-shoe-rules.mjs';
import { secureRandom } from '../../services/game/games/secure-random.mjs';
import { REPLAY_WINDOW, streamRng } from '../fixtures/game-random.mjs';
import { capacityShoeFixture, deterministicRandom } from '../fixtures/blackjack/deterministic-random.mjs';
import { behaviorObservation, moneyObservation } from '../fixtures/blackjack/behavior.mjs';

const EMPTY = { main: 0, pp: 0, tp: 0 };
const ONE_BOX = [{ main: 5, pp: 0, tp: 0 }, ...Array.from({ length: 6 }, () => ({ ...EMPTY }))];
const TWO_BOXES = [{ main: 10, pp: 5, tp: 5 }, { ...EMPTY }, { ...EMPTY }, { main: 25, pp: 0, tp: 2 }, { ...EMPTY }, { ...EMPTY }, { ...EMPTY }];
const code = expected => error => error instanceof BlackjackCoreError && error.code === expected;
const serials = value => JSON.stringify(value).match(/"serial":\d+/g)?.map(s => Number(s.slice(9))) ?? [];
// Simulates the caller's separately trusted, already funded command context.
// Stored/audit consumers must derive this from the authenticated start instead.
const closingFor = (proof,bets) => ({status:'verified',proofDigest:digest(proof),reason:proof.reason,
  policy:SHOE_RESERVE_POLICY,boxes:bets.filter(b=>b.main>0).length});

// What K03 would have reserved before this command (O01-svar 2.5): the exact stake per box
// before start and the exact insurance per accepted box before the insurance decision.
function reservationsFor(state, command) {
  const stake = {}, insurance = {};
  if (command?.op === 'start' && Array.isArray(command.bets)) command.bets.forEach((b, box) => { const n = (b?.main ?? 0) + (b?.pp ?? 0) + (b?.tp ?? 0); if (n > 0) stake[box] = n; });
  if (command?.op === 'insurance' && state.round) for (const h of state.round.hands) {
    if (command.takeBoxes ? command.takeBoxes.includes(h.box) : command.take === true) insurance[h.box] = h.stake / 2;
  }
  return { stake, insurance };
}

// Drives the core like a coordinator: explicit inputs, wallet applied from effects,
// and a check that the caller's state is never mutated.
function table(seed = 'k02', config = {}, random = deterministicRandom(seed)) {
  const opened = newGame({ random });
  const t = { random, config, state: opened.state, log: [...opened.events], publicLog: [...opened.publicEvents], views: [opened.view], wallet: 1000 };
  t.send = (command, funding = { available: t.wallet, reserved: reservationsFor(t.state, command) }) => {
    const before = JSON.stringify(t.state);
    const out = step(t.state, command, t.config, { random: t.random, funding });
    assert.equal(JSON.stringify(t.state), before, 'input state is not mutated');
    t.state = out.state; t.log.push(...out.events); t.publicLog.push(...out.publicEvents); t.views.push(out.view);
    for (const e of out.effects) t.wallet += e.direction === 'debit' ? -e.amount : e.amount;
    return out;
  };
  t.act = action => {
    const r = t.state.round;
    return t.send({ op: 'act', action, roundId: t.state.roundId, turnSeq: t.state.turnSeq, handIndex: r.active, box: r.hands[r.active].box });
  };
  t.complete = () => {
    if (t.state.round.phase === 'insurance') t.send({ op: 'insurance', take: false, roundId: t.state.roundId });
    while (t.state.round.phase === 'decisions') t.act('stand');
    return t.send({ op: 'collect', roundId: t.state.roundId });
  };
  // What Kevin's game-audit sync attaches: every engine.* draw for that shoe, in order.
  t.commandDraws = shoeId => t.log.filter(e => e.type.startsWith('engine.') && e.payload.shoeId === shoeId).flatMap(e => e.payload.draws);
  return t;
}
// Rewrites the top of the shoe (next cards to deal), as Kevin's croupier-shoe test does.
function stack(t, cards) {
  const s = structuredClone(t.state);
  s.shoe.cards.splice(-cards.length, cards.length, ...cards.map(([r, suit]) => ({ r, s: suit })).reverse());
  t.state = s;
}

test('new game commits the shoe before the first draw and exposes only the commitment', () => {
  const t = table();
  assert.equal(t.state.contract, CONTRACT_VERSION);
  assert.equal(t.state.version, 0);
  assert.equal(t.state.shoe.cards.length, 415, 'one face-down burn');
  assert.deepEqual(t.state.shoe.proof.draws.map(d => d.kind), ['burn']);
  const [opened] = t.log;
  assert.equal(opened.type, 'shoe.opened');
  const p = t.state.shoe.proof;
  // The commitment covers only shuffle material, so it is fixed before the burn and every deal.
  assert.equal(p.version, 2);
  assert.equal(opened.payload.policy, SHOE_RESERVE_POLICY);
  assert.equal(opened.payload.commitment, digest({ version: p.version, shoeId: p.shoeId, rules: p.rules, nonce: p.nonce, samples: p.samples, policy: p.policy }));
  assert.equal(t.views[0].shoe.commitment, opened.payload.commitment);
  const text = JSON.stringify([t.views[0], t.publicLog]);
  for (const secret of [p.nonce, '"samples"', '"cards"', '"draws"', '"rng"', p.rng.receipt]) assert.ok(!text.includes(secret));
  assert.deepEqual(opened.payload.rng, p.rng, 'the private audit event carries the shuffle receipt');
  assert.deepEqual(serials(t.views[0]), [], 'burn card and shoe order are private');
});

test('valid round: stake, decisions, exactly one settlement', () => {
  const t = table();
  const started = t.send({ op: 'start', bets: TWO_BOXES });
  assert.deepEqual(started.effects, [
    { kind: 'stake', direction: 'debit', source: 'reservation', box: 0, amount: 20 },
    { kind: 'stake', direction: 'debit', source: 'reservation', box: 3, amount: 27 },
  ]);
  assert.equal(t.wallet, 953);
  assert.equal(t.state.turnSeq, 1);
  assert.match(t.state.roundId, /^[0-9a-f-]{36}$/);
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }), code('ROUND_IN_PROGRESS'));
  if (t.state.round.phase === 'insurance') t.send({ op: 'insurance', take: false, roundId: t.state.roundId });
  while (t.state.round.phase === 'decisions') t.act('stand');
  assert.throws(() => t.send({ op: 'act', action: 'hit', roundId: t.state.roundId, turnSeq: t.state.turnSeq, handIndex: 0, box: 0 }), code('ILLEGAL_ACTION'));
  const settled = structuredClone(t.state.round.hands);
  const collected = t.complete();
  assert.deepEqual(collected.effects, settled.map((h, i) => ({ kind: 'payout', direction: 'credit', box: h.box, hand: i, amount: h.result + h.sideReturn })));
  assert.equal(collected.view.round, null);
  assert.equal(collected.events.at(-1).payload.phase, 'collected');
  assert.throws(() => t.send({ op: 'collect', roundId: t.state.roundId }), code('NO_ACTIVE_ROUND'), 'no second settlement');
  assert.equal(t.log.filter(e => e.type === 'engine.collect').length, 1);
});

test('new main and side stakes require whole chips while a natural still returns half chips', () => {
  const t = table('whole-chip-stakes');
  const before = JSON.stringify(t.state);
  for (const field of ['main', 'pp', 'tp']) for (const value of [5.01, 5.10, 5.5]) {
    const bets = [{ ...ONE_BOX[0], [field]: value }, ...ONE_BOX.slice(1)];
    assert.throws(() => t.send({ op: 'start', bets }), code('INVALID_STAKE'));
    assert.equal(JSON.stringify(t.state), before);
    assert.equal(t.wallet, 1000);
  }
  stack(t, [['A', '♠'], ['9', '♦'], ['K', '♥'], ['8', '♣']]);
  t.send({ op: 'start', bets: ONE_BOX });
  assert.equal(t.wallet, 995);
  assert.equal(t.state.round.phase, 'settled');
  assert.equal(t.complete().effects.find(effect => effect.kind === 'payout').amount, 12.5);
  assert.equal(t.wallet, 1007.5);
});

test('invalid commands are rejected with typed errors and leave state untouched', () => {
  const t = table();
  const bad = bets => () => t.send({ op: 'start', bets });
  assert.throws(bad(ONE_BOX.slice(1)), code('INVALID_BETS'));
  assert.throws(bad(Array.from({ length: 7 }, () => ({ ...EMPTY }))), code('INVALID_BETS'));
  assert.throws(bad([{ main: -5, pp: 0, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_BETS'));
  assert.throws(bad([{ main: 5, pp: -1, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  assert.throws(bad(ONE_BOX.map(b => ({ ...b, main: b.main ? 2001 : 0 }))), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 5.001, pp: 0, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 4, pp: 0, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 5, pp: 0, tp: 0 }, { main: 0, pp: 5, tp: 0 }, ...ONE_BOX.slice(2)]), code('INVALID_STAKE'));
  assert.throws(() => t.send({ op: 'teleport' }), code('UNKNOWN_COMMAND'));
  assert.throws(() => t.send({ op: 'act', action: 'hit' }), code('NO_ACTIVE_ROUND'));
  assert.throws(() => step({ ...t.state, contract: 'other' }, { op: 'start', bets: ONE_BOX }, {}, { random: t.random, funding: { available: 1000, reserved: { stake: { 0: 5 } } } }), code('INVALID_STATE'));
  // Frozen table config, not the command, sets limits.
  t.config = { limits: { min: 10, max: 100, sideMax: 20 } };
  assert.throws(bad(ONE_BOX), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 10, pp: 21, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  // Fixed shoe top: player 6+5, dealer 9 up, so no insurance and the decision phase is always reached.
  stack(t, [['6','♠'],['9','♦'],['5','♥'],['7','♣']]);
  t.send({ op: 'start', bets: [{ main: 100, pp: 20, tp: 0 }, ...ONE_BOX.slice(1)] });
  assert.equal(t.state.version, 1);
  assert.equal(t.state.round.phase, 'decisions');
  assert.throws(() => t.send({ op: 'collect', roundId: 'another-round' }), code('STALE_COMMAND'));
  assert.throws(() => t.send({ op: 'insurance', take: true, roundId: t.state.roundId }), code('INSURANCE_UNAVAILABLE'));
  const r = t.state.round, base = { op: 'act', action: 'stand', roundId: t.state.roundId, turnSeq: t.state.turnSeq, handIndex: r.active, box: r.hands[r.active].box };
  assert.throws(() => t.send({ ...base, turnSeq: base.turnSeq - 1 }), code('STALE_COMMAND'), 'late command for an earlier turn');
  assert.throws(() => t.send({ ...base, box: base.box + 1 }), code('STALE_COMMAND'));
  assert.throws(() => t.send({ ...base, handIndex: base.handIndex + 1 }), code('STALE_COMMAND'));
  assert.throws(() => t.send({ ...base, action: 'surrender' }), code('ILLEGAL_ACTION'));
  assert.throws(() => t.send({ op: 'collect', roundId: t.state.roundId }), code('ROUND_NOT_SETTLED'));
  assert.equal(t.state.version, 1, 'rejected commands leave state untouched');
  // Fixed shoe top with a dealer ace: insurance for a box without a hand is rejected.
  const i = table('invalid-insurance');
  stack(i, [['8','♠'],['A','♦'],['8','♥'],['K','♣']]);
  i.send({ op: 'start', bets: ONE_BOX });
  assert.equal(i.state.round.phase, 'insurance');
  assert.throws(() => i.send({ op: 'insurance', takeBoxes: [4], roundId: i.state.roundId }), code('INSURANCE_UNAVAILABLE'));
  assert.throws(() => i.send({ op: 'act', action: 'stand', roundId: i.state.roundId, turnSeq: i.state.turnSeq, handIndex: 0, box: 0 }), code('ILLEGAL_ACTION'));
});

test('funding: reserved amounts are consumed from reservations, new debits are checked against available', () => {
  // O01: balance 100 with 100 reserved gives available 0; a fully reserved start must still succeed.
  const funded = (stake, available = 0, insurance = {}) => ({ available, reserved: { stake, insurance } });
  const t = table();
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, null), code('FUNDING_REQUIRED'));
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, { available: 1000 }), code('RESERVATION_REQUIRED'), 'available never funds a stake');
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20, 3: 26.99 }, 1000)), code('RESERVATION_INSUFFICIENT'), 'reservation smaller than stake');
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20 }, 1000)), code('RESERVATION_INSUFFICIENT'), 'missing reservation for a staked box');
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20, 3: '27' })), code('INVALID_INPUT'));
  assert.equal(t.state.version, 0);
  const started = t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20, 3: 27 }, 0));
  assert.ok(started.effects.every(e => e.source === 'reservation'));
  assert.ok(!('balance' in t.state) && !('wallet' in t.state) && !('funding' in t.state));

  // Insurance: consumed from the insurance reservation with available 0.
  const ins = table('funding-insurance');
  stack(ins, [['8','♠'],['A','♦'],['8','♥'],['K','♣']]);
  ins.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  const take = { op: 'insurance', takeBoxes: [0], roundId: ins.state.roundId };
  assert.throws(() => ins.send(take, { available: 1000, reserved: { stake: { 0: 5 } } }), code('RESERVATION_REQUIRED'), 'available never funds insurance');
  assert.throws(() => ins.send(take, funded({ 0: 5 }, 1000)), code('RESERVATION_INSUFFICIENT'), 'a stake reservation never funds insurance');
  assert.throws(() => ins.send(take, funded({}, 1000, { 0: 2.49 })), code('RESERVATION_INSUFFICIENT'));
  assert.deepEqual(ins.send(take, funded({}, 0, { 0: 2.5 })).effects, [{ kind: 'insurance', direction: 'debit', source: 'reservation', box: 0, hand: 0, amount: 2.5 }]);
  // Declining insurance needs no funding at all.
  const dec = table('funding-insurance');
  stack(dec, [['8','♠'],['A','♦'],['8','♥'],['K','♣']]);
  dec.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  assert.deepEqual(dec.send({ op: 'insurance', takeBoxes: [], roundId: dec.state.roundId }, null).effects, []);

  // Double: a new debit against available, never against a reservation.
  const d = table('funding-double');
  stack(d, [['6','♠'],['9','♦'],['5','♥'],['7','♣']]);
  d.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  assert.equal(d.state.round.phase, 'decisions');
  const dbl = { op: 'act', action: 'double', roundId: d.state.roundId, turnSeq: d.state.turnSeq, handIndex: 0, box: 0 };
  assert.throws(() => d.send(dbl, null), code('FUNDING_REQUIRED'));
  assert.throws(() => d.send(dbl, { reserved: { stake: { 0: 5 } } }), code('AVAILABLE_REQUIRED'), 'a reservation never funds a double');
  assert.throws(() => d.send(dbl, funded({ 0: 1000 }, 4.99)), code('INSUFFICIENT_BALANCE'));
  assert.throws(() => d.send(dbl, funded({}, '1000')), code('AVAILABLE_REQUIRED'));
  assert.deepEqual(d.send(dbl, funded({}, 5)).effects, [{ kind: 'double', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);

  // Split: same rule as double.
  const sp = table('funding-split');
  stack(sp, [['8','♠'],['6','♦'],['8','♥'],['10','♣'],['3','♦'],['2','♣']]);
  sp.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  const split = { op: 'act', action: 'split', roundId: sp.state.roundId, turnSeq: sp.state.turnSeq, handIndex: 0, box: 0 };
  assert.throws(() => sp.send(split, funded({ 0: 5 }, 4.99)), code('INSUFFICIENT_BALANCE'));
  assert.deepEqual(sp.send(split, funded({}, 5)).effects, [{ kind: 'split', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);

  // A zero-cost stand needs no funding.
  const st = table('funding-stand');
  stack(st, [['6','♠'],['9','♦'],['5','♥'],['7','♣']]);
  st.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  assert.deepEqual(st.send({ op: 'act', action: 'stand', roundId: st.state.roundId, turnSeq: st.state.turnSeq, handIndex: 0, box: 0 }, null).effects, []);
});

test('hidden hole card and future cards never reach the public view or public events', () => {
  const t = table('hidden');
  for (let round = 0; round < 40; round++) {
    t.send({ op: 'start', bets: TWO_BOXES });
    while (t.state.round.phase === 'insurance' || t.state.round.phase === 'decisions') {
      const hole = t.state.round.holeCard, view = t.views.at(-1), privateSerials = new Set([hole.serial, ...t.state.shoe.cards.map(c => c.serial), t.state.shoe.proof.draws[0].card.serial]);
      assert.ok(serials(view).every(s => !privateSerials.has(s)), 'no hole, burn or future card in view');
      assert.ok(!JSON.stringify(view).includes('holeCard'));
      assert.equal(view.round.holeDraw, hole.shoeDraw, 'only the draw position of the hole card is public');
      assert.ok(serials(t.publicLog.at(-1)).every(s => !privateSerials.has(s)), 'engine draws are hidden until settlement');
      if (t.state.round.phase === 'insurance') t.send({ op: 'insurance', take: round % 2 === 0, roundId: t.state.roundId });
      else t.act(handValue(t.state.round.hands[t.state.round.active].cards).total < 13 ? 'hit' : 'stand');
    }
    // Once settled, the hole card is part of the dealer hand.
    assert.ok(serials(t.state.round.dealer).includes(t.state.round.holeCard.serial));
    t.send({ op: 'collect', roundId: t.state.roundId });
  }
  const privateEngine = t.log.find(e => e.type === 'engine.start' && e.payload.phase !== 'settled');
  assert.ok(privateEngine.payload.draws.every(d => typeof d.card === 'object'), 'audit events keep the private draws');
});

test('shoe transition: no mid-round shuffle, closed proof only after cut, new commitment before new draws', () => {
  const t = table('transition');
  const first = t.state.shoe.id, nonce = t.state.shoe.proof.nonce;
  let rounds = 0;
  while (!t.state.shoe.cutReached) {
    t.send({ op: 'start', bets: ONE_BOX });
    assert.equal(t.state.shoe.id, first, 'same shoe for every round before the cut, including the round that crosses it');
    assert.ok(!JSON.stringify(t.log).includes(nonce) && !t.log.some(e => e.type === 'shoe.closed'), 'no early reveal');
    t.complete(); rounds++;
    assert.equal(t.state.shoe.cards.length + t.state.shoe.dealt, SHOE_RULES.total, 'card conservation');
  }
  assert.ok(rounds > 10 && t.state.shoe.dealt >= SHOE_RULES.cutAfter);
  assert.ok(!JSON.stringify([t.views, t.publicLog]).includes(nonce), 'nonce private until close');
  const out = t.send({ op: 'start', bets: ONE_BOX });
  assert.deepEqual(out.events.map(e => e.type), ['shoe.closed', 'shoe.opened', 'engine.start']);
  assert.equal(out.view.shuffled, true);
  const [closed, opened, engine] = out.events;
  assert.equal(closed.payload.shoeId, first);
  assert.equal(closed.payload.proof.nonce, nonce);
  assert.notEqual(opened.payload.shoeId, first);
  assert.equal(engine.payload.shoeId, opened.payload.shoeId);
  assert.ok(engine.payload.draws.every(d => d.position > 1), 'new burn is not a command draw');
  assert.equal(t.state.shoe.cards.length + t.state.shoe.dealt, SHOE_RULES.total);
  assert.ok(t.state.shoe.dealt < 20);
  assert.equal(closed.payload.proof.reason, 'cut-card');
  assert.deepEqual(Object.keys(closed.payload.proof), ['version','shoeId','rules','nonce','samples','draws','policy','commitment','rng','closed','reason','remaining']);
  assert.equal(JSON.stringify(closed.payload.proof.rules), '{"decks":8,"cutAfter":312,"total":416,"burn":1}');
  const proof = { ...closed.payload.proof, commandDraws: t.commandDraws(first) };
  assert.equal(verifyShoe(proof, t.log[0].payload.commitment).status, 'incomplete');
  assert.equal(verifyShoe(proof, t.log[0].payload.commitment,closingFor(proof,ONE_BOX)).status, 'verified');
});

test('tampered nonce, draw, remaining shoe or action log fail verification', () => {
  const t = table('tamper');
  while (!t.state.shoe.cutReached) { t.send({ op: 'start', bets: ONE_BOX }); t.complete(); }
  const commitment = t.log[0].payload.commitment, shoeId = t.state.shoe.id;
  const closed = t.send({ op: 'start', bets: ONE_BOX }).events[0].payload.proof;
  const proof = { ...closed, commandDraws: t.commandDraws(shoeId) };
  const closing=closingFor(proof,ONE_BOX);
  assert.equal(verifyShoe(proof, commitment,closing).status, 'verified');
  const failed = (mutate, check) => {
    const copy = structuredClone(proof); mutate(copy);
    const result = verifyShoe(copy, commitment,closing);
    assert.equal(result.status, 'failed');
    assert.equal(result.checks.find(c => c.name === check)?.pass, false, check);
  };
  failed(p => { p.nonce = p.nonce.slice(0, -1) + (p.nonce.endsWith('0') ? '1' : '0'); }, 'Opening commitment');
  failed(p => { p.samples[0] = (p.samples[0] + 1) % 0x100000000; }, 'Opening commitment');
  failed(p => { [p.draws[5].card, p.draws[6].card] = [p.draws[6].card, p.draws[5].card]; }, 'Contiguous draws match RNG order');
  failed(p => { [p.remaining[0], p.remaining[1]] = [p.remaining[1], p.remaining[0]]; }, 'Unused cards match remaining shoe');
  failed(p => { p.remaining.pop(); }, 'Complete accounting');
  failed(p => { p.commandDraws.pop(); }, 'Action log matches every dealt card');
  failed(p => { p.rules = { cutAfter: 312, decks: 8, total: 416, burn: 1 }; }, 'Eight decks / 416 cards / one burn / cut at 312');
  assert.equal(verifyShoe(proof, 'f'.repeat(64)).status, 'failed', 'a different stored commitment is rejected');
});

test('same explicit inputs reproduce outcome and public events; other randomness varies', () => {
  const run = seed => {
    const t = table(seed);
    for (let i = 0; i < 8; i++) { t.send({ op: 'start', bets: TWO_BOXES }); t.complete(); }
    return t;
  };
  const a = run('seed-a'), b = run('seed-a'), c = run('seed-b');
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.log, a.log);
  assert.deepEqual(b.publicLog, a.publicLog);
  assert.deepEqual(b.views, a.views);
  assert.equal(b.wallet, a.wallet);
  assert.notEqual(c.state.shoe.proof.commitment, a.state.shoe.proof.commitment);
  assert.notDeepEqual(c.state.shoe.cards, a.state.shoe.cards);
  assert.notDeepEqual(c.publicLog, a.publicLog);
});

test('randomness, ids and nonce come only from explicit inputs; production adapter uses crypto', t => {
  assert.throws(() => newGame({}), code('INPUTS_REQUIRED'));
  assert.throws(() => newGame(), code('INPUTS_REQUIRED'));
  const g = table();
  assert.throws(() => step(g.state, { op: 'start', bets: ONE_BOX }, {}, { funding: { available: 1000, reserved: { stake: { 0: 5 } } } }), code('INPUTS_REQUIRED'));
  // A generator that is not game-rng, or whose draw has no verifiable journal entry, is refused.
  const unjournaled = { ...deterministicRandom('x'), rng: () => ({ mode: 'secure', shuffle: items => [...items] }) };
  assert.throws(() => newGame({ random: unjournaled }), code('INVALID_INPUT'));
  assert.throws(() => newGame({ random: { ...deterministicRandom('x'), rng: () => ({ mode: 'other', shuffle: items => [...items] }) } }), code('INVALID_INPUT'));
  const stuck = streamRng(() => Array(REPLAY_WINDOW).fill(0xFFFFFFFF), () => {});
  assert.throws(() => newGame({ random: { ...deterministicRandom('x'), rng: stuck } }), code('INVALID_INPUT'), 'a stuck source cannot loop forever');
  assert.throws(() => newGame({ random: { ...deterministicRandom('x'), nonce: () => 'short' } }), code('INVALID_INPUT'));
  // Ambient clock and randomness are never read by the core.
  for (const [object, name] of [[Math, 'random'], [Date, 'now'], [globalThis.crypto, 'getRandomValues'], [globalThis.crypto, 'randomUUID'], [globalThis, 'setTimeout'], [globalThis, 'fetch']]) {
    t.mock.method(object, name, () => { throw Error(`ambient ${name} used`); });
  }
  const pure = table('ambient');
  for (let i = 0; i < 3; i++) { pure.send({ op: 'start', bets: TWO_BOXES }); pure.complete(); }
  t.mock.restoreAll();
  // Production adapter: valid outputs, two adapters never share a shoe.
  const one = newGame({ random: secureRandom() }), two = newGame({ random: secureRandom() });
  assert.notEqual(one.state.shoe.proof.commitment, two.state.shoe.proof.commitment);
  assert.equal(one.state.shoe.cards.length, 415);
});

test('split, double and insurance consume the exact stake and settle once', () => {
  const t = table('stacked');
  stack(t, [['8','♠'],['6','♦'],['8','♥'],['10','♣'],['3','♦'],['2','♣'],['9','♦'],['K','♥'],['5','♠']]);
  t.send({ op: 'start', bets: ONE_BOX });
  assert.equal(t.wallet, 995);
  assert.deepEqual(t.act('split').effects, [{ kind: 'split', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);
  assert.equal(t.state.shoe.dealt, 7); assert.equal(t.wallet, 990); assert.equal(t.state.round.hands.length, 2);
  t.act('hit'); t.act('stand');
  assert.deepEqual(t.act('double').effects, [{ kind: 'double', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);
  assert.equal(t.state.shoe.dealt, 10); assert.equal(t.wallet, 985); assert.equal(t.state.round.phase, 'settled');
  t.send({ op: 'collect', roundId: t.state.roundId });
  assert.equal(t.state.round.boxes[0].sideReturn, t.state.round.hands[0].sideReturn);

  const i = table('insurance');
  stack(i, [['8','♠'],['A','♦'],['8','♥'],['K','♣']]);
  const started = i.send({ op: 'start', bets: ONE_BOX });
  assert.equal(started.view.round.dealer.length, 1);
  assert.deepEqual(i.send({ op: 'insurance', takeBoxes: [0], roundId: i.state.roundId }).effects, [{ kind: 'insurance', direction: 'debit', source: 'reservation', box: 0, hand: 0, amount: 2.5 }]);
  assert.equal(i.wallet, 992.5); assert.equal(i.state.round.dealer.length, 2);
  i.send({ op: 'collect', roundId: i.state.roundId });
  assert.equal(i.wallet, 1000);
});

test('mid-round shoe exhaustion fails without a quiet replacement', () => {
  const t = table();
  stack(t, [['5','♠'], ['6','♦'], ['6','♥'], ['10','♣']]);
  t.send({ op: 'start', bets: ONE_BOX });
  const s = structuredClone(t.state); s.shoe.cards = []; t.state = s;
  assert.throws(() => t.act('hit'), code('SHOE_EXHAUSTED'));
  assert.equal(publicView(t.state).shoe.remaining, 0);
});

test('public eight-deck reserve bounds all supported box counts', () => {
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => roundCardReserve(i + 1)), [80,114,141,164,184,202,219]);
  for (const invalid of [0,8,-1,1.5,NaN,'7',null]) assert.throws(() => roundCardReserve(invalid), RangeError);
  // Independent rank inventory: the first forbidden count always exceeds the
  // public point budget (four hands at <=30 per box, S17 dealer at <=26).
  const inventory = Array.from({ length: 9 }, (_, i) => Array(32).fill(i + 1)).flat().concat(Array(128).fill(10));
  for (let boxes = 1; boxes <= 7; boxes++) {
    const n = roundCardReserve(boxes), budget = boxes * 120 + 26;
    assert.ok(inventory.slice(0, n).reduce((a,b) => a+b, 0) <= budget);
    assert.ok(inventory.slice(0, n+1).reduce((a,b) => a+b, 0) > budget);
  }
});

function consumed(t, remaining) {
  while (t.state.shoe.cards.length > remaining) {
    const shoe = t.state.shoe, card = shoe.cards.pop();
    shoe.proof.draws.push({ position: ++shoe.dealt, kind: 'deal', card });
    shoe.cutReached = shoe.dealt >= SHOE_RULES.cutAfter;
  }
}

test('reserve uses funded boxes and public count: exact minimum survives, one below closes; no hidden-order lookahead', () => {
  for (const boxes of [2,3,4,5,6,7]) for (const deficit of [0,1]) for (const seed of ['reserve-a','reserve-b']) {
    const t = table(seed), minimum = roundCardReserve(boxes), id = t.state.shoe.id;
    consumed(t, minimum - deficit);
    const bets = ONE_BOX.map((b,i) => ({ ...b, main: i < boxes ? 5 : 0 }));
    const out = t.send({ op: 'start', bets });
    assert.equal(out.view.shuffled, Boolean(deficit));
    assert.equal(t.state.shoe.id === id, !deficit);
    if (deficit) {
      const p = out.events[0].payload.proof;
      assert.equal(p.reason, 'round-reserve');
      assert.deepEqual(p.reserve, { policy: SHOE_RESERVE_POLICY, boxes, minimum });
      const proof={...p,commandDraws:p.draws.slice(1)};
      assert.equal(verifyShoe(proof,proof.commitment,closingFor(proof,bets)).status, 'verified');
    }
  }
});

test('full legal shoe: 77 completed rounds then seven funded boxes replace the 107-card reserve before dealing', () => {
  const t = table('capacity', {}, capacityShoeFixture().random()), first = t.state.shoe.id;
  for (let i = 0; i < 77; i++) { t.send({ op: 'start', bets: ONE_BOX }); t.complete(); }
  assert.equal(t.state.shoe.dealt, 309); assert.equal(t.state.shoe.cards.length, 107);
  assert.equal(t.state.shoe.cutReached, false); assert.equal(t.state.shoe.id, first);
  const start = t.send({ op: 'start', bets: ONE_BOX.map(() => ({ main: 5, pp: 0, tp: 0 })) });
  const proof = { ...start.events[0].payload.proof, commandDraws: t.commandDraws(first) };
  assert.equal(proof.reason, 'round-reserve'); assert.equal(proof.reserve.minimum, 219);
  assert.equal(verifyShoe(proof, t.log[0].payload.commitment,closingFor(proof,ONE_BOX.map(()=>({main:5})))).status, 'verified');
  assert.deepEqual(start.events.map(e => e.type), ['shoe.closed','shoe.opened','engine.start']);
  const id = t.state.shoe.id; t.complete();
  assert.equal(t.state.shoe.id, id); assert.equal(t.state.paid, true);
  assert.equal(t.state.shoe.cards.length + t.state.shoe.dealt, 416);
});

test('insufficient reservation cannot replace a low-reserve shoe or consume randomness', () => {
  const t = table('fund-before-reserve'); consumed(t, 218);
  const before = structuredClone(t.state);
  t.random = { rng() { throw Error('must not shuffle'); }, nonce() { throw Error('must not open'); }, uuid() { throw Error('must not allocate'); } };
  assert.throws(() => t.send({ op:'start',bets:ONE_BOX.map(() => ({main:5,pp:0,tp:0})) },
    {available:1000,reserved:{stake:{},insurance:{}}}), code('RESERVATION_INSUFFICIENT'));
  assert.deepEqual(t.state,before);
});

test('v1 open shoes adopt reserve closure without rewriting commitments; policy, reason and accounting are verified', () => {
  for (const version of [1,2]) {
    const t = table('legacy-reserve');
    if (version === 1) {
      const p = t.state.shoe.proof;
      t.state.shoe.proof = { ...openProof(p.shoeId, p.rules, p.samples, p.nonce), draws: p.draws };
    }
    consumed(t, 107);
    const commitment = t.state.shoe.proof.commitment;
    const p = t.send({ op: 'start', bets: ONE_BOX.map(() => ({ main: 5, pp: 0, tp: 0 })) }).events[0].payload.proof;
    const proof = { ...p, commandDraws: p.draws.slice(1) };
    assert.equal(proof.version, version); assert.equal(proof.commitment, commitment);
    const closing=closingFor(proof,ONE_BOX.map(()=>({main:5})));
    assert.equal(verifyShoe(proof, commitment).status, 'incomplete');
    assert.equal(verifyShoe(proof, commitment,closing).status, 'verified');
    for (const change of [x => x.reserve.minimum++, x => x.reserve.boxes--, x => x.reserve.policy='unknown',
      x => {x.reserve.boxes=6;x.reserve.minimum=202;},
      x => x.reason='cut-card', x => x.remaining.pop(), x => x.commandDraws.pop(), x => x.policy='unknown']) {
      const bad = structuredClone(proof); change(bad);
      assert.equal(verifyShoe(bad, commitment,closing).status, 'failed');
    }
  }
});

// These vectors come from the historical sourceBlobs in the fixture, not the
// implementation under test. The old raw-state trace authenticated that capture;
// only explicit behavioral observations constrain the current implementation.
const migration = JSON.parse(readFileSync(new URL('../fixtures/blackjack/regression.json', import.meta.url)));
const policyVector = JSON.parse(readFileSync(new URL('../fixtures/blackjack/reserve-policy.json', import.meta.url)));

test('historical v1 commitments and closed-proof bytes remain exactly verifiable', () => {
  const random = deterministicRandom(migration.seed), proofs = [];
  for (let i = 0; i < migration.proofs.length; i++) {
    const samples = [];
    for (let n = 416; n > 1; n--) {
      const max = Math.floor(0xFFFFFFFF / n) * n;
      let sample;
      do { sample = random.uint32(); samples.push(sample); } while (sample >= max);
    }
    const opened = openProof(`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`, SHOE_RULES, samples, migration.nonce);
    const order = replayShuffle(samples), count = migration.proofs[i].draws;
    opened.draws = order.slice(0,count).map((card,index) => ({ position:index+1,kind:index?'deal':'burn',card }));
    const proof = { ...opened, closed:true, reason:'cut-card', remaining:order.slice(count), commandDraws:opened.draws.slice(1) };
    assert.equal(verifyShoe(proof, migration.proofs[i].commitment).status, 'verified');
    proofs.push({ commitment:proof.commitment,digest:digest(proof),draws:proof.draws.length });
    assert.notEqual(digest(Object.fromEntries(Object.entries(proof).reverse())), migration.proofs[i].digest);
  }
  assert.deepEqual(proofs, migration.proofs);
});
function migrationRun(decorate = () => {}) {
  const expected = migration;
  const samples = deterministicRandom(expected.seed);
  let shuffling = true, shoes = 0, roundIds = 0;
  const random = {
    rng: samples.rng,
    nonce: () => expected.nonce,
    uuid: () => shuffling
      ? (shuffling = false, `00000000-0000-4000-8000-${String(++shoes).padStart(12, '0')}`)
      : `10000000-0000-4000-8000-${String(++roundIds).padStart(12, '0')}`,
  };
  const opened = newGame({ random });
  let state = opened.state, rounds = 0, offers = 0;
  const log = [...opened.events], proofs = [], records = [];
  const send = command => {
    shuffling = command.op === 'start' && (state.shoe.cutReached || state.shoe.cards.length < roundCardReserve(2));
    const out = step(state, command, {}, { random, funding: { available: 1e9, reserved: reservationsFor(state, command) } });
    decorate(out);
    state = out.state; log.push(...out.events); records.push({ ...out, command });
    for (const event of out.events.filter(e => e.type === 'shoe.closed')) {
      const p = event.payload.proof;
      const commandDraws = log.filter(e => e.type.startsWith('engine.') && e.payload.shoeId === p.shoeId).flatMap(e => e.payload.draws);
      const proof = { ...p, commandDraws };
      const commitment = log.find(e => e.type === 'shoe.opened' && e.payload.shoeId === p.shoeId).payload.commitment;
      proofs.push({ proof, commitment,closing:closingFor(proof,command.bets) });
    }
  };
  while (proofs.length < 2) {
    send({ op: 'start', bets: TWO_BOXES });
    for (let guard = 0; state.round.phase !== 'settled' && guard < 30; guard++) {
      if (state.round.phase === 'insurance') {
        send({ op: 'insurance', takeBoxes: offers++ % 2 ? [] : [0, 3], roundId: state.roundId });
        continue;
      }
      const r = state.round, h = r.hands[r.active], legal = publicView(state).round.legalActions, total = handValue(h.cards).total;
      const action = legal.includes('split') ? 'split' : legal.includes('double') && total >= 9 && total <= 11 ? 'double' : total < 17 ? 'hit' : 'stand';
      send({ op: 'act', action, roundId: state.roundId, turnSeq: state.turnSeq, handIndex: r.active, box: h.box });
    }
    send({ op: 'collect', roundId: state.roundId }); rounds++;
    assert.ok(rounds <= expected.rounds, 'the second cut card must be reached');
  }
  return { records, proofs };
}

const moneyDelta = record => record.effects.reduce((sum, e) => sum + (e.direction === 'debit' ? -e.amount : e.amount), 0);
const traceOf = (records, observe) => {
  const hash = createHash('sha256');
  for (const record of records) hash.update(JSON.stringify(observe(record)) + '\n');
  return hash.digest('hex');
};
function assertMigration({ records, proofs }) {
  assert.equal(traceOf(records, behaviorObservation), policyVector.behaviorTrace, 'migration behavior: cards, decisions and outcomes');
  assert.equal(traceOf(records, moneyObservation), policyVector.moneyTrace, 'migration money: amount, direction, recipient and funding source');
  assert.deepEqual({
    rounds: records.filter(r => r.command.op === 'collect').length,
    steps: records.length, net: records.reduce((sum, r) => sum + moneyDelta(r), 0),
    actions: [...new Set(records.filter(r => r.command.op === 'act').map(r => r.command.action))].sort(),
    insuranceOffers: records.filter(r => r.command.op === 'insurance').length,
  }, { rounds: policyVector.rounds, steps: policyVector.steps, net: policyVector.net, actions: policyVector.actions, insuranceOffers: policyVector.insuranceOffers });
  // New v2 proofs bind the policy; unchanged v1 byte contracts are tested above.
  for (const { proof, commitment,closing } of proofs) assert.equal(verifyShoe(proof, commitment,closing).status, 'verified', 'migration proof verifies against its opening commitment and funded closing context');
  assert.deepEqual(proofs.map(({ proof }) => ({ draws:proof.draws.length,samplesDigest:digest(proof.samples),cardsDigest:digest([...proof.draws.map(d=>d.card),...proof.remaining]) })), policyVector.proofs, 'policy preserves reference RNG transcript and physical cards');
}

test('independent reserve-policy vectors preserve cards, outcomes and money across two shoes', async t => {
  const baseline = migrationRun();
  assertMigration(baseline);

  await t.test('round field order and private diagnostics can change without changing behavior', () => {
    const decorated = migrationRun(out => {
      // This also flows into the next step's input state: it is a real internal
      // representation change, not only a different display of the final hash.
      out.state.round = { debug: { trace: 'internal-only' }, ...Object.fromEntries(Object.entries(out.state.round).reverse()) };
      out.state.round.events = [];
      for (const h of [...out.state.round.hands, ...out.state.round.boxes]) h.debug = 'internal-only';
      out.effects = out.effects.map(e => ({ debug: 'internal-only', ...Object.fromEntries(Object.entries(e).reverse()) }));
    });
    const legacyObservation = ({ state, effects }) => ({ round: state.round, paid: state.paid, shoe: state.shoe.cards, dealt: state.shoe.dealt, delta: moneyDelta({ effects }) });
    assert.notEqual(traceOf(decorated.records, legacyObservation), traceOf(baseline.records, legacyObservation), 'the retired raw-state hash rejects this harmless change');
    assertMigration(decorated);
  });

  const first = () => true;
  const settled = r => r.command.op === 'collect';
  const mutations = [
    ['player card rank', first, r => { const c = r.state.round.hands[0].cards[0]; c.r = c.r === 'A' ? 'K' : 'A'; }, 'behavior'],
    ['public card suit', first, r => { const c = r.view.round.hands[0].cards[0]; c.s = c.s === '♠' ? '♥' : '♠'; }, 'behavior'],
    ['shoe physical identity', first, r => { r.state.shoe.cards[0].serial += 1; }, 'behavior'],
    ['hole-card draw position', first, r => { r.state.round.holeCard.shoeDraw += 1; }, 'behavior'],
    ['hand outcome', settled, r => { r.state.round.hands[0].result += 1; }, 'behavior'],
    ['side-bet return', settled, r => { r.state.round.hands[0].sideReturn += 1; }, 'behavior'],
    ['legal decision', r => r.view.round?.legalActions.length > 0, r => { r.view.round.legalActions.pop(); }, 'behavior'],
    ['paid marker', settled, r => { r.state.paid = false; }, 'behavior'],
    ['payout amount', settled, r => { r.effects[0].amount += 1; }, 'money'],
    ['payout recipient with unchanged net', settled, r => { r.effects[0].box = 6; }, 'money'],
    ['payout hand with unchanged net', settled, r => { r.effects[0].hand = 99; }, 'money'],
    ['debit direction', first, r => { r.effects[0].direction = 'credit'; }, 'money'],
    ['debit source', first, r => { r.effects[0].source = 'available'; }, 'money'],
  ];
  for (const [name, where, mutate, category] of mutations) await t.test(`rejects changed ${name}`, () => {
    const records = [...baseline.records], index = records.findIndex(where);
    assert.ok(index >= 0, `mutation exercised: ${name}`);
    records[index] = structuredClone(records[index]); mutate(records[index]);
    assert.throws(() => assertMigration({ ...baseline, records }), error => error.code === 'ERR_ASSERTION' && error.message.startsWith(`migration ${category}:`));
  });
  for (const [name, mutate, message] of [
    ['commitment', p => { p.commitment = 'f'.repeat(64); }, 'migration proof verifies'],
    ['draw', p => { p.draws[1].card.serial += 1; }, 'migration proof verifies'],
    ['historical serialization', p => { p.rules = { cutAfter: 312, decks: 8, total: 416, burn: 1 }; }, 'migration proof verifies'],
  ]) await t.test(`rejects changed proof ${name}`, () => {
    const proofs = structuredClone(baseline.proofs);
    proofs[0].proof = mutate(proofs[0].proof) ?? proofs[0].proof;
    assert.throws(() => assertMigration({ ...baseline, proofs }), error => error.code === 'ERR_ASSERTION' && error.message.startsWith(message));
  });
});
