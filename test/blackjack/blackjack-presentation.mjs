// Committed shared-table outbox rows -> presentation instructions, stable line IDs and replay.
// The durable receiver is tested separately on PostgreSQL.
// No database, media bytes or network are used here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, step, publicView } from '../../services/game/games/blackjack/core.mjs';
import { createTableCoordinator } from '../../services/game/games/blackjack/table/coordinator.mjs';
import { createPresentationGate } from '../fixtures/blackjack/presentation-gate.mjs';
import { presentationEvents, settlementLine } from '../../services/game/presentation/partner-presentation.mjs';
import { orderFilmedPresentationEvents } from '../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import { presentationForRow, lineIdOf } from '../../services/game/games/blackjack/presentation/outbox-presentation.mjs';
import { reconnectPresentation } from '../../packages/presentation/contracts/shared-room-replay.mjs';
import { createLiveIdleController } from '../../packages/presentation/runtime/live-idle.mjs';
import { createMovingSpeechFrameLayer } from '../../packages/presentation/runtime/moving-speech-frame-layer.mjs';
import { prepareMovingSpeechPlan } from '../../services/game/speech/moving/moving-speech-plan.mjs';
import { createMemoryTableStore } from '../fixtures/blackjack/table-memory-store.mjs';
import { deterministicRandom } from '../fixtures/blackjack/deterministic-random.mjs';

const order = events => events.filter(e => ['deal', 'reveal'].includes(e.type)).map(e => `${e.type === 'reveal' ? 'reveal' : e.to === 'dealer' ? (e.faceDown ? 'hole' : 'dealer') : `box${e.box}`}#${e.shoeDraw}`);

function setup(funds = { kevin: 1000, john: 1000 }) {
  const store = createMemoryTableStore();
  let time = 100000, n = 0;
  const table = createTableCoordinator({ store, clock: { now: () => time }, random: deterministicRandom('k04-presentation') });
  for (const [p, amount] of Object.entries(funds)) store.test.fund(p, amount);
  const t = {
    store, table, get time() { return time; }, set time(v) { time = v; },
    snap: (who = 'kevin') => table.snapshot('party', who),
    send: (who, op, extra = {}) => table.command({ actorId: who }, { roomId: 'party', op, commandId: `c${++n}`, ...extra }),
    async join(who, seats) { const s = await t.snap(who); return t.send(who, 'join', { seats, seatGens: Object.fromEntries(seats.map(i => [i, s?.seatGen[i] ?? 0])), memberGen: s?.me.memberGen ?? 0 }); },
    async bet(who, seat, chip) { return t.send(who, 'bet', { seat, field: 'main', chip, windowId: (await t.snap(who)).windowId }); },
    async ready(who) { return t.send(who, 'ready', { windowId: (await t.snap(who)).windowId }); },
    async act(who, action) {
      const s = await t.snap(who); time = Math.max(time, s.plan.turnAt);
      return t.send(who, 'act', { action, roundId: s.roundId, turnSeq: s.turnSeq, box: s.round.hands[s.round.active].box, handIndex: s.round.active });
    },
    async drain() { for (let i = 0; i < 50; i++) { const due = await table.dueTicks(); if (!due.length) return; for (const d of due) await table.tick(d); } throw new Error('scheduler did not settle'); },
    // Ranks in draw order (deal: player, dealer up, player, hole, then hits/dealer draws).
    setShoe(ranks) { store.test.mutateRoom('party', r => { const c = r.game.shoe.cards; c.splice(-ranks.length, ranks.length, ...ranks.map((x, i) => ({ r: x, s: ['♠', '♦', '♥', '♣'][i % 4], serial: 900 + i })).reverse()); }); },
    rows: () => store.test.outbox(),
  };
  return t;
}
async function startRound(t, ranks, seat = 3) {
  await t.join('kevin', [seat]); await t.bet('kevin', seat, 10); t.setShoe(ranks); await t.ready('kevin');
}

