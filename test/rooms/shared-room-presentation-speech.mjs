// PR 3 (plan-chatt-tal-lipsync §3): a chat answer's generated speech in the shared room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createSharedRoomPresentationPorts } from '../../services/game/public/shared-room-presentation.mjs';
import { mountSharedRoomApp } from '../../services/game/public/shared-room-app.mjs';
import { createSharedRoomClient } from '../../services/game/public/shared-room-client.mjs';
import { DRAGAN_KEVIN_PROFILE as dragan } from '../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';

const roomId = 'room-a', actor = 'alice';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function snapshot(presentationVer = 1, extra = {}) {
  return { contract: 'blackjack-table/1', roomId, version: presentationVer, presentationVer, configVersion: 'cfg-1', windowId: 'window-1',
    phase: 'bets', roundId: null, turnSeq: 0, owners: Array(7).fill(null), seatGen: Array(7).fill(0), bets: Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 })),
    players: [], deadline: null, actionDeadline: null, plan: null, round: null, serverNow: 1000, unopened: false,
    settings: { configVersion: 'cfg-1', language: 'sv', betMs: 20000, actionMs: 15000, limits: { min: .5, max: 2000, sideMax: 100 }, chips: [.5, 1, 5], refill: 1000 },
    me: { id: actor, seats: [], memberGen: 0, active: false, available: 1000, pausedUntil: 0, insuranceDue: false, lastSettlement: null }, ...extra };
}
// The server's descriptor (moving-speech-stream); its ticket and hashes are checked by playGeneratedSpeech itself.
const speechStream = (extra = {}) => ({ schemaVersion: 1, kind: 'moving-speech-stream', id: 'a'.repeat(32), requestId: 'req-1', dealerId: 'paow',
  exactText: 'Lycka till vid bordet.', url: '/moving-speech-stream', ticket: 'e30.' + 'x'.repeat(43), expiresAt: Date.now() + 15000, ...extra });

function harness({ muted = () => false, playSpeech, dealerId = 'paow', clock = () => 1000, filmedProfile = null } = {}) {
  const states = [], layers = [], captions = [], played = [], film = [], shown = [], prepared = [], observed = [], errors = [], lines = [];
  const media = { state: patch => states.push(patch), present: event => { const step = deferred(); step.event = event; film.push(step); return step.promise; },
    playRecordedLine: async (line, ref) => { lines.push({ line, ref }); return true; },
    prepareSequence: events => prepared.push(events), observeEvents: events => { observed.push(events); }, close() {} };
  const cards = { restore() {}, sync() {}, clear() {}, show: draw => shown.push(draw), reveal: () => shown.push('reveal'), close() {} };
  const composition = { prepareClip: (...args) => layers.push(['prepare', ...args]), renderFrame: (...args) => { layers.push(['frame', ...args]); return true; },
    setMovingSpeechLayer: layer => layers.push(['layer', layer]), close() {} };
  const host = { id: 'scene' };
  const ports = createSharedRoomPresentationPorts({ media, cards, composition, clock, dealerId, host, muted, filmedProfile, onError: error => errors.push(error),
    caption: { show: text => captions.push(text) },
    playSpeech: async (descriptor, options) => { played.push({ descriptor, options }); return playSpeech?.(descriptor, options); } });
  const signal = new AbortController().signal;
  ports.restoreSnapshot(snapshot(1), { signal, receivedAt: 1000 });
  return { ports, states, layers, captions, played, film, shown, prepared, observed, errors, host, signal, lines };
}
const plan = (ver, events = [{ type: 'deal', shoeDraw: 1 }]) => ({ roomId, ver, kind: 'plan', talkId: 'talk', startAt: 1000, endAt: 100000, events });
const aborted = signal => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
// The moving player's last check before audio.play() carries the answer's length; the line then speaks until `end`.
const speaking = (end, durationMs = 2000) => async (_descriptor, options) => {
  await options.beforeStart(); await options.beforeStart({ durationMs }); options.onStart(options.exactText);
  await Promise.race([end, aborted(options.signal)]);
};
const filmedBox = (box, shoeDraw) => ({ type: 'deal', to: 'box', box, shoeDraw, faceDown: false });
const settle = async (n = 4) => { for (let i = 0; i < n; i++) await turn(); };
const after = ms => new Promise(resolve => setTimeout(resolve, ms));

