import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { prepareMovingSpeechPcmInput } from '../../../services/game/speech/moving/moving-speech-pcm.mjs';
import { createMovingSpeechTransport, createMovingSpeechConnection, verifyMovingWorkerRelease } from '../../../services/game/speech/moving/moving-speech-transport.mjs';
import { createMovingSpeechFrameLayer } from '../../../packages/presentation/runtime/moving-speech-frame-layer.mjs';
const { WebSocket } = createRequire(new URL('../../../services/game/package.json', import.meta.url))('ws');
const hash = s => createHash('sha256').update(s).digest('hex');
const image = `ghcr.io/emacodehero/croupier-lipsync-worker:${hash('synthetic worker release').slice(0, 40)}`;
const receipt = () => ({ expectedImage: image, endpoint: { id: 'fixtureendpoint', image }, observedAtMs: Date.now(),
  workers: { endpointVersion: 13, workers: [{ image, version: 13, isStale: false }] } });
const ownedReceipt = () => {
  const r = receipt(), image = `ghcr.io/jakeminator123/moving-gpu-worker@sha256:${hash('owned image')}`;
  r.expectedImage = r.endpoint.image = r.workers.workers[0].image = image;
  return r;
};
const ownedBinding = input => ({ schemaVersion: 1, releaseSha256: hash('owned source release'),
  dealerId: input.plan.binding.dealerId, workerAvatar: input.plan.binding.workerAvatar,
  profileRevision: input.plan.binding.profileRevision, sourceSetSha256: hash('sources'),
  avatarSha256: input.plan.binding.avatarSha256, bankReceiptSha256: hash('bank receipt'),
  sessionId: input.plan.binding.sessionId, attemptId: 'attempt-1', nonce: hash('private fresh fixture nonce') });
const ownedHello = (binding, jobId = 'accepted-fixture-job') => ({ fps: 24, pad_after_s: .53,
  attestation: { ...binding, jobId } });
function inputFor(dealerId = 'dragan', workerAvatar = 'dragge', revision = 1, frameCount = 30, pcmBytes = 48000) {
  const pcm = Buffer.alloc(pcmBytes, revision);
  return prepareMovingSpeechPcmInput({
    binding: { dealerId, workerAvatar, sessionId: 'session-1', talkId: 'talk-1', revision,
      profileRevision: hash('profile'), textSha256: hash('text'), audioSha256: hash(pcm), avatarSha256: hash('bank') },
    clips: [{ dealerId, take: 'pos1', sha256: hash('source'), fps: 24, frameCount, kind: 'video' }],
    frames: Array.from({ length: frameCount }, (_, frame) => ({ take: 'pos1', frame })),
    audio: { pcm, sampleRate: 24000, channels: 1, format: 's16le' },
  });
}
const metadata = (input, fran = 0, n = 12, del = fran / 12) => ({ t: 'lapp', id: input.plan.start.id, del, fran,
  till: fran + n, rutor: Array.from({ length: n }, (_, i) => ({ tagning: 'pos1', ruta: fran + i, rect: [10, 20, 40, 60] })) });
const done = input => JSON.stringify({ t: 'done', id: input.plan.start.id });
async function setup(t, options = {}) {
  const input = options.input || inputFor(), finished = [], chunks = [], incoming = [];
  const owner = { userId: 'user-1', sessionId: 'session-1', endpointId: 'fixtureendpoint', jobId: 'accepted-fixture-job', release: options.release || receipt() };
  const transport = await (options.deferred ? createMovingSpeechConnection : createMovingSpeechTransport)({ input: options.deferred ? undefined : input, origin: 'https://own-game.example', release: options.release || receipt(),
    attestationBinding: options.attestationBinding,
    chunkAcknowledgements: options.chunkAcknowledgements,
    startupMs: options.startupMs, streamCheckIntervalMs: options.streamCheckIntervalMs,
    authorize: options.authorize || (async () => owner), onChunk: options.onChunk || (async (meta, bytes) => chunks.push({ meta, bytes })),
    finalize: options.finalize || (async outcome => finished.push(outcome)), signal: options.signal,
    idleMs: options.idleMs || 1000, lifetimeMs: options.lifetimeMs || 5000 });
  const server = createServer(), clients = [];
  server.on('upgrade', (req, socket, head) => {
    if (!transport.handleUpgrade(req, socket, head)) socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => {
    await transport.cancel().catch(() => {});
    clients.forEach(ws => ws.terminate());
    await new Promise(resolve => server.close(resolve));
  });
  function connect(change = () => {}) {
    const url = new URL(transport.callbackUrl);
    url.protocol = 'ws:'; url.host = `127.0.0.1:${server.address().port}`; change(url);
    const ws = new WebSocket(url); clients.push(ws);
    ws.on('error', () => {});
    ws.on('message', (data, binary) => incoming.push(binary ? Buffer.from(data) : JSON.parse(data.toString())));
    return ws;
  }
  async function ready(hello = {}) {
    const ws = connect(); await once(ws, 'open');
    ws.send(JSON.stringify({ t: 'pong', avatar: input.plan.binding.workerAvatar, rutor_per_s: 65,
      ljud_fore_s: .22, del_rutor: 12, ...hello }));
    return ws;
  }
  async function ended(ws) {
    if (incoming.some(m => m.t === 'end')) return;
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { ws.off('message', read); reject(Error('fixture input did not finish')); }, 1500);
      function read(data, binary) { if (!binary && JSON.parse(data).t === 'end') { clearTimeout(timeout); ws.off('message', read); resolve(); } }
      ws.on('message', read);
    });
  }
  return { input, owner, transport, finished, chunks, incoming, connect, ready, ended };
}