// The settlement line (docs/games/SIGNALER.md#resultatrepliken): the first four rows failed on the old rule, which put
// the dealer's blackjack and bust before every hand, a bust beside a push into lose, and any win before every loss.
test('settlement line: one line for the table, never false for most of the hands it speaks to', () => {
  const c = (...ranks) => ranks.map((r, i) => ({ r, s: '♠', shoeDraw: i + 1 }));
  const hand = (cards, result, extra = {}) => ({ box: 3, stake: 10, cards: c(...cards), result, splitFrom: null, ...extra });
  const bust = hand(['10', '6', '9'], 0, { busted: true }), bj = hand(['A', 'K'], 25), win = hand(['10', '9'], 20), push = hand(['10', '8'], 10), lose = hand(['10', '7'], 0);
  const rows = [
    ['dealer blackjack, a player pushes on her own blackjack', ['A', 'K'], [hand(['A', 'Q'], 10)], 'push'],
    ['dealer bust, but a player busted first', ['10', '6', '9'], [bust, win], 'win'],
    ['a push beside a busted hand', ['10', '8'], [bust, push], 'push'],
    ['one win, one loss: the loser does not hear win', ['10', '8'], [win, lose], null],
    ['dealer blackjack, every hand loses', ['A', 'K'], [lose, hand(['9', '9'], 0)], 'dealerblackjack'],
    ['dealer blackjack, two lose and one pushes on blackjack: the majority', ['A', 'K'], [lose, lose, hand(['A', 'J'], 10)], 'lose'],
    ['dealer bust, nobody busted', ['10', '6', '9'], [win, win], 'dealerbust'],
    ['dealer bust beats the table blackjack: the dealer first', ['10', '6', '9'], [bj, win], 'dealerbust'],
    ['the table wins, one hand on a natural', ['10', '8'], [bj, win], 'blackjack'],
    ['a split 21 is a win, not a blackjack', ['10', '8'], [hand(['A', 'K'], 20, { splitFrom: 3 })], 'win'],
    ['lone win', ['10', '8'], [win], 'win'],
    ['lone push', ['10', '8'], [push], 'push'],
    ['every hand pushes', ['10', '8'], [push, push], 'push'],
    ['lone loss', ['10', '8'], [lose], 'lose'],
    ['every hand busted', ['10', '6'], [bust, bust], 'lose'],
    ['mixed, more than half win (blackjack counts as a win)', ['10', '8'], [bj, win, lose], 'blackjack'],
    ['mixed, more than half lose', ['10', '8'], [win, lose, lose], 'lose'],
    ['mixed three ways, no majority', ['10', '8'], [win, push, lose], null],
    ['busted hands do not vote', ['10', '8'], [bust, bust, win], 'win'],
    ['only the dealer: no staked hand', ['10', '8'], [hand(['10', '9'], 0, { stake: 0 })], null],
  ];
  for (const [name, dealer, hands, line] of rows) {
    const round = { phase: 'settled', dealer: c(...dealer), hands };
    assert.equal(settlementLine(round), line, name);
    const spoken = presentationEvents({ round: { ...round, phase: 'dealer' } }, { round }, 'act').filter(e => e.type === 'speak').map(e => e.line);
    assert.deepEqual(spoken, line ? [line] : [], `${name}: the plan speaks the server's line`);
  }
});

// Raw generator errors reproduced on main 95ac98dc (issue #312): reveal was unshifted ahead of every
// instruction, and a two-card 21 after a split was called blackjack. These fail on the old generator.
test('generator: an immediate dealer blackjack reveals after the initial hidden deal, not before goodluck', async () => {
  const t = setup();
  await startRound(t, ['10', '10', '9', 'A']);
  const row = t.rows().at(-1), p = row.payload.presentation;
  assert.equal(p.after.round.phase, 'settled');
  const events = presentationEvents(p.before, p.after, 'start');
  assert.deepEqual(events.map(e => e.type), ['speak', 'deal', 'deal', 'deal', 'deal', 'reveal', 'settle', 'speak']);
  assert.equal(events[0].line, 'goodluck'); assert.equal(events.at(-1).line, 'dealerblackjack');
  assert.deepEqual(order(events), ['box3#2', 'dealer#3', 'box3#4', 'hole#5', 'reveal#5']);
  assert.deepEqual(order(orderFilmedPresentationEvents(events)), order(events), 'the filmed path keeps the same order');
});

