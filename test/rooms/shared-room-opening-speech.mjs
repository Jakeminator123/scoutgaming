// PR E (tal under given): the shared table's opening line said over the opening deal, in the room client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createSharedRoomPresentationPorts } from '../../services/game/public/shared-room-presentation.mjs';
import { readOpeningSpeech, openingSpeechStep, openingSequenceMatches, createOpeningSpeechStore, OPENING_SPEECH_QUERY } from '../../services/game/public/shared-room-opening-speech.mjs';
import { planFilmedTimeline } from '../../packages/presentation/runtime/filmed-deal-timeline.mjs';
import { DRAGAN_KEVIN_PROFILE as dragan } from '../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';

const roomId = 'room-a', actor = 'alice', speechId = 'a'.repeat(32), text = 'Lycka till, Jakob!';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function snapshot(presentationVer) {
  return { contract: 'blackjack-table/1', roomId, version: presentationVer, presentationVer, configVersion: 'cfg-1', windowId: 'window-1',
    phase: 'round', roundId: 'round-1', turnSeq: 0, owners: [actor, null, null, null, null, null, null], seatGen: Array(7).fill(0), bets: Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 })),
    players: [], deadline: null, actionDeadline: null, plan: null, round: null, serverNow: 1000, unopened: false,
    me: { id: actor, seats: [0], memberGen: 0, active: true, available: 1000, pausedUntil: 0, insuranceDue: false, lastSettlement: null } };
}
const moving = { speechId, planKey: 'b'.repeat(64), text, cue: { after: 0, frame: 9, silenceMs: 375, audioLeadMs: 220 } };
const events = [{ type: 'speak', line: 'goodluck', blocking: true, moving }, { type: 'deal', to: 'box', box: 0, shoeDraw: 1, faceDown: false },
  { type: 'deal', to: 'dealer', box: null, shoeDraw: 2, faceDown: false }, { type: 'deal', to: 'box', box: 0, shoeDraw: 3, faceDown: false },
  { type: 'deal', to: 'dealer', box: null, shoeDraw: 4, faceDown: true }, { type: 'turn', box: 0, handIndex: 0, legalActions: ['hit'] }];
const plan = { roomId, ver: 2, kind: 'plan', talkId: 'talk', startAt: 1000, endAt: 100000, events };
const sequence = { version: 2, steps: events.slice(1, 5).map((event, i) => ({ first: i * 10, end: i * 10 + 10, event: { to: event.to, box: event.box, faceDown: event.faceDown, shoeDraw: i + 1 } })) };
const descriptor = { schemaVersion: 1, kind: 'moving-speech-stream', id: speechId, requestId: 'opening-1', dealerId: 'paow', exactText: text, presentationVersion: 2 };

function harness({ playSpeech, muted = () => false, filmedProfile = null, clock = () => 1000, signal = new AbortController().signal } = {}) {
  const shown = [], presented = [], states = [], captions = [], restored = [];
  const media = { state: patch => states.push(patch), present: event => { presented.push(event); return Promise.resolve(true); }, close() {} };
  const cards = { restore: round => restored.push(round), sync() {}, clear() {}, show: draw => shown.push(draw), reveal() {}, close() {} };
  const composition = { prepareClip() {}, renderFrame: () => true, setMovingSpeechLayer() {}, close() {} };
  const ports = createSharedRoomPresentationPorts({ media, cards, composition, clock, filmedProfile, dealerId: 'paow', host: { id: 'scene' }, muted,
    caption: { show: value => captions.push(value) }, playSpeech });
  // A mount first, then the start as a new state on the same connection.
  ports.restoreSnapshot(snapshot(1), { signal, receivedAt: 1000 }); ports.restoreSnapshot(snapshot(2), { signal, receivedAt: 1000 });
  return { ports, shown, presented, states, captions, signal, restored };
}
const settle = async (n = 4) => { for (let i = 0; i < n; i++) await turn(); };