test('owned cold endpoint version zero admits without inventing workers; PCM readiness requires an actual worker', () => {
  const r = ownedReceipt(); r.workers.endpointVersion = 0; r.workers.workers = [];
  assert.equal(verifyMovingWorkerRelease(r).endpointVersion, 0);
  assert.throws(() => verifyMovingWorkerRelease(r, Date.now(), { requireWorkers: true }), /release_unverified/);
  r.workers.workers.push({ image: r.expectedImage, version: 0, isStale: false });
  assert.equal(verifyMovingWorkerRelease(r, Date.now(), { requireWorkers: true }).endpointVersion, 0);
});

test('release gate counts only GPU-occupying worker rows; cached slots neither satisfy readiness nor fail on staleness', () => {
  const r = ownedReceipt(); r.workers.endpointVersion = 1; r.workers.workersMax = 1;
  r.workers.workers = [{ image: 'older', version: 0, isStale: true, state: 'scaled-down' }];
  const cold = verifyMovingWorkerRelease(r);
  assert.deepEqual([cold.activeWorkers, cold.inactiveWorkers], [0, 1]);
  assert.throws(() => verifyMovingWorkerRelease(r, Date.now(), { requireWorkers: true }), /release_unverified/);
  r.workers.workers.push({ image: r.expectedImage, version: 1, isStale: false, state: 'active' });
  assert.equal(verifyMovingWorkerRelease(r, Date.now(), { requireWorkers: true }).activeWorkers, 1);
  r.workers.workers.push({ image: r.expectedImage, version: 1, isStale: false, state: 'terminated' });
  assert.equal(verifyMovingWorkerRelease(r, Date.now(), { requireWorkers: true }).inactiveWorkers, 2);
  // Rows without a state remain the strict legacy shape: occupying and exact.
  r.workers.workers.push({ image: r.expectedImage, version: 1, isStale: false });
  assert.throws(() => verifyMovingWorkerRelease(r), /release_unverified/); // active 2 > workersMax 1
  r.workers.workersMax = 2; assert.equal(verifyMovingWorkerRelease(r).activeWorkers, 2);
  for (const change of [x => x.workers.workers[1].state = 'unknown', x => delete x.workers.workers[1].state]) {
    const s = structuredClone(r); s.workers.workers[1] = { image: 'older', version: 1, isStale: true, state: 'scaled-down' }; change(s);
    assert.throws(() => verifyMovingWorkerRelease(s), /moving_worker_release/);
  }
  for (const change of [x => x.workers.workers[0].state = 'paused', x => x.workers.workers[0] = null, x => x.workers.workersMax = -1]) {
    const s = structuredClone(r); change(s); assert.throws(() => verifyMovingWorkerRelease(s), /release_unverified/);
  }
});

test('two-phase connection attests the accepted job before PCM exists; later dispatch retains exact plan and owner', async t => {
  const input = inputFor('dragan','dragan',1,42), binding = ownedBinding(input);
  const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding, deferred: true });
  const ws = await f.ready(ownedHello(binding));
  const attested = await f.transport.ready();
  assert.equal(attested.jobId, f.owner.jobId);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(f.incoming.map(m=>m.t), ['bind']);
  const run = f.transport.dispatch(input, { onChunk: async (meta, bytes) => f.chunks.push({meta,bytes}) });
  await f.ended(ws);
  for (let from=0;from<42;from+=12) {
    ws.send(JSON.stringify(metadata(input,from,Math.min(12,42-from)))); ws.send(Buffer.from([1]));
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  ws.send(done(input));
  assert.equal((await run).frames,42); assert.equal(f.chunks.length,4);
});

test('deferred dispatch rejects a changed source/session binding and sends no PCM', async t => {
  const input = inputFor('dragan','dragan',1,42), binding = ownedBinding(input);
  const f = await setup(t,{input,release:ownedReceipt(),attestationBinding:binding,deferred:true});
  await f.ready(ownedHello(binding)); await f.transport.ready();
  const changed=inputFor('paow','paow',1,42);
  await assert.rejects(f.transport.dispatch(changed,{onChunk:async()=>{}}),/binding_invalid/);
  assert.equal(f.incoming.some(Buffer.isBuffer),false);assert.equal(f.finished.length,1);
});

test('owned chunk ACK follows awaited browser credit; the producer can send only one pending chunk', async t => {
  const input=inputFor('dragan','dragan',1,42),binding=ownedBinding(input);
  const f=await setup(t,{input,release:ownedReceipt(),attestationBinding:binding,deferred:true,chunkAcknowledgements:true});
  const ws=await f.ready({...ownedHello(binding),chunk_ack:true});await f.transport.ready();
  let allow;const credit=new Promise(resolve=>{allow=resolve;});
  const run=f.transport.dispatch(input,{onChunk:async meta=>{if(meta.del===0)await credit;}});await f.ended(ws);
  ws.send(JSON.stringify(metadata(input,0,12)));ws.send(Buffer.from([1]));
  await new Promise(resolve=>setTimeout(resolve,20));assert.equal(f.incoming.some(m=>m.t==='ack'),false);
  allow();
  async function ack(del){
    if(f.incoming.some(m=>m.t==='ack'&&m.del===del))return;
    await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('ACK missing')),1000);
      const read=data=>{const value=JSON.parse(data.toString());if(value.t==='ack'&&value.del===del){clearTimeout(timeout);ws.off('message',read);resolve();}};ws.on('message',read);});
  }
  await ack(0);
  for(let from=12;from<42;from+=12){ws.send(JSON.stringify(metadata(input,from,Math.min(12,42-from))));ws.send(Buffer.from([1]));await ack(from/12);}
  ws.send(done(input));assert.equal((await run).frames,42);
  assert.deepEqual(f.incoming.filter(m=>m.t==='ack').map(m=>m.del),[0,1,2,3]);
});