test('speech pauses the idle film, draws through the room composition and resumes idle when it ends', async () => {
  const h = harness({ playSpeech: async (descriptor, options) => {
    // As the moving player: the rest frame's preparation before it connects, then the body sequence's klippassning,
    // the mouth layer and the rest frame while it buffers. Nothing of it reaches the room before the answer's turn.
    await options.beforeStart(); await options.prepareRendering(null);
    await options.prepareRendering(null, 'framing', { lead: 1 }); options.setMovingSpeechLayer('lapp');
    assert.equal(options.renderFrame('rest'), true); assert.deepEqual(h.layers, []);
    await options.beforeStart({ durationMs: 1000 });
    // A body sequence passes each body frame's media time through unchanged.
    options.renderFrame('video', 3); options.renderFrame('video', 4, 20 / 24);
    options.onStart(descriptor.exactText); options.assertCurrent();
    // Another player's ready changes the idle input; the dealer keeps speaking.
    h.ports.restoreSnapshot(snapshot(1, { players: [{ id: actor, seats: [0], ready: true }] }), { signal: h.signal, receivedAt: 1000 });
    options.setMovingSpeechLayer(null); options.renderFrame('rest');
  } });
  assert.deepEqual(await h.ports.speak(speechStream()), { speech: 'played' });
  assert.deepEqual(h.states, [{ ready: false, action: false, speech: false }, { speech: true, ready: false },
    { ready: true, action: false, speech: true }, { speech: false, ready: true }]);
  const { options } = h.played[0];
  assert.equal(options.dealerId, 'paow'); assert.equal(options.requestId, 'req-1'); assert.equal(options.exactText, 'Lycka till vid bordet.');
  assert.equal(options.mount, h.host); assert.ok(options.signal instanceof AbortSignal);
  // At its turn the latest preparation (the step video's klippassning) runs, then the layer is set, before the first frame.
  assert.deepEqual(h.layers, [['prepare', undefined, 'framing', { sourceFit: { lead: 1 } }], ['layer', 'lapp'], ['frame', 'video', 3],
    ['frame', 'video', 4, 20 / 24], ['layer', null], ['frame', 'rest', undefined]]);
  assert.deepEqual(h.captions, [], 'a spoken answer shows no text in the middle; the chat holds it');
  h.ports.close();
});

// Review of the never-cut answer: one that buffers while a deal plays drew its rest frame over the deal and replaced
// the deal's clip preparation and mouth layer.
test('an answer that buffers while a plan plays reaches the composition only at its turn: preparation, layer, then its first frame', async () => {
  const end = deferred(), drawn = [];
  const h = harness({ playSpeech: async (_descriptor, options) => {
    await options.beforeStart(); await options.prepareRendering({ mode: 'green-screen', threshold: .4, softness: .1, despill: .5 });
    await options.prepareRendering(null, 'framing', { lead: 1 }); options.setMovingSpeechLayer('lapp');
    drawn.push(options.renderFrame('rest'));
    await options.beforeStart({ durationMs: 2000 });
    drawn.push(options.renderFrame('body-0')); options.onStart(options.exactText);
    await Promise.race([end.promise, aborted(options.signal)]);
    options.setMovingSpeechLayer(null); options.renderFrame('rest');
  } });
  h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
  const deal = h.ports.present(plan(2), { signal: h.signal }); await settle();
  const answer = h.ports.speak(speechStream()); await settle();
  assert.equal(h.film.length, 1, 'the deal plays');
  assert.deepEqual(h.layers, [], 'nothing of the waiting answer reaches the deal');
  assert.deepEqual(drawn, [true], 'its rest frame is not drawn, and the player goes on');
  h.film[0].resolve(true); await deal; await after(5);
  assert.deepEqual(h.layers, [['prepare', undefined, 'framing', { sourceFit: { lead: 1 } }], ['layer', 'lapp'], ['frame', 'body-0', undefined]]);
  end.resolve(); assert.deepEqual(await answer, { speech: 'played' });
  assert.deepEqual(h.layers.slice(3), [['layer', null], ['frame', 'rest', undefined]]);
  h.ports.close();
});

// An idle body plays to whole cycles of its clip after the voice (Maud 5 s, Vera 7 s); that silent tail gives way.
// The fake player draws, reports the end of its voice once voiceEnd resolves, and ends when the port has ended its tail
// and the worker is done.
const tailing = (log, voiceEnd = Promise.resolve(), workerDone = Promise.resolve()) => async (_descriptor, options) => {
  await options.beforeStart(); options.setMovingSpeechLayer('lapp');
  await options.beforeStart({ durationMs: 10000, voicedMs: 5500 }); options.onStart(options.exactText);
  options.renderFrame('voice'); await voiceEnd;
  let endPlayback; const ended = new Promise(resolve => { endPlayback = resolve; });
  options.onVoiceEnd(() => { log.push('endTail'); options.renderFrame('rest'); void workerDone.then(endPlayback); return true; });
  await Promise.race([ended, aborted(options.signal)]);
  options.setMovingSpeechLayer(null); options.renderFrame('rest-final');
};

test('a silent tail gives way to a committed plan: the plan plays with film and the answer was played', async () => {
  const log = [];
  const h = harness({ playSpeech: tailing(log) });
  const answer = h.ports.speak(speechStream()); await settle();
  assert.deepEqual(log, [], 'nothing waits: the tail plays on');
  h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
  assert.deepEqual(log, ['endTail'], 'the committed plan ends it');
  const deal = h.ports.present(plan(2), { signal: h.signal }); await settle();
  assert.equal(h.prepared.length, 1); assert.equal(h.film.length, 1, 'the deal plays its film');
  assert.deepEqual(await answer, { speech: 'played' });
  assert.deepEqual(h.states, [{ ready: false, action: false, speech: false }, { speech: true, ready: false }, { action: true, speech: false }],
    'no idle film between the answer and the plan');
  // The rest frame of the ended tail is drawn; after it the answer draws nothing, its null clears its own layer.
  assert.deepEqual(h.layers, [['layer', 'lapp'], ['frame', 'voice', undefined], ['frame', 'rest', undefined], ['layer', null]]);
  h.film[0].resolve(true); await deal;
  assert.deepEqual(h.states.at(-1), { action: false, speech: false, ready: false });
  assert.deepEqual(h.captions, []); assert.deepEqual(h.errors, []);
  h.ports.close();
});