test('the frame, the step and the sequence are read exactly; the socket asks for them with its own query', () => {
  assert.equal(OPENING_SPEECH_QUERY, '?chat-reactions=1&opening-speech=1');
  const frame = { type: 'shared-room-opening-speech', roomId, ver: 2, speechId, speech: descriptor };
  assert.deepEqual(readOpeningSpeech(frame, roomId), { ver: 2, speechId, speech: descriptor });
  for (const bad of [{ ...frame, roomId: 'room-b' }, { ...frame, extra: 1 }, { ...frame, ver: 0 }, { ...frame, speech: { ...descriptor, id: 'c'.repeat(32) } }])
    assert.throws(() => readOpeningSpeech(bad, roomId), /shared_room_invalid_state/);
  const step = openingSpeechStep(plan);
  assert.deepEqual([step.index, step.covered], [0, [1, 2, 3, 4]]);
  assert.equal(openingSpeechStep({ ...plan, events: [...events, { type: 'reveal', to: 'dealer', shoeDraw: 4 }] }), null);
  assert.equal(openingSpeechStep({ ...plan, events: events.map(({ moving: _m, ...event }) => event) }), null);
  assert.equal(openingSequenceMatches(sequence, events, step.covered), true);
  assert.equal(openingSequenceMatches({ steps: sequence.steps.slice(1) }, events, step.covered), false);
  assert.equal(openingSequenceMatches({ steps: sequence.steps.map((row, i) => i === 0 ? { ...row, event: { ...row.event, box: 3 } } : row) }, events, step.covered), false);
  const store = createOpeningSpeechStore({ limit: 2 });
  store.offer({ ver: 1, speechId, speech: 1 }); store.offer({ ver: 2, speechId, speech: 2 }); store.offer({ ver: 3, speechId, speech: 3 });
  assert.equal(store.take(1, speechId), null); assert.equal(store.take(2, 'c'.repeat(32)), null); assert.equal(store.take(2, speechId), 2); assert.equal(store.take(2, speechId), null);
});

test('with its ticket the line is said over the deal: no goodluck clip, the speech player deals the covered cards', async () => {
  const h = harness({ playSpeech: async (value, options) => {
    assert.equal(value, descriptor); assert.equal(options.exactText, text);
    options.onSequenceReady(sequence); await options.beforeStart(); options.onStart(text);
    for (let k = 0; k < 40; k++) { options.onSequenceFrame(sequence, k); if (k % 10 === 0) await turn(); }
    options.onSequenceEnd();
  } });
  h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
  await h.ports.present(plan, { signal: h.signal });
  assert.deepEqual(h.presented, [], 'neither goodluck nor the covered takes went to the media path');
  assert.deepEqual(h.shown, [1, 2, 3, 4], 'each covered card once, in order');
  assert.deepEqual(h.captions, [text]);
  assert.ok(h.states.some(patch => patch.speech === true));
});

test('without a ticket, muted, or a line that fails before it starts: goodluck plays in its place as before', async () => {
  for (const setup of [{ ticket: false }, { ticket: true, muted: () => true }, { ticket: true, playSpeech: async () => { throw Error('moving_speech_unavailable'); } },
    { ticket: true, playSpeech: async options => options, wrongSequence: true }]) {
    const h = harness({ muted: setup.muted, playSpeech: setup.wrongSequence
      ? async (_value, options) => { options.onSequenceReady({ ...sequence, version: 3 }); options.onStart(text); }
      : setup.playSpeech ?? (async () => {}) });
    if (setup.ticket) h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
    await h.ports.present(plan, { signal: h.signal });
    assert.equal(h.presented[0]?.line, 'goodluck', JSON.stringify(setup));
    assert.deepEqual(h.presented.slice(1).map(event => event.shoeDraw), [1, 2, 3, 4], 'the media path deals as always');
  }
});