test('generator: a hit that ends the turn presents the player card, then the reveal, then extra dealer cards', async () => {
  const t = setup();
  await startRound(t, ['10', '6', '6', '10', '5', '8']);
  await t.act('kevin', 'hit');
  const p = t.rows().at(-1).payload.presentation;
  const events = presentationEvents(p.before, p.after, 'act', { action: 'hit' });
  assert.deepEqual(order(events), ['box3#6', 'reveal#5', 'dealer#7']);
  assert.deepEqual(events.slice(-2).map(e => e.type), ['settle', 'speak']);
  // A stand with nothing new for the player: reveal first, before the dealer draws.
  const s = setup();
  await startRound(s, ['10', '6', '9', '10', '5']);
  await s.act('kevin', 'stand');
  const q = s.rows().at(-1).payload.presentation;
  assert.deepEqual(order(presentationEvents(q.before, q.after, 'act', { action: 'stand' })), ['reveal#5', 'dealer#6']);
});

test('generator: a two-card 21 after a split is a win, never blackjack (core splitFrom natural)', async () => {
  const t = setup();
  await startRound(t, ['A', '6', 'A', '10', '10', 'K', '9']);
  await t.act('kevin', 'split');
  const p = t.rows().at(-1).payload.presentation;
  assert.equal(p.after.round.phase, 'settled');
  assert.ok(p.after.round.hands.every(h => h.cards.length === 2 && h.splitFrom === 3));
  const events = presentationEvents(p.before, p.after, 'act', { action: 'split' });
  const settle = events.find(e => e.type === 'settle');
  assert.deepEqual(settle.hands.map(h => h.outcome), ['win', 'win']);
  assert.equal(events.at(-1).line, 'dealerbust');
  // Older stored views without splitFrom (or with the legacy `split` flag) keep their meaning.
  const legacy = structuredClone(p.after); for (const h of legacy.round.hands) { delete h.splitFrom; h.split = true; }
  assert.deepEqual(presentationEvents(p.before, legacy, 'act', { action: 'split' }).find(e => e.type === 'settle').hands.map(h => h.outcome), ['win', 'win']);
});

test('generator follows server draw order and reveals the hole exactly once on 300 core rounds', () => {
  let compared = 0, reveals = 0;
  for (let seed = 0; seed < 300; seed++) {
    const random = deterministicRandom(`k04-parity-${seed}`);
    const boxes = [[3], [0, 6], [1, 2, 5]][seed % 3], bets = Array.from({ length: 7 }, (_, i) => ({ main: boxes.includes(i) ? 10 : 0, pp: 0, tp: 0 }));
    const funding = { available: 1e6, reserved: { stake: Object.fromEntries(boxes.map(b => [b, 10])), insurance: Object.fromEntries(boxes.map(b => [b, 5])) } };
    let state = newGame({ random }).state, before = publicView(state), command = { op: 'start', bets };
    for (let guard = 0; guard < 40 && command; guard++) {
      const out = step(state, command, { limits: {} }, { random, funding }), after = out.view;
      const events = presentationEvents(before, after, command.op, { action: command.action });
      const deals = events.filter(e => e.type === 'deal');
      const draws = out.events.filter(e => e.type.startsWith('engine.')).flatMap(e => e.payload.draws);
      assert.deepEqual(deals.map(e => e.shoeDraw), draws.map(d => d.position), `seed ${seed}: every draw in server order`);
      for (const event of deals) {
        const draw = draws.find(d => d.position === event.shoeDraw);
        if (event.faceDown) {
          assert.equal(event.shoeDraw, after.round.holeDraw);
          assert.equal(event.card, null, 'the hidden hole identity stays private');
        } else assert.deepEqual(event.card, { r: draw.card.r, s: draw.card.s });
      }
      const reveal = events.findIndex(e => e.type === 'reveal');
      const shouldReveal = after.round.dealer.length > 1 && (command.op === 'start' || before.round.dealer.length === 1);
      assert.equal(events.filter(e => e.type === 'reveal').length, shouldReveal ? 1 : 0);
      if (shouldReveal) {
        assert.equal(events[reveal].shoeDraw, after.round.holeDraw);
        assert.ok(events.every((e, i) => e.type !== 'deal' || (e.to === 'dealer' && e.shoeDraw > after.round.holeDraw ? i > reveal : i < reveal)), 'reveal follows player/initial cards and precedes extra dealer cards');
      }
      compared++; reveals += shouldReveal;
      state = out.state; before = after;
      const r = after.round;
      if (r.phase === 'insurance') command = { op: 'insurance', roundId: after.roundId, take: false };
      else if (r.phase === 'decisions') {
        const hand = r.hands[r.active], total = hand.cards.reduce((n, c) => n + (c.r === 'A' ? 11 : ['J', 'Q', 'K'].includes(c.r) ? 10 : Number(c.r)), 0);
        const action = r.legalActions.includes('split') && seed % 2 ? 'split' : r.legalActions.includes('double') && total === 11 ? 'double' : total < 17 ? 'hit' : 'stand';
        command = { op: 'act', action, roundId: after.roundId, turnSeq: after.turnSeq, box: hand.box, handIndex: r.active };
      } else command = null;
    }
    assert.equal(state.round.phase, 'settled', `seed ${seed}: the round completes within the guard`);
  }
  assert.ok(compared > 600 && reveals > 200, `${compared} steps, ${reveals} with a reveal`);
});