// 10 Nov 2026: the transfer and output checks no longer set the pace (one awaited check per PCM message and per
// 12 frames gave 15-18 s before the first frames and 3-6 frames/s in production).
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const freshOwner = () => ({ userId: 'user-1', sessionId: 'session-1', endpointId: 'fixtureendpoint', jobId: 'accepted-fixture-job', release: ownedReceipt() });
async function within(check, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) assert.fail('stream fixture did not settle'); await pause(2); }
}
const longInput = () => inputFor('dragan', 'dragan', 1, 120, 204000);
const lapp = (input, del) => [JSON.stringify(metadata(input, del * 12, 12)), Buffer.from([1])];

test('owned stream: a 300 ms check no longer paces transfer or chunks; every chunk reaches onChunk in order and is acknowledged', async t => {
  const input = longInput(), binding = ownedBinding(input), timed = [], seen = [];
  const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding, deferred: true, chunkAcknowledgements: true,
    streamCheckIntervalMs: 0, authorize: async ({ phase }) => {
      if (phase === 'transfer' || phase === 'output') await pause(300);
      return freshOwner();
    } });
  const ws = await f.ready({ ...ownedHello(binding), chunk_ack: true }); await f.transport.ready();
  const dispatched = performance.now();
  const run = f.transport.dispatch(input, { onChunk: async meta => { seen.push([meta.del, meta.fran]); },
    onCheck: (phase, ms) => timed.push([phase, ms]) });
  await f.ended(ws);
  // start, 7 PCM messages and end: one awaited check, not nine.
  assert.ok(performance.now() - dispatched < 1500, 'PCM transfer');
  const started = performance.now();
  for (let del = 0; del < 10; del++) {
    for (const part of lapp(input, del)) ws.send(part);
    await within(() => f.incoming.some(m => m.t === 'ack' && m.del === del));
  }
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 1500, `10 chunks were acknowledged in ${Math.round(elapsed)} ms (awaited checks: >= 3000 ms)`);
  ws.send(done(input));
  assert.equal((await run).frames, 120);
  assert.deepEqual(seen, Array.from({ length: 10 }, (_, del) => [del, del * 12]));
  assert.deepEqual(f.incoming.filter(m => m.t === 'ack').map(m => m.del), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const phase of ['transfer', 'output']) {
    const runs = timed.filter(([name]) => name === phase);
    assert.ok(runs.length >= 2 && runs.every(([, ms]) => ms >= 250), phase + ': ' + JSON.stringify(runs));
  }
  assert.equal(f.finished.length, 1); assert.equal(f.finished[0].reason, 'complete');
});

test('owned stream: a background check that fails after chunk 3 or during the PCM transfer sends avbryt and dispatch throws its code', async t => {
  for (const failing of ['output', 'transfer']) {
    const input = longInput(), binding = ownedBinding(input), seen = [];
    let revoked = false, transfers = 0;
    const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding, deferred: true, chunkAcknowledgements: true,
      streamCheckIntervalMs: 0, authorize: async ({ phase }) => {
        if (phase === 'transfer' && failing === 'transfer' && ++transfers > 1) revoked = true;
        if (revoked && phase === failing) throw Object.assign(Error('moving_speech_context_changed'), { code: 'moving_speech_context_changed' });
        return freshOwner();
      } });
    const ws = await f.ready({ ...ownedHello(binding), chunk_ack: true }); await f.transport.ready();
    const run = f.transport.dispatch(input, { onChunk: async meta => { seen.push(meta.del); if (meta.del === 2) revoked = true; } });
    const rejected = assert.rejects(run, error => error.message === 'moving_speech_context_changed', 'the failed check, not the follow-up close');
    if (failing === 'output') {
      await f.ended(ws);
      for (let del = 0; del < 4; del++) {
        for (const part of lapp(input, del)) ws.send(part);
        if (del < 3) await within(() => f.incoming.some(m => m.t === 'ack' && m.del === del));
      }
    }
    await within(() => f.incoming.some(m => m.t === 'avbryt' && m.id === input.plan.start.id));
    await rejected;
    if (failing === 'output') { assert.deepEqual(seen.slice(0, 3), [0, 1, 2]); assert.ok(seen.length <= 4, String(seen)); }
    else { assert.deepEqual(seen, []); assert.equal(f.incoming.some(m => m.t === 'end'), false, 'the PCM transfer stopped'); }
    assert.equal(f.finished.length, 1, failing); assert.equal(f.finished[0].reason, 'cancelled', failing);
    assert.throws(() => input.playbackPcm(), /cancelled/);
  }
});

// 10 Nov 2026: finalize tells the session whether the worker already reads this channel (its hello arrived) and
// whether avbryt was sent, so the session lets the worker end its own job before any provider cancel.
test('finalize reports whether the worker answered on the channel and whether avbryt was sent', async t => {
  const end = f => (({ reason, workerConnected, cancelSent }) => ({ reason, workerConnected, cancelSent }))(f.finished[0]);
  for (const phase of ['before-hello', 'after-ready', 'streaming', 'complete']) {
    const input = inputFor('dragan', 'dragan', 1, 42), binding = ownedBinding(input);
    const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding, deferred: true });
    if (phase === 'before-hello') {
      // Bank download or model start: no callback yet, nothing can make the worker stop by itself.
      await f.transport.cancel();
      assert.deepEqual(end(f), { reason: 'cancelled', workerConnected: false, cancelSent: false }, phase);
      continue;
    }
    const ws = await f.ready(ownedHello(binding)); await f.transport.ready();
    if (phase === 'after-ready') {
      // 11 Nov 2026 (the preload's orderly end): the bound worker waits for start, so it is told with an avbryt that
      // names no utterance, and the connection ends with a close frame (1000), never a destroyed connection alone.
      const closed = once(ws, 'close');
      await f.transport.cancel();
      const [code] = await closed;
      assert.deepEqual(f.incoming.filter(m => m.t === 'avbryt'), [{ t: 'avbryt' }], 'one avbryt without an id before any start');
      assert.equal(f.incoming.some(m => m.t === 'start'), false);
      assert.equal(code, 1000, 'an orderly close the worker reads at once');
      assert.deepEqual(end(f), { reason: 'cancelled', workerConnected: true, cancelSent: true }, phase);
      continue;
    }
    const run = f.transport.dispatch(input, { onChunk: async () => {} });
    await f.ended(ws);
    if (phase === 'streaming') {
      const rejected = assert.rejects(run, /cancelled|closed/);
      await f.transport.cancel(); await rejected;
      await within(() => f.incoming.some(m => m.t === 'avbryt' && m.id === input.plan.start.id));
      assert.deepEqual(end(f), { reason: 'cancelled', workerConnected: true, cancelSent: true }, phase);
      continue;
    }
    for (let from = 0; from < 42; from += 12) { ws.send(JSON.stringify(metadata(input, from, Math.min(12, 42 - from)))); ws.send(Buffer.from([1])); }
    ws.send(done(input)); await run;
    assert.deepEqual(end(f), { reason: 'complete', workerConnected: true, cancelSent: false }, phase);
  }
});