test('an answer at its gate ends the silent tail of the one before and begins', async () => {
  for (const order of ['tail-first', 'gate-first']) {
    // The first session stays open after its tail ended until its worker is done; the second does not wait for that.
    const log = [], voiceEnd = deferred(), workerDone = deferred(), end = deferred();let n = 0;
    const h = harness({ playSpeech: (descriptor, options) => n++ === 0 ? tailing(log, voiceEnd.promise, workerDone.promise)(descriptor, options) : speaking(end.promise)(descriptor, options) });
    const first = h.ports.speak(speechStream()); await settle();
    if (order === 'tail-first') { voiceEnd.resolve(); await settle(); assert.deepEqual(log, [], 'nothing waits yet'); }
    const second = h.ports.speak(speechStream({ requestId: 'req-2' })); await settle();
    if (order === 'gate-first') {
      assert.deepEqual(log, [], 'the first still speaks'); assert.deepEqual(h.states.slice(1), [{ speech: true, ready: false }]);
      voiceEnd.resolve(); await settle();
    }
    assert.deepEqual(log, ['endTail'], order);
    assert.deepEqual(h.states.slice(1), [{ speech: true, ready: false }, { speech: true, ready: false }], 'the second begins at once, without the idle film between');
    workerDone.resolve(); assert.deepEqual(await first, { speech: 'played' });
    assert.equal(h.played[1].options.signal.aborted, false); assert.equal(h.states.length, 3);
    assert.ok(!h.layers.some(([kind, value]) => kind === 'frame' && value === 'rest-final'), 'the first draws nothing once the second has the dealer');
    end.resolve(); assert.deepEqual(await second, { speech: 'played' });
    assert.deepEqual(h.states.at(-1), { speech: false, ready: false });
    h.ports.close();
  }
});

test('the betting deadline is measured against the spoken part, not the silent tail', async () => {
  // 5 s left of the window: 10 s with its tail, but 3 s of voice plus the 1.5 s margin fits.
  const answer = voicedMs => async (_descriptor, options) => {
    await options.beforeStart(); await options.beforeStart({ durationMs: 10000, ...(voicedMs ? { voicedMs } : {}) }); options.onStart(options.exactText);
    await aborted(options.signal);
  };
  const results = [];
  for (const voicedMs of [3000, 4000, undefined]) {
    const h = harness({ clock: () => 1000, playSpeech: answer(voicedMs) });
    h.ports.restoreSnapshot(snapshot(1, { deadline: 6000 }), { signal: h.signal, receivedAt: 1000 });
    const speech = h.ports.speak(speechStream()); await after(50);
    results.push(h.states.some(patch => patch.speech === true));
    h.ports.close(); await speech;
  }
  assert.deepEqual(results, [true, false, false], 'only 3 s of voice fits; 4 s of voice or a whole 10 s waits for the deal');
});

test('an answer that starts speaking and then fails shows its text in the middle once', async () => {
  const h = harness({ playSpeech: async (descriptor, options) => { await options.beforeStart({ durationMs: 1000 }); options.onStart(descriptor.exactText); throw new Error('boom'); } });
  assert.deepEqual(await h.ports.speak(speechStream()), { speech: 'text-only', reason: 'speech_playback_failed' });
  assert.deepEqual(h.captions, ['Lycka till vid bordet.']); h.ports.close();
});

// Jakob 10 Nov 2026: a spoken answer is never cut; it waits for its turn instead.
test('an answer that is ready during a plan redeems its ticket at once and begins when the plan has ended', async () => {
  const end = deferred();
  const h = harness({ playSpeech: speaking(end.promise) });
  h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
  const first = h.ports.present(plan(2), { signal: h.signal }); await settle();
  const answer = h.ports.speak(speechStream()); await settle();
  assert.equal(h.played.length, 1, 'the player takes its ticket at once and buffers');
  assert.ok(!h.states.some(patch => patch.speech === true), 'no speech while the plan plays');
  h.film[0].resolve(true); await first; await after(5);
  assert.deepEqual(h.states.slice(-2), [{ action: false, speech: false, ready: false }, { speech: true, ready: false }], 'it begins once the plan has ended');
  end.resolve(); assert.deepEqual(await answer, { speech: 'played' });
  assert.deepEqual(h.states.at(-1), { speech: false, ready: false });
  h.ports.close();
});

test('a plan that starts under a live answer does not stop it: its cards land without film and its lines are left out', async () => {
  const end = deferred();
  const h = harness({ playSpeech: speaking(end.promise) });
  const answer = h.ports.speak(speechStream()); await settle();
  assert.deepEqual(h.states.at(-1), { speech: true, ready: false });
  h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
  await h.ports.present(plan(2, [{ type: 'speak', line: 'goodluck' }, { type: 'deal', shoeDraw: 1 }, { type: 'deal', shoeDraw: 2 }, { type: 'reveal' }]), { signal: h.signal });
  assert.equal(h.played[0].options.signal.aborted, false, 'the answer still speaks');
  assert.equal(h.film.length, 0, 'no dealer film while the answer speaks');
  assert.deepEqual(h.shown, [1, 2, 'reveal'], 'the cards are committed');
  assert.equal(h.prepared.length, 0, 'no film is prepared'); assert.equal(h.observed.length, 1, 'the events are still observed');
  assert.ok(!h.states.some(patch => patch.action === true), 'the dealer stays with the answer');
  assert.deepEqual(h.states.at(-1), { action: false, speech: true, ready: false }, 'the plan ends and the answer keeps the dealer');
  assert.deepEqual(h.errors, []);
  end.resolve(); assert.deepEqual(await answer, { speech: 'played' });
  assert.deepEqual(h.states.at(-1), { speech: false, ready: false }, 'the answer gives the dealer back to the idle film');
  h.ports.close();
});

