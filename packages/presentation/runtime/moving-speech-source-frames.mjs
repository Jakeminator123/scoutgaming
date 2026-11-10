// The PCM clock addresses exact source samples. Never use an independently
// playing video or a nearest-frame seek for the original body.
const fail = code => { throw Error(code); };
const digest = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(v => v.toString(16).padStart(2, '0')).join('');

// Deliberately limited to progressive AVC MP4 with one CFR video track. The
// authenticated descriptor and every sample's presentation time must agree.
export function readMovingSourceSamples(bytes, descriptor) {
  const invalid = () => fail('moving_source_mp4');
  if (!(bytes instanceof Uint8Array) || !Number.isSafeInteger(descriptor.frameCount)
    || descriptor.frameCount < 1 || descriptor.frameCount > 600 || descriptor.fps !== 24) invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = at => view.getUint32(at), i32 = at => view.getInt32(at);
  const u64 = at => { const n = Number(view.getBigUint64(at)); if (!Number.isSafeInteger(n)) invalid(); return n; };
  const text = at => String.fromCharCode(...bytes.subarray(at, at + 4));
  function boxes(start, end) {
    const result = [];
    while (start < end) {
      if (start + 8 > end) invalid();
      const type = text(start + 4), head = u32(start) === 1 ? 16 : 8;
      if (start + head > end) invalid();
      const size = u32(start) === 1 ? u64(start + 8) : u32(start) || end - start;
      if (size < head || start + size > end) invalid();
      result.push({ type, start: start + head, end: start + size }); start += size;
    }
    return result;
  }
  function one(list, type, optional = false) {
    const found = list.filter(b => b.type === type);
    if (found.length > 1 || (!optional && found.length !== 1)) invalid();
    return found[0];
  }
  const children = b => boxes(b.start, b.end);
  const need = (b, size) => { if (!b || b.end - b.start < size) invalid(); return b.start; };
  const table = (b, stride, offset = 8) => {
    const at = need(b, offset), count = u32(at + offset - 4);
    if (count > 600 || at + offset + count * stride !== b.end) invalid();
    return Array.from({ length: count }, (_, i) => at + offset + i * stride);
  };
  try {
    const root = boxes(0, bytes.length), moov = children(one(root, 'moov'));
    if (one(root, 'moof', true) || one(moov, 'mvex', true)) invalid();
    const tracks = moov.filter(b => b.type === 'trak').map(trak => ({ trak, mdia: children(one(children(trak), 'mdia')) }))
      .filter(({ mdia }) => text(need(one(mdia, 'hdlr'), 12) + 8) === 'vide');
    if (tracks.length !== 1) invalid();
    const { trak, mdia } = tracks[0], mdhd = one(mdia, 'mdhd');
    const tkhd = one(children(trak), 'tkhd'), tk = need(tkhd, bytes[tkhd.start] === 1 ? 96 : 84);
    if (bytes[tk] > 1) invalid();
    const matrix = tk + (bytes[tk] ? 52 : 40);
    if ([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].some((v, i) => u32(matrix + i * 4) !== v)
      || u32(matrix + 36) !== descriptor.width * 65536 || u32(matrix + 40) !== descriptor.height * 65536) invalid();
    const md = need(mdhd, bytes[mdhd.start] === 1 ? 32 : 20);
    if (bytes[md] > 1) invalid();
    const timescale = u32(md + (bytes[md] === 1 ? 20 : 12));
    if (!timescale) invalid();
    const stbl = children(one(children(one(mdia, 'minf')), 'stbl'));
    const stsd = one(stbl, 'stsd'), sd = need(stsd, 8);
    if (u32(sd + 4) !== 1) invalid();
    const entry = one(boxes(sd + 8, stsd.end), 'avc1'), av = need(entry, 78);
    if (view.getUint16(av + 24) !== descriptor.width || view.getUint16(av + 26) !== descriptor.height) fail('moving_source_dimensions');
    const extensions = boxes(av + 78, entry.end), pasp = one(extensions, 'pasp', true);
    if (one(extensions, 'clap', true) || (pasp && (need(pasp, 8), !u32(pasp.start) || u32(pasp.start) !== u32(pasp.start + 4)))) invalid();
    const avcC = one(extensions, 'avcC'); need(avcC, 7);
    const description = bytes.slice(avcC.start, avcC.end);
    if (description[0] !== 1) invalid();
    const codec = 'avc1.' + [...description.slice(1, 4)].map(v => v.toString(16).padStart(2, '0')).join('');
    const stsz = one(stbl, 'stsz'), sz = need(stsz, 12), fixedSize = u32(sz + 4), count = u32(sz + 8);
    if (count !== descriptor.frameCount || stsz.end !== sz + 12 + (fixedSize ? 0 : count * 4)) invalid();
    const samples = Array.from({ length: count }, (_, i) => ({ size: fixedSize || u32(sz + 12 + i * 4) }));
    const durations = [], composition = [];
    for (const at of table(one(stbl, 'stts'), 8)) {
      if (!u32(at) || durations.length + u32(at) > count || u32(at + 4) * descriptor.fps !== timescale) fail('moving_source_frame_timing');
      for (let i = 0; i < u32(at); i++) durations.push(u32(at + 4));
    }
    if (durations.length !== count) invalid();
    const ctts = one(stbl, 'ctts', true);
    if (ctts) {
      if (bytes[ctts.start] > 1) invalid();
      for (const at of table(ctts, 8)) {
        if (!u32(at) || composition.length + u32(at) > count) invalid();
        for (let i = 0; i < u32(at); i++) composition.push(bytes[ctts.start] ? i32(at + 4) : u32(at + 4));
      }
      if (composition.length !== count) invalid();
    }
    const stco = one(stbl, 'stco', true), co64 = one(stbl, 'co64', true);
    if (!!stco === !!co64) invalid();
    const chunks = table(stco || co64, stco ? 4 : 8).map(at => stco ? u32(at) : u64(at));
    const mapping = table(one(stbl, 'stsc'), 12).map(at => ({ first: u32(at), count: u32(at + 4), description: u32(at + 8) }));
    if (mapping[0]?.first !== 1 || mapping.some((m, i) => !m.count || m.description !== 1 || m.first > chunks.length || (i && m.first <= mapping[i - 1].first))) invalid();
    const mdats = root.filter(b => b.type === 'mdat'); let sample = 0, group = 0;
    chunks.forEach((start, index) => {
      while (mapping[group + 1]?.first <= index + 1) group++;
      for (let i = 0; i < mapping[group].count; i++) {
        const row = samples[sample++];
        if (!row?.size || !mdats.some(b => start >= b.start && start + row.size <= b.end)) invalid();
        row.data = bytes.subarray(start, start + row.size); start += row.size;
      }
    });
    if (sample !== count) invalid();
    const stss = one(stbl, 'stss', true), keys = stss ? table(stss, 4).map(at => u32(at) - 1) : samples.map((_, i) => i);
    if (keys[0] !== 0 || keys.some((k, i) => k >= count || (i && k <= keys[i - 1]))) invalid();
    let mediaStart = 0;
    const edts = one(children(trak), 'edts', true);
    if (edts) {
      const elst = one(children(edts), 'elst'), at = need(elst, 8), version = bytes[at];
      if (version > 1 || u32(at + 4) !== 1 || elst.end !== at + (version ? 28 : 20)) invalid();
      mediaStart = version ? Number(view.getBigInt64(at + 16)) : i32(at + 12);
      if (!Number.isSafeInteger(mediaStart) || mediaStart < 0 || u32(at + (version ? 24 : 16)) !== 0x10000) invalid();
      const mvhd = one(moov, 'mvhd'), mv = need(mvhd, bytes[mvhd.start] === 1 ? 32 : 20);
      if (bytes[mv] > 1) invalid();
      const movieScale = u32(mv + (bytes[mv] ? 20 : 12)), duration = version ? u64(at + 8) : u32(at + 8);
      if (!movieScale || Math.abs(duration - count * movieScale / descriptor.fps) > 1) invalid();
    }
    const seen = new Set(); let dts = 0;
    samples.forEach((row, i) => {
      const ticks = dts + (composition[i] || 0) - mediaStart, frame = ticks * descriptor.fps / timescale;
      if (!Number.isInteger(frame) || frame < 0 || frame >= count || seen.has(frame)) fail('moving_source_frame_timing');
      seen.add(frame); row.frame = frame; row.timestamp = Math.round(frame * 1e6 / descriptor.fps); row.key = keys.includes(i); dts += durations[i];
    });
    return { samples, config: { codec, description, codedWidth: descriptor.width, codedHeight: descriptor.height } };
  } catch (error) {
    if (error instanceof RangeError) invalid();
    throw error;
  }
}

