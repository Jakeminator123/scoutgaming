// PR E (tal under given): the shared table's opening line said over the opening deal, in the room client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createSharedRoomPresentationPorts } from '../../services/game/public/shared-room-presentation.mjs';
import { readOpeningSpeech, readOpeningBuffer, openingSpeechStep, openingSequenceMatches, createOpeningSpeechStore, OPENING_SPEECH_QUERY, OPENING_BUFFER_QUERY } from '../../services/game/public/shared-room-opening-speech.mjs';
import { RECORDED_LINE_QUERY } from '../../services/game/public/shared-room-recorded-line.mjs';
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

// started false: the mount only (the betting window); the test brings the start itself.
function harness({ playSpeech, muted = () => false, filmedProfile = null, clock = () => 1000, signal = new AbortController().signal, started = true } = {}) {
  const shown = [], presented = [], states = [], captions = [], restored = [], drawn = [];
  const media = { state: patch => states.push(patch), present: event => { presented.push(event); return Promise.resolve(true); }, close() {} };
  const cards = { restore: round => restored.push(round), sync() {}, clear() {}, show: draw => shown.push(draw), reveal() {}, close() {} };
  // drawn: everything that reached the room's composition, in order.
  const composition = { prepareClip(compositing) { drawn.push(['prepare', compositing?.key ?? null]); }, renderFrame: frame => { drawn.push(['frame', frame]); return true; },
    setMovingSpeechLayer(layer) { drawn.push(['layer', layer?.name ?? null]); }, close() {} };
  const ports = createSharedRoomPresentationPorts({ media, cards, composition, clock, filmedProfile, dealerId: 'paow', host: { id: 'scene' }, muted,
    caption: { show: value => captions.push(value) }, playSpeech });
  // A mount first, then the start as a new state on the same connection.
  ports.restoreSnapshot(snapshot(1), { signal, receivedAt: 1000 }); if (started) ports.restoreSnapshot(snapshot(2), { signal, receivedAt: 1000 });
  return { ports, shown, presented, states, captions, signal, restored, drawn };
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

// Förbuffring (11 Nov 2026). Production 08:30-08:37Z, the first dealer whose goodluck is a silent gesture: her plan has no
// time before the first card (the window is the film alone), so the start waited the least bound, 1.2 s, for a stream
// that was opened at the start and needed 1.5-2.5 s to its first mouth frames. Three lines of three were cancelled
// ("Speech cancelled received=0") although the engine had each ready 14 s earlier. The ticket now comes when the line
// is rendered, the browser buffers it, and the start plays it from its first frame.
// player: the real player's order (moving-speech-player.mjs). A check before the stream is opened; the stream's ready
// (the sequence, the takes' preparation, the mouth layer, the rest frame) once streamMs have passed; then, with the
// first second buffered, the last check before the sound, which carries the line's length; the first body frame, the
// sound and the frames. Its end clears its own layer, as the real one does.
const early = { ...descriptor, ticket: 'early' }, atStart = { ...descriptor, ticket: 'start' };
function player({ streamMs = 0, log = [], seq = sequence, failAt = null } = {}) {
  return (value, options) => new Promise((resolve, reject) => {
    let over = false;
    options.signal.addEventListener('abort', () => { if (over) return; log.push('aborted: ' + options.signal.reason?.message); reject(options.signal.reason); }, { once: true });
    (async () => {
      log.push('redeem ' + value.ticket);
      await options.beforeStart(); await options.prepareRendering({ key: 'speech' });
      if (failAt === 'stream') throw Error('moving_speech_socket_closed');
      if (streamMs) await new Promise(done => setTimeout(done, streamMs));
      options.assertCurrent(); await options.onSequenceReady(seq);
      await options.prepareRendering({ key: 'take' }, { framing: 1 }, { fit: 1 });
      options.setMovingSpeechLayer({ name: value.ticket });
      if (options.renderFrame('rest') !== true) throw Error('moving_speech_render_failed');
      log.push('buffered');
      await options.beforeStart({ durationMs: 4000, voicedMs: 2000 });
      if (options.renderFrame('body-0') !== true) throw Error('moving_speech_render_failed');
      options.onStart(text); log.push('sound');
      for (let k = 0; k < 40; k++) { options.assertCurrent(); options.renderFrame('body-' + k); options.onSequenceFrame(seq, k); if (k % 10 === 0) await turn(); }
      options.onSequenceEnd(); log.push('end');
    })().then(resolve, reject).finally(() => { over = true; try { options.setMovingSpeechLayer(null); } catch {} });
  });
}

test('the frame of a line rendered before its start is read exactly, and its query is the last in the chain', () => {
  assert.equal(OPENING_BUFFER_QUERY, RECORDED_LINE_QUERY + '&opening-buffer=1');
  const frame = { type: 'shared-room-opening-buffer', roomId, speechId, speech: early };
  assert.deepEqual(readOpeningBuffer(frame, roomId), { buffer: true, speechId, speech: early });
  for (const bad of [{ ...frame, roomId: 'room-b' }, { ...frame, ver: 2 }, { ...frame, speechId: 'nope' }, { ...frame, speech: { ...early, id: 'c'.repeat(32) } },
    { ...frame, type: 'shared-room-opening-speech' }, { ...frame, speech: null }]) assert.throws(() => readOpeningBuffer(bad, roomId), /shared_room_invalid_state/);
});

test('first card 1.2 s after the start: a stream opened at the start is cancelled, a line buffered before the start is said', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const settle = async () => { for (let i = 0; i < 6; i++) await turn(); };
  const advance = async ms => { for (let at = 0; at < ms; at += 25) { t.mock.timers.tick(25); await settle(); } };
  // The window is the film alone: no room for goodluck, so the start waits OPENING_START_MS and no longer.
  const filmMs = Math.ceil(planFilmedTimeline({ profile: dragan, dealerId: 'paow', events, startAt: 0 }).realEndMs);
  const start = async h => {
    const begin = Date.now(); let done = false;
    h.ports.restoreSnapshot({ ...snapshot(2), serverNow: begin }, { signal: h.signal, receivedAt: begin });
    // The start's own ticket still comes to every socket.
    h.ports.openingSpeech({ ver: 2, speechId, speech: atStart });
    const presenting = h.ports.present({ ...plan, startAt: begin, endAt: begin + filmMs }, { signal: h.signal }).finally(() => { done = true; });
    for (let i = 0; i < 2000 && !done; i++) { t.mock.timers.tick(25); await settle(); }
    await presenting;
    return begin;
  };
  // Today: the ticket comes with the start, the stream needs 2 s, the bound is 1.2 s.
  const before = [], old = harness({ filmedProfile: dragan, clock: Date.now, started: false, playSpeech: player({ streamMs: 2000, log: before }) });
  await advance(14000); assert.deepEqual(before, [], 'nothing is opened before the start');
  await start(old);
  assert.deepEqual(before, ['redeem start', 'aborted: Opening line late']);
  assert.equal(old.presented[0]?.line, 'goodluck', 'goodluck took the line\'s place');
  assert.deepEqual(old.presented.slice(1).map(event => event.shoeDraw), [1, 2, 3, 4]); assert.deepEqual(old.captions, []);
  // Now: the ticket comes when the line is rendered, 14 s before the start. The same stream, the same plan.
  const log = [], h = harness({ filmedProfile: dragan, clock: Date.now, started: false, playSpeech: player({ streamMs: 2000, log }) });
  h.ports.openingSpeech({ buffer: true, speechId, speech: early });
  await advance(14000);
  assert.deepEqual(log, ['redeem early', 'buffered'], 'the stream is open and the first second buffered, and it waits');
  assert.deepEqual(h.drawn, [], 'a line that only buffers reaches the composition with nothing');
  assert.deepEqual(h.captions, []); assert.equal(h.states.some(patch => patch.speech === true), false, 'the dealer is not taken before the start');
  const begin = await start(h);
  assert.deepEqual(log, ['redeem early', 'buffered', 'sound', 'end'], 'one stream: the start\'s own ticket opens no second one');
  assert.deepEqual(h.presented, [], 'neither goodluck nor the covered takes went to the media path');
  assert.deepEqual(h.shown, [1, 2, 3, 4]); assert.deepEqual(h.captions, [text]);
  // The kept preparation (the takes', the later of the two) and the mouth layer reach the composition in that order,
  // before the line's first frame; its end clears its own layer.
  assert.deepEqual(h.drawn.slice(0, 3), [['prepare', 'take'], ['layer', 'early'], ['frame', 'body-0']]);
  assert.deepEqual(h.drawn.at(-1), ['layer', null]);
  assert.ok(Date.now() - begin < filmMs + 1000);
  old.ports.close(); h.ports.close();
});