test('outbox rows carry sanitized before/after views, a committed collect and a placebets window row', async () => {
  const t = setup();
  await startRound(t, ['10', '6', '9', '10', '5']);
  const opening = t.rows().at(-1);
  const hidden = JSON.stringify(opening.payload.presentation);
  assert.equal(opening.payload.presentation.before.round, null);
  assert.equal(opening.payload.presentation.after.round.dealer.length, 1, 'the hole card is not in the view');
  // The hole card is the 4th stacked card (serial 903): never in the committed presentation before its reveal.
  assert.ok(!hidden.includes('"serial":903') && !hidden.includes('nonce') && !hidden.includes('samples') && !hidden.includes('holeCard') && !hidden.includes('proof'), 'no shoe order, proof or private hole card');
  assert.equal(opening.payload.presentation.after.shoe.cards, undefined);
  const planBefore = (await t.snap()).plan, deadlineBefore = (await t.snap()).actionDeadline;
  assert.equal(deadlineBefore, planBefore.endAt + 15000, 'deadline from config, not media');
  await t.act('kevin', 'stand');
  const settled = await t.snap();
  t.time = settled.plan.endAt; await t.drain();
  const afterSettle = await t.snap();
  assert.equal(afterSettle.phase, 'settled'); assert.deepEqual(afterSettle.plan, settled.plan, 'collect row changes no plan or deadline');
  const collect = t.rows().at(-1);
  assert.equal(collect.payload.presentation.kind, 'collect'); assert.equal(collect.talkId, `${settled.roundId}:collect`);
  assert.equal(collect.payload.presentation.after.round, null);
  assert.deepEqual(presentationForRow(collect).events, [], 'collect does not present placebets');
  await t.send('kevin', 'next', { roundId: settled.roundId });
  const window = t.rows().at(-1), opened = await t.snap();
  assert.equal(window.payload.presentation.kind, 'window'); assert.equal(window.talkId, `${opened.windowId}:window`);
  assert.deepEqual(presentationForRow(window).events.map(e => [e.type, e.line ?? null, e.family ?? null]),
    [['speak', 'placebets', 'speak.other/placebets'], ['idle', null, 'idle.ready/ready']]);
  const vers = t.rows().map(r => r.ver);
  assert.deepEqual(vers, [...vers].sort((a, b) => a - b)); assert.equal(new Set(vers).size, vers.length);
  // Families are main's catalogue slots for every media instruction of a plan row.
  const plan = presentationForRow(t.rows().find(r => r.payload.presentation.op === 'start'));
  assert.deepEqual(plan.events.filter(e => e.family).map(e => e.family), ['speak.goodluck/goodluck', 'deal.player.centre/box3', 'deal.dealer/dealer-up', 'deal.player.centre/box3', 'deal.dealer/dealer-hole']);
  assert.deepEqual(plan.lines.map(l => l.line), ['goodluck']);
});

test('without a sink the outbox stays pending; delivery and replay keep talkId/ver; legacy rows are accepted', async () => {
  const t = setup();
  await startRound(t, ['10', '6', '9', '10', '5']);
  assert.ok((await t.store.outbox.pending()).length > 0, 'nothing delivers without a sink');
  const gate = createPresentationGate(), seen = [];
  const sink = async row => { const a = gate.accept(row); if (a === 'new') seen.push(presentationForRow(row)); return a === 'stale' ? 'stale' : 'applied'; };
  const first = await t.table.deliverOutbox(sink);
  assert.ok(first.delivered.length > 0); assert.deepEqual(await t.store.outbox.pending(), []);
  const again = await sink(first.delivered.at(-1));
  assert.equal(again, 'applied'); assert.equal(seen.length, first.delivered.length, 'identical last ver not applied twice');
  const replay = presentationForRow(first.delivered.at(-1));
  assert.deepEqual(replay.lines, seen.at(-1).lines, 'same row, same line ids');
  assert.equal(presentationForRow({ roomId: 'party', ver: 1, talkId: 'x', payload: { events: [] } }).status, 'legacy');
});