test('a line that fails mid-deal leaves the remaining cards to the media path', async () => {
  const h = harness({ playSpeech: async (_value, options) => {
    options.onSequenceReady(sequence); options.onStart(text);
    for (let k = 0; k < 15; k++) options.onSequenceFrame(sequence, k);
    await turn(); throw Error('moving_speech_unavailable');
  } });
  h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
  await h.ports.present(plan, { signal: h.signal });
  assert.deepEqual(h.shown.slice(0, 1), [1], 'the first card came with the line');
  assert.deepEqual(h.presented.map(event => event.shoeDraw), [2, 3, 4]);
});

// 10 Nov 2026: the table's opening begins with the reach for the shoe, so the line's sequence does too: a transition
// step of its own frames that lands no card. The cards still land as their takes end; the media path plays nothing.
test('a sequence that starts with the shoe transition lands each covered card when its take ends, never during the transition', async () => {
  const withShoe = { version: 2, steps: [{ first: 0, end: 24, video: {}, transition: 'before' },
    ...sequence.steps.map(row => ({ ...row, first: row.first + 24, end: row.end + 24 }))] };
  assert.equal(openingSequenceMatches(withShoe, events, openingSpeechStep(plan).covered), true);
  const landed = [];
  const h = harness({ playSpeech: async (_value, options) => {
    options.onSequenceReady(withShoe); await options.beforeStart(); options.onStart(text);
    for (let k = 0; k < 64; k++) { options.onSequenceFrame(withShoe, k); if ([23, 33, 34, 63].includes(k)) { await turn(); landed.push([k, h.shown.length]); } }
    options.onSequenceEnd();
  } });
  h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
  await h.ports.present(plan, { signal: h.signal });
  assert.deepEqual(landed, [[23, 0], [33, 0], [34, 1], [63, 3]]);
  assert.deepEqual(h.presented, [], 'neither goodluck, the shoe transition nor the covered takes went to the media path');
  assert.deepEqual(h.shown, [1, 2, 3, 4]);
});

// 11 Nov 2026 (production, Maud's table): the line's ticket comes with the start, so its stream is opened only then and
// its voice arrived 1.2 s later, where the fixed 1.2 s bound had just cancelled it (five rounds of five). The start
// now waits for the line as long as goodluck's own time allows (at most OPENING_START_MAX_MS, 4.5 s).
test('a line whose stream needs two seconds after the start still replaces goodluck; one that never starts gives way after the bound', async () => {
  const late = harness({ playSpeech: async (_value, options) => {
    await new Promise(resolve => setTimeout(resolve, 2000));
    options.onSequenceReady(sequence); await options.beforeStart(); options.onStart(text);
    for (let k = 0; k < 40; k++) { options.onSequenceFrame(sequence, k); if (k % 10 === 0) await turn(); }
    options.onSequenceEnd();
  } });
  late.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
  await late.ports.present(plan, { signal: late.signal });
  assert.deepEqual(late.presented, [], 'goodluck did not take the place of a line that started within its time');
  assert.deepEqual(late.shown, [1, 2, 3, 4]);
  // Never starts: the player only ends when the start cancels it.
  let cancelled = null;
  const never = harness({ playSpeech: (_value, options) => new Promise((_resolve, reject) =>
    options.signal.addEventListener('abort', () => { cancelled = options.signal.reason?.message ?? 'aborted'; reject(options.signal.reason); }, { once: true })) });
  never.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
  const startedAt = Date.now();
  await never.ports.present(plan, { signal: never.signal });
  const waited = Date.now() - startedAt;
  assert.ok(waited >= 4400 && waited < 6500, 'waited ' + waited + ' ms');
  assert.equal(cancelled, 'Opening line late');
  assert.equal(never.presented[0]?.line, 'goodluck');
  assert.deepEqual(never.presented.slice(1).map(event => event.shoeDraw), [1, 2, 3, 4], 'the media path deals as always');
});

