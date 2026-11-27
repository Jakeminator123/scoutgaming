import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createVoicePool, SILENT_WAV, STALE_MS } from '../public/voice-pool.js';

// Kevin 20 Oct: no sound on the phone when the dealer spoke (a new Audio per line, started outside the gesture).
const fakeAudio = () => { const a = { dataset: {}, muted: false, src: '', readyState: 0, duration: NaN, currentTime: 0, loads: 0, plays: 0, listeners: {},
  load() { this.loads++; }, play() { this.plays++; return Promise.resolve(); }, pause() { this.paused = true; },
  addEventListener(ev, f) { (this.listeners[ev] ??= []).push(f); }, fire(ev) { for (const f of this.listeners[ev] ?? []) f(); this.listeners[ev] = []; } }; return a; };

test('the pool is started once in the gesture, muted on a silent source, and never again', () => {
  const busy = new Set(), v = createVoicePool({ busy: a => busy.has(a), create: fakeAudio });
  assert.equal(v.pool.length, 3);
  v.unlock(); v.unlock();
  for (const a of v.pool) { assert.equal(a.plays, 1, 'played once in the gesture'); assert.equal(a.src, SILENT_WAV); assert.equal(a.muted, true); }
  assert.equal(SILENT_WAV, '/media/silent.wav');
  assert.ok(existsSync(new URL('../public/media/silent.wav', import.meta.url)), 'the silent file is served with the media');
});

test('a line warmed ahead is spoken with the element that holds it, without loading again; a sound nobody warmed takes a free element and loads', () => {
  const busy = new Set(), v = createVoicePool({ busy: a => busy.has(a), create: fakeAudio });
  const w = v.warm('/l/lose_1.mp4');
  assert.ok(w && w.dataset.warm === '1' && w.src === '/l/lose_1.mp4' && w.loads === 1);
  assert.equal(v.warm('/l/lose_1.mp4'), null, 'warmed once');
  const a = v.take('/l/lose_1.mp4');
  assert.equal(a, w); assert.equal(a.loads, 1, 'not loaded again'); assert.equal(a.dataset.warm, undefined);
  busy.add(a);
  const b = v.take('/l/win_3.mp4');
  assert.notEqual(b, a, 'a speaking element is never taken'); assert.equal(b.src, '/l/win_3.mp4'); assert.equal(b.loads, 1);
});

test('a free element holding another warmed line is the last choice, and with all three speaking a fresh element is made', () => {
  const busy = new Set(), v = createVoicePool({ busy: a => busy.has(a), create: fakeAudio });
  const w = v.warm('/l/goodluck_1.mp4');
  const a = v.take('/l/greet.mp4'); assert.notEqual(a, w, 'the warmed line is kept for its own time');
  busy.add(a); const b = v.take('/l/x.mp4'); assert.notEqual(b, w); busy.add(b);
  const c = v.take('/l/y.mp4'); assert.equal(c, w, 'only the warmed one left: it is used'); busy.add(c);
  const d = v.take('/l/z.mp4'); assert.ok(!v.pool.includes(d) && d.src === '/l/z.mp4', 'a fresh element when all three speak');
  busy.delete(a); assert.equal(v.take('/l/goodluck_1.mp4'), a, 'a freed element loads the line again');
});

test('a sound starts at its offset: now when its metadata is here, else when it arrives; a reused element rewinds', () => {
  const v = createVoicePool({ create: fakeAudio });
  const a = fakeAudio(); a.readyState = 0;
  v.seek(a, () => 0.8); assert.equal(a.currentTime, 0, 'waits for the metadata');
  a.readyState = 1; a.duration = 3; a.fire('loadedmetadata'); assert.equal(a.currentTime, 0.8);
  v.seek(a, () => 0.05); assert.equal(a.currentTime, 0, 'a small offset: from the start, rewound');
  v.seek(a, () => 9); assert.equal(a.currentTime, 3, 'never past the end');
});