test('line identity is stable per committed row', () => {
  assert.equal(lineIdOf('party', 'plan-1', 0, 'goodluck'), lineIdOf('party', 'plan-1', 0, 'goodluck'));
  assert.notEqual(lineIdOf('party', 'plan-1', 0, 'goodluck'), lineIdOf('party', 'plan-2', 0, 'goodluck'));
  assert.match(lineIdOf('party', 'plan-1', 0, 'goodluck'), /^[a-f0-9]{32}$/);
});

// Decision (#312 / review 6328762858): current(roomId) + root's snapshot + version check.
test('reconnect never applies an older presentation over newer game state', async () => {
  const t = setup(), accepted = new Map();
  const gate = createPresentationGate();
  const sink = async row => { const a = gate.accept(row); if (a === 'new') accepted.set(row.roomId, presentationForRow(row)); return a === 'stale' ? 'stale' : 'applied'; };
  const current = roomId => accepted.get(roomId) ?? null;
  await t.join('kevin', [3]);
  assert.deepEqual(reconnectPresentation(await t.snap(), current('party')), { apply: false, reason: 'none' }, 'a new room has presented nothing');
  await t.bet('kevin', 3, 10); t.setShoe(['10', '6', '9', '10', '5']); await t.ready('kevin');
  await t.table.deliverOutbox(sink);
  const early = await t.snap();
  const ok = reconnectPresentation(early, current('party'));
  assert.equal(ok.apply, true); assert.equal(ok.presentation.ver, early.presentationVer);
  assert.equal(ok.presentation.talkId, early.plan.id);
  assert.equal(reconnectPresentation(early, current('party'), { appliedVer: early.presentationVer }).reason, 'already_applied');
  // A newer committed step whose row is not yet accepted: the older presentation is refused.
  await t.act('kevin', 'stand');
  const later = await t.snap();
  assert.ok(later.presentationVer > early.presentationVer);
  assert.deepEqual(reconnectPresentation(later, current('party')), { apply: false, reason: 'stale_presentation' });
  await t.table.deliverOutbox(sink);
  // The receiver moved on but the viewer holds the older snapshot: re-read it, never mix.
  assert.deepEqual(reconnectPresentation(early, current('party')), { apply: false, reason: 'stale_snapshot' });
  const fresh = reconnectPresentation(later, current('party'));
  assert.equal(fresh.apply, true); assert.equal(fresh.presentation.talkId, later.plan.id);
  assert.throws(() => reconnectPresentation({ ...later, roomId: 'other' }, current('party')), /another room/);
  assert.equal(reconnectPresentation({ ...later, presentationVer: undefined }, current('party')).apply, false);
});