test('a buffered line that gets no start is ended and its stream closed: a start without it, a newer line, the table\'s end', async () => {
  const bare = { ...plan, events: events.map(({ moving: _moving, ...event }) => event) };
  for (const [end, reason] of [['unused', 'Opening line unused'], ['muted', 'Opening line unused'], ['replaced', 'Opening line replaced'],
    ['lost', 'Opening line disconnect'], ['config', 'Opening line disconnect'], ['dealer', 'Opening line dealer'], ['close', 'Opening line closed']]) {
    const log = [], connection = new AbortController(); let muted = false;
    const h = harness({ started: false, signal: connection.signal, muted: () => muted, playSpeech: player({ log }) });
    h.ports.openingSpeech({ buffer: true, speechId, speech: early }); await settle();
    assert.deepEqual(log, ['redeem early', 'buffered'], end);
    if (['unused', 'muted'].includes(end)) {
      // The start came without the line (late, another plan, a start that settles at once), or the sound was turned off.
      muted = end === 'muted';
      h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
      await h.ports.present(end === 'muted' ? plan : bare, { signal: h.signal });
      assert.equal(h.presented[0]?.line, 'goodluck', end); assert.deepEqual(h.presented.slice(1).map(event => event.shoeDraw), [1, 2, 3, 4], end);
    } else if (end === 'replaced') {
      // The seats changed and the line was rendered again: the newer one is the round's.
      const next = 'c'.repeat(32);
      h.ports.openingSpeech({ buffer: true, speechId: next, speech: { ...early, id: next, ticket: 'again' } }); await settle();
      assert.deepEqual(log, ['redeem early', 'buffered', 'aborted: Opening line replaced', 'redeem again', 'buffered']);
      h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
      await h.ports.present({ ...plan, events: events.map(event => event.moving ? { ...event, moving: { ...moving, speechId: next } } : event) }, { signal: h.signal });
      assert.deepEqual(h.presented, []); assert.deepEqual(h.shown, [1, 2, 3, 4]); assert.deepEqual(log.slice(-2), ['sound', 'end']);
      h.ports.close(); continue;
    } else if (end === 'lost') h.ports.connectionLost();
    // The socket is exchanged and the next one's state names another configuration: the line was made for the old one.
    else if (end === 'config') { connection.abort(); h.ports.restoreSnapshot({ ...snapshot(1), configVersion: 'cfg-2' }, { signal: new AbortController().signal, receivedAt: 1000 }); }
    else if (end === 'dealer') h.ports.stopSpeech('dealer');
    else h.ports.close();
    await settle();
    assert.deepEqual(log.slice(2), ['aborted: ' + reason], end);
    assert.deepEqual(h.captions, [], end); assert.deepEqual(h.drawn, [], end + ': it never reached the composition');
    h.ports.close();
  }
  // Sound off when the ticket comes, or another dealer's line: nothing is opened.
  for (const setup of [{ muted: () => true }, { speech: { ...early, dealerId: 'other' } }, { speech: { ...early, kind: 'generated-speech-stream' } }]) {
    const log = [], h = harness({ started: false, muted: setup.muted, playSpeech: player({ log }) });
    h.ports.openingSpeech({ buffer: true, speechId, speech: setup.speech ?? early }); await settle();
    assert.deepEqual(log, []); h.ports.close();
  }
});