test('release gate rejects wrong image, rolling versions, stale workers and stale/missing receipts', () => {
  assert.equal(verifyMovingWorkerRelease(receipt()).image, image);
  for (const change of [r => r.endpoint.image = 'other', r => r.workers.workers[0].image = 'other',
    r => r.workers.workers[0].version--, r => r.workers.workers[0].isStale = true,
    r => delete r.workers.workers[0].isStale, r => r.workers.workers = [],
    r => r.observedAtMs -= 61000, r => r.observedAtMs += 61000, r => r.expectedImage = 'latest']) {
    const r = receipt(); change(r); assert.throws(() => verifyMovingWorkerRelease(r), /moving_worker_release/);
  }
});

test('owned transport preserves every exact sample boundary in the padded frame plan', async t => {
  for (const samples of [12999, 13000, 13001, 31999, 32000, 32001, 35000, 41000]) {
    await t.test(`${samples} PCM samples`, async t => {
      const frames = Math.floor((samples + 18000) / 1000);
      const input = inputFor('dragan', 'dragan', 1, frames, samples * 2);
      const binding = ownedBinding(input);
      const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding });
      const ws = await f.ready(ownedHello(binding)), run = f.transport.run(); await f.ended(ws);
      for (let from = 0; from < frames; from += 12) {
        ws.send(JSON.stringify(metadata(input, from, Math.min(12, frames - from))));
        ws.send(Buffer.from([1]));
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      ws.send(done(input));
      assert.equal((await run).frames, frames);
      assert.equal(f.finished[0].reason, 'complete');
      assert.equal(Buffer.concat(f.incoming.filter(Buffer.isBuffer)).length, samples * 2);
    });
  }
});

test('owned Dragan bank is bound to the accepted job before start/PCM and requires complete output', async t => {
  const input = inputFor('dragan', 'dragan', 1, 42), binding = ownedBinding(input);
  const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding });
  // Caller mutation cannot change the admission captured by this transport.
  const hello = ownedHello(binding); binding.nonce = hash('changed after preparation');
  const ws = await f.ready(hello), run = f.transport.run(); await f.ended(ws);
  assert.deepEqual(f.incoming[0], { t: 'bind', attestation: hello.attestation });
  assert.equal(f.incoming[1].t, 'start');
  assert.deepEqual(Buffer.concat(f.incoming.filter(Buffer.isBuffer)), input.playbackPcm());
  for (const [from, n] of [[0, 12], [12, 12], [24, 12], [36, 6]]) {
    ws.send(JSON.stringify(metadata(input, from, n))); ws.send(Buffer.from([n]));
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  ws.send(done(input));
  assert.equal((await run).frames, 42); assert.equal(f.finished.length, 1);
  assert.equal(f.finished[0].jobId, f.owner.jobId); assert.equal(f.finished[0].reason, 'complete');
});

test('a long explicit idle plan keeps source frame zero through every relay chunk', async t => {
  const pcm = Buffer.alloc(48000);
  const input = prepareMovingSpeechPcmInput({
    binding: { dealerId: 'dragan', workerAvatar: 'dragan', sessionId: 'session-1', talkId: 'idle-talk', revision: 1,
      profileRevision: hash('profile'), textSha256: hash('text'), audioSha256: hash(pcm), avatarSha256: hash('bank') },
    clips: [{ dealerId: 'dragan', take: 'vila', sha256: hash('idle-source'), fps: 24, frameCount: 1, kind: 'still' }],
    frames: Array.from({ length: 42 }, () => ({ take: 'vila', frame: 0 })),
    audio: { pcm, sampleRate: 24000, channels: 1, format: 's16le' },
  });
  const binding = ownedBinding(input), f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding });
  const ws = await f.ready(ownedHello(binding)), run = f.transport.run(); await f.ended(ws);
  assert.deepEqual(f.incoming.find(message => message.t === 'start').karta, [['vila', 0, 42]]);
  for (let from = 0; from < 42; from += 12) {
    const header = metadata(input, from, Math.min(12, 42 - from));
    header.rutor = header.rutor.map(frame => ({ ...frame, tagning: 'vila', ruta: 0 }));
    ws.send(JSON.stringify(header)); ws.send(Buffer.from([1]));
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  ws.send(done(input));
  assert.equal((await run).frames, 42);
  assert.ok(f.chunks.flatMap(chunk => chunk.meta.rutor).every(frame => frame.tagning === 'vila' && frame.ruta === 0));
});

test('owned worker rejects a missing, altered, foreign or extra attestation before disclosing PCM', async t => {
  for (const field of ['missing', 'jobId', 'nonce', 'attemptId', 'dealerId', 'workerAvatar', 'sessionId',
    'profileRevision', 'sourceSetSha256', 'avatarSha256', 'bankReceiptSha256', 'releaseSha256', 'extra']) {
    const input = inputFor('dragan', 'dragan', 1, 42), binding = ownedBinding(input);
    const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding });
    const hello = ownedHello(binding);
    if (field === 'missing') delete hello.attestation;
    else hello.attestation[field] = 'different';
    await f.ready(hello); await assert.rejects(f.transport.run(), /attestation_mismatch/);
    assert.equal(f.incoming.length, 0, field); assert.equal(f.finished.length, 1);
    assert.throws(() => input.playbackPcm(), /cancelled/);
  }
});

