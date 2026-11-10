import test from 'node:test';
import assert from 'node:assert/strict';
import { completeChatWithSpeech, selectChatSpeechStream } from '../../../services/game/speech/generated/generated-speech-chat.mjs';

function fixture(change = () => {}) {
  let owner = 'session-one', stale = false, jobs = 0, cancelled = 0;
  const controller = new AbortController();
  const data = { request: { requestId: 'request-one' }, status: { dealerId: 'paow' }, owner,
    readOwner: () => owner, readStatus: () => { if (stale) throw Error('stale-round'); }, signal: controller.signal,
    decide: async () => { change({ setOwner: v => owner = v, stale: () => stale = true, abort: () => controller.abort() }); return { kind: 'generatedText', exactText: 'Hej.' }; },
    streamService: { cancelOwner: () => { cancelled++; },
      prepare: async input => { jobs++; assert.equal(input.owner, 'session-one'); assert.equal(input.signal, controller.signal); assert.equal(input.dealerId, 'paow');
        await input.beforeCostly(); return { kind: 'generated-speech-stream' }; } } };
  return { data, get jobs() { return jobs; }, get cancelled() { return cancelled; }, changeOwner() { owner = 'session-two'; } };
}
test('fresh reply produces one speech stream in the bound session', async () => {
  const f = fixture(), progress = [], previews = []; f.data.onProgress = stage => progress.push(stage);
  f.data.onDecision = text => previews.push(text);
  const result = await completeChatWithSpeech(f.data);
  assert.equal(f.jobs, 1); assert.equal(result.visualMode, 'generated-lipsync-stream-preview'); assert.ok(result.speechStream);
  assert.equal(result.speechPackage, undefined);
  assert.deepEqual(progress, ['text', 'video-queue', 'ready']);
  assert.deepEqual(previews, ['Hej.']);
});
test('async database ownership is awaited before paid work and after preparation', async () => {
  const f = fixture(), originalOwner = f.data.readOwner;
  f.data.readOwner = async () => { await Promise.resolve(); return originalOwner(); };
  const result = await completeChatWithSpeech(f.data);
  assert.equal(result.visualMode, 'generated-lipsync-stream-preview'); assert.equal(f.jobs, 1);
  f.data.streamService.prepare = async () => { f.changeOwner(); return {}; };
  await assert.rejects(completeChatWithSpeech(f.data), /stale_chat_session/);
});
for (const change of ['owner', 'round', 'abort']) test(`${change} during model work prevents paid generation`, async () => {
  const f = fixture(control => change === 'owner' ? control.setOwner(null) : change === 'round' ? control.stale() : control.abort());
  await assert.rejects(completeChatWithSpeech(f.data)); assert.equal(f.jobs, 0);
});
test('session revoked during preparation never publishes the stream and cancels the owner', async () => {
  const f = fixture(); f.data.streamService.prepare = async () => { f.changeOwner(); return {}; };
  await assert.rejects(completeChatWithSpeech(f.data), /stale_chat_session/);
  assert.equal(f.cancelled, 1);
});

test('async memory policy invalidation after model work prevents preview and paid generation', async () => {
  const f=fixture();let enabled=true,previews=0;
  f.data.readStatus=async()=>{await Promise.resolve();if(!enabled)throw Error('stale_chat_memory');};
  f.data.decide=async()=>{enabled=false;return {kind:'generatedText',exactText:'An old memory.'};};
  f.data.onDecision=()=>previews++;
  await assert.rejects(completeChatWithSpeech(f.data),/stale_chat_memory/);
  assert.equal(f.jobs,0);assert.equal(previews,0);
});

test('paid stages recheck memory after waiting and a later change cannot publish the stream', async () => {
  for(const atStage of ['before-costly','before-publish']){
    const f=fixture();let current=true,charged=false;
    f.data.readStatus=async()=>{if(!current)throw Error('stale_chat_memory');};
    f.data.streamService.prepare=async({beforeCostly})=>{
      if(atStage==='before-costly')current=false;
      await beforeCostly();charged=true;
      current=false;return {};
    };
    await assert.rejects(completeChatWithSpeech(f.data),/stale_chat_memory/);
    assert.equal(charged,atStage==='before-publish');
  }
});
test('recorded lines and dealers without a speech stream answer without generated media', async () => {
  const f = fixture(); const stream = f.data.streamService; f.data.status.dealerId = 'vera-v1'; f.data.streamService = null;
  const text = await completeChatWithSpeech(f.data);
  assert.equal(text.speechPackage, undefined); assert.equal(text.speechStream, undefined); assert.equal(text.visualMode, undefined); assert.equal(f.jobs, 0);
  f.data.streamService = stream; f.data.decide = async () => ({ kind: 'recordedLine' });
  assert.equal((await completeChatWithSpeech(f.data)).speechStream, undefined); assert.equal(f.jobs, 0);
});