// Review of #1297: a filmed dealer (production) has a timeline, and it times only the film: its first take starts at the
// opening lead (700 ms) whatever goodluck's length. Goodluck's time is the window's room beyond the film (deviationMs
// below 0), so the first covered card's planned start counted without it kept the bound at 1.2 s and the line late.
test('with a filmed timeline the line may begin within the plan\'s room for goodluck, and without room it gives way at 1.2 s', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const settle = async () => { for (let i = 0; i < 4; i++) await turn(); };
  const filmMs = Math.ceil(planFilmedTimeline({ profile: dragan, dealerId: 'paow', events, startAt: 0 }).realEndMs);
  for (const [roomMs, gaveWay] of [[4500, false], [0, true]]) {
    let startedAt = null, cancelledAt = null;
    const h = harness({ filmedProfile: dragan, clock: Date.now, playSpeech: async (_value, options) => {
      options.signal.addEventListener('abort', () => { if (options.signal.reason?.message === 'Opening line late') cancelledAt = Date.now() - begin; }, { once: true });
      await new Promise(resolve => setTimeout(resolve, 2000));
      options.onSequenceReady(sequence); await options.beforeStart(); options.onStart(text); startedAt = Date.now() - begin;
      for (let k = 0; k < 40; k++) { options.onSequenceFrame(sequence, k); if (k % 10 === 0) await turn(); }
      options.onSequenceEnd();
    } });
    h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
    const begin = Date.now();let done = false;
    const presenting = h.ports.present({ ...plan, startAt: begin, endAt: begin + filmMs + roomMs }, { signal: h.signal }).finally(() => { done = true; });
    for (let i = 0; i < 2000 && !done; i++) { t.mock.timers.tick(25); await settle(); }
    await presenting;
    if (gaveWay) {
      assert.ok(cancelledAt >= 1200 && cancelledAt < 1300, 'a window without room for speech waits only the least bound: ' + cancelledAt);
      assert.equal(h.presented[0]?.line, 'goodluck');
      assert.deepEqual(h.presented.slice(1).map(event => event.shoeDraw), [1, 2, 3, 4]);
    } else {
      assert.equal(cancelledAt, null, 'the line was not cancelled at 1.2 s');
      assert.ok(startedAt >= 2000 && startedAt < 2100, 'started at ' + startedAt);
      assert.deepEqual(h.presented, [], 'goodluck did not take the place of a line that started within the plan\'s room');
    }
    assert.deepEqual(h.shown, [1, 2, 3, 4]);
  }
});

// 11 Nov 2026 (production, Maud's table): the public proxy ended the room socket 2.6 s after a start whose line had its
// ticket and its stream, and the line was cancelled ("Speech cancelled received=0"). The socket is not the speech: the
// presentation ends with it (the next socket restores the cards), the line plays on and holds the dealer like an answer.
test('the socket of the table closing under the line ends its presentation, never the line', async () => {
  const connection = new AbortController(), gate = deferred();
  let options;
  const h = harness({ signal: connection.signal, playSpeech: async (_value, given) => {
    options = given; given.onSequenceReady(sequence); await given.beforeStart(); given.onStart(text);
    for (let k = 0; k < 15; k++) given.onSequenceFrame(sequence, k);
    await gate.promise;
    for (let k = 15; k < 40; k++) given.onSequenceFrame(sequence, k);
    given.onSequenceEnd(); given.assertCurrent();
  } });
  h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
  const presenting = h.ports.present(plan, { signal: connection.signal });
  await settle(); assert.deepEqual(h.shown, [1], 'the first card came with the line');
  connection.abort();
  await assert.rejects(presenting, { name: 'AbortError' }, 'the presentation ends with its socket at once');
  assert.equal(options.signal.aborted, false, 'the line keeps its stream'); options.assertCurrent();
  assert.deepEqual(h.states.at(-1), { action: true, speech: true, command: 'shared-disconnect' }, 'the idle film stays paused under the line');
  // The next socket of the same room and configuration restores the cards; the line still holds the dealer.
  const next = new AbortController();
  h.ports.restoreSnapshot(snapshot(2), { signal: next.signal, receivedAt: 1000 });
  assert.equal(h.restored.length, 2); assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: true });
  // A plan that comes meanwhile lands its cards without film, as under an answer that speaks.
  h.ports.restoreSnapshot(snapshot(3), { signal: next.signal, receivedAt: 1000 });
  await h.ports.present({ ...plan, ver: 3, events: [{ type: 'deal', to: 'box', box: 0, shoeDraw: 5, faceDown: false }] }, { signal: next.signal });
  assert.deepEqual(h.presented, [], 'no film takes the dealer from the line'); assert.deepEqual(h.shown, [1, 5]);
  assert.equal(options.signal.aborted, false);
  gate.resolve(); await settle();
  assert.deepEqual(h.shown, [1, 5], 'the line places no card after its presentation ended');
  assert.deepEqual(h.states.at(-1), { speech: false, ready: false }, 'the line gives the dealer back when it has ended');
  assert.deepEqual(h.captions, [text]);
  h.ports.close();
});

