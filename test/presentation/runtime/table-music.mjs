import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MUSIC_TRACKS, DEFAULT_MUSIC_VOLUME, MUSIC_LOOKAHEAD, isMusicTrack, scheduleTrack, createTableMusic, createMusicOutput}
  from '../../../services/game/public/table-music.mjs';

// En liten inspelande Web Audio-attrapp: varje nod, parameteranrop och start/stopp loggas.
function fakeContext({sampleRate = 8000} = {}) {
  const log = [], sources = [], problems = [];
  let id = 0;
  const context = {sampleRate, currentTime: 0, state: 'running', destination: {kind: 'destination'}, log, sources, problems,
    suspends: 0, resumes: 0, closes: 0,
    suspend() { this.suspends++; this.state = 'suspended'; return Promise.resolve(); },
    resume() { this.resumes++; this.state = 'running'; return Promise.resolve(); },
    close() { this.closes++; this.state = 'closed'; return Promise.resolve(); },
  };
  const param = (owner, name, value = 0) => {
    const p = {value, automationRate: 'a-rate'};
    for (const method of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues']) {
      p[method] = (...args) => {
        if (!args.every(Number.isFinite)) problems.push(`${owner.kind}#${owner.id}.${name}.${method}(${args})`);
        if (method === 'exponentialRampToValueAtTime' && !(args[0] > 0)) problems.push(`exp-ramp till ${args[0]}`);
        if (name === 'frequency' && method !== 'cancelScheduledValues' && !(args[0] > 0 && args[0] < sampleRate * 4)) problems.push(`frekvens ${args[0]}`);
        log.push([owner.id, name, method, ...args.map(x => Math.round(x * 1e6) / 1e6)]);
      };
    }
    return p;
  };
  const node = (kind, params = {}, extra = {}) => {
    const n = {kind, id: ++id, connections: 0, connect(target) { n.connections++; return target; }, disconnect() { n.connections = 0; }, ...extra};
    for (const [name, value] of Object.entries(params)) n[name] = param(n, name, value);
    log.push([n.id, 'create', kind]);
    return n;
  };
  const source = (kind, params) => {
    const n = node(kind, params, {
      start(t, offset = 0) {
        if (!Number.isFinite(t) || !Number.isFinite(offset)) problems.push(`start ${t}`);
        n.startAt = t; log.push([n.id, 'start', Math.round(t * 1e6) / 1e6]);
      },
      stop(t) {
        if (n.stopAt !== undefined) problems.push(`stop två gånger på ${kind}#${n.id}`);
        if (!(t >= n.startAt)) problems.push(`stop ${t} före start ${n.startAt}`);
        n.stopAt = t; log.push([n.id, 'stop', Math.round(t * 1e6) / 1e6]);
      },
      setPeriodicWave() {},
    });
    sources.push(n);
    return n;
  };
  Object.assign(context, {
    createGain: () => node('gain', {gain: 1}),
    createBiquadFilter: () => node('biquad', {frequency: 350, Q: 1, detune: 0, gain: 0}),
    createStereoPanner: () => node('panner', {pan: 0}),
    createConvolver: () => node('convolver'),
    createDelay: () => node('delay', {delayTime: 0}),
    createDynamicsCompressor: () => node('compressor', {threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25}),
    createOscillator: () => source('oscillator', {frequency: 440, detune: 0}),
    createBufferSource: () => source('buffer', {playbackRate: 1, detune: 0}),
    createPeriodicWave: (real, imag) => ({real, imag}),
    createBuffer(channels, length, rate) {
      const data = Array.from({length: channels}, () => new Float32Array(length));
      return {numberOfChannels: channels, length, sampleRate: rate, duration: length / rate, getChannelData: c => data[c]};
    },
  });
  return context;
}

