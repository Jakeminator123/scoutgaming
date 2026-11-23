import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Emil 11 Nov: "sound from the roulette game comes even though only the loading screen is shown". The rounds run behind
// the screen (shared table): wheel sounds, number calls, "No more bets" and her voice were heard while it was up.

// a minimal page for the module-level code (location, localStorage, listeners, a Web Audio context that records)
const lyss = {};
const _si = setInterval; globalThis.setInterval = (f, ms) => _si(f, ms).unref();   // the screen's timer must not keep the test alive
globalThis.location = new URL('https://x.test/roulette/?table=t');
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.addEventListener = (typ, f) => { (lyss[typ] ??= []).push(f); };
globalThis.fetch = () => Promise.reject(new Error('no network in tests'));
let ljudKallor = 0;
const nod = () => new Proxy(function () {}, {
  get: (_, k) => (k === 'then' ? undefined : k === 'value' ? 0 : nod()),
  set: () => true,
  apply: () => nod(),
});
class FalskKontext {
  constructor() { this.currentTime = 1; this.sampleRate = 48000; this.mal = []; this.destination = nod(); }
  resume() {} suspend() {}
  createBufferSource() { ljudKallor++; return nod(); }
  createOscillator() { ljudKallor++; return nod(); }
  createBuffer() { return { getChannelData: () => new Float32Array(48000) }; }
  createGain() { const ctx = this; return new Proxy({ gain: { value: 1, setTargetAtTime: (v) => ctx.mal.push(v), setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} }, connect: () => {} }, { get: (o, k) => (k in o ? o[k] : nod()) }); }
}
for (const k of ['createDynamicsCompressor', 'createBiquadFilter', 'createStereoPanner', 'createWaveShaper', 'createConvolver', 'createDelay', 'createChannelMerger', 'createChannelSplitter'])
  FalskKontext.prototype[k] = function () { return nod(); };
globalThis.window = { AudioContext: FalskKontext };
globalThis.AudioBuffer = class { constructor({ length }) { this.length = length; this.d = new Float32Array(length); } getChannelData() { return this.d; } };

const { skapaLjud } = await import('../public/roulette/js/ljud.mjs');
const { skapaGrind } = await import('../public/roulette/js/grind.mjs');

test('the game sound starts muted (the screen is up when the page opens) and plays once it is gone', () => {
  const ljud = skapaLjud({ klocka: () => 0 });
  assert.equal(ljud.dampad, true);
  for (const f of lyss.pointerdown) f();                       // a click on the loading screen wakes the audio
  const fore = ljudKallor;
  ljud.spela('stopp');
  assert.equal(ljudKallor, fore, 'no one-shot sound behind the screen (they would pile up)');
  ljud.dampa(false);
  ljud.spela('stopp');
  assert.ok(ljudKallor > fore, 'the screen gone: the sounds play');
  ljud.dampa(true);
  const k = ljudKallor; ljud.spela('stopp');
  assert.equal(ljudKallor, k, 'the screen back (inactivity, reload): silent again');
});

// the screen element as grind.mjs reads it
function skarm() {
  const klass = new Set();
  const el = { dataset: {}, classList: { add: (c) => klass.add(c), remove: (c) => klass.delete(c), toggle: (c, j) => (j ? klass.add(c) : klass.delete(c)), contains: (c) => klass.has(c) },
    querySelector: (s) => (s === '.sitt' ? knapp : { textContent: '' }) };
  const knapp = { hidden: true, addEventListener: (t, f) => { knapp.klick = f; } };
  globalThis.document = { getElementById: () => el, hidden: false };
  return { el, knapp };
}

const stund = () => new Promise((ok) => setTimeout(ok, 5));

test('the loading screen mutes the game while it is shown and unmutes before the welcome', async () => {
  const { knapp } = skarm();
  const logg = [];
  const g = skapaGrind({ tyst: (j) => logg.push(j ? 'tyst' : 'ljud'), sitt: () => logg.push('valkommen'), matLinje: async () => ({ mbit: 50, rtt: 40, loss: 0, utfall: 'ok', skal: [] }) });
  g.lage({ redo: false, steg: 'hyr' });
  g.klart();                                                   // clips loaded, waiting for the GPU
  await stund();                                               // (the line is measured meanwhile, Emil 19 Nov: a good one)
  assert.deepEqual(logg, ['tyst']);
  assert.equal(g.uppe, true);
  g.lage({ redo: true });                                      // GPU approved: the game opens
  assert.deepEqual(logg, ['tyst', 'ljud', 'valkommen'], 'sound back before she says hello');
  assert.equal(g.uppe, false);
  // no player for 5 min: the worker is released and the inactivity screen comes up (after 4 s gone)
  const nu = performance.now;
  let t = nu.call(performance);
  performance.now = () => t;
  try {
    g.lage({ redo: false, steg: 'vilar' });
    t += 20_000;
    g.lage({ redo: false, steg: 'vilar' });
    assert.equal(logg.at(-1), 'tyst', 'the inactivity screen is silent too');
    knapp.klick();                                             // Restart: the loading again, still silent
    assert.equal(logg.at(-1), 'tyst');
  } finally { performance.now = nu; }
});