test('owned release requires exact server binding, immutable digest and padded source plan at prepare', async () => {
  for (const scenario of ['missing-binding', 'wrong-profile', 'extra-binding', 'short-plan', 'mutable-image', 'legacy-binding']) {
    const input = inputFor('dragan', 'dragan', 1, scenario === 'short-plan' ? 30 : 42);
    const binding = ownedBinding(input), release = scenario === 'legacy-binding' ? receipt() : ownedReceipt(), finished = [];
    if (scenario === 'wrong-profile') binding.profileRevision = hash('other');
    if (scenario === 'extra-binding') binding.extra = true;
    if (scenario === 'mutable-image') release.expectedImage = 'ghcr.io/jakeminator123/moving-gpu-worker:latest';
    await assert.rejects(createMovingSpeechTransport({ input, origin: 'https://own-game.example', release,
      attestationBinding: scenario === 'missing-binding' ? undefined : binding,
      authorize: async () => assert.fail('invalid input must not authorize'), onChunk: async () => assert.fail('must not deliver'),
      finalize: async outcome => finished.push(outcome) }), /moving_worker_(binding|plan_padding|release)/);
    assert.equal(finished.length, 1); assert.equal(finished[0].reason, 'prepare_failed');
  }
});

test('owned worker rejects changed padding protocol and truncated output', async t => {
  for (const scenario of ['padding', 'fps', 'truncated']) {
    const input = inputFor('dragan', 'dragan', 1, 42), binding = ownedBinding(input);
    const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding });
    const hello = ownedHello(binding);
    if (scenario === 'padding') hello.pad_after_s = 0;
    if (scenario === 'fps') hello.fps = 30;
    const ws = await f.ready(hello), run = f.transport.run();
    const rejected = assert.rejects(run, /incompatible|incomplete_result/);
    if (scenario === 'truncated') {
      await f.ended(ws); ws.send(JSON.stringify(metadata(input))); ws.send(Buffer.from([12])); ws.send(done(input));
    }
    await rejected;
    if (scenario !== 'truncated') assert.equal(f.incoming.length, 0);
    assert.equal(f.finished.length, 1); assert.notEqual(f.finished[0].reason, 'complete');
  }
});

test('owned cold start gets one bounded grace period; established I/O keeps its short timeout', async t => {
  const input = inputFor('dragan', 'dragan', 1, 42), binding = ownedBinding(input);
  const f = await setup(t, { input, release: ownedReceipt(), attestationBinding: binding,
    idleMs: 40, startupMs: 500, lifetimeMs: 1000 });
  const run = f.transport.run(), rejected = assert.rejects(run, /read_timeout/);
  await new Promise(resolve => setTimeout(resolve, 80));
  const ws = await f.ready(ownedHello(binding)); await f.ended(ws);
  await rejected;
  assert.ok(f.incoming.some(message => message.t === 'bind'));
  assert.equal(f.finished.length, 1);
  const missingInput = inputFor('dragan', 'dragan', 1, 42);
  const missing = await setup(t, { input: missingInput, release: ownedReceipt(), attestationBinding: ownedBinding(missingInput),
    idleMs: 20, startupMs: 60, lifetimeMs: 1000 });
  await assert.rejects(missing.transport.run(), /startup_timeout/);
  assert.equal(missing.finished.length, 1); assert.equal(missing.incoming.length, 0);
});

test('two consecutive Dragge socket transfers use our exact PCM and feed the existing dealer frame layer', async t => {
  for (const [dealer, avatar] of [['dragan', 'dragge'], ['dragan', 'dragge']]) {
    const input = inputFor(dealer, avatar), draws = [];
    const document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {},
      drawImage(...args) { draws.push(args); }, getImageData: () => ({ data: new Uint8ClampedArray(256 * 256 * 4) }), putImageData() {} }) }) };
    const layer = await createMovingSpeechFrameLayer({ plan: input.plan, document,
      decode: async bytes => Array.from({ length: bytes[0] }, () => ({ displayWidth: 256, displayHeight: 512, close() {} })) });
    t.after(() => layer.close());
    const f = await setup(t, { input, onChunk: (meta, bytes, context) => {
      assert.equal(context.signal.aborted, false); assert.equal(context.planSha256, input.plan.planSha256);
      return layer.push(meta, bytes);
    } });
    const ws = await f.ready(), run = f.transport.run(); await f.ended(ws);
    assert.deepEqual(Buffer.concat(f.incoming.filter(Buffer.isBuffer)), input.playbackPcm());
    assert.equal(f.incoming[0].id, input.plan.start.id);
    for (const [from, n] of [[0, 12], [12, 12], [24, 6]]) {
      ws.send(JSON.stringify(metadata(input, from, n))); ws.send(Buffer.from([n]));
      // Model actual chunk streaming; the receiver intentionally bounds bursts.
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    ws.send(done(input));
    assert.deepEqual(await run, { chunks: 3, frames: 30, planSha256: input.plan.planSha256 });
    assert.equal(f.finished.length, 1); assert.equal(f.finished[0].reason, 'complete');
    assert.ok(layer.paint({ videoWidth: 320, videoHeight: 240 }, { binding: input.plan.binding,
      planSha256: input.plan.planSha256, take: 'pos1', frame: 12, sourceSha256: hash('source'),
      audioPlaying: true, audioTimeSeconds: 12.5 / 24 - .22 }));
    assert.ok(draws.length > 0); assert.deepEqual(input.playbackPcm(), Buffer.alloc(48000, 1));
    await assert.rejects(f.transport.run(), /consumed/);
  }
});

