import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setImmediate as turn, setTimeout as delay} from 'node:timers/promises';
import {createMovingSourceFrames, readMovingSourceSamples} from '../../../packages/presentation/runtime/moving-speech-source-frames.mjs';
import {movingSourceMp4, bFrameOrder, box} from '../../fixtures/moving-source-mp4.mjs';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const mp4 = movingSourceMp4;
const range = (count, from = 0) => Array.from({length: count}, (_, i) => from + i);
// The fake decoder follows WebCodecs where it matters here: the first chunk after configure() and after flush()
// must be a key chunk, frames come out later than decode() returns and in presentation order, decodeQueueSize
// counts input not taken yet, and `hold` frames stay inside until more samples arrive or flush() (B-frame reorder,
// a decoder behind its input). `flushOnly` releases nothing before flush(); `stalled` never answers.
function fixture({badHash = false, stalled = false, badTimestamp = false, missing = false, dimensions = false, copiesThrow = false,
  count = 80, clips, hold = 0, flushOnly = false, ...container} = {}) {
  clips ||= [{id: 'one', count, ...container}];
  const decoded = [], copies = [], decoders = [], drawn = [], fed = [], files = new Map();
  const sources = clips.map(({id, ...clip}) => { const bytes = mp4(clip); files.set('/fixture-' + id, bytes);
    return {videoId: id, sha256: badHash ? 'a'.repeat(64) : hash(bytes), bytes: bytes.length, url: '/fixture-' + id, fps: 24, frameCount: clip.count ?? 80, width: 320, height: 240}; });
  const rows = (source, frames = range(source.frameCount)) => frames.map(frame => ({take: 'clip-' + source.videoId, frame, sourceSha256: source.sha256}));
  const sequence = {sources, frames: sources.flatMap(source => rows(source))};
  const frame = (index, timestamp) => ({frame: index, timestamp, displayWidth: 320, displayHeight: 240, closes: 0, close() { this.closes++; }});
  const document = {createElement(tag) { assert.equal(tag, 'canvas'); return {getContext: () => ({drawImage(f) { drawn.push(f.frame); }})}; }};
  const deps = {document, fetchImpl: async url => new Response(files.get(url), {headers: {'content-type': 'video/mp4'}}),
    makeFrame(input) { if (copiesThrow) throw Error('copy_failed'); const f = frame(input.frame, input.timestamp); copies.push(f); return f; },
    Chunk: class {constructor(input) {Object.assign(this, input);}},
    Decoder: class {
      constructor(init) { this.init = init; this.state = 'unconfigured'; this.held = []; this.fed = []; this.flushes = 0; this.decodeQueueSize = 0; decoders.push(this); }
      configure(config) { assert.equal(config.codec, 'avc1.640032'); this.state = 'configured'; this.needsKey = true; }
      decode(chunk) {
        assert.equal(this.state, 'configured');
        if (this.needsKey) assert.equal(chunk.type, 'key', 'a key sample must follow configure() and flush()');
        this.needsKey = false; this.fed.push(chunk.data[0]); fed.push(chunk.data[0]); this.held.push(chunk);
        // The input waits in the decode queue until the decoder takes it, one turn later.
        this.decodeQueueSize++;
        setImmediate(() => { this.decodeQueueSize = 0; if (!stalled && !flushOnly) this.release(hold); });
      }
      release(keep) {
        this.held.sort((a, b) => a.timestamp - b.timestamp);
        while (this.state === 'configured' && this.held.length > keep) {
          const chunk = this.held.shift();
          if (missing && chunk.data[0] === 2) continue;
          const f = frame(chunk.data[0], chunk.timestamp + (badTimestamp ? 1 : 0));
          if (dimensions) f.displayHeight++;
          decoded.push(f); this.init.output(f);
          // Model a finite decoder-surface pool: every delivered surface must
          // be released immediately, even while 24 independent copies remain.
          assert.equal(f.closes, 1);
        }
      }
      async flush() { this.flushes++; if (stalled) return new Promise(() => {}); await turn(); this.release(0); this.needsKey = true; }
      close() { this.state = 'closed'; this.held.length = 0; }
    }};
  return {bytes: files.get(sources[0].url), descriptor: sources[0], sequence, rows, deps, decoded, copies, decoders, drawn, fed};
}
// Shows every frame in order the way the player does: get(k), then prefetch(k). Returns the most copies kept at once.
async function play(cache, total, from = 0) {
  let peak = 0;
  for (let k = from; k < total; k++) { assert.equal(cache.has(k), true, `frame ${k} is decoded before it is shown`);
    cache.get(k); await cache.prefetch(k); peak = Math.max(peak, cache.buffered); }
  return peak;
}
const edit = (bytes, name, offset, value) => { const result = Buffer.from(bytes); result.writeUInt32BE(value, result.indexOf(name) + 4 + offset); return result; };