test('a card under a live answer lands at its step time on the table clock, and the next step after the answer plays its film', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1000 });
  const end = deferred();
  const h = harness({ clock: Date.now, filmedProfile: dragan, dealerId: 'dragan', playSpeech: speaking(end.promise) });
  const answer = h.ports.speak(speechStream({ dealerId: 'dragan' })); await settle();
  assert.deepEqual(h.states.at(-1), { speech: true, ready: false });
  h.ports.restoreSnapshot(snapshot(2, { serverNow: Date.now() }), { signal: h.signal, receivedAt: Date.now() });
  const presenting = h.ports.present({ ...plan(2, [filmedBox(0, 9), filmedBox(6, 1)]), startAt: 1000, endAt: 31000 }, { signal: h.signal });
  await settle();
  assert.deepEqual(h.shown, [], 'the first card waits for its step time');
  assert.equal(h.film.length, 0); assert.equal(h.prepared.length, 0);
  t.mock.timers.tick(1000); await settle();
  assert.deepEqual(h.shown, [], 'still within the first step');
  // The answer ends during the first step: the film is prepared for the next step, the card keeps its time.
  end.resolve(); assert.deepEqual(await answer, { speech: 'played' }); await settle();
  assert.equal(h.prepared.length, 1); assert.deepEqual(h.states.at(-1), { action: true, speech: false }, 'no idle film under the plan');
  assert.ok(!h.states.some(patch => patch.speech === false && patch.action === undefined), 'the answer leaves the dealer to the plan');
  for (let i = 0; i < 400 && !h.film.length; i++) { t.mock.timers.tick(25); await settle(); }
  assert.deepEqual(h.shown, [9], 'the first card landed without film');
  assert.equal(h.film.length, 1, 'the second step plays its film'); assert.equal(h.film[0].event.shoeDraw, 1);
  h.film[0].resolve(true); t.mock.timers.tick(10000); await presenting;
  assert.deepEqual(h.shown, [9, 1]); assert.deepEqual(h.errors, []);
  h.ports.close();
});

test('two answers speak one after the other, the second takes the dealer without an idle restart', async () => {
  const ends = [deferred(), deferred()];let n = 0;
  const h = harness({ playSpeech: (descriptor, options) => speaking(ends[n++].promise)(descriptor, options) });
  const first = h.ports.speak(speechStream()); await settle();
  const second = h.ports.speak(speechStream({ requestId: 'req-2' })); await settle();
  assert.equal(h.played.length, 2, 'both tickets are redeemed at once');
  assert.equal(h.played[0].options.signal.aborted, false, 'the first answer is never replaced');
  assert.deepEqual(h.states.slice(1), [{ speech: true, ready: false }], 'only the first speaks');
  ends[0].resolve(); assert.deepEqual(await first, { speech: 'played' }); await settle();
  assert.deepEqual(h.states.slice(1), [{ speech: true, ready: false }, { speech: true, ready: false }], 'the second follows without the idle film between');
  ends[1].resolve(); assert.deepEqual(await second, { speech: 'played' });
  assert.deepEqual(h.states.at(-1), { speech: false, ready: false });
  h.ports.close();
});

test('an answer that does not fit before the betting deadline waits for the deal that follows', async () => {
  let now = 1000;const end = deferred();
  const h = harness({ clock: () => now, playSpeech: speaking(end.promise, 4000) });
  // 5 s left of the window: a 4 s answer plus the 1.5 s margin does not fit.
  h.ports.restoreSnapshot(snapshot(1, { deadline: 6000, serverNow: now }), { signal: h.signal, receivedAt: now });
  const answer = h.ports.speak(speechStream()); await after(300);
  assert.ok(!h.states.some(patch => patch.speech === true), 'it waits');
  // The deal is committed and played; the answer begins after it.
  now = 6100;
  h.ports.restoreSnapshot(snapshot(2, { phase: 'round', deadline: null, serverNow: now }), { signal: h.signal, receivedAt: now });
  await settle();
  assert.ok(!h.states.some(patch => patch.speech === true), 'a committed deal that waits to be presented holds it too');
  const deal = h.ports.present(plan(2), { signal: h.signal }); await settle();
  h.film[0].resolve(true); await deal; await after(5);
  assert.deepEqual(h.states.at(-1), { speech: true, ready: false }, 'it begins after the deal');
  end.resolve(); assert.deepEqual(await answer, { speech: 'played' });
  // A short answer that fits begins at once; a window whose deadline disappears lets a waiting one begin.
  const fits = harness({ clock: () => 1000, playSpeech: speaking(Promise.resolve(), 1000) });
  fits.ports.restoreSnapshot(snapshot(1, { deadline: 6000 }), { signal: fits.signal, receivedAt: 1000 });
  assert.deepEqual(await fits.ports.speak(speechStream()), { speech: 'played' });
  const gone = harness({ clock: () => 1000, playSpeech: speaking(Promise.resolve(), 9000) });
  gone.ports.restoreSnapshot(snapshot(1, { deadline: 6000 }), { signal: gone.signal, receivedAt: 1000 });
  const waiting = gone.ports.speak(speechStream()); await after(50);
  assert.ok(!gone.states.some(patch => patch.speech === true));
  gone.ports.restoreSnapshot(snapshot(1, { deadline: null }), { signal: gone.signal, receivedAt: 1000 });
  assert.deepEqual(await waiting, { speech: 'played' });
  h.ports.close(); fits.ports.close(); gone.ports.close();
});