test("live-idle server-chain follows supplied family entries beyond four base loops; own mode unchanged", () => {
  const uuid = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
  const ids = Array.from({ length: 7 }, (_, i) => uuid(i + 1));
  const familyId = 'astrid/idle.ready/ready';
  const policy = { schemaVersion: 1, familyId, base: [{ videoId: uuid(1), weight: 100, durationMs: 1625 }], variants: [] };
  const inventory = { families: [{ id: familyId, dealerId: 'astrid', playbackType: 'idle-pool', standardIds: [ids[0]], variantIds: ids.slice(1) }],
    videos: ids.map((id, i) => ({ id, familyId, role: i ? 'variant' : 'standard', available: true })) };
  let clock = 0;
  const own = createLiveIdleController({ policy, inventory, now: () => clock, initialScene: { active: true } });
  assert.equal(own.follow, undefined); assert.equal(own.snapshot().clip.kind, 'base');
  assert.throws(() => createLiveIdleController({ policy, inventory, mode: 'random' }), /mode/);
  const idle = createLiveIdleController({ policy, inventory, mode: 'server-chain', now: () => clock, initialScene: { active: true } });
  assert.equal(idle.snapshot().state, 'unavailable', 'no clip before a supplied entry');
  assert.equal(idle.offerVariant({ videoId: uuid(2), requestId: 'r1', expiresAt: 1000 }), false);
  const ver = 7, seen = new Set();
  for (const [i, videoId] of ids.entries()) {
    clock = 1000 + i * 1625;
    const entry = { ver, startAt: clock, endAt: clock + 1625, videoId };
    assert.equal(idle.follow(entry), true);
    const clip = idle.snapshot().clip;
    assert.equal(clip.videoId, videoId); assert.equal(clip.reason, 'server-chain');
    seen.add(clip.videoId); idle.presented(clip.playId); assert.equal(idle.snapshot().idleReady, true);
    assert.equal(idle.follow({ ...entry }), false, 'the same entry is not applied twice');
  }
  assert.deepEqual([...seen], ids, 'all supplied family entries are followed, including beyond four');
  const latest = idle.snapshot().clip;
  assert.equal(idle.follow({ ver: ver - 1, startAt: latest.startAt + 5000, endAt: latest.startAt + 6625, videoId: latest.videoId }), false);
  assert.equal(idle.follow({ ver, startAt: latest.startAt - 1625, endAt: latest.startAt, videoId: latest.videoId }), false);
  assert.equal(idle.follow({ ver: ver + 1, startAt: latest.endAt, endAt: latest.endAt + 1625, videoId: 'not-in-family' }), false);
});

test("server-chain: a block (hidden, speech, action) takes the clip; the same current entry re-attaches, older or changed ones do not", () => {
  const uuid = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, familyId = 'astrid/idle.ready/ready';
  const policy = { schemaVersion: 1, familyId, base: [{ videoId: uuid(1), weight: 100, durationMs: 1625 }], variants: [] };
  const inventory = { families: [{ id: familyId, dealerId: 'astrid', playbackType: 'idle-pool', standardIds: [uuid(1)], variantIds: [uuid(2)] }],
    videos: [uuid(1), uuid(2)].map((id, i) => ({ id, familyId, role: i ? 'variant' : 'standard', available: true })) };
  const entry = { ver: 7, startAt: 1000, endAt: 2625, videoId: uuid(2) };
  for (const [name, on, off] of [['hidden', { visible: false }, { visible: true }], ['speech', { speechPlaying: true }, { speechPlaying: false }],
    ['actionBusy', { actionBusy: true }, { actionBusy: false }]]) {
    let clock = 0;
    const idle = createLiveIdleController({ policy, inventory, mode: 'server-chain', now: () => clock, initialScene: { active: true } });
    assert.equal(idle.follow(entry), true); const first = idle.snapshot().clip.playId; idle.presented(first);
    assert.equal(idle.follow({ ...entry }), false, `${name}: replay while attached stays a no-op`);
    clock = 100; assert.equal(idle.updateScene(on).clip, null, `${name}: the block takes the clip`);
    assert.equal(idle.follow({ ...entry }), false, `${name}: nothing follows while blocked`);
    clock = 200; idle.updateScene(off);
    assert.equal(idle.follow({ ...entry, videoId: uuid(1) }), false, `${name}: changed content at the same ver/startAt`);
    assert.equal(idle.follow({ ...entry, endAt: entry.endAt + 1 }), false, `${name}: changed endAt`);
    assert.equal(idle.follow({ ...entry, ver: entry.ver - 1 }), false, `${name}: older ver`);
    assert.equal(idle.follow({ ...entry, startAt: entry.startAt - 1 }), false, `${name}: older startAt`);
    assert.equal(idle.follow({ ...entry }), true, `${name}: the same current entry resumes`);
    const resumed = idle.snapshot().clip;
    assert.equal(resumed.videoId, entry.videoId); assert.equal(resumed.startAt, entry.startAt); assert.ok(resumed.playId > first);
    assert.equal(idle.follow({ ...entry }), false, `${name}: replay after resume stays a no-op`);
    // A clip that completed is not brought back by a replay of its entry.
    idle.presented(resumed.playId); idle.completed(resumed.playId); assert.equal(idle.snapshot().clip, null);
    assert.equal(idle.follow({ ...entry }), false, `${name}: a completed entry is not replayed`);
    assert.equal(idle.follow({ ...entry, startAt: entry.endAt, endAt: entry.endAt + 1625 }), true, `${name}: the next entry follows`);
  }
});

