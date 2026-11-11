import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DRAGAN_KEVIN_PROFILE as profile } from '../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';
import { withFilmedSteps, createFilmedStepReader } from '../../services/game/shared-room/shared-room-filmed-steps.mjs';
import { createSharedRoomChannel } from '../../services/game/shared-room/shared-room-channel.mjs';
import { createSharedRoomOpeningLine, openingLineText, openingLinePrompt, openClawOpeningLine, openingLineFallback, openingLineFirstSentence } from '../../services/game/shared-room/shared-room-opening-line.mjs';
import { committedOpeningTakeKey, movingDealTransitions, predictOpeningEvents, prepareMovingDealPlan, preparedOpeningTakeKey } from '../../services/game/speech/moving/moving-speech-deal-plan.mjs';
import { withMovingOpening } from '../../services/game/presentation/partner-presentation.mjs';
import { OPENING_SPEECH_QUERY, openingCardsLanded, openingSequenceMatches, openingSpeechStep } from '../../services/game/public/shared-room-opening-speech.mjs';

// PR E (tal under given): "Hon ska röra på munnen när hon pratar, medan hon delar ut." (Jakob 8 Nov 2026)
const sha = text => createHash('sha256').update(text).digest('hex');
const id = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const toShoe = { id: id(900), sha256: sha('to-shoe'), durationMs: 1000 }, fromShoe = { id: id(901), sha256: sha('from-shoe'), durationMs: 1000 };
const material = { revision: 'native-film-v2-' + 'c'.repeat(64), dealerId: 'dragan', language: 'sv', leadMs: 1500, cardMs: 1800,
  media: [...profile.takes.map((take, index) => ({ id: id(index + 1), sha256: take.sha256 })), { id: toShoe.id, sha256: toShoe.sha256 }, { id: fromShoe.id, sha256: fromShoe.sha256 }],
  film: { schemaVersion: 1, profileId: profile.id, transitions: { toShoe, fromShoe } } };
const deal = (box, shoeDraw) => ({ type: 'deal', to: 'box', box, handIndex: 0, shoeDraw, faceDown: false, card: { r: '5', s: '♠', shoeDraw }, clip: { action: 'deal-left' }, family: 'deal' });
const dealer = (shoeDraw, faceDown = false) => ({ type: 'deal', to: 'dealer', box: null, handIndex: 0, shoeDraw, faceDown,
  card: faceDown ? null : { r: 'K', s: '♠', shoeDraw }, clip: { action: 'deal-dealer' }, family: 'deal' });
const opening = (boxes = [0]) => [{ type: 'speak', line: 'goodluck', blocking: true, family: 'goodluck' },
  ...boxes.map((box, i) => deal(box, 41 + i)), dealer(41 + boxes.length), ...boxes.map((box, i) => deal(box, 42 + boxes.length + i)), dealer(42 + 2 * boxes.length, true),
  { type: 'turn', box: boxes[0], handIndex: 0, legalActions: ['hit', 'stand'] }];
const plan = (events, extra = {}) => ({ roomId: 'room-a', ver: 4, talkId: 'talk-4', auditSeq: 9, kind: 'plan', status: 'ready', windowId: 'window-a',
  configVersion: 'config-a', language: 'sv', startAt: 1000, endAt: 30000, lines: [{ index: 0, line: 'goodluck', lineId: 'a'.repeat(32) }], events, ...extra });
const settle = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise(setImmediate); };
const cue = { after: 0, frame: 9, silenceMs: 375, audioLeadMs: 220 };

// The speech port as the runtime fulfils it: the bank's takes for the predicted opening, the reservation bound to them.
function speechPort({ fail = null, hold = null } = {}) {
  const calls = { prewarm: [], prepare: [], discard: [], issue: [] };
  let n = 0;
  return { calls, port: {
    prewarm: async input => { calls.prewarm.push(input); return true; },
    async prepare(input) {
      calls.prepare.push(input);
      if (hold) await hold;
      if (fail) throw Object.assign(Error(fail), { code: fail });
      const events = JSON.parse(input.receipt.payload);
      const takeKey = committedOpeningTakeKey(withFilmedSteps(plan(events), material).events);
      input.reservation.bind(takeKey); input.reservation.assertCurrent();
      return { descriptor: { id: String(++n).repeat(32).slice(0, 32) }, takeKey, cue };
    },
    issue: (descriptor, recipient) => { calls.issue.push([descriptor.id, recipient.playerId]); return { kind: 'moving-speech-stream', id: descriptor.id, ticket: 'ticket-' + recipient.playerId }; },
    discard: async input => { calls.discard.push(input); return true; },
  } };
}
const bets = (line, boxes = [0], extra = {}) => line.observeBets({ roomId: 'room-a', roundKey: 'window-a', dealerId: 'dragan', boxes, names: ['Jakob'], ...extra });
const reader = line => createFilmedStepReader({ readConfig: async (roomId, version) => ({ roomId, configVersion: version, material }),
  opening: (roomId, presentation) => line.resolve(roomId, presentation) });

test('in time: the start\'s goodluck becomes the speak-moving step with the generated line, said once per round', async () => {
  const { calls, port } = speechPort(), openings = [];
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async input => `Lycka till, ${input.names[0]}!`, onOpening: value => openings.push(value) });
  assert.equal(bets(line), 'asking');
  await settle();
  assert.equal(calls.prewarm.length, 1, 'the GPU warms while the text is asked for');
  assert.equal(calls.prepare.length, 1); assert.equal(calls.prepare[0].text, 'Lycka till, Jakob!');
  assert.deepEqual(JSON.parse(calls.prepare[0].receipt.payload).filter(e => e.type === 'deal').map(e => [e.to, e.box, e.faceDown]),
    [['box', 0, false], ['dealer', null, false], ['box', 0, false], ['dealer', null, true]]);
  bets(line); await settle(); assert.equal(calls.prepare.length, 1, 'another bet on the same seats renders nothing new');
  const enriched = await reader(line)('room-a', plan(opening()));
  const step = enriched.events[0].moving;
  assert.equal(enriched.events[0].type, 'speak'); assert.equal(enriched.events[0].line, 'goodluck'); assert.equal(enriched.events[0].blocking, true, 'goodluck stays the fallback');
  assert.equal(step.text, 'Lycka till, Jakob!'); assert.deepEqual(step.cue, cue); assert.match(step.planKey, /^[a-f0-9]{64}$/);
  assert.deepEqual(enriched.events.slice(1).map(e => e.type), ['deal', 'deal', 'deal', 'deal', 'turn'], 'the cards are unchanged');
  assert.equal(openings.length, 1); assert.equal(openings[0].ver, 4);
  assert.deepEqual(openings[0].issue({ owner: 's', playerId: 'player-b' }), { kind: 'moving-speech-stream', id: step.speechId, ticket: 'ticket-player-b' });
  // The same start read again (every socket) gets the same answer and never a second line.
  assert.deepEqual(line.resolve('room-a', plan(opening())), line.resolve('room-a', plan(opening())));
  assert.equal(openings.length, 1);
  assert.equal(line.resolve('room-a', plan(opening(), { ver: 5 })), null, 'one line per round');
});

