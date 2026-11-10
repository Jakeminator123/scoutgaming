// PR 3 (plan-chatt-tal-lipsync §3): a chat answer's generated speech in the shared room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { createSharedRoomPresentationPorts } from '../../services/game/public/shared-room-presentation.mjs';
import { mountSharedRoomApp } from '../../services/game/public/shared-room-app.mjs';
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
  const states = [], layers = [], captions = [], played = [], film = [], shown = [], prepared = [], observed = [], errors = [];
  const media = { state: patch => states.push(patch), present: event => { const step = deferred(); step.event = event; film.push(step); return step.promise; },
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
  return { ports, states, layers, captions, played, film, shown, prepared, observed, errors, host, signal };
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
    await options.beforeStart({ durationMs: 1000 });
    options.prepareRendering(null, 'framing'); options.renderFrame('video', 3); options.setMovingSpeechLayer('lapp');
    // A body sequence passes its step video's klippassning and each body frame's media time through unchanged.
    options.prepareRendering(null, 'framing', { lead: 1 }); options.renderFrame('video', 4, 20 / 24);
    options.onStart(descriptor.exactText); options.assertCurrent();
    // Another player's ready changes the idle input; the dealer keeps speaking.
    h.ports.restoreSnapshot(snapshot(1, { players: [{ id: actor, seats: [0], ready: true }] }), { signal: h.signal, receivedAt: 1000 });
  } });
  assert.deepEqual(await h.ports.speak(speechStream()), { speech: 'played' });
  assert.deepEqual(h.states, [{ ready: false, action: false, speech: false }, { speech: true, ready: false },
    { ready: true, action: false, speech: true }, { speech: false, ready: true }]);
  const { options } = h.played[0];
  assert.equal(options.dealerId, 'paow'); assert.equal(options.requestId, 'req-1'); assert.equal(options.exactText, 'Lycka till vid bordet.');
  assert.equal(options.mount, h.host); assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(h.layers, [['prepare', undefined, 'framing'], ['frame', 'video', 3], ['layer', 'lapp'], ['prepare', undefined, 'framing', { sourceFit: { lead: 1 } }], ['frame', 'video', 4, 20 / 24]]);
  assert.deepEqual(h.captions, [], 'a spoken answer shows no text in the middle; the chat holds it');
  h.ports.close();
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

test('a disconnect stops both the live answer and the one that waits', async () => {
  const h = harness({ playSpeech: speaking(new Promise(() => {})) });
  const connection = new AbortController();
  h.ports.restoreSnapshot(snapshot(1), { signal: connection.signal, receivedAt: 1000 });
  const live = h.ports.speak(speechStream()); await settle();
  const waiting = h.ports.speak(speechStream({ requestId: 'req-2' })); await settle();
  connection.abort();
  assert.ok(h.played.every(row => row.options.signal.aborted));
  assert.deepEqual(await live, { speech: 'cancelled', reason: 'disconnect' });
  assert.deepEqual(await waiting, { speech: 'cancelled', reason: 'disconnect' });
  assert.deepEqual(h.states.at(-1), { action: true, speech: false, command: 'shared-disconnect' });
  h.ports.close();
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

test('a disconnect stops the speech and hands the dealer to the reconnect', async () => {
  const h = harness({ playSpeech: (_descriptor, options) => aborted(options.signal) });
  const connection = new AbortController();
  h.ports.restoreSnapshot(snapshot(1), { signal: connection.signal, receivedAt: 1000 });
  const speaking = h.ports.speak(speechStream()); await turn();
  connection.abort();
  assert.ok(h.played[0].options.signal.aborted, 'the disconnect stops the line');
  assert.deepEqual(await speaking, { speech: 'cancelled', reason: 'disconnect' });
  assert.deepEqual(h.states.at(-1), { action: true, speech: false, command: 'shared-disconnect' });
  h.ports.close();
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