test('an answer that waits 30 s for its turn ends as text', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const h = harness({ playSpeech: speaking(new Promise(() => {})) });
  h.ports.restoreSnapshot(snapshot(2), { signal: h.signal, receivedAt: 1000 });
  const answer = h.ports.speak(speechStream()); await settle();
  t.mock.timers.tick(29999); await settle();
  assert.ok(!h.states.some(patch => patch.speech === true));
  t.mock.timers.tick(1); await settle();
  assert.deepEqual(await answer, { speech: 'text-only', reason: 'speech_wait_timeout' });
  assert.deepEqual(h.captions, ['Lycka till vid bordet.']);
  h.ports.close();
});

// 11 Nov 2026 (production): the public proxy ended every room socket after 290 s and the browser opened the next one
// within a second; the closed socket cut the answer that was said. The table's socket is not the speech.
const twoAnswers = () => {
  const ends = [deferred(), deferred()]; let n = 0;
  const h = harness({ playSpeech: (descriptor, options) => speaking(ends[n++].promise)(descriptor, options) });
  const connection = new AbortController();
  h.ports.restoreSnapshot(snapshot(1), { signal: connection.signal, receivedAt: 1000 });
  return { h, ends, connection };
};

test('a socket that is only exchanged cuts nothing: the live answer plays on and the one that waits keeps its turn', async () => {
  const { h, ends, connection } = twoAnswers();
  const live = h.ports.speak(speechStream()); await settle();
  const waiting = h.ports.speak(speechStream({ requestId: 'req-2' })); await settle();
  connection.abort();
  assert.ok(h.played.every(row => !row.options.signal.aborted), 'neither stream is stopped');
  h.played[0].options.assertCurrent();
  assert.deepEqual(h.states.at(-1), { action: true, speech: true, command: 'shared-disconnect' }, 'the film ends, the idle film stays paused under the answer');
  // The next socket of the same room and configuration: the answer still holds the dealer.
  const next = new AbortController();
  h.ports.restoreSnapshot(snapshot(1), { signal: next.signal, receivedAt: 1000 });
  assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: true });
  h.played[0].options.assertCurrent();
  ends[0].resolve(); assert.deepEqual(await live, { speech: 'played' });
  await settle(); h.played[1].options.assertCurrent();
  ends[1].resolve(); assert.deepEqual(await waiting, { speech: 'played' });
  assert.deepEqual(h.states.at(-1), { speech: false, ready: false }, 'the idle film resumes after the last answer');
  h.ports.close();
});

test('an answer that ends while no socket is open leaves the dealer to the next socket', async () => {
  const { h, ends, connection } = twoAnswers();
  const live = h.ports.speak(speechStream()); await settle();
  connection.abort();
  ends[0].resolve(); assert.deepEqual(await live, { speech: 'played' });
  // The idle film is not restarted by itself here: the disconnect holds the table (action) until the next state.
  assert.deepEqual(h.states.slice(-2), [{ action: true, speech: true, command: 'shared-disconnect' }, { speech: false, ready: false }]);
  h.ports.restoreSnapshot(snapshot(1), { signal: new AbortController().signal, receivedAt: 1000 });
  assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: false });
  h.ports.close();
});

test('a reconnect that gave up stops both the live answer and the one that waits', async () => {
  const { h, connection } = twoAnswers();
  const live = h.ports.speak(speechStream()); await settle();
  const waiting = h.ports.speak(speechStream({ requestId: 'req-2' })); await settle();
  connection.abort();
  assert.ok(h.played.every(row => !row.options.signal.aborted));
  h.ports.connectionLost();
  assert.ok(h.played.every(row => row.options.signal.aborted));
  assert.deepEqual(await live, { speech: 'cancelled', reason: 'disconnect' });
  assert.deepEqual(await waiting, { speech: 'cancelled', reason: 'disconnect' });
  assert.deepEqual(h.states.at(-1), { action: true, speech: true, command: 'shared-disconnect' }, 'no idle film while the table is offline');
  h.ports.restoreSnapshot(snapshot(1), { signal: new AbortController().signal, receivedAt: 1000 });
  assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: false }, 'Återanslut hands the dealer back');
  h.ports.close();
});

test('the next socket naming another configuration or room stops the speech; a leaving dealer stops it too', async () => {
  for (const [change, reason] of [[{ configVersion: 'cfg-2' }, 'disconnect'], [{ roomId: 'room-b' }, 'disconnect'], [null, 'dealer']]) {
    const { h, connection } = twoAnswers();
    const live = h.ports.speak(speechStream()); await settle();
    const waiting = h.ports.speak(speechStream({ requestId: 'req-2' })); await settle();
    connection.abort();
    assert.ok(h.played.every(row => !row.options.signal.aborted));
    if (change) h.ports.restoreSnapshot(snapshot(1, change), { signal: new AbortController().signal, receivedAt: 1000 });
    else h.ports.stopSpeech('dealer');
    assert.ok(h.played.every(row => row.options.signal.aborted), JSON.stringify(change));
    assert.deepEqual(await live, { speech: 'cancelled', reason });
    assert.deepEqual(await waiting, { speech: 'cancelled', reason });
    if (change) assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: false }, 'the new state has the dealer');
    h.ports.close();
  }
});