test('MP4 B-frame decode order maps to exact edited CFR presentation samples and bytes', () => {
  const f = fixture(), result = readMovingSourceSamples(f.bytes, f.descriptor);
  assert.deepEqual(result.samples.slice(0, 5).map(s => s.frame), [0, 4, 2, 1, 3]);
  assert.equal(result.samples.length, 80);
  assert(result.samples.every(s => s.timestamp === Math.round(s.frame * 1e6 / 24) && s.data[0] === s.frame));
  const b = fixture({count: 39, bFrames: true});
  assert.deepEqual(readMovingSourceSamples(b.bytes, b.descriptor).samples.map(s => s.frame), bFrameOrder(39));
  assert.deepEqual(bFrameOrder(39).slice(0, 9), [0, 4, 2, 1, 3, 8, 6, 5, 7]);
});

test('unsupported containers, malformed offsets, timing, dimensions and edit transforms fail closed', () => {
  const f = fixture();
  for (const bytes of [f.bytes.subarray(0, f.bytes.length - 1), edit(f.bytes, 'stco', 8, 0), edit(f.bytes, 'stts', 12, 500),
    edit(f.bytes, 'ctts', 12, 1025), edit(f.bytes, 'elst', 12, 0), edit(f.bytes, 'tkhd', 40, 0),
    edit(f.bytes, 'elst', 8, 1000), edit(f.bytes, 'stsc', 16, 2), edit(f.bytes, 'stsz', 8, 79),
    Buffer.concat([f.bytes, box('moof')])]) assert.throws(() => readMovingSourceSamples(bytes, f.descriptor), /moving_source_/);
  assert.throws(() => readMovingSourceSamples(f.bytes, {...f.descriptor, fps: 25}), /moving_source_/);
  assert.throws(() => readMovingSourceSamples(f.bytes, {...f.descriptor, width: 1080}), /moving_source_/);
});

test('24-frame cache refills from one live decoder, releases decoder surfaces and shows all exact indexes', async () => {
  const f = fixture(), cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0); assert.equal(cache.buffered, 24);
  assert.deepEqual(f.copies.map(f => f.frame), range(24));
  assert.equal(await play(cache, 80), 24, 'a decoder that holds nothing back never needs the margin beyond the limit');
  assert.deepEqual(f.drawn, range(80));
  assert.equal(f.decoders.length, 1, 'the decoder lives across refills');
  assert.deepEqual(f.fed, readMovingSourceSamples(f.bytes, f.descriptor).samples.map(s => s.frame), 'every sample is decoded once, in decode order');
  assert.equal(f.decoders[0].flushes, 1, 'flushed at the end of the clip only');
  assert.equal(cache.has(0), false); assert.throws(() => cache.get(0), /unavailable/);
  cache.close(); assert(f.copies.every(f => f.closes === 1)); assert(f.decoded.every(f => f.closes === 1));
  assert(f.decoders.every(d => d.state === 'closed')); assert.throws(() => cache.get(79));
});

test('an idle clip with one key sample decodes each sample once per cycle and starts the next cycle at the key sample', async () => {
  // Vera's rest clip: 168 frames, one key sample. Windows that restart at the key decoded 2508 samples for two cycles.
  const f = fixture({count: 168, reordered: false});
  f.sequence.frames = [...f.rows(f.descriptor), ...f.rows(f.descriptor)];
  const cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0); assert.equal(f.fed.length, 24, 'the first window decodes only its own samples');
  assert.equal(await play(cache, 336), 24);
  assert.deepEqual(f.drawn, [...range(168), ...range(168)]);
  assert.deepEqual(f.fed, [...range(168), ...range(168)], 'linear, not quadratic');
  assert.equal(f.decoders.length, 1); assert.equal(f.decoders[0].flushes, 2, 'one flush per end of the clip');
  cache.close();
  // A cycle shorter than the window: the window holds the end of one cycle and the start of the next.
  const short = fixture({count: 12, reordered: false});
  short.sequence.frames = [0, 1, 2].flatMap(() => short.rows(short.descriptor));
  const twice = createMovingSourceFrames(short.sequence, short.deps);
  await twice.prefetch(0); assert.equal(twice.buffered, 24); assert.deepEqual(short.fed, [...range(12), ...range(12)]);
  await play(twice, 36); assert.deepEqual(short.drawn, [0, 1, 2].flatMap(() => range(12)));
  assert.equal(short.decoders.length, 1); twice.close();
});