test('a failed stream preparation never falls back to another speech path', async () => {
  const f = fixture();
  f.data.streamService.prepare = async () => { throw Error('worker unavailable'); };
  await assert.rejects(completeChatWithSpeech(f.data), /worker unavailable/);
});
test('registered dealer uses negotiated own stream and its failure is the reply error',async()=>{
  const f=fixture();f.data.status.dealerId='paow';
  f.data.streamService={prepare:async value=>{assert.equal(value.dealerId,'paow');await value.beforeCostly();return {dealerId:'paow',schemaVersion:2};}};
  const result=await completeChatWithSpeech(f.data);assert.equal(result.speechStream.dealerId,'paow');assert.equal(f.jobs,0);
  f.data.streamService.prepare=async()=>{throw Error('own voice unavailable');};
  await assert.rejects(completeChatWithSpeech(f.data),/own voice unavailable/);assert.equal(f.jobs,0);
});

test('unpaid dealer preparation overlaps model work; paid preparation awaits it and fresh ownership',async()=>{
  const f=fixture();let warmStarted,modelStarted,finishWarm,finishModel,prepared=0;
  const warming=new Promise(resolve=>finishWarm=resolve),model=new Promise(resolve=>finishModel=resolve);
  const warmEntered=new Promise(resolve=>warmStarted=resolve),modelEntered=new Promise(resolve=>modelStarted=resolve);
  f.data.streamService={prewarm:async value=>{await value.beforeCostly();warmStarted();await warming;},prepare:async value=>{await value.beforeCostly();prepared++;return {};}};
  f.data.decide=async()=>{modelStarted();await model;return {kind:'generatedText',exactText:'Exact reply.'};};
  const reply=completeChatWithSpeech(f.data);
  await Promise.all([warmEntered,modelEntered]);assert.equal(prepared,0);
  finishModel();await new Promise(resolve=>setImmediate(resolve));assert.equal(prepared,0);
  f.changeOwner();finishWarm();await assert.rejects(reply,/stale_chat_session/);assert.equal(prepared,0);assert.equal(f.jobs,0);
});
test('failed unpaid preparation never substitutes a voice or masks a paid preparation error',async()=>{
  const f=fixture();f.data.streamService={prewarm:async()=>{throw Error('reference pending');},prepare:async()=>{throw Error('own voice unavailable');}};
  await assert.rejects(completeChatWithSpeech(f.data),/own voice unavailable/);assert.equal(f.jobs,0);
});

test('without the still-image provider a registered still dealer answers text-only with a reason, never 503', async () => {
  const wrapper = { cancelOwner() {}, cancelPlayer() {}, close() {} }; // moving cancellation wrapper, no prepare
  const route = selectChatSpeechStream({ registeredSpeech: true, selected: wrapper, acceptsSpeechStream: true, stillSpeechDisabled: true });
  assert.deepEqual(route, { streamService: null, textOnlyReason: 'generated_speech_still_not_configured' });
  assert.deepEqual(selectChatSpeechStream({ registeredSpeech: true, selected: null, acceptsSpeechStream: false, stillSpeechDisabled: true }), route);
  const f = fixture(); f.data.status = { dealerId: 'paow' };
  const result = await completeChatWithSpeech({ ...f.data, ...route });
  assert.deepEqual(result, { kind: 'generatedText', exactText: 'Hej.', speech: 'text-only', reason: 'generated_speech_still_not_configured' });
  // A configured still path keeps its contract: a missing stream is still an error.
  assert.throws(() => selectChatSpeechStream({ registeredSpeech: true, selected: wrapper, acceptsSpeechStream: true, stillSpeechDisabled: false }), /generated_speech_stream_required/);
  const stream = { prepare: async () => ({}) };
  assert.equal(selectChatSpeechStream({ registeredSpeech: true, selected: stream, acceptsSpeechStream: true, stillSpeechDisabled: true }).streamService, stream);
  // No dealer id is special-cased: an unregistered dealer never gets a still-image stream.
  for (const stillSpeechDisabled of [true, false]) assert.equal(selectChatSpeechStream({ registeredSpeech: false, selected: stream, acceptsSpeechStream: true, stillSpeechDisabled }).streamService, null);
});