test('wrong token/avatar/path are rejected; the capability is single-use and does not replace its worker', async t => {
  const f = await setup(t);
  for (const [change, status] of [[u => u.searchParams.set('token', 'invalid'), 403],
    [u => u.searchParams.set('token', 'å'.repeat(64)), 403],
    [u => u.searchParams.set('avatar', 'other'), 403], [u => u.pathname = '/lipsync-worker', 404]]) {
    const ws = f.connect(change);
    const [, response] = await once(ws, 'unexpected-response'); assert.equal(response.statusCode, status); ws.terminate();
  }
  await f.ready();
  const replay = f.connect(); const [, response] = await once(replay, 'unexpected-response');
  assert.equal(response.statusCode, 403); replay.terminate();
});

test('incompatible pong and changed ownership/paid admission disclose no PCM', async t => {
  for (const options of [{ hello: { avatar: 'other' } }, { hello: { rutor_per_s: 29 } },
    { hello: { ljud_fore_s: 0 } }, { hello: { del_rutor: 24 } }, { denied: true }, { noJob: true }]) {
    let f;
    f = await setup(t, { authorize: async ({ phase }) => phase === 'prepare'
      ? { userId: 'u', sessionId: 'session-1', endpointId: 'fixtureendpoint' }
      : { userId: options.denied ? 'other' : 'u', sessionId: 'session-1', endpointId: 'fixtureendpoint', jobId: options.noJob ? undefined : 'accepted', release: receipt() } });
    await f.ready(options.hello); await assert.rejects(f.transport.run(), /incompatible|not_authorized/);
    assert.equal(f.incoming.filter(Buffer.isBuffer).length, 0); assert.equal(f.finished.length, 1);
    assert.throws(() => f.input.playbackPcm(), /cancelled/);
  }
});

test('mispaired, stale-revision, wrong-frame, duplicate and oversized chunks fail closed', async t => {
  for (const bad of ['binary-first', 'header-twice', 'old-id', 'wrong-frame', 'oversized', 'duplicate']) {
    const f = await setup(t), ws = await f.ready(), run = f.transport.run();
    const rejected = assert.rejects(run, /moving_worker/); await f.ended(ws);
    const m = metadata(f.input);
    if (bad === 'binary-first') ws.send(Buffer.from([12]));
    else if (bad === 'old-id') ws.send(JSON.stringify({ ...m, id: 'old-revision' }));
    else if (bad === 'wrong-frame') { m.rutor[0].ruta++; ws.send(JSON.stringify(m)); }
    else if (bad === 'oversized') ws.send(Buffer.alloc(2 * 1024 * 1024 + 1));
    else {
      ws.send(JSON.stringify(m));
      if (bad === 'duplicate') ws.send(Buffer.from([12]));
      ws.send(JSON.stringify(m));
    }
    await rejected; assert.equal(f.finished.length, 1);
    assert.ok(f.chunks.length <= (bad === 'duplicate' ? 1 : 0));
  }
});

test('revocation before output and disconnect release only this admitted attempt', async t => {
  // Interval 0: every first check is awaited (with the default a transfer check that just passed stands in, below).
  const f = await setup(t, { streamCheckIntervalMs: 0, authorize: async ({ phase }) => phase === 'output' ? null
    : { userId: 'u', sessionId: 'session-1', endpointId: 'fixtureendpoint', jobId: 'accepted', release: receipt() } });
  const ws = await f.ready(), run = f.transport.run(); const rejected = assert.rejects(run, /not_authorized/);
  await f.ended(ws); ws.send(JSON.stringify(metadata(f.input))); ws.send(Buffer.from([12]));
  await rejected; assert.equal(f.chunks.length, 0); assert.equal(f.finished.length, 1);
  const other = await setup(t); const ow = await other.ready(); const or = other.transport.run();
  const disconnected = assert.rejects(or, /disconnected/); await other.ended(ow); ow.terminate();
  await disconnected; assert.equal(other.finished.length, 1);
});

test('abort sends avbryt rather than end, clears PCM and finalizes exactly once', async t => {
  const controller = new AbortController(), f = await setup(t, { signal: controller.signal });
  const ws = await f.ready(), run = f.transport.run(); const rejected = assert.rejects(run, /closed|cancelled/);
  await f.ended(ws); controller.abort(); await rejected;
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(f.incoming.some(m => m.t === 'avbryt' && m.id === f.input.plan.start.id));
  assert.equal(f.incoming.filter(m => m.t === 'end').length, 1);
  assert.throws(() => f.input.playbackPcm(), /cancelled/); await f.transport.cancel(); assert.equal(f.finished.length, 1);
});

test('missing worker, unpaired header, stalled consumer and burst overflow are bounded', async t => {
  for (const scenario of ['missing', 'header', 'consumer', 'burst']) {
    const f = await setup(t, { idleMs: 100, onChunk: scenario === 'consumer' || scenario === 'burst' ? () => new Promise(() => {}) : undefined });
    const ws = scenario === 'missing' ? null : await f.ready();
    const run = f.transport.run(); const rejected = assert.rejects(run, /timeout|backpressure|closed/);
    if (ws) {
      await f.ended(ws); ws.send(JSON.stringify(metadata(f.input)));
      if (scenario !== 'header') ws.send(Buffer.from([12]));
      if (scenario === 'burst') for (let i = 0; i < 20; i++) ws.send(Buffer.from([12]));
    }
    await rejected; assert.equal(f.finished.length, 1);
  }
});

test('cleanup failure is reported, and a never-run channel expires and releases its owner', async t => {
  const f = await setup(t, { finalize: async () => { throw Error('fixture journal unavailable'); } });
  await assert.rejects(f.transport.cancel(), /journal unavailable/);
  await assert.rejects(f.transport.closed, /journal unavailable/);
  const waiting = await setup(t, { idleMs: 20, lifetimeMs: 50 });
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(waiting.finished.length, 1); assert.throws(() => waiting.input.playbackPcm(), /cancelled/);
});