test('a plan before the line\'s own start leaves the buffered line; the same ticket twice opens one stream', async () => {
  const log = [], h = harness({ started: false, playSpeech: player({ log }) });
  h.ports.openingSpeech({ buffer: true, speechId, speech: early }); h.ports.openingSpeech({ buffer: true, speechId, speech: { ...early, ticket: 'twice' } });
  await settle();
  assert.deepEqual(log, ['redeem early', 'buffered']);
  // The previous round's plan reaches this browser late (ver 1, the line was rendered for ver 2).
  await h.ports.present({ ...plan, ver: 1, events: [{ type: 'deal', to: 'box', box: 0, shoeDraw: 9, faceDown: false }] }, { signal: h.signal });
  assert.deepEqual(log, ['redeem early', 'buffered'], 'still buffered');
  h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
  await h.ports.present(plan, { signal: h.signal });
  assert.deepEqual(log, ['redeem early', 'buffered', 'sound', 'end']); assert.deepEqual(h.presented, []); assert.deepEqual(h.shown, [1, 2, 3, 4]);
  h.ports.close();
});

test('a buffered stream that ended before the start, or was rendered for other cards: the start plays as before', async () => {
  // The buffered stream fails (the network, the server ended it): the start's own ticket opens a stream, as before.
  const log = []; let calls = 0;
  const h = harness({ started: false, playSpeech: (value, options) => player({ log, failAt: calls++ === 0 ? 'stream' : null })(value, options) });
  h.ports.openingSpeech({ buffer: true, speechId, speech: early }); await settle();
  assert.deepEqual(log, ['redeem early']);
  h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
  h.ports.openingSpeech({ ver: 2, speechId, speech: atStart });
  await h.ports.present(plan, { signal: h.signal });
  assert.deepEqual(log, ['redeem early', 'redeem start', 'buffered', 'sound', 'end']);
  assert.deepEqual(h.presented, []); assert.deepEqual(h.shown, [1, 2, 3, 4]); h.ports.close();
  // Rendered for another version: refused at the start, goodluck plays and the media path deals.
  const other = [], g = harness({ started: false, playSpeech: player({ log: other, seq: { ...sequence, version: 3 } }) });
  g.ports.openingSpeech({ buffer: true, speechId, speech: early }); await settle();
  g.ports.restoreSnapshot(snapshot(2), { signal: g.signal, receivedAt: 1000 });
  await g.ports.present(plan, { signal: g.signal });
  assert.deepEqual(other, ['redeem early', 'buffered']);
  assert.equal(g.presented[0]?.line, 'goodluck'); assert.deepEqual(g.presented.slice(1).map(event => event.shoeDraw), [1, 2, 3, 4]);
  assert.deepEqual(g.captions, []); g.ports.close();
});