test('a decoder that holds frames back gets later samples ahead instead of a flush, within the stated margin', async () => {
  const f = fixture({hold: 3, reordered: false}), cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0);
  assert.equal(cache.buffered, 24, 'the window is complete'); assert.deepEqual(f.fed, range(27), 'three samples ahead release the last three frames');
  assert.equal(f.decoders[0].flushes, 0);
  const peak = await play(cache, 80);
  assert.ok(peak <= 24 + 8, `at most limit + margin decoded copies, saw ${peak}`);
  assert.deepEqual(f.drawn, range(80)); assert.deepEqual(f.fed, range(80), 'no sample is decoded twice');
  assert.equal(f.decoders.length, 1); assert.equal(f.decoders[0].flushes, 1, 'the end of the clip releases the last held frames');
  cache.close(); assert(f.copies.every(f => f.closes === 1)); assert(f.decoded.every(f => f.closes === 1));
});

test('B-frame clips in a row: frames come out in presentation order, each clip on its own decoder, each sample once', async () => {
  // A deal sequence: short clips with B-frames (to the shoe 24 frames, the hole card 39), a decoder that reorders two frames.
  const clips = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({id, count: i % 2 ? 39 : 24, bFrames: true}));
  const f = fixture({clips, hold: 2}), cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0); assert.equal(cache.buffered, 24);
  const peak = await play(cache, 189);
  assert.ok(peak <= 24 + 8, `at most limit + margin decoded copies, saw ${peak}`);
  assert.deepEqual(f.drawn, clips.flatMap(clip => range(clip.count)));
  assert.equal(f.decoders.length, 6, 'one decoder per clip');
  assert.deepEqual(f.decoders.map(d => d.fed), clips.map(clip => bFrameOrder(clip.count)), 'each sample once, in decode order');
  assert(f.decoders.slice(0, -1).every(d => d.state === 'closed'), 'the previous clip\'s decoder is closed');
  cache.close(); assert(f.decoders.every(d => d.state === 'closed')); assert(f.copies.every(f => f.closes === 1));
});

test('the opening line\'s sequence for one seat: the shoe transition first, then the seat\'s take twice with the dealer\'s between', async () => {
  // moving-speech-deal-plan.mjs with shoe transitions: to-shoe (24 frames, a step without a card), the seat, the up card,
  // the seat again (the same clip a second time) and the hole card, 39 frames each: 180 frames, all with B-frames.
  const f = fixture({clips: [{id: 'shoe', count: 24, bFrames: true}, ...['seat', 'up', 'hole'].map(id => ({id, count: 39, bFrames: true}))], hold: 2});
  const [shoe, seat, up, hole] = f.sequence.sources, order = [shoe, seat, up, seat, hole];
  f.sequence.frames = order.flatMap(source => f.rows(source));
  assert.equal(f.sequence.frames.length, 180);
  const cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0); assert.equal(cache.buffered, 24, 'the transition clip alone fills the first window');
  const peak = await play(cache, 180);
  assert.ok(peak <= 24 + 8, `at most limit + margin decoded copies, saw ${peak}`);
  assert.deepEqual(f.drawn, order.flatMap(source => range(source.frameCount)), 'every frame of every step, in presentation order');
  assert.equal(f.decoders.length, 5, 'one decoder per step; the seat\'s take starts over at its key sample the second time');
  assert.deepEqual(f.decoders.map(d => d.fed), order.map(source => bFrameOrder(source.frameCount)), 'each sample once per step, in decode order');
  cache.close(); assert(f.decoders.every(d => d.state === 'closed')); assert(f.copies.every(f => f.closes === 1));
});

test('a step back inside a clip and a return to an earlier clip restart at the key sample', async () => {
  const f = fixture({clips: [{id: 'one', count: 80}, {id: 'two', count: 40, reordered: false}]}), [one, two] = f.sequence.sources;
  f.sequence.frames = [...f.rows(one, range(30)), ...f.rows(one, range(30, 10)), ...f.rows(two, range(20)), ...f.rows(one, range(10, 5))];
  const cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0); await play(cache, 90);
  assert.deepEqual(f.drawn, [...range(30), ...range(30, 10), ...range(20), ...range(10, 5)]);
  assert.equal(f.decoders.length, 3, 'the same clip continues on its decoder; another clip gets a new one');
  assert.equal(f.decoders[0].flushes, 2, 'one flush where each run of the first clip ends');
  assert.deepEqual(f.decoders[0].fed.slice(30, 41), readMovingSourceSamples(f.bytes, one).samples.slice(0, 11).map(s => s.frame), 'the step back to frame 10 starts over at the key sample');
  cache.close();
});