test('late: a line that is not ready at the start is dropped and goodluck plays as today; the deal never waits', async () => {
  let release; const hold = new Promise(resolve => { release = resolve; });
  const { calls, port } = speechPort({ hold });
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => 'Lycka till, Jakob!' });
  bets(line); await settle();
  const started = Date.now(), enriched = await reader(line)('room-a', plan(opening()));
  assert.ok(Date.now() - started < 500);
  assert.equal(enriched.events[0].moving, undefined); assert.equal(enriched.events[0].line, 'goodluck'); assert.equal(enriched.events[0].blocking, true);
  release(); await settle();
  assert.equal(calls.discard.length, 1, 'the late render is stopped');
});

test('no text, a refused text, a bank without the opening takes or a dealer change: goodluck', async () => {
  for (const setup of [
    { requestLine: async () => null }, { requestLine: async () => { throw Error('openclaw_unavailable'); } },
    { requestLine: async () => 'Lycka till och välkomna till bordet allihop, nu kör vi en riktigt lång runda' },
    { requestLine: async () => 'Lycka till‮!' }, { requestLine: async () => 'Lycka till!', fail: 'moving_deal_source_mismatch' },
    { requestLine: async () => 'Lycka till!', dealer: 'maud' },
  ]) {
    const { port } = speechPort({ fail: setup.fail }), traces = [];
    const line = createSharedRoomOpeningLine({ speech: port, requestLine: setup.requestLine, onTrace: value => traces.push(value) });
    bets(line); await settle();
    if (setup.dealer) bets(line, [0], { dealerId: setup.dealer });
    assert.equal((await reader(line)('room-a', plan(opening()))).events[0].moving, undefined);
    assert.ok(traces.some(value => value.event === 'opening_line_dropped'), JSON.stringify(traces));
    // The engine log's fields (child-diagnostics openingLine): the dealer and the time since the request, never the room's text.
    assert.ok(traces.every(value => Number.isSafeInteger(value.sinceMs) && value.sinceMs >= 0 && typeof value.dealerId === 'string'), JSON.stringify(traces));
  }
  // Without the runtime's room-deal speech (or without a text port) nothing is asked for at all.
  const off = createSharedRoomOpeningLine();
  assert.equal(off.enabled, false); assert.equal(bets(off), null);
  // Rörligt tal off (server.mjs passes no speech port): no text is asked for and no GPU is warmed.
  let asked = 0;
  const silent = createSharedRoomOpeningLine({ speech: null, requestLine: async () => { asked++; return 'Lycka till!'; } });
  assert.equal(silent.enabled, false); assert.equal(bets(silent), null); await settle(); assert.equal(asked, 0);
});

test('describe reads the room once per round; its operator reaches prewarm and prepare (the room publication reader)', async () => {
  const { calls, port } = speechPort(); let described = 0;
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async input => `Lycka till, ${input.names[0]}!` });
  const describe = async () => { described++; return { dealerId: 'dragan', context: { dealerId: 'dragan', roomId: 'room-a' }, operatorId: 'operator-a', names: ['Maja'] }; };
  line.observeBets({ roomId: 'room-a', roundKey: 'window-a', boxes: [0], describe }); await settle();
  line.observeBets({ roomId: 'room-a', roundKey: 'window-a', boxes: [0], describe }); await settle();
  assert.equal(described, 1);
  assert.equal(calls.prewarm[0].operatorId, 'operator-a'); assert.equal(calls.prepare[0].operatorId, 'operator-a');
  assert.equal(calls.prepare[0].text, 'Lycka till, Maja!');
});

test('plan change: new seats render once more; a start with other takes drops the line and its late packets', async () => {
  const { calls, port } = speechPort();
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => 'Lycka till, Jakob!' });
  bets(line, [0]); await settle();
  const first = calls.prepare[0].reservation;
  bets(line, [0, 3]); await settle();
  assert.equal(calls.prepare.length, 2, 'rendered again for the new opening');
  assert.equal(calls.discard.length, 1, 'the first render is stopped');
  assert.throws(() => first.assertCurrent(), /moving_deal_changed/);
  // The table commits box 0 only (the second player left before the start): other takes than the line's.
  const second = calls.prepare[1].reservation;
  const enriched = await reader(line)('room-a', plan(opening([0])));
  assert.equal(enriched.events[0].moving, undefined);
  assert.throws(() => second.assertCurrent(), /moving_deal_changed/, 'its remaining packets are dropped');
  // A third change has no render left: goodluck.
  const again = createSharedRoomOpeningLine({ speech: speechPort().port, requestLine: async () => 'Lycka till!' });
  bets(again, [0]); await settle(); bets(again, [0, 3]); await settle(); bets(again, [3]); await settle();
  assert.equal((await reader(again)('room-a', plan(opening([3])))).events[0].moving, undefined);
});