test('a descriptor of another dealer is refused, and a closed table makes the playing answer stale', async () => {
  const h = harness({ playSpeech: speaking(new Promise(() => {})) });
  await assert.rejects(h.ports.speak(speechStream({ dealerId: 'dragan' })), /shared_room_speech_dealer_mismatch/);
  await assert.rejects(h.ports.speak({ ...speechStream(), kind: 'recorded' }), /shared_room_speech_invalid/);
  assert.equal(h.played.length, 0); assert.equal(h.states.length, 1, 'the idle film is untouched');
  const answer = h.ports.speak(speechStream()); await settle();
  h.ports.close();
  assert.throws(() => h.played[0].options.assertCurrent(), /AbortError|Shared room speech closed/);
  assert.deepEqual(await answer, { speech: 'cancelled', reason: 'closed' });
  assert.equal(h.states.at(-1).speech, true, 'a closed table restarts no idle film');
  await assert.rejects(h.ports.speak(speechStream()), /shared_room_media_authority_unavailable/);
});

test('a muted player gets the text and Slå på ljud; muting during speech ends it as text', async () => {
  const quiet = harness({ muted: () => true });
  assert.deepEqual(await quiet.ports.speak(speechStream()), { speech: 'text-only', reason: 'muted', action: 'Slå på ljud' });
  assert.equal(quiet.played.length, 0); assert.equal(quiet.states.length, 1, 'idle keeps playing for a muted player');
  assert.deepEqual(quiet.captions, ['Lycka till vid bordet.']); quiet.ports.close();
  let mute = false;
  const h = harness({ muted: () => mute, playSpeech: async (_descriptor, options) => { await options.beforeStart({ durationMs: 1000 }); mute = true; options.assertCurrent(); } });
  assert.deepEqual(await h.ports.speak(speechStream()), { speech: 'text-only', reason: 'muted', action: 'Slå på ljud' });
  assert.deepEqual(h.states.slice(-2), [{ speech: true, ready: false }, { speech: false, ready: false }]);
  assert.deepEqual(h.captions, ['Lycka till vid bordet.']); h.ports.close();
});

// Example for the room's chat panel (PR 1): app.presentation.speak(result.decision.speechStream).
test('the shared room app exposes speak through the confirmed binding only', async t => {
  const dataset = { sharedRoom: '1', gameLane: 'saved', gameDealer: 'paow', gameLocalDealer: 'paow', gamePresentation: 'local', gameOperator: 'north',
    gameRegisteredDealers: JSON.stringify([{ id: 'paow', label: 'Paow' }]), gamePackageRevision: '1', gameBranding: '{}', gameRoomId: roomId };
  const document = { documentElement: { dataset, style: {} }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}) };
  const window = new EventTarget(); window.location = { origin: 'https://game.invalid', href: 'https://game.invalid/game?room=room-a' };
  const binding = { owner: 'web', roomId, configVersion: 'cfg-1', windowId: 'window-1', presentationContext: { operatorSlug: 'north', roomId, packageRevision: 1, dealerId: 'paow' },
    selection: { lane: 'saved', dealer: 'paow', presentation: 'local', localDealer: 'paow', registeredDealers: [{ id: 'paow', label: 'Paow' }], operator: 'north', roomId, packageRevision: 1, branding: {} } };
  const spoken = []; let socket, sound = 0;
  const app = await mountSharedRoomApp({ document, window, fetchImpl: async () => Response.json(binding),
    createCommands: () => ({ state: 'idle', send: async () => ({ status: 'ok' }), stop() {} }),
    createView: () => ({ bind() {}, render() {}, close() {} }), createSocket: options => { socket = options; return { start() {}, stop() {} }; },
    createPresentation: async options => { options.onReady('paow'); return { restoreSnapshot() {}, present() {}, close() {},
      speak: async (descriptor, value) => { spoken.push([descriptor, value]); return { speech: 'played' }; }, enableSound: () => { sound++; } }; } });
  t.after(app.close);
  const result = { decision: { speechStream: speechStream() } };
  await assert.rejects(app.presentation.speak(result.decision.speechStream), /shared_room_media_authority_unavailable/);
  await socket.restoreSnapshot(snapshot(1), { signal: new AbortController().signal });
  assert.deepEqual(await app.presentation.speak(result.decision.speechStream), { speech: 'played' });
  assert.equal(spoken[0][0], result.decision.speechStream);
  app.presentation.enableSound(); assert.equal(sound, 1);
});