test('a release changed during startup or a replaced paid job cannot send PCM/output', async t => {
  for (const phaseToChange of ['send', 'transfer']) {
    const f = await setup(t, { authorize: async ({ phase }) => {
      const release = receipt();
      if (phase === 'send' && phaseToChange === 'send') {
        release.workers.endpointVersion++; release.workers.workers[0].version++;
      }
      return { userId: 'u', sessionId: 'session-1', endpointId: 'fixtureendpoint', release,
        jobId: phase === 'transfer' && phaseToChange === 'transfer' ? 'replaced' : 'accepted' };
    } });
    await f.ready(); await assert.rejects(f.transport.run(), /release_changed|not_authorized/);
    assert.equal(f.incoming.filter(Buffer.isBuffer).length, 0);
  }
});

test('a pre-aborted attempt exposes no callback capability and still releases its reservation', async () => {
  const controller = new AbortController(); controller.abort();
  const input = inputFor(), finished = [];
  await assert.rejects(createMovingSpeechTransport({ input, origin: 'https://own-game.example', release: receipt(),
    signal: controller.signal, authorize: async () => ({ userId: 'u', sessionId: 'session-1', endpointId: 'fixtureendpoint' }),
    onChunk: async () => assert.fail('must not deliver'), finalize: async outcome => finished.push(outcome) }), /cancelled/);
  assert.equal(finished.length, 1); assert.throws(() => input.playbackPcm(), /cancelled/);
});

test('normal close drains all received frames and done across delayed output authorization', async t => {
  const f = await setup(t, { authorize: async ({ phase }) => {
    if (phase === 'output') await new Promise(resolve => setTimeout(resolve, 30));
    return { userId: 'u', sessionId: 'session-1', endpointId: 'fixtureendpoint', jobId: 'accepted', release: receipt() };
  } });
  const ws = await f.ready(), run = f.transport.run(); await f.ended(ws);
  for (const [from, n] of [[0, 12], [12, 12], [24, 6]]) {
    ws.send(JSON.stringify(metadata(f.input, from, n))); ws.send(Buffer.from([n]));
  }
  ws.send(done(f.input)); ws.close(1000);
  assert.deepEqual(await run, { chunks: 3, frames: 30, planSha256: f.input.plan.planSha256 });
  assert.equal(f.chunks.length, 3); assert.equal(f.finished.length, 1);
  assert.equal(f.finished[0].reason, 'complete');
});

test('normal close without done drains a valid pair but never reports successful completion', async t => {
  const f = await setup(t, { onChunk: async (meta, bytes) => {
    await new Promise(resolve => setTimeout(resolve, 30)); f.chunks.push({ meta, bytes });
  } });
  const ws = await f.ready(), run = f.transport.run();
  const rejected = assert.rejects(run, /disconnected/); await f.ended(ws);
  ws.send(JSON.stringify(metadata(f.input))); ws.send(Buffer.from([12])); ws.close(1000);
  await rejected;
  assert.equal(f.chunks.length, 1); assert.equal(f.finished.length, 1);
  assert.notEqual(f.finished[0].reason, 'complete');
});

test('blocked prepare is bounded on abort and timeout, cleans its reservation and ignores a late result', async () => {
  for (const mode of ['abort', 'timeout']) {
    const input = inputFor(), controller = new AbortController(), finished = [];
    let enter, resume, context;
    const entered = new Promise(resolve => { enter = resolve; });
    const pending = new Promise(resolve => { resume = resolve; });
    const factory = createMovingSpeechTransport({ input, origin: 'https://own-game.example', release: receipt(),
      signal: controller.signal, idleMs: 30, lifetimeMs: 60,
      authorize: args => { context = args; enter(); return pending; },
      onChunk: async () => assert.fail('prepare cannot deliver'), finalize: async outcome => finished.push(outcome) });
    const observed = factory.then(transport => ({ transport }), error => ({ error }));
    await entered;
    if (mode === 'abort') controller.abort();
    let watchdog;
    try {
      const result = await Promise.race([observed, new Promise(resolve => { watchdog = setTimeout(() => resolve('hung'), 200); })]);
      assert.notEqual(result, 'hung', `prepare must settle on ${mode}`);
      assert.match(result.error?.message || '', /cancelled|closed|authorization_timeout|lifetime_exceeded/);
      assert.equal(finished.length, 1); assert.equal(finished[0].owner, null);
      assert.equal(finished[0].binding, input.plan.binding);
      assert.equal(context.signal.aborted, true); assert.throws(() => input.playbackPcm(), /cancelled/);
      resume({ userId: 'late', sessionId: 'session-1', endpointId: 'fixtureendpoint' });
      await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(finished.length, 1); assert.equal((await observed).transport, undefined);
    } finally {
      clearTimeout(watchdog);
      resume({ userId: 'late', sessionId: 'session-1', endpointId: 'fixtureendpoint' });
      const late = await observed;
      await late.transport?.cancel();
    }
  }
});

test('prepare denial or exception finalizes the reserved attempt and clears PCM', async () => {
  for (const authorize of [async () => null, async () => { throw Error('fixture authorization unavailable'); }]) {
    const input = inputFor(), finished = [];
    await assert.rejects(createMovingSpeechTransport({ input, origin: 'https://own-game.example', release: receipt(),
      authorize, onChunk: async () => assert.fail('must not deliver'), finalize: async outcome => finished.push(outcome) }),
    /not_authorized|authorization unavailable/);
    assert.equal(finished.length, 1); assert.equal(finished[0].owner, null);
    assert.throws(() => input.playbackPcm(), /cancelled/);
  }
});