test('a decoder that releases nothing until flushed is flushed as the last resort and restarts at the key sample', async () => {
  const f = fixture({flushOnly: true, reordered: false}), cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0);
  assert.equal(f.decoders[0].flushes, 1); assert.equal(cache.buffered, 32, 'the samples fed ahead are kept: limit + margin');
  assert.deepEqual(f.fed, range(32));
  await play(cache, 10);
  // Frame 32 follows a flush: the decoder gets the key sample first (the fake rejects anything else).
  assert.equal(f.fed[32], 0); assert.equal(cache.has(32), true); assert.ok(cache.buffered <= 32);
  assert.deepEqual(f.drawn, range(10)); cache.close();
});

test('hash mismatch never creates a decoder; close and an aborted signal end a pending refill', async () => {
  const bad = fixture({badHash: true}), cache = createMovingSourceFrames(bad.sequence, bad.deps);
  await assert.rejects(cache.prefetch(0), /hash/); assert.equal(bad.decoders.length, 0); cache.close();
  const f = fixture({stalled: true}), pending = createMovingSourceFrames(f.sequence, f.deps), job = pending.prefetch(0);
  await delay(10); pending.close(); await assert.rejects(job, /abort/i);
  assert.equal(pending.buffered, 0); assert(f.decoders.every(d => d.state === 'closed'));
  const g = fixture({stalled: true}), controller = new AbortController();
  const aborted = createMovingSourceFrames(g.sequence, {...g.deps, signal: controller.signal}), refill = aborted.prefetch(0);
  for (let waited = 0; !g.decoders.length && waited < 1000; waited += 5) await delay(5);
  assert.equal(g.decoders.length, 1); controller.abort(); await assert.rejects(refill, /abort/i);
  assert(g.decoders.every(d => d.state === 'closed'), 'the live decoder is closed with the refill');
  assert.throws(() => aborted.prefetch(0), /abort/i); aborted.close();
});

test('a decoder that never answers meets the 5 s limit, and the failure stays', async t => {
  const f = fixture({stalled: true}), cache = createMovingSourceFrames(f.sequence, f.deps);
  t.mock.timers.enable({apis: ['setTimeout']});
  let failure; const job = cache.prefetch(0).catch(error => { failure = error; });
  // The source is fetched and hashed first; the limit runs from the decoder's first sample.
  for (let turns = 0; !f.decoders.length && turns < 5000; turns++) await turn();
  assert.equal(f.decoders.length, 1);
  const advance = async ms => { for (let at = 0; at < ms; at += 40) { await turn(); await turn(); t.mock.timers.tick(40); } await turn(); await turn(); };
  await advance(4960); assert.equal(failure, undefined, 'still inside the limit');
  assert.equal(f.decoders[0].flushes, 1, 'the last resort was tried');
  await advance(40); await job; assert.match(failure.message, /moving_source_timeout/);
  assert(f.decoders.every(d => d.state === 'closed')); assert.equal(cache.has(0), false);
  assert.throws(() => cache.prefetch(0), /moving_source_timeout/); assert.throws(() => cache.get(0), /moving_source_timeout/);
  cache.close();
});

for (const reason of ['badTimestamp', 'missing', 'dimensions', 'copiesThrow']) test(`decoder ${reason} stops and releases every owned frame`, async () => {
  const f = fixture({[reason]: true}), cache = createMovingSourceFrames(f.sequence, f.deps);
  await assert.rejects(cache.prefetch(0), reason === 'missing' ? /moving_source_frame_missing/ : reason === 'copiesThrow' ? /copy_failed/ : /moving_source_decoded_frame/); cache.close();
  assert(f.decoded.every(f => f.closes === 1)); assert(f.copies.every(f => f.closes === 1));
  assert(f.decoders.every(d => d.state === 'closed'));
});

test('requested invalid source index fails before decode and cache size cannot exceed 24', async () => {
  const f = fixture(); f.sequence.frames[0].frame = 80;
  const cache = createMovingSourceFrames(f.sequence, f.deps);
  await assert.rejects(cache.prefetch(0), /frame_index/); assert.equal(f.decoders.length, 0); cache.close();
  assert.throws(() => createMovingSourceFrames(f.sequence, {...f.deps, limit: 25}), /buffer_limit/);
});