test('a start that reveals or settles at once (dealer blackjack) never carries the line', async () => {
  const line = createSharedRoomOpeningLine({ speech: speechPort().port, requestLine: async () => 'Lycka till!' });
  bets(line); await settle();
  const events = [...opening().slice(0, -1), { type: 'reveal', to: 'dealer', card: { r: 'A', s: '♠' }, shoeDraw: 44 }, { type: 'settle', dealerTotal: 21, dealerBlackjack: true, hands: [] }];
  assert.equal((await reader(line)('room-a', plan(events))).events[0].moving, undefined);
  assert.deepEqual(withMovingOpening(events, { speechId: 'a'.repeat(32), planKey: 'b'.repeat(64), text: 'Hej', cue }), events);
});

test('the channel sends the moving goodluck to every socket and each socket its own ticket; malformed steps are refused', async t => {
  const origin = 'https://game.invalid', binding = { actorId: 'player-a', sessionId: 'session-a', operatorId: 'operator-a', roomId: 'room-a', packageRevision: 7, expiresAt: Date.now() + 60000 };
  const snapshot = { contract: 'blackjack-table/1', roomId: 'room-a', version: 1, presentationVer: 4, configVersion: 'config-a', windowId: 'window-a', phase: 'round',
    roundId: 'round-a', turnSeq: 0, owners: ['player-a', null, null, null, null, null, null], seatGen: [1, 0, 0, 0, 0, 0, 0], bets: Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 })),
    deadline: null, actionDeadline: null, plan: null, round: null, shoe: null, players: [], serverNow: 1000,
    me: { id: 'player-a', seats: [0], memberGen: 1, active: true, available: 100, pausedUntil: null, insuranceDue: false, lastSettlement: null } };
  const line = createSharedRoomOpeningLine({ speech: speechPort().port, requestLine: async () => 'Lycka till, Jakob!' });
  bets(line); await settle();
  let presentation = await reader(line)('room-a', plan(opening()));
  const channel = createSharedRoomChannel({ origin, authorize: async () => binding, revalidate: async () => binding,
    readSnapshot: async () => snapshot, readPresentation: async () => presentation });
  t.after(() => channel.close());
  const frames = [], closed = [];
  const socket = { readyState: 1, bufferedAmount: 0, listeners: {}, on(event, fn) { this.listeners[event] = fn; }, off() {},
    send(text, done) { frames.push(JSON.parse(text)); done?.(); }, close(code, reason) { closed.push({ code, reason }); this.readyState = 3; } };
  // Only a socket that asked for opening frames gets one; a plain socket keeps goodluck.
  const plain = { ...socket, listeners: {}, sent: [], send(text, done) { this.sent.push(JSON.parse(text)); done?.(); } };
  (await channel.prepare(new Request(`${origin}/shared-room/room-a`, { headers: { origin } }))).attach(plain);
  (await channel.prepare(new Request(`${origin}/shared-room/room-a${OPENING_SPEECH_QUERY}`, { headers: { origin } }))).attach(socket);
  for (let n = 0; n < 50 && !frames.length && !closed.length; n++) await new Promise(setImmediate);
  assert.deepEqual(closed, []);
  const sent = frames[0].presentation.events[0].moving;
  assert.deepEqual({ type: frames[0].presentation.events[0].type, text: sent.text, cue: sent.cue }, { type: 'speak', text: 'Lycka till, Jakob!', cue });
  channel.emitOpeningSpeech('room-a', { ver: 4, speechId: sent.speechId }, recipient => ({ kind: 'moving-speech-stream', ticket: 'own-' + recipient.playerId }));
  assert.deepEqual(frames.at(-1), { type: 'shared-room-opening-speech', roomId: 'room-a', ver: 4, speechId: sent.speechId,
    speech: { kind: 'moving-speech-stream', ticket: 'own-player-a' } });
  assert.equal(plain.sent.some(frame => frame.type === 'shared-room-opening-speech'), false);
  assert.throws(() => channel.emitOpeningSpeech('room-a', { ver: 4, speechId: 'nope' }, () => null), /rejected/);
  presentation = { ...presentation, events: presentation.events.map((event, index) => index === 0 ? { ...event, moving: { ...event.moving, cue: { ...event.moving.cue, audioLeadMs: 0 } } } : event) };
  channel.emitCommitted('room-a');
  for (let n = 0; n < 50 && closed.length < 2; n++) await new Promise(setImmediate);
  assert.deepEqual(closed, [{ code: 1011, reason: 'shared_room_unavailable' }, { code: 1011, reason: 'shared_room_unavailable' }], 'both sockets refuse it');
});