// Review of #645: an answer that does not speak may not leave the idle film paused (the table froze), and since
// 10 Nov 2026 it does not cut the one that speaks either.
test('an answer that waits and then fails as text leaves the next one to speak', async () => {
  const ends = [deferred()];let n = 0;
  const h = harness({ playSpeech: (descriptor, options) => n++ === 0 ? speaking(ends[0].promise)(descriptor, options)
    : (async () => { await options.beforeStart(); await options.beforeStart({ durationMs: 1000 }); throw new Error('boom'); })() });
  const first = h.ports.speak(speechStream()); await settle();
  const second = h.ports.speak(speechStream({ requestId: 'req-2' })); await settle();
  ends[0].resolve(); assert.deepEqual(await first, { speech: 'played' });
  assert.deepEqual(await second, { speech: 'text-only', reason: 'speech_playback_failed' });
  assert.deepEqual(h.states.slice(1), [{ speech: true, ready: false }, { speech: true, ready: false }, { speech: false, ready: false }], 'the idle film resumes after the second');
  h.ports.close();
});

test('generated-speech-stream is shown as text until its stream path takes assertCurrent', async () => {
  const h = harness({ playSpeech: async () => {} });
  assert.deepEqual(await h.ports.speak(speechStream({ kind: 'generated-speech-stream' })), { speech: 'text-only', reason: 'speech_kind_unsupported' });
  assert.equal(h.played.length, 0); assert.equal(h.states.length, 1, 'the idle film is untouched');
  assert.deepEqual(h.captions, ['Lycka till vid bordet.']); h.ports.close();
});

test('a plan that the next socket brings lands its cards without film under the answer that played over the exchange', async () => {
  const end = deferred();
  const h = harness({ playSpeech: speaking(end.promise) });
  const connection = new AbortController();
  h.ports.restoreSnapshot(snapshot(1), { signal: connection.signal, receivedAt: 1000 });
  const answer = h.ports.speak(speechStream()); await settle();
  connection.abort();
  const next = new AbortController();
  h.ports.restoreSnapshot(snapshot(1), { signal: next.signal, receivedAt: 1000 });
  h.ports.restoreSnapshot(snapshot(2), { signal: next.signal, receivedAt: 1000 });
  await h.ports.present(plan(2), { signal: next.signal });
  assert.equal(h.film.length, 0, 'no film takes the dealer from the answer'); assert.deepEqual(h.shown, [1]);
  assert.equal(h.played[0].options.signal.aborted, false);
  end.resolve(); assert.deepEqual(await answer, { speech: 'played' });
  h.ports.close();
});

// The real room client's own signals: the proxy's planned end (1001) is a socket exchange, a spent budget is not.
test('with the real room client an answer plays through the proxy closing the socket, and ends when the reconnect gave up', async t => {
  const sockets = [], errors = [];
  class Socket extends EventTarget {
    readyState = 1;
    constructor(url) { super(); this.url = url; sockets.push(this); }
    message(value) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) })); }
    ended(code) { this.readyState = 3; this.dispatchEvent(Object.assign(new Event('close'), { code })); }
    close() { this.readyState = 3; }
  }
  const until = async check => { for (let i = 0; i < 500 && !check(); i++) await after(2); assert.ok(check(), 'expected client observation'); };
  const frame = version => ({ type: 'shared-room-state', roomId, snapshot: snapshot(0, { version }), presentation: null });
  const h = harness({ playSpeech: speaking(new Promise(() => {})) });
  const client = createSharedRoomClient({ roomId, browserOrigin: 'https://game.invalid', WebSocket: Socket, reconnectDelayMs: 5, maxReconnectAttempts: 2,
    callbackTimeoutMs: 500, network: null, page: null,
    restoreSnapshot: (value, context) => h.ports.restoreSnapshot(value, context), present: (value, context) => h.ports.present(value, context),
    // As shared-room-app.mjs: only the offline socket ends the kept speech.
    onError: error => { errors.push(error.code); if (client.status().state === 'offline') h.ports.connectionLost(); } });
  t.after(() => { client.stop(); h.ports.close(); });
  client.start(); sockets[0].message(frame(1)); await until(() => client.status().snapshotVersion === 1);
  const answer = h.ports.speak(speechStream()); await settle();
  sockets[0].ended(1001); await until(() => sockets.length === 2);
  assert.equal(h.played[0].options.signal.aborted, false, 'the closed socket does not stop the answer');
  assert.deepEqual(h.states.at(-1), { action: true, speech: true, command: 'shared-disconnect' });
  sockets[1].message(frame(2)); await until(() => client.status().snapshotVersion === 2);
  assert.equal(h.played[0].options.signal.aborted, false, 'nor does the next socket of the same room and configuration');
  h.played[0].options.assertCurrent();
  assert.deepEqual(h.states.at(-1), { ready: false, action: false, speech: true });
  // No socket opens any more: the budget (two attempts here) is spent and the client goes offline.
  for (let i = 1; !errors.length; i++) { await until(() => sockets.length > i || errors.length > 0); if (!errors.length) sockets[i].ended(1006); }
  assert.deepEqual(errors, ['shared_room_reconnect_exhausted']);
  assert.deepEqual(await answer, { speech: 'cancelled', reason: 'disconnect' });
});