// Parallel speech (7 Nov 2026): moving speech admits and submits its job while the model answers.
function warmFixture(decision) {
  const f = fixture(), calls = { prewarm: [], discard: [], prepare: [] };
  if (decision) f.data.decide = async () => decision;
  f.data.onTiming = () => {};
  f.data.streamService = {
    prewarm: async input => { calls.prewarm.push(input); await input.beforeCostly(); return true; },
    discardPrewarm: async key => { calls.discard.push(key); return true; },
    prepare: async input => { calls.prepare.push(input); await input.beforeCostly(); return { kind: 'moving-speech-stream' }; } };
  return { f, calls };
}
test('the question prewarms its own speech job before the model answers; a spoken answer hands it to prepare', async () => {
  const { f, calls } = warmFixture(), order = [];
  // The prewarm starts while the model is still working, not after it.
  const decide = f.data.decide; f.data.decide = async (...args) => { await new Promise(setImmediate); order.push(calls.prewarm.length ? 'model-after-prewarm' : 'model'); return decide(...args); };
  const result = await completeChatWithSpeech(f.data);
  assert.equal(result.speechStream.kind, 'moving-speech-stream');
  assert.deepEqual(order, ['model-after-prewarm']);
  const [warm] = calls.prewarm;
  assert.deepEqual({ dealerId: warm.dealerId, owner: warm.owner, requestId: warm.requestId }, { dealerId: 'paow', owner: 'session-one', requestId: 'request-one' });
  assert.equal(Object.hasOwn(warm, 'text'), false, 'the prewarm never carries text'); assert.equal(warm.onTiming, f.data.onTiming);
  assert.equal(calls.prepare.length, 1); assert.equal(calls.prepare[0].requestId, warm.requestId);
  await pauseTicks(); assert.deepEqual(calls.discard, [], 'a used prewarm is never discarded');
});
const pauseTicks = () => new Promise(resolve => setTimeout(resolve, 5));
for (const [name, change] of [['silence', { kind: 'silence' }], ['an empty answer', { kind: 'recordedLine' }]]) test(`${name} discards the prewarmed job`, async () => {
  const { f, calls } = warmFixture(change);
  await completeChatWithSpeech(f.data); await pauseTicks();
  assert.equal(calls.prepare.length, 0);
  assert.ok(calls.discard.length >= 1); assert.deepEqual(calls.discard[0], { dealerId: 'paow', owner: 'session-one', requestId: 'request-one' });
});
test('a round that moves during the model discards the prewarmed job and starts no paid speech', async () => {
  const { f, calls } = warmFixture(); let stale = false;
  f.data.readStatus = () => { if (stale) throw Error('stale-round'); };
  const decide = f.data.decide; f.data.decide = async (...args) => { stale = true; return decide(...args); };
  await assert.rejects(completeChatWithSpeech(f.data), /stale-round/); await pauseTicks();
  assert.equal(calls.prepare.length, 0); assert.ok(calls.discard.length >= 1);
});

// Latency (10 Nov 2026): after the text, the freshness check before prepare no longer waits for the prewarm's submit.
test('latency: after the text the freshness check runs beside the rest of the prewarm; prepare starts once both are done', async () => {
  const { f, calls } = warmFixture(), stages = []; let finishWarm; const warmDone = new Promise(resolve => { finishWarm = resolve; });
  f.data.streamService.prewarm = async input => { calls.prewarm.push(input); await warmDone; return true; };
  f.data.readStatus = stage => { stages.push(stage); };
  const reply = completeChatWithSpeech(f.data);
  for (let i = 0; i < 50 && stages.length < 3; i++) await new Promise(setImmediate);
  assert.deepEqual(stages, ['start', 'answer', 'speech'], 'the check ran while the prewarm was still submitting');
  assert.equal(calls.prepare.length, 0, 'prepare waits for the prewarm');
  finishWarm(); const result = await reply;
  assert.equal(calls.prepare.length, 1); assert.equal(result.speechStream.kind, 'moving-speech-stream');
});
test('latency: that check failing while the prewarm still runs stops the answer and discards the prewarm', async () => {
  const { f, calls } = warmFixture(); let finishWarm; const warmDone = new Promise(resolve => { finishWarm = resolve; });
  f.data.streamService.prewarm = async input => { calls.prewarm.push(input); await warmDone; return true; };
  let answered = false;
  f.data.readStatus = stage => { if (stage === 'answer') answered = true; else if (stage === 'speech' && answered) throw Error('stale-round'); };
  await assert.rejects(completeChatWithSpeech(f.data), /stale-round/);
  assert.equal(calls.prepare.length, 0); assert.ok(calls.discard.length >= 1, 'discarded at once, while it was still submitting');
  finishWarm(); await pauseTicks(); assert.ok(calls.discard.length >= 2, 'and again once it settled');
});
