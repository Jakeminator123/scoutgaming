import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createMovingSourceFrames, readMovingSourceSamples} from '../../../packages/presentation/runtime/moving-speech-source-frames.mjs';
import {movingSourceMp4, box} from '../../fixtures/moving-source-mp4.mjs';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const mp4 = movingSourceMp4;
function fixture({badHash = false, stalled = false, badTimestamp = false, missing = false, dimensions = false, copiesThrow = false} = {}) {
  const bytes = mp4(), decoded = [], copies = [], decoders = [], drawn = [];
  const descriptor = {videoId: 'one', sha256: badHash ? 'a'.repeat(64) : hash(bytes), bytes: bytes.length, url: '/fixture', fps: 24, frameCount: 80, width: 320, height: 240};
  const sequence = {sources: [descriptor], frames: Array.from({length: 80}, (_, frame) => ({take: 'clip-one', frame, sourceSha256: descriptor.sha256}))};
  const frame = (index, timestamp) => ({frame: index, timestamp, displayWidth: 320, displayHeight: 240, closes: 0, close() { this.closes++; }});
  const document = {createElement(tag) { assert.equal(tag, 'canvas'); return {getContext: () => ({drawImage(f) { drawn.push(f.frame); }})}; }};
  const deps = {document, fetchImpl: async () => new Response(bytes, {headers: {'content-type': 'video/mp4'}}),
    makeFrame(input) { if (copiesThrow) throw Error('copy_failed'); const f = frame(input.frame, input.timestamp); copies.push(f); return f; },
    Chunk: class {constructor(input) {Object.assign(this, input);}},
    Decoder: class {
      constructor(init) { this.init = init; this.state = 'unconfigured'; this.chunks = []; decoders.push(this); }
      configure(config) { assert.equal(config.codec, 'avc1.640032'); this.state = 'configured'; }
      decode(chunk) { if (!this.chunks.length) assert.equal(chunk.type, 'key'); this.chunks.push(chunk); }
      async flush() {
        if (stalled) return new Promise(() => {});
        for (const chunk of this.chunks.toSorted((a, b) => a.timestamp - b.timestamp)) {
          if (missing && chunk.data[0] === 2) continue;
          const f = frame(chunk.data[0], chunk.timestamp + (badTimestamp ? 1 : 0));
          if (dimensions) f.displayHeight++;
          decoded.push(f); this.init.output(f);
          // Model a finite decoder-surface pool: every delivered surface must
          // be released immediately, even while 24 independent copies remain.
          assert.equal(f.closes, 1);
        }
      }
      close() { this.state = 'closed'; }
    }};
  return {bytes, descriptor, sequence, deps, decoded, copies, decoders, drawn};
}
const edit = (bytes, name, offset, value) => { const result = Buffer.from(bytes); result.writeUInt32BE(value, result.indexOf(name) + 4 + offset); return result; };

test('MP4 B-frame decode order maps to exact edited CFR presentation samples and bytes', () => {
  const f = fixture(), result = readMovingSourceSamples(f.bytes, f.descriptor);
  assert.deepEqual(result.samples.slice(0, 5).map(s => s.frame), [0, 4, 2, 1, 3]);
  assert.equal(result.samples.length, 80);
  assert(result.samples.every(s => s.timestamp === Math.round(s.frame * 1e6 / 24) && s.data[0] === s.frame));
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

test('24-frame cache refills in bounded batches, releases decoder surfaces and shows all exact indexes', async () => {
  const f = fixture(), cache = createMovingSourceFrames(f.sequence, f.deps);
  await cache.prefetch(0); assert.equal(cache.buffered, 24);
  assert.deepEqual(f.copies.map(f => f.frame), Array.from({length: 24}, (_, i) => i));
  for (let k = 0; k < 80; k++) { cache.get(k); await cache.prefetch(k); assert.ok(cache.buffered <= 24); }
  assert.deepEqual(f.drawn, Array.from({length: 80}, (_, i) => i));
  assert.ok(f.decoders.length < 10, 'refills must amortize dependency replay, not seek every frame');
  assert.equal(cache.has(0), false); assert.throws(() => cache.get(0), /unavailable/);
  cache.close(); assert(f.copies.every(f => f.closes === 1)); assert(f.decoded.every(f => f.closes === 1));
  assert(f.decoders.every(d => d.state === 'closed')); assert.throws(() => cache.get(79));
});

test('hash mismatch never creates a decoder and close aborts a pending batch', async () => {
  const bad = fixture({badHash: true}), cache = createMovingSourceFrames(bad.sequence, bad.deps);
  await assert.rejects(cache.prefetch(0), /hash/); assert.equal(bad.decoders.length, 0); cache.close();
  const f = fixture({stalled: true}), pending = createMovingSourceFrames(f.sequence, f.deps), job = pending.prefetch(0);
  await new Promise(resolve => setTimeout(resolve, 10)); pending.close(); await assert.rejects(job, /abort/i);
  assert.equal(pending.buffered, 0); assert(f.decoders.every(d => d.state === 'closed'));
});

for (const reason of ['badTimestamp', 'missing', 'dimensions', 'copiesThrow']) test(`decoder ${reason} stops and releases every owned frame`, async () => {
  const f = fixture({[reason]: true}), cache = createMovingSourceFrames(f.sequence, f.deps);
  await assert.rejects(cache.prefetch(0), /moving_source_|copy_failed/); cache.close();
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
  const f = fixture();
  f.sequence.sources.push({...f.descriptor, videoId: 'two', url: '/fixture-two'});
  f.sequence.frames = ['one', 'two'].flatMap(id => Array.from({length: 48}, (_, frame) => ({take: 'clip-' + id, frame, sourceSha256: f.descriptor.sha256})));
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
    for (let k = 0; k < 96; k++) { cache.get(k); await cache.prefetch(k); assert.ok(cache.buffered <= 24); }
    assert.deepEqual(fetched, ['/fixture', '/fixture-two'], 'playback refills must use verified in-memory bytes');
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