// Kevin 23 Nov ("she's stopped talking now", ks-paow 16:23-16:33): a line shown as words only (its mouth not here in time:
// the worker was away for a minute) kept the pool element its sound was loaded into for the rest of the visit. After five
// of them no later line's sound could be loaded, so none was ever "ready" and she said nothing more until a reload.
test('a line shown as words only gives its element back: the sixth line of a visit still gets its sound loaded', () => {
  const busy = new Set(), v = createVoicePool({ busy: a => busy.has(a), create: fakeAudio, size: 5 });
  for (let i = 1; i <= 5; i++) {
    const w = v.warm(`/l/a${i}.mp4`, { until: 1000 + i, now: 0 });
    assert.ok(w && w.src === `/l/a${i}.mp4`, `line ${i} is loaded ahead`);
    assert.equal(v.release(`/l/a${i}.mp4`), w, 'words only: its element is given back');
    assert.equal(w.dataset.warm, undefined); assert.equal(w.dataset.until, undefined);
  }
  const next = v.warm('/l/next.mp4', { until: 9000, now: 100 });
  assert.ok(next && next.src === '/l/next.mp4', 'the sixth line gets an element');
  assert.equal(v.take('/l/next.mp4'), next, 'and is spoken with it');
  assert.equal(v.release('/l/unknown.mp4'), null, 'a sound no element holds: nothing to give back');
});

test('a warmed line that left the table unsaid: once its time has passed its element goes to the next line, the one that ended first before the others; a line still to come keeps its element', () => {
  const busy = new Set(), v = createVoicePool({ busy: a => busy.has(a), create: fakeAudio });
  const x = v.warm('/l/x.mp4', { until: 1000, now: 0 }), y = v.warm('/l/y.mp4', { until: 2000, now: 0 }), z = v.warm('/l/z.mp4', { until: 5000, now: 0 });
  assert.ok(x && y && z);
  assert.equal(v.warm('/l/early.mp4', { until: 9000, now: 500 }), null, 'all three still to come: none is taken from them');
  const n1 = v.warm('/l/n1.mp4', { until: 9000, now: 2500 });
  assert.equal(n1, x, 'the line whose time passed first gives its element'); assert.equal(n1.src, '/l/n1.mp4'); assert.equal(n1.dataset.until, '9000');
  assert.equal(v.warm('/l/n2.mp4', { until: 9500, now: 2600 }), y, 'then the next one past its time');
  assert.equal(v.warm('/l/n3.mp4', { until: 9900, now: 2700 }), null, 'z (until 5000) and the two new lines are still to come');
  const said = v.take('/l/z.mp4'); assert.equal(said, z); assert.equal(said.loads, 1, 'z is spoken with the element that held it all along');
  assert.equal(said.dataset.until, undefined, 'a spoken line no longer holds a time');
});

test('an element that is speaking is never given to another line, whatever its time; a line warmed without a time keeps its element as before', () => {
  const busy = new Set(), v = createVoicePool({ busy: a => busy.has(a), create: fakeAudio, size: 2 });
  const a = v.warm('/l/a.mp4', { until: 10, now: 0 }); busy.add(a);   // warmed, then started by another path while still marked
  const b = v.warm('/l/b.mp4');                                       // no time given (the default): never handed on
  assert.ok(a && b);
  assert.equal(v.warm('/l/c.mp4', { until: 9000, now: 5000 }), null, 'a is speaking, b has no time: nothing to give');
  busy.delete(a);
  assert.equal(v.warm('/l/c.mp4', { until: 9000, now: 5000 }), a, 'a is silent again and past its time');
});

test('the page gives the element back when a line is shown as words only, and tells the pool when each line ends (app.js)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /if\(tyst\)\{voices\.release\(url\);/, 'speak(tyst) releases the warmed element before it returns');
  assert.match(src, /warmVoice:t=>\{[^}]*voices\.warm\(url,\{until:voiceUntil\(t\)\}\)/, 'a line known ahead is warmed with its end time');
  assert.match(src, /voiceReady:t=>\{[^}]*voices\.warm\(url,\{until:voiceUntil\(t\)\}\)/, 'and so is one that found no element at first');
  assert.match(src, /release: u => voicePool\.release\(formatUrl\(u, 'h264'\)\)/, 'the same url the element was warmed with');
});

test('Emil 26 Nov: a line warmed for a talk that never played does not hold its element for good', () => {
  let clock = 0;
  const v = createVoicePool({ create: fakeAudio, size: 3, now: () => clock });
  for (const u of ['/a.m4a', '/b.m4a', '/c.m4a']) assert.ok(v.warm(u), u);
  assert.equal(v.warm('/d.m4a'), null, 'all three hold a fresh warmed line');
  clock += STALE_MS + 1;
  const d = v.warm('/d.m4a');
  assert.ok(d && d.src === '/d.m4a', 'the oldest stale one is warmed again');
  assert.ok(v.warm('/e.m4a') && v.warm('/f.m4a'), 'and the other two');
  assert.equal(v.warm('/g.m4a'), null, 'those are fresh again');
});