// #1308: the public proxy exchanges the table's socket about every ten minutes. A line that is buffered then keeps its
// own stream (the server binds its ticket to the session), and the start on the next socket plays it.
test('the table\'s socket exchanged between the buffered ticket and the start: the line keeps its stream and is said', async () => {
  const first = new AbortController(), log = [];
  let options;
  const h = harness({ started: false, signal: first.signal, playSpeech: (value, given) => { options = given; return player({ log })(value, given); } });
  h.ports.openingSpeech({ buffer: true, speechId, speech: early }); await settle();
  first.abort(); await settle();
  assert.equal(options.signal.aborted, false, 'the closed socket is not the line'); assert.deepEqual(log, ['redeem early', 'buffered']);
  const next = new AbortController();
  h.ports.restoreSnapshot(snapshot(1), { signal: next.signal, receivedAt: 1000 });
  assert.equal(options.signal.aborted, false, 'the same room and configuration');
  h.ports.restoreSnapshot(snapshot(2), { signal: next.signal, receivedAt: 1000 });
  h.ports.openingSpeech({ ver: 2, speechId, speech: atStart });
  await h.ports.present(plan, { signal: next.signal });
  assert.deepEqual(log, ['redeem early', 'buffered', 'sound', 'end']); assert.deepEqual(h.presented, []); assert.deepEqual(h.shown, [1, 2, 3, 4]);
  h.ports.close();
});