test('the opening line text is short and personal; the OpenClaw adapter takes only a generated text', async () => {
  assert.equal(openingLineText('  Lycka   till, Jakob! '), 'Lycka till, Jakob!');
  assert.equal(openingLineText('ett två tre fyra fem sex sju åtta nio tio elva'), null);
  assert.equal(openingLineText(''), null); assert.equal(openingLineText(7), null);
  assert.match(openingLinePrompt({ names: ['Jakob', 'Maud', 'Jakob'] }), /Jakob, Maud med deras namn, högst åtta ord.*Lycka till, Jakob!/);
  assert.match(openingLinePrompt({ names: [], language: 'en' }), /the players, at most eight words/);
  const seen = [];
  const ask = openClawOpeningLine({ decide: async (request, status) => { seen.push([request, status]); return { kind: 'generatedText', exactText: 'Lycka till, Jakob!' }; } });
  assert.deepEqual(await ask({ requestId: 'opening-1', names: ['Jakob'], language: 'sv', status: { dealerId: 'maud' }, signal: AbortSignal.timeout(1000) }), { text: 'Lycka till, Jakob!', fallback: null });
  assert.deepEqual(seen[0][0].history, []); assert.deepEqual(seen[0][1], { dealerId: 'maud' });
  // 10 Nov 2026: an answer that cannot be said no longer leaves the round without a line (the drop cancelled the GPU job
  // at the provider and made the next answer a cold start): another kind, a long answer and an error give the example.
  const silent = openClawOpeningLine({ decide: async () => ({ kind: 'silence' }) });
  assert.deepEqual(await silent({ requestId: 'opening-2', names: [], status: {}, signal: AbortSignal.timeout(1000) }), { text: 'Lycka till, allihop!', fallback: 'kind' });
  const chatty = openClawOpeningLine({ decide: async () => ({ kind: 'generatedText', exactText: 'Lycka till, Jakob! Nu ska vi se om korten vill som du vill i kväll, det tror jag faktiskt.' }) });
  assert.deepEqual(await chatty({ requestId: 'opening-3', names: ['Jakob'], status: {}, signal: AbortSignal.timeout(1000) }), { text: 'Lycka till, Jakob!', fallback: 'sentence' });
  const long = openClawOpeningLine({ decide: async () => ({ kind: 'generatedText', exactText: 'ett två tre fyra fem sex sju åtta nio tio elva tolv' }) });
  assert.deepEqual(await long({ requestId: 'opening-4', names: ['Jakob'], status: {}, signal: AbortSignal.timeout(1000) }), { text: 'Lycka till, Jakob!', fallback: 'long' });
  const down = openClawOpeningLine({ decide: async () => { throw Error('openclaw_unavailable'); } });
  assert.deepEqual(await down({ requestId: 'opening-5', names: ['Jakob', 'Vera'], language: 'en', status: {}, signal: AbortSignal.timeout(1000) }), { text: 'Good luck, everyone!', fallback: 'error' });
  // An aborted request (the line was dropped or timed out) is never answered with the example.
  await assert.rejects(openClawOpeningLine({ decide: async () => { throw Error('aborted'); } })({ requestId: 'opening-6', names: [], status: {}, signal: AbortSignal.abort() }), /aborted/);
  // The example names one player only when the name itself is sayable; never control or bidi characters.
  assert.equal(openingLineFallback({ names: ['Jakob'] }), 'Lycka till, Jakob!');
  assert.equal(openingLineFallback({ names: ['Ja\u202ekob'] }), 'Lycka till, allihop!');
  assert.equal(openingLineFallback({ names: ['ett två tre fyra fem'] }), 'Lycka till, allihop!');
  assert.equal(openingLineFirstSentence('Lycka till!'), null, 'the whole text is not a first sentence of something longer');
  // The line's own port: a {text, fallback} answer is said and traced with the fallback's kind; a null answer still drops.
  const { port } = speechPort(), traces = [];
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => ({ text: 'Lycka till, allihop!', fallback: 'kind' }), onTrace: value => traces.push(value) });
  bets(line); await settle();
  assert.equal(traces.find(value => value.event === 'opening_line_text')?.reason, 'opening_line_text_fallback_kind');
  assert.ok(traces.some(value => value.event === 'opening_line_ready'), JSON.stringify(traces));
});

test('at most one paid line per round: expiry, a drop or a used line never asks again in the same window', async () => {
  const { calls, port } = speechPort(); let asked = 0;
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => { asked++; return 'Lycka till!'; }, lineMs: 20 });
  bets(line); await settle();
  assert.equal(calls.prewarm.length, 1); assert.equal(asked, 1);
  await new Promise(resolve => setTimeout(resolve, 40)); await settle();
  // The window is still open after the line expired: removing and placing bets starts nothing new.
  assert.equal(bets(line, [0, 3]), null); assert.equal(bets(line), null); await settle();
  assert.equal(calls.prewarm.length, 1); assert.equal(asked, 1); assert.equal(calls.prepare.length, 1);
  // The next round gets its own line.
  assert.equal(bets(line, [0], { roundKey: 'window-b' }), 'asking'); await settle(); assert.equal(asked, 2);
  // A used line: its round is done too.
  assert.ok((await reader(line)('room-a', plan(opening(), { windowId: 'window-b' }))).events[0].moving);
  assert.equal(bets(line, [0], { roundKey: 'window-b' }), null); assert.equal(asked, 2);
  // The marks are bounded (256, oldest out): the oldest round may ask again, a recent one may not.
  let n = 0;
  const many = createSharedRoomOpeningLine({ speech: speechPort().port, requestLine: async () => { n++; return null; } });
  for (let round = 0; round <= 256; round++) { bets(many, [0], { roundKey: 'w-' + round }); await settle(2); }
  await settle();
  assert.equal(n, 257);
  assert.equal(bets(many, [0], { roundKey: 'w-1' }), null, 'a recent round stays done');
  assert.equal(bets(many, [0], { roundKey: 'w-0' }), 'asking', 'the oldest mark was evicted');
});

test('nobody can hear it: no model question, no prewarm; a listener later lets the next bet ask', async () => {
  const { calls, port } = speechPort(); let asked = 0, hears = false;
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => { asked++; return 'Lycka till!'; } });
  assert.equal(bets(line, [0], { listening: () => hears }), null); await settle();
  assert.equal(bets(line, [0], { listening: () => { throw Error('channel_closed'); } }), null); await settle();
  assert.equal(asked, 0); assert.equal(calls.prewarm.length, 0);
  // The only listener leaves while the room is described: nothing paid starts, and the round stays open.
  hears = true;
  let release; const held = new Promise(resolve => { release = resolve; });
  const describe = async () => { await held; return { dealerId: 'dragan', context: { dealerId: 'dragan' }, operatorId: 'operator-a', names: ['Maja'] }; };
  assert.equal(line.observeBets({ roomId: 'room-a', roundKey: 'window-a', boxes: [0], describe, listening: () => hears }), 'asking');
  hears = false; release(); await settle();
  assert.equal(asked, 0); assert.equal(calls.prewarm.length, 0);
  hears = true;
  assert.equal(bets(line, [0], { listening: () => hears }), 'asking'); await settle();
  assert.equal(asked, 1); assert.equal(calls.prewarm.length, 1);
});

test('the prewarm carries the line\'s signal: a dropped line aborts its submitted job', async () => {
  const { calls, port } = speechPort();
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => 'Lycka till!' });
  bets(line); await settle();
  const { signal } = calls.prewarm[0];
  assert.ok(signal instanceof AbortSignal); assert.equal(signal.aborted, false);
  bets(line, [0], { dealerId: 'maud' });
  assert.equal(signal.aborted, true);
});