// Decoded frames kept beyond `limit`. A decoder releases a frame only after later samples (B-frame reorder, or a
// decoder running a few frames behind its input), so the feed may run this far past the window the player needs
// and the frames that come out early are kept. At most limit + AHEAD decoded copies exist at once.
const AHEAD = 8;
// No output for this long, with every fed sample taken by the decoder, means it holds frames back for more input.
const QUIET_MS = 40;
// Held frames that no further sample can release are flushed after this much quiet. A flush costs a restart at the
// key sample, so it is the last resort inside a clip; at the end of a clip or run it is done at once.
const FLUSH_QUIET_MS = 480;

export function createMovingSourceFrames(sequence, { signal, document = globalThis.document, fetchImpl = fetch,
  makeFrame, Decoder = globalThis.VideoDecoder, Chunk = globalThis.EncodedVideoChunk, limit = 24 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 24) fail('moving_source_buffer_limit');
  const lifetime = new AbortController(); signal = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
  const frames = new Map(), sources = new Map(), canvas = document.createElement('canvas'), copy = document.createElement('canvas');
  // stream: the one live decoder, on the clip being played. hold: frames a decoder was seen to keep back.
  let floor = 0, closed = false, job = null, error = null, totalBytes = 0, prepared = false, stream = null, hold = 0;
  const check = () => { signal.throwIfAborted(); if (closed) fail('moving_source_closed'); if (error) throw error; };
  // Copy pixels off the decoder surface immediately. Holding VideoFrame(video)
  // or clone() can exhaust Chrome's 1080p surface pool before 24 frames exist.
  const snapshot = makeFrame || (frame => {
    if (copy.width !== frame.displayWidth || copy.height !== frame.displayHeight) { copy.width = frame.displayWidth; copy.height = frame.displayHeight; }
    copy.getContext('2d').drawImage(frame, 0, 0);
    return new VideoFrame(copy, { timestamp: frame.timestamp });
  });
  async function source(take) {
    if (sources.has(take)) return sources.get(take);
    const descriptor = sequence.sources.find(s => 'clip-' + s.videoId === take); if (!descriptor) fail('moving_source_missing');
    totalBytes += descriptor.bytes; if (totalBytes > 96 * 1024 * 1024) fail('moving_source_budget');
    const response = await fetchImpl(descriptor.url, { signal, credentials: 'same-origin', redirect: 'error', cache: 'no-store' });
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'video/mp4') fail('moving_source_unavailable');
    const reader = response.body?.getReader(); if (!reader) fail('moving_source_unavailable');
    const parts = []; let size = 0;
    try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length;
      if (size > descriptor.bytes) { await reader.cancel(); fail('moving_source_size'); } parts.push(part.value); } }
    finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size); let offset = 0; for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    if (size !== descriptor.bytes || await digest(bytes) !== descriptor.sha256) fail('moving_source_hash'); check();
    const owned = { descriptor, ...readMovingSourceSamples(bytes, descriptor) };
    owned.index = new Map(owned.samples.map((sample, i) => [sample.frame, i])); // Source frame to decode order.
    sources.set(take, owned); return owned;
  }
  function closeStream() {
    const s = stream; stream = null; if (!s) return;
    s.closed = true; s.pending.clear();
    try { if (s.decoder && s.decoder.state !== 'closed') s.decoder.close(); } catch { /* Its own error closed it. */ }
  }
  // One decoder per clip, kept between windows: every sample is decoded once per pass through the clip. `next` is
  // the decode-order position to feed; `pending` the fed samples whose frames have not come out; `flushed` that the
  // next sample must be a key sample (a new or flushed decoder); `run` maps a source frame to the place it is kept.
  function openStream(take, owned) {
    closeStream();
    if (typeof Decoder !== 'function' || typeof Chunk !== 'function') fail('moving_source_decoder_unavailable');
    const s = stream = { take, samples: owned.samples, next: 0, flushed: true, pending: new Map(), run: new Map(), error: null, wake: null, closed: false };
    s.decoder = new Decoder({ output(frame) {
      try {
        if (s.closed || s.error) return;
        const index = s.pending.get(frame.timestamp);
        if (index === undefined || frame.displayWidth !== owned.descriptor.width || frame.displayHeight !== owned.descriptor.height) fail('moving_source_decoded_frame');
        s.pending.delete(frame.timestamp);
        const k = s.run.get(index);
        if (k !== undefined && k >= floor && !frames.has(k)) frames.set(k, snapshot(frame));
      } catch (cause) { s.error ||= cause; } finally { frame.close(); s.wake?.(); }
    }, error(cause) { s.error ||= cause; s.wake?.(); } });
    s.decoder.configure(owned.config);
    return s;
  }
  function feed(s) {
    const sample = s.samples[s.next++];
    s.pending.set(sample.timestamp, sample.frame);
    try { s.decoder.decode(new Chunk({ type: sample.key ? 'key' : 'delta', timestamp: sample.timestamp, data: sample.data })); }
    catch (cause) { throw s.error || cause; }
  }
  // Decodes the first frames the window [floor, floor + limit) lacks. false: the window is complete.
  async function advance() {
    check();
    const total = sequence.frames.length, windowEnd = Math.min(total, floor + limit), keepEnd = Math.min(total, floor + limit + AHEAD);
    let from = floor; while (from < windowEnd && frames.has(from)) from++;
    if (from >= windowEnd) return false;
    const take = sequence.frames[from].take, owned = sources.get(take); if (!owned) fail('moving_source_missing');
    // The run: this clip played on from `from` in presentation order, as far as decoded frames may be kept. A new
    // cycle of an idle clip, a step back or another clip ends it; that restarts at a key sample in a later round.
    const run = new Map(); let after = from;
    for (let last = -1; after < keepEnd && sequence.frames[after].take === take && sequence.frames[after].frame > last; after++) {
      last = sequence.frames[after].frame;
      if (!owned.index.has(last)) { if (after < windowEnd) fail('moving_source_frame_index'); break; }
      run.set(last, after);
    }
    if (!run.size) fail('moving_source_frame_index');
    const ends = after < keepEnd || after === total; // The sequence leaves the run here: no later sample serves it.
    if (stream?.error) throw stream.error;
    const s = stream?.take === take ? stream : openStream(take, owned);
    s.run = run;
    const at = frame => owned.index.get(frame), held = frame => s.pending.has(owned.samples[at(frame)].timestamp);
    let failed, rejectFailure;
    const failure = new Promise((_, reject) => { rejectFailure = reject; }); void failure.catch(() => {});
    const stop = cause => { failed ||= cause; rejectFailure(cause); };
    const abort = () => stop(Error('moving_source_aborted'));
    const timer = setTimeout(() => stop(Error('moving_source_timeout')), 5000);
    signal.addEventListener('abort', abort, { once: true });
    // Everything fed comes out; the next sample fed must be a key sample.
    const flush = async expected => {
      try { await Promise.race([s.decoder.flush(), failure]); } catch (cause) { throw s.error || failed || cause; }
      check(); if (s.error) throw s.error;
      s.flushed = true; s.pending.clear();
      if (expected.some(frame => run.get(frame) >= floor && !frames.has(run.get(frame)))) fail('moving_source_frame_missing');
    };
    try {
      let quiet = 0, pushed = false;
      for (;;) {
        check(); if (s.error) throw s.error;
        const missing = []; for (const [frame, k] of run) if (k >= floor && k < windowEnd && !frames.has(k)) missing.push(frame);
        if (!missing.length) { if (pushed) hold = Math.min(AHEAD, Math.max(hold, s.pending.size)); return true; }
        if (s.flushed) {
          let start = Math.min(...missing.map(at)); while (start && !s.samples[start].key) start--;
          s.next = start; s.flushed = false;
        } else if (missing.some(frame => !held(frame) && at(frame) < s.next)) {
          // A frame this run needs was decoded earlier and not kept: decode it again from its key sample.
          await flush(missing.filter(held)); continue;
        }
        // Continue where the decoder stopped: only the samples it has not been given.
        const upto = Math.max(...missing.map(at)); while (s.next <= upto) feed(s);
        // The next sample may be fed ahead while its frame belongs to this run: its output has a place to be kept.
        const useful = () => s.next < s.samples.length && run.get(s.samples[s.next].frame) >= floor;
        // The clip or the run is over: no later sample releases what the decoder still holds.
        if (!useful() && (s.next >= s.samples.length || ends)) { await flush(missing); continue; }
        // A decoder known to hold frames back gets that many samples ahead at once.
        while (s.pending.size <= hold && useful()) feed(s);
        const woke = await Promise.race([new Promise(resolve => {
          const quietTimer = setTimeout(() => resolve(false), QUIET_MS);
          s.wake = () => { clearTimeout(quietTimer); resolve(true); };
        }), failure]);
        s.wake = null;
        if (woke) { quiet = 0; continue; }
        if (s.decoder.decodeQueueSize > 0) continue; // Still working through its input: the 5 s limit covers it.
        quiet += QUIET_MS;
        if (useful()) { for (let n = missing.length; n > 0 && useful(); n--) feed(s); pushed = true; }
        else if (quiet >= FLUSH_QUIET_MS) await flush(missing);
      }
    } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); s.wake = null; }
  }
  async function fill() {
    if (!prepared) {
      // Audio cannot wait for a future clip once the deal is committed. Fetch
      // and verify every used compressed source before the first ready frame;
      // decoding still belongs only to the bounded window below.
      const takes = [...new Set(sequence.frames.map(row => row.take))];
      let plannedBytes = 0;
      for (const take of takes) {
        const descriptor = sequence.sources.find(s => 'clip-' + s.videoId === take);
        if (!descriptor) fail('moving_source_missing');
        if (!Number.isSafeInteger(descriptor.bytes) || descriptor.bytes < 1) fail('moving_source_budget');
        plannedBytes += descriptor.bytes;
        if (plannedBytes > 96 * 1024 * 1024) fail('moving_source_budget');
      }
      for (const take of takes) { check(); await source(take); }
      check(); prepared = true;
    }
    try { while (await advance()); }
    catch (cause) { closeStream(); throw cause; }
  }
  const lacking = () => { for (let k = floor, end = Math.min(sequence.frames.length, floor + limit); k < end; k++) if (!frames.has(k)) return true; return false; };
  function prefetch(from) {
    if (!Number.isSafeInteger(from) || from < 0 || from > sequence.frames.length) fail('moving_source_frame_index');
    check(); floor = Math.max(floor, from);
    for (const [k, frame] of frames) if (k < floor) { frame.close(); frames.delete(k); }
    // Refill as soon as one frame of the window is missing: the decoder is alive, so a refill costs only its new
    // samples and the window stays `limit` frames ahead of the frame shown.
    if (!job && lacking()) job = fill().catch(cause => { error = cause; }).finally(() => { job = null; });
    return (job || Promise.resolve()).then(check);
  }
  return { prefetch, get(k) { check(); const frame = frames.get(k); if (!frame) fail('moving_source_frame_unavailable');
    canvas.width = canvas.videoWidth = frame.displayWidth; canvas.height = canvas.videoHeight = frame.displayHeight;
    canvas.getContext('2d').drawImage(frame, 0, 0); return canvas; }, has: k => frames.has(k), get buffered() { return frames.size; },
    close() { closed = true; lifetime.abort(); closeStream(); for (const frame of frames.values()) frame.close(); frames.clear(); sources.clear(); canvas.width = canvas.height = copy.width = copy.height = 0; },
  };
}