test('spårlistan är fryst, i beställd ordning, och isMusicTrack känner bara igen den', () => {
  assert.deepEqual(MUSIC_TRACKS.map(track => track.id),
    ['lounge', 'bossa', 'pianobar', 'monaco', 'swing', 'chill', 'nattklubb', 'vegas', 'kasinogolv', 'salong']);
  assert.deepEqual(MUSIC_TRACKS.map(track => track.label),
    ['Lounge', 'Bossa', 'Pianobar', 'Monaco', 'Swing', 'Chill', 'Nattklubb', 'Vegas', 'Kasinogolv', 'Salong']);
  assert.ok(Object.isFrozen(MUSIC_TRACKS) && MUSIC_TRACKS.every(Object.isFrozen));
  for (const track of MUSIC_TRACKS) {
    assert.deepEqual(Object.keys(track), ['id', 'label', 'about']);
    assert.ok(track.about.length > 3);
    assert.equal(isMusicTrack(track.id), true);
  }
  for (const value of ['', 'Lounge', 'jazz', null, undefined, 3, {}, 'toString', '__proto__']) assert.equal(isMusicTrack(value), false);
  assert.ok(DEFAULT_MUSIC_VOLUME > 0 && DEFAULT_MUSIC_VOLUME < 1);
});

test('varje spår planerar ljudande röster inom fönstret, utan NaN, dubbla stopp eller nollramper', () => {
  for (const {id} of MUSIC_TRACKS) {
    const context = fakeContext(), out = context.createGain();
    const from = 30, to = 46;
    const count = scheduleTrack(context, out, id, {from, to, seed: 7, origin: 0.05});
    assert.ok(count > 0, `${id} planerade inget`);
    assert.deepEqual(context.problems, [], id);
    const starts = context.sources.map(source => source.startAt);
    assert.ok(starts.every(t => t >= from && t < to + 3), `${id} startar utanför fönstret`);
    assert.ok(starts.some(t => t < to), id);
    assert.ok(context.sources.every(source => source.stopAt > source.startAt), `${id}: varje källa stoppas efter start`);
    // Röstgränsen: samtidiga källor hålls nere (högst 24 röster, några få källor per röst).
    const edges = context.sources.flatMap(source => [[source.startAt, 1], [source.stopAt, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let live = 0, most = 0;
    for (const [, step] of edges) most = Math.max(most, live += step);
    assert.ok(most <= 80, `${id}: ${most} samtidiga källor`);
  }
});

test('samma seed ger samma noder, oavsett om fönstret planeras på en gång eller i bitar', () => {
  for (const id of ['lounge', 'nattklubb', 'kasinogolv', 'salong']) {
    const whole = fakeContext(), chunked = fakeContext(), other = fakeContext();
    scheduleTrack(whole, whole.createGain(), id, {from: 0, to: 24, seed: 99});
    const out = chunked.createGain();
    for (let t = 0; t < 24; t += 0.4) scheduleTrack(chunked, out, id, {from: t, to: Math.min(24, t + 0.4), seed: 99});
    scheduleTrack(other, other.createGain(), id, {from: 0, to: 24, seed: 100});
    const starts = context => context.log.filter(entry => entry[1] === 'start').map(entry => entry[2]);
    assert.deepEqual(starts(chunked), starts(whole), id);
    const again = fakeContext();
    scheduleTrack(again, again.createGain(), id, {from: 0, to: 24, seed: 99});
    assert.deepEqual(again.log, whole.log, `${id}: deterministiskt`);
    assert.notDeepEqual(starts(other), starts(whole), `${id}: annan seed, annan musik`);
  }
});

test('tomt eller ogiltigt fönster planerar inget; okänt spår avvisas', () => {
  const context = fakeContext(), out = context.createGain();
  assert.equal(scheduleTrack(context, out, 'lounge', {from: 5, to: 5}), 0);
  assert.equal(scheduleTrack(context, out, 'lounge', {from: NaN, to: 5}), 0);
  assert.equal(scheduleTrack(context, out, 'lounge', {from: 0, to: 0.0001, origin: 10}), 0);
  assert.throws(() => scheduleTrack(context, out, 'disco', {from: 0, to: 1}));
});

test('masterkedjan går genom kompressorer och volymen följer reglaget', () => {
  const context = fakeContext();
  const output = createMusicOutput(context, context.destination);
  assert.equal(context.log.filter(entry => entry[2] === 'compressor').length, 2);
  output.setVolume(0.5, 1, 0.05);
  output.setVolume(7, 2, 0.05);
  const targets = context.log.filter(entry => entry[0] === output.volume.id && entry[2] === 'setTargetAtTime');
  assert.deepEqual(targets.map(entry => entry[3]), [0.25, 1]);
});

test('en huvudtråd som står still i 0,9 s ger ingen lucka: schemaläggaren har redan planerat över stoppet', t => {
  t.mock.timers.enable({apis: ['setInterval']});
  assert.ok(MUSIC_LOOKAHEAD >= 1, 'minst en sekund framåt');
  let context = null;
  const music = createTableMusic({createContext: () => (context = fakeContext())});
  assert.equal(music.play('bossa'), true);
  context.currentTime = 0.9;
  t.mock.timers.tick(100);
  const covered = context.sources.filter(source => source.startAt > 0.45 && source.startAt < 0.9);
  assert.ok(covered.length > 0, 'röster mellan 0,45 och 0,9 s planerades före stoppet');
  music.close();
  assert.deepEqual(context.problems, []);
});

test('spelaren korsfadar, pausar utan schemaläggning och stänger', t => {
  t.mock.timers.enable({apis: ['setInterval']});
  const contexts = [], states = [];
  const music = createTableMusic({createContext: () => { const c = fakeContext(); contexts.push(c); return c; }, onState: state => states.push(state)});
  assert.equal(music.current, null);
  assert.equal(music.volume, DEFAULT_MUSIC_VOLUME);
  assert.equal(music.play('disco'), false);
  assert.equal(music.play('lounge'), true);
  const context = contexts[0];
  assert.equal(music.current, 'lounge');
  assert.equal(states.at(-1).current, 'lounge');
  const firstRunner = context.log.find(entry => entry[2] === 'linearRampToValueAtTime' && entry[3] === 1);
  assert.ok(firstRunner, 'nya spåret tonas in');
  for (let step = 0; step < 30; step++) { context.currentTime += 0.1; t.mock.timers.tick(100); }
  const before = context.sources.length;
  assert.ok(before > 0, 'schemaläggaren planerar framåt');
  assert.ok(context.sources.every(source => source.startAt <= context.currentTime + MUSIC_LOOKAHEAD + 0.01));

  assert.equal(music.play('lounge'), true, 'samma spår igen startar inte om');
  assert.equal(music.play('bossa'), true);
  assert.equal(music.current, 'bossa');
  const fadeOut = context.log.filter(entry => entry[0] === firstRunner[0] && entry[2] === 'linearRampToValueAtTime').at(-1);
  assert.deepEqual(fadeOut.slice(3), [0, Math.round((context.currentTime + 2) * 1e6) / 1e6], 'gamla spåret tonas ut på två sekunder');

  music.pause();
  assert.equal(context.suspends, 1);
  const paused = context.sources.length;
  for (let step = 0; step < 10; step++) t.mock.timers.tick(100);
  assert.equal(context.sources.length, paused, 'inget planeras medan pausad');
  music.resume();
  assert.equal(context.resumes, 1);
  for (let step = 0; step < 10; step++) { context.currentTime += 0.1; t.mock.timers.tick(100); }
  assert.ok(context.sources.length > paused);

  music.setVolume(3);
  assert.equal(music.volume, 1);
  music.setVolume(-1);
  assert.equal(music.volume, 0);
  music.stop();
  assert.equal(music.current, null);
  assert.equal(states.at(-1).playing, false);
  music.close();
  assert.equal(context.closes, 1);
  assert.deepEqual(context.problems, []);
});