test('a start no socket hears: the buffered line is discarded at once; the channel counts the tickets it sent', async t => {
  const { calls, port } = speechPort(), openings = [];
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => 'Lycka till!', onOpening: value => openings.push(value) });
  bets(line); await settle();
  const step = (await reader(line)('room-a', plan(opening()))).events[0].moving;
  assert.ok(step); assert.equal(calls.discard.length, 0);
  await openings[0].discard();
  assert.equal(calls.discard.length, 1); assert.equal(calls.discard[0].descriptor.id, step.speechId);
  const origin = 'https://game.invalid', binding = { actorId: 'player-a', sessionId: 'session-a', operatorId: 'operator-a', roomId: 'room-a', packageRevision: 7, expiresAt: Date.now() + 60000 };
  const channel = createSharedRoomChannel({ origin, authorize: async () => binding, revalidate: async () => binding,
    readSnapshot: async () => { throw Error('not read'); }, readPresentation: async () => null });
  t.after(() => channel.close());
  const socket = () => ({ readyState: 1, bufferedAmount: 0, sent: [], on() {}, off() {}, send(text, done) { this.sent.push(text); done?.(); }, close() { this.readyState = 3; } });
  const issue = recipient => ({ kind: 'moving-speech-stream', ticket: 'own-' + recipient.playerId });
  assert.equal(channel.hearsOpening('room-a'), false);
  (await channel.prepare(new Request(`${origin}/shared-room/room-a`, { headers: { origin } }))).attach(socket());
  assert.equal(channel.hearsOpening('room-a'), false, 'a plain socket keeps goodluck');
  assert.equal(channel.emitOpeningSpeech('room-a', { ver: 4, speechId: 'a'.repeat(32) }, issue), 0);
  const listener = (await channel.prepare(new Request(`${origin}/shared-room/room-a${OPENING_SPEECH_QUERY}`, { headers: { origin } }))).attach(socket());
  assert.equal(channel.hearsOpening('room-a'), true); assert.equal(channel.hearsOpening('room-b'), false);
  assert.equal(channel.emitOpeningSpeech('room-a', { ver: 4, speechId: 'a'.repeat(32) }, () => null), 0, 'no ticket, no listener');
  assert.equal(channel.emitOpeningSpeech('room-a', { ver: 4, speechId: 'a'.repeat(32) }, issue), 1);
  listener.close();
  assert.equal(channel.hearsOpening('room-a'), false);
});

// 10 Nov 2026: Maud's table dropped every round's line with moving_deal_exact_video_missing, and each drop cancelled a
// prewarmed GPU job at the provider, so the chat answer after every round was a cold start.
test('a line the dealer\'s material cannot carry pauses the room: no model call and no prewarm in the next rounds', async () => {
  let at = 1000, asked = 0;
  const { calls, port } = speechPort({ fail: 'moving_deal_exact_video_missing' }), traces = [];
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => { asked++; return 'Lycka till!'; }, now: () => at, pauseMs: 60000, onTrace: value => traces.push(value) });
  bets(line); await settle();
  assert.equal(traces.at(-1).reason, 'moving_deal_exact_video_missing');
  const prewarms = calls.prewarm.length;
  assert.equal(asked, 1); assert.equal(prewarms, 1);
  // The next rounds within the pause: nothing is asked for and nothing is warmed.
  for (const roundKey of ['window-2', 'window-3']) { at += 20000; assert.equal(bets(line, [0], { roundKey }), null); await settle(); }
  assert.equal(asked, 1); assert.equal(calls.prewarm.length, prewarms);
  // After the pause a new publication gets its chance.
  at += 60000; assert.equal(bets(line, [0], { roundKey: 'window-4' }), 'asking'); await settle();
  assert.equal(asked, 2);
  // A transient drop (the plan changed, the lane was busy, the line was late) never pauses the room.
  const busy = speechPort({ fail: 'moving_speech_busy' }); let again = 0;
  const other = createSharedRoomOpeningLine({ speech: busy.port, requestLine: async () => { again++; return 'Lycka till!'; }, now: () => at, pauseMs: 60000 });
  bets(other); await settle(); bets(other, [0], { roundKey: 'window-2' }); await settle();
  assert.equal(again, 2);
});

// 10 Nov 2026: in production every line was dropped (moving_deal_exact_video_missing). The table plans its opening with
// the shoe transitions (withFilmedSteps over the room's native material); the line must be planned over exactly those
// takes, from the predicted opening, the frozen context and the bank.
function frozenFor(materialValue) {
  const takeVideos = profile.takes.map((take, index) => ({ id: id(index + 1), sha256: take.sha256, frames: take.frames,
    classification: { dealerId: 'dragan', kind: 'action', eventId: 'deal.dealer' } }));
  const shoeVideos = [[toShoe, 'to-shoe'], [fromShoe, 'from-shoe']].map(([clip, situation]) => ({ id: clip.id, sha256: clip.sha256, frames: 24,
    classification: { dealerId: 'dragan', eventId: 'transition.shoe', situation, kind: 'action', role: 'standard', label: situation, notes: '' } }));
  const videos = [...takeVideos, ...shoeVideos].map((row, i) => ({ ...row, dealer: 'dragan', available: true, bytes: 500 + i }));
  const project = { lines: [{ dealerId: 'dragan', eventId: 'deal.dealer', baselineVariantId: 'film0', variants: takeVideos.map((row, i) => ({ id: 'film' + i, videoGenerationId: row.id })) },
    { dealerId: 'dragan', eventId: 'transition.shoe', baselineVariantId: 'dragan.transition.shoe.baseline',
      variants: [{ id: 'dragan.transition.shoe.baseline', videoGenerationId: null },
        ...shoeVideos.map(row => ({ id: `dragan.transition.shoe.slot.${row.classification.situation}`, videoGenerationId: row.id }))] }] };
  const frozenContext = { schemaVersion: 3, project, inventory: { videos },
    records: videos.map(row => ({ id: row.id, sha256: row.sha256, size: row.bytes, contentType: 'video/mp4', classification: row.classification })) };
  assert.ok(materialValue.media.every(row => videos.some(video => video.id === row.id && video.sha256 === row.sha256)));
  return { frozenContext, sourceSet: { dealerId: 'dragan', clips: videos.map(row => ({ videoId: row.id, sha256: row.sha256, bytes: row.bytes, fps: 24,
    frameCount: row.frames, width: 1080, height: 1920 })) }, publicVideo: videoId => ({ id: videoId, src: '/api/presentation/room-video/fixture/' + videoId }) };
}