function twoClips() {
  const f = fixture({clips: [{id: 'one', count: 80}, {id: 'two', count: 80}]});
  f.sequence.frames = f.sequence.sources.flatMap(source => f.rows(source, range(48)));
  return f;
}

test('initial prefetch waits for the delayed later clip before exposing any playback-ready frames', async () => {
  const f = twoClips(), fetched = []; let release, notify;
  const started = new Promise(resolve => { notify = resolve; });
  const delayed = new Promise(resolve => { release = resolve; });
  f.deps.fetchImpl = async url => { fetched.push(url); if (url === '/fixture-two') { notify(); await delayed; }
    return new Response(f.bytes, {headers: {'content-type': 'video/mp4'}}); };
  const cache = createMovingSourceFrames(f.sequence, f.deps); let ready = false;
  const pending = cache.prefetch(0).then(() => { ready = true; });
  try {
    await Promise.race([started, pending.then(() => { throw Error('later compressed source must load before audio can start'); })]);
    assert.equal(ready, false); assert.equal(f.decoders.length, 0); assert.equal(cache.buffered, 0);
    release(); await pending;
    assert.equal(cache.buffered, 24); assert.equal(f.copies.length, 24, 'preloading must not decode the whole sequence');
    // The second clip is joined one frame at a time: its B-frame start (0, 4, 2, 1, 3) releases frames 2 and 4 early.
    assert.equal(await play(cache, 96), 26);
    assert.deepEqual(fetched, ['/fixture-one', '/fixture-two'], 'playback refills must use verified in-memory bytes');
    assert.deepEqual(f.drawn, [...Array(48).keys(), ...Array(48).keys()]);
  } finally { release(); cache.close(); await pending.catch(() => {}); }
});

test('a later source hash mismatch fails startup before any body decoder is created', async () => {
  const f = twoClips(); f.sequence.sources[1].sha256 = 'a'.repeat(64);
  const cache = createMovingSourceFrames(f.sequence, f.deps);
  await assert.rejects(cache.prefetch(0), /hash/); assert.equal(f.decoders.length, 0); assert.equal(cache.buffered, 0); cache.close();
});

test('preload abort cancels the later fetch and never exposes frames or a decoder', {timeout: 1000}, async t => {
  const f = twoClips(); let notify, aborted = false;
  const started = new Promise(resolve => { notify = resolve; });
  f.deps.fetchImpl = async (url, {signal}) => {
    if (url === '/fixture-two') await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => { aborted = true; reject(signal.reason); }, {once: true}); notify();
    });
    return new Response(f.bytes, {headers: {'content-type': 'video/mp4'}});
  };
  const cache = createMovingSourceFrames(f.sequence, f.deps), pending = cache.prefetch(0);
  t.after(() => cache.close());
  await started; cache.close(); await assert.rejects(pending, /abort/i);
  assert.equal(aborted, true); assert.equal(f.decoders.length, 0); assert.equal(cache.buffered, 0);
});

test('preload checks the complete 96 MiB budget before fetch and ignores unused source descriptors', async () => {
  const f = twoClips(); let fetches = 0;
  f.sequence.sources.forEach(s => { s.bytes = 49 * 1024 * 1024; });
  f.deps.fetchImpl = async () => { fetches++; throw Error('must_not_fetch'); };
  const cache = createMovingSourceFrames(f.sequence, f.deps);
  await assert.rejects(cache.prefetch(0), /budget/); assert.equal(fetches, 0); cache.close();
  const used = fixture(); used.sequence.sources.push({...used.descriptor, videoId: 'unused', url: '/unused', bytes: 97 * 1024 * 1024});
  const ready = createMovingSourceFrames(used.sequence, used.deps);
  await ready.prefetch(0); assert.equal(ready.buffered, 24); ready.close();
});

for (const kind of ['unavailable', 'size']) test(`later source ${kind} fails before playback decoding`, async () => {
  const f = twoClips();
  f.deps.fetchImpl = async url => new Response(url === '/fixture-two' && kind === 'size' ? Buffer.concat([f.bytes, Buffer.from([0])]) : f.bytes,
    {status: url === '/fixture-two' && kind === 'unavailable' ? 503 : 200, headers: {'content-type': 'video/mp4'}});
  const cache = createMovingSourceFrames(f.sequence, f.deps);
  await assert.rejects(cache.prefetch(0), new RegExp(kind)); assert.equal(f.decoders.length, 0); cache.close();
});