// The socket's budget is spent (shared-room-client.mjs reports it while offline): the app tells the presentation, which
// ends the speech it kept. Any other socket error closes the table as before.
test('the shared room app ends kept speech only when the reconnect gave up', async t => {
  const dataset = { sharedRoom: '1', gameLane: 'saved', gameDealer: 'paow', gameLocalDealer: 'paow', gamePresentation: 'local', gameOperator: 'north',
    gameRegisteredDealers: JSON.stringify([{ id: 'paow', label: 'Paow' }]), gamePackageRevision: '1', gameBranding: '{}', gameRoomId: roomId };
  const document = { documentElement: { dataset, style: {} }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}) };
  const window = new EventTarget(); window.location = { origin: 'https://game.invalid', href: 'https://game.invalid/game?room=room-a' };
  const binding = { owner: 'web', roomId, configVersion: 'cfg-1', windowId: 'window-1', presentationContext: { operatorSlug: 'north', roomId, packageRevision: 1, dealerId: 'paow' },
    selection: { lane: 'saved', dealer: 'paow', presentation: 'local', localDealer: 'paow', registeredDealers: [{ id: 'paow', label: 'Paow' }], operator: 'north', roomId, packageRevision: 1, branding: {} } };
  let socket, socketState = 'running', lost = 0, closedPorts = 0;
  const app = await mountSharedRoomApp({ document, window, fetchImpl: async () => Response.json(binding),
    createCommands: () => ({ state: 'idle', send: async () => ({ status: 'ok' }), stop() {} }),
    createView: () => ({ bind() {}, render() {}, close() {} }),
    createSocket: options => { socket = options; return { start() {}, stop() {}, status: () => ({ state: socketState }) }; },
    createPresentation: async options => { options.onReady('paow'); return { restoreSnapshot() {}, present() {}, close() { closedPorts++; },
      speak: async () => ({ speech: 'played' }), connectionLost() { lost++; } }; } });
  t.after(app.close);
  await socket.restoreSnapshot(snapshot(1), { signal: new AbortController().signal });
  socketState = 'offline'; socket.onError({ code: 'shared_room_reconnect_exhausted' });
  assert.equal(lost, 1, 'the offline table ends the kept speech'); assert.equal(closedPorts, 0, 'and keeps its last state');
  socketState = 'failed'; socket.onError({ code: 'shared_room_invalid_state' });
  assert.equal(lost, 1); assert.equal(closedPorts, 1, 'a terminal error closes the table and its speech');
});

test('a new table configuration makes the playing answer stale', async () => {
  let check;
  const h = harness({ playSpeech: (_descriptor, options) => { check = options.assertCurrent; return aborted(options.signal); } });
  const speaking = h.ports.speak(speechStream()); await turn();
  check();
  h.ports.restoreSnapshot(snapshot(1, { configVersion: 'cfg-2' }), { signal: h.signal, receivedAt: 1000 });
  assert.throws(check, /shared_room_speech_stale/);
  h.ports.close(); await speaking;
});

// Smet slut (Jakob 11 Nov 2026): the server's recorded line for a spent speech budget plays only in a pause. It never
// waits for, cuts or holds anything: not over an answer that speaks or waits, not over a presentation, not muted, not for
// another config and not when the betting window closes within it; then it is left out without text.
test('the recorded line for a spent budget plays only in a pause, never over an answer, a presentation or a closing window', async () => {
  const line = { line: 'nofunds', configVersion: 'cfg-1', speechTake: { id: '20000000-0000-4000-8000-000000000003', sha256: '3'.repeat(64) } };
  const idle = harness();
  assert.equal(await idle.ports.recordedLine(line), true);
  assert.deepEqual(idle.lines, [{ line: 'nofunds', ref: line.speechTake }]); assert.deepEqual(idle.captions, []);
  assert.equal(await idle.ports.recordedLine({ ...line, configVersion: 'cfg-2' }), false, 'another config');
  idle.ports.restoreSnapshot(snapshot(1, { deadline: 4000 }), { signal: idle.signal, receivedAt: 1000 });
  assert.equal(await idle.ports.recordedLine(line), false, 'the betting window closes within the line');
  idle.ports.restoreSnapshot(snapshot(1, { deadline: 100000 }), { signal: idle.signal, receivedAt: 1000 });
  assert.equal(await idle.ports.recordedLine(line), true); assert.equal(idle.lines.length, 2); idle.ports.close();
  const muted = harness({ muted: () => true });
  assert.equal(await muted.ports.recordedLine(line), false); assert.deepEqual(muted.lines, []); muted.ports.close();
  // An answer that speaks keeps the dealer, and one that waits for its turn keeps its place.
  const end = deferred(), answering = harness({ playSpeech: speaking(end.promise) });
  const answer = answering.ports.speak(speechStream()); await settle();
  assert.ok(answering.states.some(patch => patch.speech === true));
  assert.equal(await answering.ports.recordedLine(line), false, 'an answer speaks');
  end.resolve(); assert.deepEqual(await answer, { speech: 'played' });
  assert.equal(await answering.ports.recordedLine(line), true, 'after the answer'); answering.ports.close();
  // A presentation that plays (or is committed and not yet presented) keeps the dealer.
  const dealing = harness();
  dealing.ports.restoreSnapshot(snapshot(2), { signal: dealing.signal, receivedAt: 1000 });
  assert.equal(await dealing.ports.recordedLine(line), false, 'a committed presentation waits');
  const deal = dealing.ports.present(plan(2), { signal: dealing.signal }); await settle();
  assert.equal(await dealing.ports.recordedLine(line), false, 'a presentation plays');
  dealing.film[0].resolve(true); await deal;
  assert.equal(await dealing.ports.recordedLine(line), true); assert.equal(dealing.lines.length, 1); dealing.ports.close();
});