test('the rendered line and the committed start share one take key when the table deals with the shoe transitions', () => {
  // The table deals the boxed seats right to left (predictOpeningEvents); the bets name them in any order.
  for (const boxes of [[0], [0, 3], [1, 6, 4]]) {
    const committed = withFilmedSteps(plan(opening([...boxes].sort((a, b) => b - a))), material).events;
    const deals = committed.filter(event => event.type === 'deal');
    assert.ok(deals.every(event => event.filmedTake), 'the table films every opening card');
    assert.equal(deals[0].filmedTransitions.before.id, toShoe.id, 'the table reaches for the shoe before the first card');
    const f = frozenFor(material), predicted = predictOpeningEvents([...boxes]);
    const planned = prepareMovingDealPlan({ receipt: { version: 4, payload: JSON.stringify(predicted) }, version: 4, profile, ...f,
      transitions: movingDealTransitions(f.frozenContext, 'dragan') });
    assert.equal(preparedOpeningTakeKey(planned), committedOpeningTakeKey(committed), `seats ${boxes}`);
    assert.equal(planned.steps[0].transition, 'before');
    // The client: the sequence deals exactly the start's covered cards; the transition step lands none.
    const step = openingSpeechStep({ kind: 'plan', events: withMovingOpening(committed, { speechId: 'a'.repeat(32), planKey: 'b'.repeat(64), text: 'Hej', cue }) });
    assert.equal(openingSequenceMatches(planned, committed, step.covered), true);
    assert.equal(openingCardsLanded(planned, planned.steps[0].end - 1), 0);
    assert.equal(openingCardsLanded(planned, planned.steps[1].end - 1), 0, 'the first card lands when its take ends');
    assert.equal(openingCardsLanded(planned, planned.steps[1].end), 1);
    assert.equal(openingCardsLanded(planned, planned.frames.length), step.covered.length);
    // Without the transitions (the solo planner) the line would be rendered over other takes and dropped.
    if (boxes.length === 1) assert.notEqual(preparedOpeningTakeKey(prepareMovingDealPlan({ receipt: { version: 4, payload: JSON.stringify(predicted) }, version: 4,
      profile, ...f })), committedOpeningTakeKey(committed));
  }
});

test('the client matches only deal steps against the covered cards', () => {
  const committed = withFilmedSteps(plan(opening([0])), material).events;
  const covered = [1, 2, 3, 4];
  const take = (to, box, faceDown, first) => ({ first, end: first + 10, video: {}, event: { type: 'deal', to, box, faceDown, shoeDraw: first + 1 } });
  const steps = [take('box', 0, false, 24), take('dealer', null, false, 34), take('box', 0, false, 44), take('dealer', null, true, 54)];
  const transition = { first: 0, end: 24, video: {}, transition: 'before' };
  assert.equal(openingSequenceMatches({ steps: [transition, ...steps] }, committed, covered), true);
  assert.equal(openingSequenceMatches({ steps }, committed, covered), true);
  assert.equal(openingSequenceMatches({ steps: [transition, ...steps.slice(0, 3)] }, committed, covered), false);
  assert.equal(openingSequenceMatches({ steps: [transition, steps[1], steps[0], ...steps.slice(2)] }, committed, covered), false);
  assert.deepEqual([0, 23, 24, 33, 34, 44, 64].map(k => openingCardsLanded({ steps: [transition, ...steps] }, k)), [0, 0, 0, 0, 1, 2, 4]);
});

// A (10 Nov 2026, later): the pause above still let the first round of every hour pay. The line prewarmed a GPU job
// and asked the model, and only the render found that the material cannot carry it: the job was cancelled at the
// provider (the worker restarted) and a question asked 0.4 s after the round's first bet got text only. The free check
// (speech.plannable) now runs first.
const coded = code => Object.assign(Error(code), { code });
test('the free check first: a line the material cannot carry is dropped and the room paused before any prewarm or model call', async () => {
  let at = 1000, asked = 0;
  const { calls, port } = speechPort(), traces = [], checks = [];
  const line = createSharedRoomOpeningLine({ speech: { ...port, plannable: async input => { checks.push(input); throw coded('moving_deal_exact_video_missing'); } },
    requestLine: async () => { asked++; return 'Lycka till!'; }, now: () => at, pauseMs: 60000, onTrace: value => traces.push(value) });
  assert.equal(bets(line), 'asking'); await settle();
  assert.equal(checks.length, 1);
  assert.equal(calls.prewarm.length, 0, 'no GPU job was started, so none is cancelled at the provider');
  assert.equal(asked, 0, 'the model was never asked'); assert.equal(calls.prepare.length, 0);
  assert.deepEqual(traces.map(value => [value.event, value.reason ?? null]), [['opening_line_requested', null], ['opening_line_dropped', 'moving_deal_exact_video_missing']],
    'the same code as when the render failed');
  // The check plans the predicted opening with the render's own receipt and cue, for this room's dealer and operator.
  assert.deepEqual(JSON.parse(checks[0].receipt.payload).filter(e => e.type === 'deal').map(e => [e.to, e.box, e.faceDown]),
    [['box', 0, false], ['dealer', null, false], ['box', 0, false], ['dealer', null, true]]);
  assert.equal(checks[0].receipt.version, 1); assert.equal(checks[0].dealerId, 'dragan'); assert.equal(checks[0].roomId, 'room-a');
  assert.equal(typeof checks[0].cueFor, 'function'); assert.ok(checks[0].signal instanceof AbortSignal);
  // The same pause as today: the next rounds ask nothing at all, not even the check; after it the room asks again.
  for (const roundKey of ['window-2', 'window-3']) { at += 20000; assert.equal(bets(line, [0], { roundKey }), null); await settle(); }
  assert.equal(checks.length, 1); assert.equal(calls.prewarm.length, 0); assert.equal(asked, 0);
  at += 60000; assert.equal(bets(line, [0], { roundKey: 'window-4' }), 'asking'); await settle();
  assert.equal(checks.length, 2);
  // The round's goodluck plays as before.
  assert.equal((await reader(line)('room-a', plan(opening()))).events[0].moving, undefined);
});