// Emil 19 Nov (SV2-898): the roulette opens only on a line that is enough, as the blackjack
test('a line that is not enough: the screen says so and stays, Measure again opens it on a better one', async () => {
  const { el, knapp } = skarm();
  const logg = [];
  const matt = [{ mbit: 1.2, rtt: 90, loss: 0, utfall: 'block', skal: ['mbit'] }, { mbit: 30, rtt: 40, loss: 0, utfall: 'ok', skal: [] }];
  const g = skapaGrind({ tyst: (j) => logg.push(j ? 'tyst' : 'ljud'), sitt: () => logg.push('valkommen'), matLinje: async () => matt.shift() });
  g.lage({ redo: true });
  g.klart();
  assert.equal(g.uppe, true, 'the GPU is there, the line not measured yet: not open');
  await stund();
  assert.equal(el.dataset.lage, 'nat'); assert.equal(el.dataset.linje, 'trog'); assert.equal(el.dataset.mbit, '1.2');
  assert.equal(knapp.hidden, false); assert.equal(knapp.textContent, 'Measure again');
  g.lage({ redo: true });
  assert.equal(g.uppe, true, 'the GPU alone does not open it');
  assert.equal(g.vantar, false, 'a visitor told so keeps no worker tested');
  knapp.klick();
  await stund();
  g.lage({ redo: true });
  assert.equal(g.uppe, false, 'a better line: open');
  assert.deepEqual(logg.slice(-2), ['ljud', 'valkommen']);
  // a measure that cannot be made (a server without the probe): the game opens as before
  skarm();
  const h = skapaGrind({ matLinje: async () => { throw new Error('no speed probe'); } });
  h.lage({ redo: true }); h.klart(); await stund(); h.lage({ redo: true });
  assert.equal(h.uppe, false);
});

test('without a GPU wait (solo, ?grind=0) the game opens with sound as before', () => {
  skarm();
  const logg = [];
  const g = skapaGrind({ av: true, tyst: (j) => logg.push(j) });
  g.klart();
  assert.deepEqual(logg, [false]);
});

test('every voice the page plays goes through the mute: replies, number calls and "No more bets"', () => {
  const spel = fs.readFileSync(new URL('../public/roulette/js/spel.mjs', import.meta.url), 'utf8');
  const utrop = fs.readFileSync(new URL('../public/roulette/js/utrop.mjs', import.meta.url), 'utf8');
  assert.match(spel, /skapaGrind\(\{[^}]*tyst: skarmTyst/);
  assert.match(spel, /ljud\.dampa\(skarmUppe\)/, 'the sound engine follows the screen from the start');
  assert.match(spel, /horbar\(rost\)\.play\(\)/);
  // the number call goes through the sound engine (an iPhone refuses an audio element a timer starts, Emil 23 Nov):
  // silent while the engine is damped, and cut when the screen goes up
  assert.match(spel, /ljud\.rost\(buf\)/);
  const ljudKod = fs.readFileSync(new URL('../public/roulette/js/ljud.mjs', import.meta.url), 'utf8');
  assert.match(ljudKod, /rost\(buf\) \{\s*if \(!G \|\| !buf \|\| !inst\.pa \|\| dampad\) return false;/);
  assert.match(ljudKod, /dampa\(ja\) \{ dampad = Boolean\(ja\); if \(dampad\) for \(const s of roster\)/);
  assert.match(spel, /skapaUtrop\([^\n]*, horbar \}\)/);
  assert.match(utrop, /horbar\(a\.ljud\)\.play\(\)/);
  // no other sound: every .play() in the page is one of those, or a muted video
  const play = [...spel.matchAll(/(\S+)\.play\(\)/g)].map((m) => m[1]);
  assert.deepEqual(play.filter((p) => !/horbar\(|video/.test(p)), []);
  const dealer = fs.readFileSync(new URL('../public/roulette/js/dealer.mjs', import.meta.url), 'utf8');
  assert.match(dealer, /muted: true/, 'the dealer videos are muted');
});