test('invalid startup release or origin releases the captured reservation before admission', async () => {
  for (const invalid of [{ release: { ...receipt(), expectedImage: 'latest' } }, { origin: 'http://own-game.example' }]) {
    const input = inputFor(), finished = [];
    await assert.rejects(createMovingSpeechTransport({ input, origin: 'https://own-game.example', release: receipt(),
      ...invalid, authorize: async () => assert.fail('invalid setup must not authorize'),
      onChunk: async () => assert.fail('invalid setup must not deliver'), finalize: async outcome => finished.push(outcome) }),
    /moving_worker_release|invalid_moving_worker_channel/);
    assert.equal(finished.length, 1); assert.equal(finished[0].owner, null);
    assert.equal(finished[0].reason, 'prepare_failed'); assert.throws(() => input.playbackPcm(), /cancelled/);
  }
});


test('owned callback can attest after 296 seconds and the 450 second deadline never slides',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  const input=inputFor('dragan','dragan',1,42),binding=ownedBinding(input);
  const f=await setup(t,{input,deferred:true,release:ownedReceipt(),attestationBinding:binding,
    startupMs:450000,lifetimeMs:480000});
  const ready=f.transport.ready();t.mock.timers.tick(296000);
  f.owner.release=ownedReceipt();await f.ready(ownedHello(binding));
  assert.equal((await ready).jobId,'accepted-fixture-job');await f.transport.cancel();
  const missing=await setup(t,{input,deferred:true,release:ownedReceipt(),attestationBinding:binding,
    startupMs:450000,lifetimeMs:480000});
  const rejected=assert.rejects(missing.transport.ready(),/startup_timeout/);
  t.mock.timers.tick(449999);assert.equal(missing.finished.length,0);
  t.mock.timers.tick(1);await rejected;assert.equal(missing.finished.length,1);
});

test('legacy channel retains its three-minute lifetime and cannot request the owned cold-start grace',async t=>{
  const {createMovingWorkerChannel}=await import('../../../services/game/speech/moving-transport.mjs');
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  const options={origin:'https://own-game.example',avatar:'dragge'};
  for(const extra of [{lifetimeMs:180001},{coldStartGraceMs:300000},{verifiedAvatar:'dragge',coldStartGraceMs:300001}])
    assert.throws(()=>createMovingWorkerChannel({...options,...extra}),/invalid_moving_worker_channel/);
  const channel=createMovingWorkerChannel(options);t.after(()=>channel.close());
  t.mock.timers.tick(179999);assert.equal(channel.signal.aborted,false);
  t.mock.timers.tick(1);assert.equal(channel.signal.aborted,true);
});

// Latency (10 Nov 2026): the first output check ran the same authorize as the transfer check just before it (1.0 s and
// 1.3 s in production) before the first frames could leave.
const legacyOwner = () => ({ userId: 'user-1', sessionId: 'session-1', endpointId: 'fixtureendpoint', jobId: 'accepted-fixture-job', release: receipt() });
test('latency: a transfer check that just passed stands in for the first output; a slower worker gets its own; onChunk gets checkedAt', async t => {
  for (const [label, delayMs, outputsBefore] of [['quick worker', 0, 0], ['slow worker', 400, 1]]) {
    const phases = [], seen = [];
    const f = await setup(t, { streamCheckIntervalMs: 300, authorize: async ({ phase }) => { phases.push(phase); return legacyOwner(); },
      onChunk: async (meta, bytes, context) => { seen.push({ outputs: phases.filter(p => p === 'output').length, transfers: phases.filter(p => p === 'transfer').length, checkedAt: context.checkedAt }); } });
    const ws = await f.ready(), run = f.transport.run();
    await f.ended(ws); if (delayMs) await pause(delayMs);
    const sent = performance.now();
    for (const part of [JSON.stringify(metadata(f.input)), Buffer.from([12])]) ws.send(part);
    await within(() => seen.length === 1);
    assert.equal(seen[0].outputs, outputsBefore, label); assert.ok(seen[0].transfers >= 1, label);
    // checkedAt: when the last passed check started, never in the future, never older than the window that let it stand.
    assert.ok(Number.isFinite(seen[0].checkedAt) && seen[0].checkedAt <= performance.now(), label);
    if (!delayMs) assert.ok(sent - seen[0].checkedAt < 300, label);
    for (const [fran, n] of [[12, 12], [24, 6]]) { ws.send(JSON.stringify(metadata(f.input, fran, n))); ws.send(Buffer.from([12])); }
    ws.send(done(f.input)); await run;
  }
});

test('latency: the awaited first transfer check failing sends no PCM and no chunk; a revocation after a standing first output is found by the next check', async t => {
  const refused = await setup(t, { authorize: async ({ phase }) => phase === 'transfer' ? null : legacyOwner() });
  const ws = await refused.ready(), run = refused.transport.run(); const rejected = assert.rejects(run, /not_authorized/);
  await rejected; await pause(10);
  assert.equal(refused.incoming.some(Buffer.isBuffer), false, 'no PCM'); assert.equal(refused.chunks.length, 0);
  assert.equal(refused.incoming.some(m => m.t === 'end'), false); assert.equal(refused.finished.length, 1);
  ws.terminate();
  // The first output stood on the transfer; a revocation after chunk 1 stops the stream at the next (background) check.
  let revoked = false;
  const f = await setup(t, { input: inputFor('dragan', 'dragge', 1, 120, 204000), streamCheckIntervalMs: 20,
    authorize: async ({ phase }) => revoked && phase === 'output' ? null : legacyOwner(),
    onChunk: async meta => { f.chunks.push(meta.del); if (meta.del === 0) revoked = true; } });
  const worker = await f.ready(), stream = f.transport.run(); const stopped = assert.rejects(stream, /not_authorized/);
  await f.ended(worker);
  for (let del = 0; del < 6; del++) { for (const part of lapp(f.input, del)) worker.send(part); await pause(30); }
  await stopped;
  assert.equal(f.chunks[0], 0); assert.ok(f.chunks.length <= 3, String(f.chunks));
  assert.ok(f.incoming.some(m => m.t === 'avbryt' || m.t === 'end'));
  assert.equal(f.finished.length, 1);
});