test('the free check decides only on a structural code: a failed or slow read lets the round go on as before, and never pauses', async () => {
  let release; const never = new Promise(resolve => { release = resolve; });
  for (const [name, plannable] of [
    ['a publication read that failed', async () => { throw coded('moving_speech_publication_changed'); }],
    ['an error without a code', async () => { throw Error('network'); }],
    ['an unsupported dealer', async () => { throw coded('moving_speech_dealer_unavailable'); }],
    ['a plan code that is not structural', async () => { throw coded('moving_deal_unavailable'); }],
    ['a read slower than its bound', () => never],
  ]) {
    let asked = 0;
    const { calls, port } = speechPort(), traces = [];
    const line = createSharedRoomOpeningLine({ speech: { ...port, plannable }, requestLine: async () => { asked++; return 'Lycka till, Jakob!'; },
      planCheckMs: 20, pauseMs: 60000, onTrace: value => traces.push(value) });
    bets(line); await new Promise(resolve => setTimeout(resolve, 40)); await settle();
    assert.equal(calls.prewarm.length, 1, name); assert.equal(asked, 1, name); assert.equal(calls.prepare.length, 1, name);
    assert.ok(traces.some(value => value.event === 'opening_line_ready'), name);
    assert.ok((await reader(line)('room-a', plan(opening()))).events[0].moving, name + ': the line is said');
    assert.equal(bets(line, [0], { roundKey: 'window-2' }), 'asking', name + ': the room is not paused');
    await settle();
  }
  release();
});

test('the free check passes: the round is exactly as without the port, and the check ran before the prewarm and the text', async () => {
  const order = [];
  const { calls, port } = speechPort(), openings = [];
  const line = createSharedRoomOpeningLine({ onOpening: value => openings.push(value),
    speech: { ...port, plannable: async () => { order.push('plannable'); await settle(3); order.push('planned'); return { takeKey: 'a'.repeat(64), cue }; },
      prewarm: async input => { order.push('prewarm'); return port.prewarm(input); } },
    requestLine: async input => { order.push('text'); return `Lycka till, ${input.names[0]}!`; } });
  assert.equal(bets(line), 'asking'); await settle(40);
  assert.deepEqual(order.slice(0, 2), ['plannable', 'planned']); assert.deepEqual(order.slice(2).sort(), ['prewarm', 'text'], 'then both, side by side as before');
  assert.equal(calls.prewarm.length, 1); assert.equal(calls.prepare.length, 1); assert.equal(calls.prepare[0].text, 'Lycka till, Jakob!');
  const step = (await reader(line)('room-a', plan(opening()))).events[0].moving;
  assert.equal(step.text, 'Lycka till, Jakob!'); assert.deepEqual(step.cue, cue); assert.equal(openings.length, 1);
  // A line dropped while the check runs (the dealer changed) starts nothing afterwards.
  let finish; const held = new Promise(resolve => { finish = resolve; });
  const other = speechPort(); let asked = 0;
  const late = createSharedRoomOpeningLine({ speech: { ...other.port, plannable: () => held }, requestLine: async () => { asked++; return 'Lycka till!'; } });
  bets(late); await settle(); bets(late, [0], { dealerId: 'maud' }); finish({ takeKey: 'a'.repeat(64), cue }); await settle();
  assert.equal(other.calls.prewarm.length, 0); assert.equal(asked, 0);
  // A port whose plannable is not a function is refused at construction.
  assert.throws(() => createSharedRoomOpeningLine({ speech: { ...port, plannable: true }, requestLine: async () => null }), /Invalid opening line ports/);
});

// 10 Nov 2026 (shoe transitions): a bank built before it held the shoe transitions (source_mismatch) and a shoe
// transition whose key, framing or source fit differs from the takes' (geometry_changed) are the dealer's material too:
// the next round would plan the same clips, so the free check drops the line and pauses the room before anything paid.
test('the free check treats an old bank and a transition of another geometry as structural: no prewarm, no model call, the room paused', async () => {
  for (const code of ['moving_deal_source_mismatch', 'moving_deal_geometry_changed']) {
    let asked = 0;
    const { calls, port } = speechPort(), traces = [];
    const line = createSharedRoomOpeningLine({ speech: { ...port, plannable: async () => { throw coded(code); } },
      requestLine: async () => { asked++; return 'Lycka till!'; }, pauseMs: 60000, onTrace: value => traces.push([value.event, value.reason ?? null]) });
    assert.equal(bets(line), 'asking'); await settle();
    assert.deepEqual(traces, [['opening_line_requested', null], ['opening_line_dropped', code]]);
    assert.deepEqual([calls.prewarm.length, calls.prepare.length, asked], [0, 0, 0], code);
    assert.equal(bets(line, [0], { roundKey: 'window-2' }), null, code + ': the room is paused');
  }
});