test("server-chain: an expired entry is not re-attached after a block; identity stays so the next entry follows", () => {
  const uuid = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, familyId = 'astrid/idle.ready/ready';
  const policy = { schemaVersion: 1, familyId, base: [{ videoId: uuid(1), weight: 100, durationMs: 1625 }], variants: [] };
  const inventory = { families: [{ id: familyId, dealerId: 'astrid', playbackType: 'idle-pool', standardIds: [uuid(1)], variantIds: [uuid(2)] }],
    videos: [uuid(1), uuid(2)].map((id, i) => ({ id, familyId, role: i ? 'variant' : 'standard', available: true })) };
  const entry = { ver: 7, startAt: 1000, endAt: 2625, videoId: uuid(2) };
  for (const [name, on, off] of [['hidden', { visible: false }, { visible: true }], ['speech', { speechPlaying: true }, { speechPlaying: false }],
    ['actionBusy', { actionBusy: true }, { actionBusy: false }]]) {
    for (const [at, expected] of [[2000, true], [2624, true], [2625, false], [3000, false]]) {
      let clock = 1000;
      const idle = createLiveIdleController({ policy, inventory, mode: 'server-chain', now: () => clock, initialScene: { active: true } });
      assert.equal(idle.follow(entry), true); idle.presented(idle.snapshot().clip.playId);
      clock = 1500; idle.updateScene(on); clock = at; idle.updateScene(off);
      assert.equal(idle.follow({ ...entry }), expected, `${name}: re-attach at ${at} (endAt ${entry.endAt})`);
      if (!expected) {
        assert.equal(idle.snapshot().clip, null, `${name}: nothing attached at ${at}`);
        assert.equal(idle.follow({ ...entry, ver: entry.ver - 1, startAt: 5000, endAt: 6625 }), false, `${name}: older ver still refused`);
        assert.equal(idle.follow({ ...entry, startAt: entry.startAt - 1 }), false, `${name}: earlier startAt still refused`);
      }
      const next = { ...entry, startAt: entry.endAt, endAt: entry.endAt + 1625 };
      assert.equal(idle.follow(next), true, `${name}: the next valid entry follows after ${at}`);
      assert.equal(idle.snapshot().clip.startAt, next.startAt);
    }
  }
});