test('a line kept over a closed socket ends when the reconnect gave up, when the next state names another configuration, and with the table', async () => {
  for (const end of ['lost', 'config', 'close']) {
    const connection = new AbortController();
    let options, reason = null;
    const h = harness({ signal: connection.signal, playSpeech: (_value, given) => new Promise((_resolve, reject) => {
      options = given; given.onSequenceReady(sequence); given.onStart(text);
      given.signal.addEventListener('abort', () => { reason = given.signal.reason?.message; reject(given.signal.reason); }, { once: true });
    }) });
    h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
    const presenting = h.ports.present(plan, { signal: connection.signal });
    await settle(); connection.abort();
    await assert.rejects(presenting, { name: 'AbortError' });
    assert.equal(options.signal.aborted, false, end);
    if (end === 'lost') h.ports.connectionLost();
    else if (end === 'config') h.ports.restoreSnapshot({ ...snapshot(2), configVersion: 'cfg-2' }, { signal: new AbortController().signal, receivedAt: 1000 });
    else h.ports.close();
    assert.equal(options.signal.aborted, true, end);
    assert.equal(reason, end === 'close' ? 'Opening line closed' : 'Opening line disconnect');
    if (end === 'config') assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: false }, 'the new state has the dealer');
    await settle(); h.ports.close();
  }
});

// The reconnect does not decide whether a line is said: one that had not begun gets what was left of its start bound
// (4.5 s from the start here), then it is left out as a late line always was.
test('a line that had not begun when the socket closed may still begin within its start bound, and is left out after it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  for (const beginsAt of [3000, null]) {
    const connection = new AbortController();
    let reason = null;
    const h = harness({ signal: connection.signal, clock: Date.now, playSpeech: (_value, given) => new Promise((resolve, reject) => {
      given.signal.addEventListener('abort', () => { reason = given.signal.reason?.message; reject(given.signal.reason); }, { once: true });
      if (beginsAt) setTimeout(() => { given.onSequenceReady(sequence); given.onStart(text); given.onSequenceEnd(); resolve(); }, beginsAt);
    }) });
    h.ports.openingSpeech({ ver: 2, speechId, speech: descriptor });
    const presenting = h.ports.present(plan, { signal: connection.signal });
    await settle(); t.mock.timers.tick(1000); await settle();
    connection.abort();
    await assert.rejects(presenting, { name: 'AbortError' });
    assert.deepEqual(h.presented, [], 'a presentation that ended plays no goodluck');
    h.ports.restoreSnapshot(snapshot(2), { signal: new AbortController().signal, receivedAt: 1000 });
    assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: true });
    t.mock.timers.tick(3400); await settle();
    if (beginsAt) { assert.deepEqual(h.captions, [text], 'it began 3 s after the start'); assert.equal(reason, null); }
    else {
      assert.equal(reason, null, 'not before the bound');
      t.mock.timers.tick(200); await settle();
      assert.equal(reason, 'Opening line late'); assert.deepEqual(h.captions, []);
    }
    assert.deepEqual(h.shown, [], 'its cards came with the restored state');
    assert.deepEqual(h.states.at(-1), { speech: false, ready: false }, 'the idle film resumes');
    h.ports.close();
  }
});