// Förbuffring (11 Nov 2026, production: a dealer whose goodluck is a silent gesture has no time before the first card, and
// a stream opened at the start never made it). The rendered line is offered at once to the sockets that buffer it.
test('a rendered line is offered to the buffering sockets once per render, and only while it is the round\'s ready line', async () => {
  const { port } = speechPort(), traces = [], offers = [];
  port.buffer = (descriptor, recipient) => ({ kind: 'moving-speech-stream', id: descriptor.id, ticket: 'early-' + recipient.playerId });
  const line = createSharedRoomOpeningLine({ speech: port, requestLine: async () => 'Lycka till, Jakob!', onTrace: value => traces.push(value) });
  const recipient = { owner: 's', playerId: 'player-a' };
  const buffer = offer => { offers.push(offer); return offer.issue(recipient) ? 2 : 0; };
  bets(line, [0], { buffer }); await settle();
  assert.equal(offers.length, 1); assert.match(offers[0].speechId, /^[a-f0-9]{32}$/);
  assert.deepEqual(offers[0].issue(recipient), { kind: 'moving-speech-stream', id: offers[0].speechId, ticket: 'early-player-a' });
  assert.deepEqual(traces.map(value => value.event), ['opening_line_requested', 'opening_line_text', 'opening_line_ready', 'opening_line_buffered']);
  assert.equal(traces.at(-1).sockets, 2); assert.equal(traces.at(-1).dealerId, 'dragan');
  bets(line, [0], { buffer }); await settle(); assert.equal(offers.length, 1, 'another bet on the same seats offers nothing new');
  // New seats: the first render is stopped and can no longer be buffered; the second is offered with its own speech.
  bets(line, [0, 3], { buffer }); await settle();
  assert.equal(offers.length, 2); assert.notEqual(offers[1].speechId, offers[0].speechId);
  assert.equal(offers[0].issue(recipient), null); assert.ok(offers[1].issue(recipient));
  // The start carries the second render: its own tickets follow (onOpening), and no buffer ticket is issued any more.
  const openings = [];
  const step = (await createFilmedStepReader({ readConfig: async (roomId, version) => ({ roomId, configVersion: version, material }),
    opening: (roomId, presentation) => line.resolve(roomId, presentation, { onOpening: value => openings.push(value) }) })('room-a', plan(opening([3, 0])))).events[0].moving;
  assert.equal(step.speechId, offers[1].speechId); assert.equal(openings.length, 1);
  assert.equal(offers[1].issue(recipient), null);
  // No socket asked: nothing is traced. A speech port without buffer, or a round without the buffer port: nothing is offered.
  const quiet = [], silent = createSharedRoomOpeningLine({ speech: port, requestLine: async () => 'Lycka till!', onTrace: value => quiet.push(value) });
  bets(silent, [0], { buffer: () => 0 }); await settle();
  assert.deepEqual(quiet.map(value => value.event), ['opening_line_requested', 'opening_line_text', 'opening_line_ready']);
  const { port: plain } = speechPort(), none = [];
  const without = createSharedRoomOpeningLine({ speech: plain, requestLine: async () => 'Lycka till!' });
  bets(without, [0], { buffer: offer => { none.push(offer); return 1; } }); await settle();
  assert.deepEqual(none, []);
  assert.ok((await reader(without)('room-a', plan(opening()))).events[0].moving, 'the line itself is as without the port');
  assert.throws(() => createSharedRoomOpeningLine({ speech: { ...plain, buffer: true }, requestLine: async () => 'x' }), /Invalid opening line ports/);
  // A buffer port that throws never costs the line.
  const { port: third } = speechPort(); third.buffer = () => { throw Error('relay'); };
  const sturdy = createSharedRoomOpeningLine({ speech: third, requestLine: async () => 'Lycka till!' });
  bets(sturdy, [0], { buffer: () => { throw Error('channel'); } }); await settle();
  assert.ok((await reader(sturdy)('room-a', plan(opening()))).events[0].moving);
});

// 11 Nov 2026 (production 04:59Z, 06:24Z, 08:35Z): a ready line was dropped as plan_changed at a table with one player
// where nothing changed. Each start settled at once (the player's blackjack). The line now says which part differed.
test('a ready line that the start drops says which part of the plan changed, as a fixed code', async () => {
  const dropped = async act => {
    const traces = [], line = createSharedRoomOpeningLine({ speech: speechPort().port, requestLine: async () => 'Lycka till!', onTrace: value => traces.push(value) });
    bets(line, [0]); await settle();
    await act(line); await settle();
    const drop = traces.find(value => value.event === 'opening_line_dropped');
    assert.equal(drop?.reason, 'opening_line_plan_changed');
    assert.deepEqual(Object.keys(drop).sort(), ['dealerId', 'detail', 'event', 'reason', 'roomId', 'roundKey', 'sinceMs'], 'never a card, a seat or a player');
    return drop.detail;
  };
  const blackjack = [...opening().slice(0, -1), { type: 'reveal', to: 'dealer', card: { r: '9', s: '♠' }, shoeDraw: 44 }, { type: 'settle', dealerTotal: 19, dealerBlackjack: false, hands: [] }];
  assert.equal(await dropped(line => reader(line)('room-a', plan(blackjack))), 'start_reveals');
  assert.equal(await dropped(line => reader(line)('room-a', plan(opening([3])))), 'takes');
  assert.equal(await dropped(line => reader(line)('room-a', plan(opening(), { windowId: 'window-b' }))), 'round');
  assert.equal(await dropped(async line => line.resolve('room-a', plan(opening()))), 'takes_unfilmed');
  assert.equal(await dropped(async line => { bets(line, [0, 3]); await settle(); bets(line, [3]); }), 'renders');
  assert.equal(await dropped(async line => { bets(line, []); }), 'no_seats');
});

// 11 Nov 2026: a line the lane did not admit says why (the drift controller's sub-reason on the port's error).
test('a dropped line carries why the lane did not admit it, as a fixed code and only then', async () => {
  for (const [driftReason, expected] of [['worker_starting', 'worker_starting'], ['Session 12 Open', undefined], [undefined, undefined]]) {
    const traces = [];
    const refusal = () => { const error = Object.assign(Error('drift_not_admitting'), { code: 'drift_not_admitting' });
      return driftReason === undefined ? error : Object.defineProperty(error, 'driftReason', { value: driftReason }); };
    const line = createSharedRoomOpeningLine({ requestLine: async () => 'Lycka till!', onTrace: value => traces.push(value),
      speech: { prewarm: async () => false, prepare: async () => { throw refusal(); }, issue: () => null, discard: async () => false } });
    line.observeBets({ roomId: 'room-a', roundKey: 'window-a', dealerId: 'maud', context: { dealerId: 'maud' }, boxes: [3], names: ['Jakob'] });
    for (let i = 0; i < 200 && !traces.some(value => value.event === 'opening_line_dropped'); i++) await new Promise(setImmediate);
    const dropped = traces.find(value => value.event === 'opening_line_dropped');
    assert.equal(dropped?.reason, 'drift_not_admitting'); assert.equal(dropped.detail, expected, String(driftReason));
    line.close();
  }
});