// Loading, speech and receiver failures and replay never change the server's
// balance, shoe or outcome. Two identical tables (same seed, clock, shoe and commands): one delivers
// to a healthy receiver after every step, the other's every delivery fails (receiver down, a status
// that is not an answer, missing/unknown-language media, decoder failure) until a full replay.
test('presentation failures and replay never change balance, shoe, ledger, audit or outcome', async () => {
  const healthy = () => { const gate = createPresentationGate(), seen = [];
    return { seen, sink: async row => { const a = gate.accept(row); if (a === 'new') seen.push(presentationForRow(row)); return a === 'stale' ? 'stale' : 'applied'; } }; };
  const failures = [
    async () => { throw new Error('receiver unreachable'); },
    async () => 'loading',
    async () => { throw new Error('presentation_media_unavailable'); },
    async () => { throw new Error('presentation_language_unavailable'); },
    async () => { throw new Error('moving_speech_decoder_unavailable'); },
  ];
  const broken = async row => { presentationForRow(row); return failures[row.ver % failures.length](row); };
  async function play(deliver) {
    const t = setup();
    const steps = [() => t.join('kevin', [3]), () => t.join('john', [5]), () => t.bet('kevin', 3, 10), () => t.bet('john', 5, 10),
      // Draw order (higher box first): john, kevin, dealer up, john, kevin, hole, kevin's hit, dealer draw.
      () => t.setShoe(['10', '5', '10', '9', '6', '6', '4', '10']), () => t.ready('kevin'), () => t.ready('john'),
      () => t.act('john', 'stand'), () => t.act('kevin', 'hit'), () => t.act('kevin', 'stand'),
      async () => { t.time = (await t.snap()).plan.endAt; await t.drain(); },
      async () => t.send('kevin', 'next', { roundId: (await t.snap()).roundId })];
    const results = [];
    for (const s of steps) { results.push(await s()); await deliver(t); }
    let room; t.store.test.mutateRoom('party', r => { room = structuredClone(r); });
    return { t, results, room, state: { balances: ['kevin', 'john'].map(t.store.test.balance), ledger: t.store.test.ledger(), audit: t.store.test.audit(),
      reservations: t.store.test.reservations(), snapshots: [await t.snap('kevin'), await t.snap('john')] } };
  }
  const good = healthy();
  const a = await play(t => t.table.deliverOutbox(good.sink));
  let failed = 0;
  const b = await play(async t => { const r = await t.table.deliverOutbox(broken); assert.deepEqual(r.delivered, []); failed += r.failed.length; });
  assert.ok(failed >= b.t.rows().length, 'every delivery attempt failed');
  assert.ok(b.t.rows().every(r => r.status === 'pending'), 'failed presentation leaves the outbox pending, nothing else');
  // The round really played: kevin 15 and john 19 against a dealer bust (16 + 10).
  assert.deepEqual([3, 5].map(i => a.room.game.round.boxes[i].result), [20, 20], 'both 10 stakes return 20');
  assert.deepEqual(a.room.game.round.dealer.map(c => c.r), ['10', '6', '10']);
  assert.deepEqual(a.state.balances, [1010, 1010]);
  assert.deepEqual(b.state, a.state); assert.deepEqual(b.room, a.room); assert.deepEqual(b.results, a.results);
  // Replay: everything delivered late, then every row again in reverse order (redelivery + stale).
  const late = healthy();
  const replay = await b.t.table.deliverOutbox(late.sink);
  assert.deepEqual(replay.failed, []); assert.equal(replay.delivered.length, b.t.rows().length);
  for (const row of [...b.t.rows()].reverse()) assert.ok(['applied', 'stale'].includes(await late.sink(row)));
  assert.deepEqual(late.seen, good.seen, 'the late replay presents exactly what the healthy table presented');
  assert.deepEqual(b.t.rows(), a.t.rows());
  const after = { balances: ['kevin', 'john'].map(b.t.store.test.balance), ledger: b.t.store.test.ledger(), audit: b.t.store.test.audit(),
    reservations: b.t.store.test.reservations(), snapshots: [await b.t.snap('kevin'), await b.t.snap('john')] };
  assert.deepEqual(after, a.state, 'replay changes no balance, ledger, audit, reservation or snapshot');
  const snap = after.snapshots[0];
  assert.deepEqual(reconnectPresentation(snap, late.seen.at(-1)).apply, true);
});

test('a failed moving-speech decoder leaves the presented body frame unchanged', async () => {
  const talkId = lineIdOf('party', 'plan-1', 0, 'goodluck');
  const hash = 'a'.repeat(64);
  const p = prepareMovingSpeechPlan({
    binding: { dealerId: 'dragge', workerAvatar: 'dragge', sessionId: 'session-1', talkId, revision: 1, profileRevision: hash, textSha256: hash, audioSha256: hash, avatarSha256: hash },
    clips: [{ dealerId: 'dragge', take: 'pos1', sha256: hash, fps: 24, frameCount: 60, kind: 'video' }],
    frames: Array.from({ length: 60 }, (_, frame) => ({ take: 'pos1', frame })) });
  const document = { createElement() { throw new Error('a failed decoder must not paint'); } };
  const layer = await createMovingSpeechFrameLayer({ plan: p, document, decode: async () => { throw new Error('moving_speech_decoder_unavailable'); } });
  const chunk = { t: 'lapp', id: p.start.id, del: 0, fran: 0, rutor: Array.from({ length: 12 }, (_, i) => ({ tagning: 'pos1', ruta: i, rect: [10, 20, 40, 60] })) };
  await assert.rejects(layer.push(chunk, Uint8Array.of(0, 0, 0, 1, 9, 0xF0, 0, 0, 1, 0x65, 1)), /decoder_unavailable/);
  const video = { videoWidth: 320, videoHeight: 240 };
  const shown = { binding: { ...p.binding }, planSha256: p.planSha256, take: 'pos1', frame: 5, sourceSha256: hash, audioPlaying: true, audioTimeSeconds: 5.5 / 24 - .22 };
  assert.equal(layer.hasFrame(5), false);
  assert.equal(layer.paint(video, shown), video, 'the presented body frame is returned unchanged');
  layer.close();
});
