import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as pause } from 'node:timers/promises';
import { createMovingSpeechRuntime, movingSpeechFailureReceipt, movingSpeechPreparationFailureReceipt } from '../../../services/game/speech/moving/moving-speech-runtime.mjs';
import { createMovingSpeechSourceSet } from '../../../services/game/speech/moving/moving-speech-bank.mjs';
import { MOVING_SPEECH_MAX_PCM_BYTES, movingSpeechPcmFrameCount } from '../../../services/game/speech/moving/moving-speech-timing.mjs';
import { validateMovingSpeechStream } from '../../../packages/presentation/runtime/moving-speech-player.mjs';
import { createRoomSpeechEvidence } from '../../../services/game/speech/moving/moving-speech-evidence.mjs';
import {DRAGAN_KEVIN_PROFILE} from '../../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';
import {dealerPersonaProfileView} from '../../../packages/presentation/contracts/dealer-chat-persona.mjs';
import {dealerPersonaRevision} from '../../../packages/director/engine.mjs';
import {committedOpeningTakeKey,createRoomDealReservations,movingDealTransitions,openingSpeechCue,predictOpeningEvents,prepareMovingDealPlan,preparedOpeningTakeKey} from '../../../services/game/speech/moving/moving-speech-deal-plan.mjs';
import {filmedDealSelection} from '../../../services/game/presentation/filmed-deal-selection.mjs';
import {createSharedRoomOpeningLine} from '../../../services/game/shared-room/shared-room-opening-line.mjs';
import {movingSpeechWarmPolicy} from '../../../services/game/speech/moving/moving-speech-warm-policy.mjs';
import { safeChildDiagnosticLine } from '../../../ops/cloud/child-diagnostics.mjs';

const { WebSocket } = createRequire(new URL('../../../services/game/package.json', import.meta.url))('ws');
const digest = bytes => createHash('sha256').update(bytes).digest('hex'), h = 'a'.repeat(64), sessionId = '1'.repeat(32);
const videoId = '11111111-1111-1111-1111-111111111111', origin = 'https://fixture.example';
const record = (extension, type, bytes) => ({ provider: 'vercel-blob',
  pathname: `croupier/media/dealers/dragan/runtime/moving-bank/${videoId}/${digest(bytes)}.${extension}`,
  contentType: type, size: bytes.length, sha256: digest(bytes) });
async function until(check) { for (let i = 0; i < 100; i++) { if (check()) return; await pause(5); } assert.fail('runtime fixture did not settle'); }
// The single-dealer fixture is one lane of the per-dealer runtime.
const oneLane = ({ bank, sessions, admissionCheck, ...options }) => ({ ...options, lanes: [{ bank, sessions, admissionCheck }] });
const idleClassification=dealerId=>({dealerId,eventId:'idle.ready',kind:'idle',role:'standard',label:'Idle',notes:'',situation:''});
const idleProject=(dealerId,id,durationMs=1000)=>({dealers:[{id:dealerId}],
  dealerIdlePolicies:[{dealerId,policy:{schemaVersion:1,familyId:dealerId+'/idle.ready/ready',
    base:[{videoId:id,weight:100,durationMs}],variants:[]}}],
  lines:[{dealerId,eventId:'idle.ready',baselineVariantId:dealerId+'.idle.ready.standard',
    variants:[{id:dealerId+'.idle.ready.standard',triggerIds:[],videoGenerationId:id}]}]});

async function setup(t, options = {}) {
  const original = Buffer.from('synthetic-original'), pcm = options.pcm ?? Buffer.alloc(36000, 1), trace = [], sockets = [], failures = [], preparationFailures = [], timings = [];
  const preloadEvents = [];
  const dealClips=options.deal?DRAGAN_KEVIN_PROFILE.takes.map((take,i)=>({videoId:`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,
    sha256:take.sha256,bytes:100+i,fps:24,frameCount:take.frames,width:1080,height:1920})):[];
  // shoe: the dealer's saved shoe transitions (the slot standards of transition.shoe), published as the table reads them.
  // bankShoeClips false: the bank was built before it held them (talbank-sources.mjs before 10 Nov 2026).
  const shoeClips=options.shoe?['to-shoe','from-shoe'].map((situation,i)=>({situation,videoId:`00000000-0000-4000-9000-${String(i+1).padStart(12,'0')}`,
    sha256:String(i+1).repeat(64),bytes:900+i,fps:24,frameCount:24+i,width:1080,height:1920})):[];
  const bankClip=({situation:_situation,...clip})=>clip;
  // bankDealClips false: the bank lacks the deal takes the publication has (an opening line falls back to goodluck).
  const sourceSet = createMovingSpeechSourceSet({ dealerId: 'dragan', clips: [...(options.bankDealClips === false ? [] : dealClips),
    ...(options.bankShoeClips === false ? [] : shoeClips.map(bankClip)),{ videoId, sha256: digest(original), bytes: original.length,
    fps: 24, frameCount: 24, width: 1080, height: 1920 }], rest: { videoId, frame: 7 } });
  const bank = { schemaVersion: 1, sourceSet, archive: record('bin', 'application/octet-stream', Buffer.from('bank')),
    receipt: record('json', 'application/json', Buffer.from('{}')) };
  const registry = { videos: [...dealClips.map(c=>({id:c.videoId,dealer:'dragan',sha256:c.sha256,bytes:c.bytes,size:c.bytes,available:true,
    storage:'private-blob',contentType:'video/mp4',classification:{dealerId:'dragan',kind:'action'}})),
    ...shoeClips.map(c=>({id:c.videoId,dealer:'dragan',sha256:c.sha256,bytes:c.bytes,size:c.bytes,available:true,storage:'private-blob',contentType:'video/mp4',
      classification:{dealerId:'dragan',eventId:'transition.shoe',situation:c.situation,kind:'action',role:'standard',label:c.situation,notes:''}})),
    { id: videoId, dealer: 'dragan', sha256: digest(original), bytes: original.length,
    available: true, storage: 'private-blob', contentType: 'video/mp4', classification: idleClassification('dragan') }] };
  const state = { projectRevision: 1, profileChanged: false, now: Date.now(), cancelled: 0, dispatched: 0, reads: 0, chunks: 0 };
  state.receipt={version:7,payload:JSON.stringify([{type:'deal',to:'box',box:3,shoeDraw:1},{type:'deal',to:'dealer',faceDown:false,shoeDraw:2},
    {type:'deal',to:'box',box:3,shoeDraw:3},{type:'deal',to:'dealer',faceDown:true,shoeDraw:4}])};
  const evidence = () => ({ projectRevision: state.projectRevision, mediaReferences: [{ id: videoId, sha256: digest(original) }],
    frozenContext: { schemaVersion: 3, context: { dealerId: 'dragan' }, dealer: { id: 'dragan' },
      project:{...idleProject('dragan',videoId,state.idleDurationMs),lines:[...idleProject('dragan',videoId).lines,
        {dealerId:'dragan',variants:(options.dealLines===false?[]:dealClips).map(c=>({videoGenerationId:c.videoId}))},
        ...(shoeClips.length?[{dealerId:'dragan',eventId:'transition.shoe',baselineVariantId:'dragan.transition.shoe.baseline',
          variants:[{id:'dragan.transition.shoe.baseline',videoGenerationId:null},
            ...shoeClips.map(c=>({id:`dragan.transition.shoe.slot.${c.situation}`,videoGenerationId:c.videoId}))]}]:[])]},inventory:registry,
      records: [...registry.videos.filter(v=>v.id!==videoId),{ id: videoId,
      sha256: digest(original), size: original.length, contentType: 'video/mp4', classification: idleClassification('dragan') }] } });
  let runtime, admitted;
  const server = createServer(async (req, res) => { if (!await runtime.handleHttp(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, address = base.replace('http:', 'ws:') + '/moving-speech-stream';
  runtime = createMovingSpeechRuntime(oneLane({ server, origin, bank, releaseSha256: h, ticketSecret: 'fixture-only'.repeat(4), now: () => state.now,
    connectionMs: options.connectionMs ?? 15000, admissionCheck:options.admissionCheck,
    streamCheckIntervalMs: options.streamCheckIntervalMs,
    onCleanupError:()=>trace.push('cleanup-recovery'),
    onStreamFailure:receipt=>{failures.push(receipt);return options.onStreamFailure?.(receipt);},
    onStreamTiming:receipt=>{timings.push(receipt);},
    onPreparationFailure:receipt=>{preparationFailures.push(receipt);return options.onPreparationFailure?.(receipt);},
    onPreload:event=>{preloadEvents.push(event);},
    // A preload's evidence (server.mjs readBankEvidence): the bank's rows and the project revision, no table's publication.
    ...(options.bankEvidence===false?{}:{readBankEvidence:async(_bank,evidenceOptions)=>{state.bankReads=(state.bankReads??0)+1;evidenceOptions?.signal?.throwIfAborted();
      const {projectRevision,mediaReferences}=evidence();return {projectRevision,mediaReferences};}}),
    resolveOwner: async req => req.headers.cookie === 'owner=one' ? 'owner-one' : 'other-owner',
    readEvidence: async (context,_mediaId,_bank,evidenceOptions) => { state.reads++; (state.contexts??=[]).push(context); (state.evidenceSignals??=[]).push(evidenceOptions?.signal); const snapshot=evidence(); await options.onEvidence?.(state,snapshot); return snapshot; }, readRegistry: async () => registry,
    readPresentation:async()=>{state.presentationReads=(state.presentationReads??0)+1;const snapshot=state.receipt;await options.onPresentation?.(state);return snapshot;},publicVideo:(_context,id)=>({id,sha256:registry.videos.find(v=>v.id===id).sha256,src:'/api/presentation/registered-video/fixture/'+id}),
    readRest: async () => new Response(original, { headers: { 'content-type': 'video/mp4', 'content-length': String(original.length), 'cache-control': 'private, no-store' } }),
    bankRead: options.bankRead ?? (async () => assert.fail('runtime fixture must never download bank bytes')),
    dealerRuntime: { async prepareMoving(input) {
      assert.equal(input.dealerId,'dragan'); assert.deepEqual(input.sourceSet,sourceSet);
      // As dealer-speech-runtime.mjs (prepareProfile): the caller's check before anything of the voice.
      await input.beforeCostly();
      await options.onPrepare?.(input,state);
      trace.push('voice-prepared'); return { profileRevision: h, compositing: null,
        // As dealer-speech-runtime.mjs: the voice's freshness runs the beforeCostly it was prepared with first.
        async assertFresh() { await input.beforeCostly(); if (state.profileChanged) throw Error('generated_speech_profile_changed'); },
        async *source({ beforeCostly, signal }) { trace.push('tts'); await beforeCostly(); signal.throwIfAborted();
          await options.onTts?.(state);
          for (const chunk of options.pcmChunks ?? [pcm]) { options.onTtsChunk?.(chunk); yield chunk; } },
      };
    } },
    sessions: { async admit(args) {
      trace.push('admit'); admitted = args; await options.onAdmit?.(args,state); await args.beforeCostly();
      // dedupe: the journal refuses a second reservation for one owner and request id.
      if (options.dedupe) { const key = args.ownerHash + '/' + args.requestId; if ((state.requests ??= new Set()).has(key)) throw Object.assign(Error('generated_speech_request_already_attempted'), { code: 'generated_speech_request_already_attempted' }); state.requests.add(key); }
      // busy: the real session's one-attempt-per-dealer rule (generated_speech_session_busy).
      if (options.busy && state.active) throw Object.assign(Error('generated_speech_session_busy'), { code: 'generated_speech_session_busy', statusCode: 429 });
      state.active = (state.active ?? 0) + 1;
      const id = options.uniqueSessions ? (state.sessions = (state.sessions ?? 0) + 1).toString(16).padStart(32, '0') : sessionId;
      const binding = { ...args.binding, schemaVersion: 1, sessionId: id, attemptId: 'attempt-1', nonce: '2'.repeat(64) };
      // finalized: onFinalize (as the real transport) ended the session inside dispatch; its later cancel frees nothing.
      let finalized = false;
      return { sessionId: id, binding, warm: options.warm === true, async assertCurrent(admissionOptions){await options.assertSessionCurrent?.(state,admissionOptions);},
        ...(options.sessionTimings ? { timings: options.sessionTimings } : {}),
        async submit() { trace.push('submit'); await options.onSubmit?.(state); state.submitting=true;
          try {await args.beforeCostly();} finally {state.submitting=false;} },
        async ready() { trace.push('ready'); await options.onReady?.(state); }, handleUpgrade() { return false; },
        // cancelResult: what the real session's finalize answers ({released, status, cancel: 'worker' | 'provider'}).
        async cancel() { trace.push('cancel'); state.cancelled++; if(options.cancelFails)throw Error('journal_unavailable');
          await options.onCancel?.(state); if (!finalized) state.active--; return options.cancelResult?.(state); },
        async dispatch(input, { onChunk }) {
          state.dispatched++; trace.push('dispatch');
          for (let from = 0; from < input.plan.timeline.length; from += 12) {
            const n = Math.min(12, input.plan.timeline.length - from);
            // transportSignal: the real transport's own signal (moving-speech-transport.mjs onChunk's third argument);
            // checkedAt(state): when the transport's last passed check started (its third argument too).
            await onChunk({ t: 'lapp', id: input.plan.start.id, del: from / 12, fran: from,
              rutor: input.plan.timeline.slice(from,from+n).map(row => ({ tagning: row.take, ruta: row.frame, rect: [1, 2, 30, 40] })) }, Buffer.from([n, 0, 1, 9]),
              options.transportSignal || options.checkedAt ? { ...(options.transportSignal ? { signal: options.transportSignal } : {}),
                ...(options.checkedAt ? { checkedAt: options.checkedAt(state) } : {}) } : undefined);
            state.chunks++;
            await options.afterChunk?.(state,args.signal);
            // A worker's own pace between chunks (the real one renders >= 30 frames/s).
            if (options.chunkDelayMs) await pause(options.chunkDelayMs);
          }
          state.producerDone=true;
          // onFinalize: as the real transport (finish('complete') after the worker's done), the session's finalize runs
          // inside dispatch, and the session answers every admission busy until it has ended.
          if (options.onFinalize) { await options.onFinalize(state); finalized = true; state.active--; }
        },
      };
    } },
  }));
  t.after(async () => { for (const socket of sockets) socket.terminate(); await runtime.close(); await new Promise(resolve => server.close(resolve)); });
  const input = { owner: 'owner-one', playerId: 'player-one', requestId: 'request-1', dealerId: 'dragan', text: 'Hej Jakob.',
    context: { dealerId: 'dragan' }, beforeCostly: async () => { trace.push('guard'); await options.beforeCostly?.(state); } };
  if(options.deal){input.presentationVersion=7;input.sessionRevision='browser-1';input.context={operatorSlug:'test',roomId:'one',packageRevision:1,dealerId:'dragan'};
    runtime.observeCommitted({playerId:input.playerId,command:{op:'start',dealer:'dragan'},view:{version:7},
      session:{movingSpeech:{ownerHash:digest(input.owner),context:input.context,sessionRevision:input.sessionRevision}}});}
  const connect = (descriptor, overrides = {}) => {
    const socket = new WebSocket(overrides.url ?? address, overrides.protocols ?? ['moving-v1', `ticket.${descriptor.ticket}`],
      { headers: { origin, cookie: 'owner=one', ...overrides.headers } });
    const messages = [], close = new Promise(resolve => socket.once('close', (code, reason) => resolve({ code, reason: reason.toString() })));
    socket.on('message', (data, binary) => messages.push(binary ? Buffer.from(data) : JSON.parse(data.toString())));
    socket.on('error', () => {}); sockets.push(socket);
    const opened = new Promise(resolve => {
      socket.once('open', () => resolve({ status: 101 }));
      socket.once('unexpected-response', (_req, res) => { res.resume(); resolve({ status: res.statusCode }); });
      socket.once('error', error => resolve({ error }));
    });
    return { socket, messages, opened, close, send: value => socket.send(JSON.stringify(value)),
      async played(){await until(()=>messages.some(m=>m.t==='done'));socket.send(JSON.stringify({t:'played',id:messages[0].plan.start.id}));} };
  };
  return { runtime, state, evidence, input, trace, failures, preparationFailures, preloadEvents, timings, original, pcm, registry, base, address, sourceSet, connect,
    prepare: overrides => runtime.prepare({ ...input, ...overrides }), get admitted() { return admitted; } };
}

test('preparation receipts allowlist codes and redact exceptions, phases and invalid identifiers', () => {
  const secret='https://private.example/?ticket=secret';
  const base={phase:'admission',requestId:'request-1',streamId:sessionId};
  // cause (10 Nov 2026, as the stream receipt): the original code behind the allowlisted one when it is our own identifier.
  const expected=(code,cause=code)=>({event:'moving_speech_preparation_failed',code,cause,...base});
  const error=Object.assign(Error(secret),{code:'generated_speech_moving_capacity_unverified',stack:secret,cause:{token:secret}});
  assert.deepEqual(movingSpeechPreparationFailureReceipt({...base,error}),expected(error.code));
  assert.deepEqual(movingSpeechPreparationFailureReceipt({...base,error:Error('generated_speech_voice_unavailable')}),expected('generated_speech_voice_unavailable'));
  assert.deepEqual(movingSpeechPreparationFailureReceipt({...base,error:new DOMException(secret,'AbortError')}),expected('moving_speech_cancelled',null));
  assert.deepEqual(movingSpeechPreparationFailureReceipt({...base,error:Object.assign(Error(secret),{code:'moving_speech_publication_changed'})}),expected('moving_speech_publication_changed'));
  assert.deepEqual(movingSpeechPreparationFailureReceipt({...base,error:Object.assign(Error(secret),{code:'stale_round_revision'})}),expected('stale_round_revision'));
  // The room chat's own codes outside the allowlist stay generic in code and are named in cause (code first, then message).
  for(const [error,cause] of [[Object.assign(Error(secret),{code:'shared_room_chat_member_changed'}),'shared_room_chat_member_changed'],
    [Object.assign(Error('shared_room_chat_cancelled'),{code:'ECONNRESET'}),'shared_room_chat_cancelled'],[Error('moving_speech_owner_changed'),'moving_speech_owner_changed']])
    assert.deepEqual(movingSpeechPreparationFailureReceipt({...base,error}),expected('moving_speech_unavailable',cause));
  for(const error of [Error(secret),{code:'generated_speech_voice_unavailable '+secret,message:secret},
    {get code(){throw Error(secret);}},secret,null,{code:'provider-private-token',message:'Bearer x'},Error('ab'),Error('_x_y'),Error('x'.repeat(82))]){
    assert.deepEqual(movingSpeechPreparationFailureReceipt({...base,error}),expected('moving_speech_unavailable',null));
  }
  for(const invalid of [secret,'x'.repeat(129),sessionId+'\n',{},undefined]){
    assert.deepEqual(movingSpeechPreparationFailureReceipt({error,phase:invalid,requestId:invalid,streamId:invalid}),
      {event:'moving_speech_preparation_failed',code:error.code,cause:error.code,phase:'unknown',requestId:null,streamId:null});
  }
});

test('voice and admission failures log once before TTS/submit and preserve the original error',async t=>{
  for(const [code,hook,phase] of [
    ['generated_speech_voice_unavailable','onPrepare','profile-voice'],
    ['generated_speech_profile_not_enabled','onPrepare','profile-voice'],
    ['generated_speech_moving_reference_unavailable','onPrepare','profile-voice'],
    ['generated_speech_moving_capacity_unverified','onAdmit','admission'],
    ['generated_speech_total_budget_exhausted','onAdmit','admission'],
    ['generated_speech_recovery_required','onAdmit','admission'],
  ]){
    const error=Object.assign(Error('private upstream detail'),{code}),seen=[];
    const f=await setup(t,{[hook]:async input=>{seen.push(input.signal);throw error;}});
    await assert.rejects(f.prepare(),actual=>actual===error);
    assert.deepEqual(f.preparationFailures,[{event:'moving_speech_preparation_failed',code,cause:code,phase,streamId:null,requestId:f.input.requestId}]);
    assert.equal(seen[0].aborted,true);
    assert.equal(f.trace.includes('submit'),false);assert.equal(f.trace.includes('tts'),false);
    assert.equal(f.state.dispatched,0);assert.equal(f.state.cancelled,0);
  }
});

test('unknown preparation errors are generic in diagnostics, without replacing the exception',async t=>{
  const error=Object.assign(Error('private utterance'),{code:'provider-private-token',url:'https://private.example'});
  const f=await setup(t,{onAdmit:()=>{throw error;}});
  await assert.rejects(f.prepare(),actual=>actual===error);
  assert.deepEqual(f.preparationFailures,[{event:'moving_speech_preparation_failed',code:'moving_speech_unavailable',cause:null,phase:'admission',streamId:null,requestId:f.input.requestId}]);
  assert.equal(f.admitted.signal.aborted,true);assert.equal(f.trace.includes('submit'),false);
});

// 10 Nov 2026: a room question's own code behind a generic preparation failure is named in the engine log only.
test('a preparation failure names its own code as cause, and the rejected error is the original one, unchanged',async t=>{
  const error=Object.assign(Error('private spoken text'),{code:'shared_room_chat_member_changed'});
  const f=await setup(t,{onReady:()=>{throw error;}});
  const room=Object.freeze({operatorSlug:'kasino',roomId:'room-a',packageRevision:2,dealerId:'dragan'});
  await assert.rejects(f.runtime.forContext(room,undefined,'s-room',{room:true}).prepare({...f.input,context:undefined}),actual=>actual===error&&!Object.hasOwn(actual,'cause'));
  assert.deepEqual(f.preparationFailures,[{event:'moving_speech_preparation_failed',code:'moving_speech_unavailable',
    cause:'shared_room_chat_member_changed',phase:'worker-ready',streamId:sessionId,requestId:f.input.requestId}]);
  assert.equal(f.trace.includes('tts'),false);assert.equal(f.state.dispatched,0);assert.equal(f.state.cancelled,1);
});

test('throwing, rejecting or pending preparation loggers cannot prevent cancellation or replace the first failure',async t=>{
  for(const onPreparationFailure of [()=>{throw Error('logger unavailable');},()=>Promise.reject(Error('logger unavailable')),()=>new Promise(()=>{})]){
    const error=Error('moving_worker_read_timeout');
    const f=await setup(t,{onReady:()=>{throw error;},onPreparationFailure,cancelFails:true});
    await assert.rejects(f.prepare(),actual=>actual===error);
    assert.equal(f.state.cancelled,1);assert.equal(f.admitted.signal.aborted,true);
    assert.equal(f.trace.includes('cleanup-recovery'),true);assert.equal(f.trace.includes('tts'),false);
    assert.deepEqual(f.preparationFailures,[{event:'moving_speech_preparation_failed',code:error.message,cause:error.message,phase:'worker-ready',streamId:sessionId,requestId:f.input.requestId}]);
  }
});

test('bank-ready admission precedes TTS; exact descriptor and plan survive real HTTP/WS credit flow and graceful done', async t => {
  const f = await setup(t), d = await f.prepare();
  assert.ok(f.trace.indexOf('admit') < f.trace.indexOf('submit')); assert.ok(f.trace.indexOf('ready') < f.trace.indexOf('tts'));
  assert.equal((await validateMovingSpeechStream(d, { dealerId: 'dragan', requestId: f.input.requestId, exactText: f.input.text, now: f.state.now })).id, sessionId);
  assert.equal(f.admitted.ownerHash, digest('owner-one'));
  const rest = await fetch(f.base + `/api/moving-speech/${d.id}/rest`, { headers: { cookie: 'owner=one' } });
  assert.equal(rest.status, 200); assert.deepEqual(Buffer.from(await rest.arrayBuffer()), f.original);
  const client = f.connect(d); assert.equal((await client.opened).status, 101);
  await until(() => client.messages.length === 3);
  const [ready, pcmMeta, pcm] = client.messages;
  assert.equal(ready.rest.sourceFrame, 7); assert.ok(ready.plan.timeline.every((r,k) => r.take === 'clip-'+videoId && r.frame === k%24 && r.sourceSha256 === digest(f.original)));
  assert.equal(d.sequenceKind,'idle');assert.equal(d.sequenceSha256,digest(JSON.stringify(ready.sequence)));
  assert.equal(ready.sequence.frames.length,48);assert.equal(ready.sequence.steps[0].end,48);
  assert.deepEqual(pcmMeta, { t: 'pcm', id: d.id, byteLength: f.pcm.length }); assert.deepEqual(pcm, f.pcm);
  assert.equal(ready.plan.binding.audioSha256, digest(pcm)); assert.equal(f.state.chunks, 0);
  client.send({ t: 'credit', id: ready.plan.start.id, frames: 24 }); await until(() => f.state.chunks === 2);
  assert.equal(client.messages.filter(x => x.t === 'done').length, 0);
  client.send({ t: 'credit', id: ready.plan.start.id, frames: 12 });
  await client.played(); assert.equal((await client.close).code, 1000);
  assert.deepEqual(client.messages.at(-1), { t: 'done', id: ready.plan.start.id, frames: 36 });
  assert.equal(f.state.chunks, 3); assert.equal(f.state.cancelled, 1);
  assert.deepEqual(f.failures, []);
});

test('a shared-room context is accepted without presentationVersion: published idle speech, no deal reservation', async t => {
  const f = await setup(t), room = Object.freeze({ operatorSlug: 'kasino', roomId: 'room-a', packageRevision: 2, dealerId: 'dragan' });
  const d = await f.runtime.forContext(room, undefined, 's-room').prepare({ ...f.input, context: undefined, owner: 'player-' + 'f'.repeat(64) });
  assert.equal(d.kind, 'moving-speech-stream'); assert.equal(Object.hasOwn(d, 'presentationVersion'), false);
  assert.ok(f.state.contexts.length > 0 && f.state.contexts.every(context => context === room), 'evidence is read with the room context');
  assert.equal(f.state.presentationReads ?? 0, 0, 'no solo deal plan is read');
  assert.doesNotThrow(() => f.runtime.normalPresentation(f.input.playerId, 7), 'no deal reservation was taken');
  assert.equal(f.admitted.ownerHash, digest('player-' + 'f'.repeat(64)));
  // A context naming another dealer never reaches voice, publication or admission.
  const other = await setup(t);
  await assert.rejects(other.runtime.forContext({ ...room, dealerId: 'paow' }, undefined, 's-room').prepare(other.input), error => error.code === 'moving_speech_input');
  assert.deepEqual(other.trace, []); assert.equal(other.state.reads, 0);
});

test('room played ACK carries exact server transcript and frozen persona into the authenticated transaction port',async t=>{
  const profile=dealerPersonaProfileView({id:'dragan'}).profile,receipts=[];
  const room={operatorSlug:'kasino',roomId:'room-a',packageRevision:2,dealerId:'dragan'};
  const playbackScope={operatorId:'operator-a',configVersion:'room-config-00000000-0000-4000-8000-000000000001',personaRevision:dealerPersonaRevision('Dragan',profile)};
  const f=await setup(t,{onEvidence:(_state,evidence)=>{
    const project=evidence.frozenContext.project;
    Object.assign(project.dealers[0],{label:'Dragan',personaProfile:profile});
    project.triggers=[{id:'spoken-phrase',path:'context.chat.playedDealerPhrases',op:'includes',value:'Ulf Lundell'}];
    project.lines[0].variants.push({id:'dragan.idle.ready.alternative',triggerIds:['spoken-phrase'],videoGenerationId:videoId});
  }});
  const service=f.runtime.forContext(room,undefined,'s-room',{room:true,playbackScope,onPlayed:async evidence=>{receipts.push(evidence);return{accepted:true,reason:'recorded'};}});
  const descriptor=await service.prepare({...f.input,context:undefined,text:'ULF LUNDELL'});
  await until(()=>f.state.chunks===3);assert.equal(receipts.length,0);
  const client=f.connect(descriptor);await client.opened;await until(()=>client.messages.some(message=>message.t==='ready'));
  client.send({t:'credit',id:client.messages[0].plan.start.id,frames:36});await client.played();
  assert.equal((await client.close).code,1000);assert.equal(receipts.length,1);
  assert.equal(receipts[0].eventId,descriptor.id);assert.equal(receipts[0].textSha256,digest('ULF LUNDELL'));
  assert.deepEqual(receipts[0].triggerIds,['spoken-phrase']);assert.deepEqual(receipts[0].scope,{...room,...playbackScope});
});

test('room answer (PR 4): TTS starts after submit, in parallel with worker ready; one dispatch feeds the asker and another listener alike', async t => {
  const f = await setup(t, { warm: true }), room = Object.freeze({ operatorSlug: 'kasino', roomId: 'room-a', packageRevision: 2, dealerId: 'dragan' });
  const service = f.runtime.forContext(room, undefined, 's-room', { room: true });
  const d = await service.prepare({ ...f.input, context: undefined });
  assert.deepEqual(f.trace.filter(x => ['admit', 'submit', 'tts'].includes(x)).slice(0, 3), ['admit', 'submit', 'tts']);
  await until(() => f.state.chunks === 3);
  assert.equal(f.state.dispatched, 1, 'the worker streams into the relay without waiting for a listener');
  const other = service.issue(d, { owner: 'other-owner', playerId: 'player-two' });
  assert.notEqual(other.ticket, d.ticket);
  for (const descriptor of [d, other]) assert.equal((await validateMovingSpeechStream(descriptor, { dealerId: 'dragan', requestId: f.input.requestId, exactText: f.input.text, now: f.state.now })).id, d.id);
  assert.equal((await f.connect(other).opened).status, 403, 'the asker\'s session cannot redeem another listener\'s ticket');
  const second = service.issue(d, { owner: 'other-owner', playerId: 'player-two' });
  const asker = f.connect(d), listener = f.connect(second, { headers: { cookie: 'owner=two' } });
  assert.equal((await asker.opened).status, 101); assert.equal((await listener.opened).status, 101);
  const rest = await fetch(f.base + `/api/moving-speech/${d.id}/rest`, { headers: { cookie: 'owner=two' } });
  assert.equal(rest.status, 200); assert.deepEqual(Buffer.from(await rest.arrayBuffer()), f.original);
  await until(() => asker.messages.length === 3 && listener.messages.length === 3);
  const ready=asker.messages[0];
  assert.equal(d.sequenceKind,'idle');assert.equal(Object.hasOwn(d,'presentationVersion'),false);
  assert.equal(d.sequenceSha256,digest(JSON.stringify(ready.sequence)));
  assert.ok(ready.plan.timeline.every((row,k)=>row.take===ready.sequence.frames[k].take&&row.frame===ready.sequence.frames[k].frame
    &&row.sourceSha256===ready.sequence.frames[k].sourceSha256));
  assert.equal(ready.sequence.frames.length,48,'the final complete original cycle outlasts the 36 generated frames');
  for (const client of [asker, listener]) client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 36 });
  await asker.played(); await listener.played();
  assert.equal((await asker.close).code, 1000); assert.equal((await listener.close).code, 1000);
  assert.deepEqual(listener.messages, asker.messages); assert.deepEqual(asker.messages.at(-1), { t: 'done', id: asker.messages[0].plan.start.id, frames: 36 });
  assert.equal(f.state.dispatched, 1); assert.equal(f.state.cancelled, 1, 'the GPU session is released once its output is buffered');
  // A refused admission still never starts TTS in a room.
  const refused = await setup(t, { onAdmit: () => { throw Error('generated_speech_total_budget_exhausted'); } });
  await assert.rejects(refused.runtime.forContext(room, undefined, 's-room', { room: true }).prepare({ ...refused.input, context: undefined }));
  assert.equal(refused.trace.includes('tts'), false);
});

test('missing or changed frozen idle authority fails before admission or before any audio/frame dispatch',async t=>{
  for(const change of [snapshot=>snapshot.frozenContext.project.dealerIdlePolicies=[],
    snapshot=>snapshot.frozenContext.records[0].sha256='b'.repeat(64),
    snapshot=>snapshot.frozenContext.project.lines[0].variants[0].videoGenerationId='22222222-2222-4222-8222-222222222222']){
    const f=await setup(t,{onEvidence:(_state,snapshot)=>change(snapshot)});
    await assert.rejects(f.prepare(),/moving_idle_source_mismatch/);
    assert.equal(f.trace.includes('admit'),false);assert.equal(f.trace.includes('tts'),false);assert.equal(f.state.dispatched,0);
  }
  const policy=await setup(t,{onTts:state=>{state.idleDurationMs=2000;}});
  await assert.rejects(policy.prepare(),/moving_speech_context_changed/);
  assert.equal(policy.state.dispatched,0);assert.equal(policy.state.cancelled,1);
  // A changed source after chunk 1: chunk 2's background check finds it; chunk 2 is already out, nothing after it.
  const source=await setup(t,{streamCheckIntervalMs:0,onEvidence:(state,snapshot)=>{if(state.chunks>0)snapshot.frozenContext.records[0].sha256='b'.repeat(64);}});
  const d=await source.prepare(),client=source.connect(d);await client.opened;
  await until(()=>client.messages.length===3);client.send({t:'credit',id:client.messages[0].plan.start.id,frames:36});
  await client.close;
  assert.equal(source.state.chunks,2);assert.equal(client.messages.some(m=>m.t==='done'),false);
  assert.deepEqual(client.messages.at(-1),{t:'error',code:'moving_speech_unavailable'});
  // The idle source check's own code is not a stream code: the receipt stays generic and names it as cause.
  assert.deepEqual(source.failures,[{event:'moving_speech_stream_interrupted',code:'moving_speech_unavailable',cause:'moving_idle_source_mismatch',
    phase:'chunk-current',streamId:d.id,requestId:source.input.requestId}]);
});

test('maximum PCM prepares 600 frames; the next sample stops TTS consumption before render dispatch', async t => {
  const f = await setup(t, { pcm: Buffer.alloc(MOVING_SPEECH_MAX_PCM_BYTES, 1) });
  const descriptor = await f.prepare(), client = f.connect(descriptor);
  assert.equal((await client.opened).status, 101);
  await until(() => client.messages.length === 3);
  assert.equal(client.messages[0].plan.timeline.length, 600);
  assert.deepEqual(client.messages[2], f.pcm);
  client.socket.close(); await client.close;

  let consumed = 0;
  const tooLong = await setup(t, { pcmChunks: [Buffer.alloc(MOVING_SPEECH_MAX_PCM_BYTES), Buffer.alloc(2), Buffer.alloc(2)],
    onTtsChunk: () => consumed++ });
  await assert.rejects(tooLong.prepare(), /moving_speech_audio_limit/);
  assert.equal(consumed, 2, 'stop reading at the first overflowing sample');
  assert.equal(tooLong.state.dispatched, 0, 'no PCM/plan dispatched to GPU rendering');
  assert.equal(tooLong.state.cancelled, 1);
  assert.equal(tooLong.admitted.signal.aborted, true);
  assert.deepEqual(tooLong.preparationFailures, [{event:'moving_speech_preparation_failed',code:'moving_speech_audio_limit',
    cause:'moving_speech_audio_limit',phase:'voice',streamId:sessionId,requestId:tooLong.input.requestId}]);
});

test('server interruption receipts allow only known reasons and valid correlation fields', () => {
  const secret = 'https://user:secret@fixture.example/?token=secret&ticket=secret\nspoken private text';
  const base = {phase:'dispatch',streamId:sessionId,requestId:'request-1'};
  // cause (10 Nov 2026): the original code behind the allowlisted one when it has our own shape, else null.
  const expected = (code, cause = code) => ({event:'moving_speech_stream_interrupted',code,cause,...base});
  assert.deepEqual(movingSpeechFailureReceipt({...base,error:Object.assign(Error(secret),
    {code:'moving_worker_read_timeout',stack:secret,cause:{token:secret},ticket:secret})}),expected('moving_worker_read_timeout'));
  assert.deepEqual(movingSpeechFailureReceipt({...base,error:Error('moving_worker_incomplete_result')}),expected('moving_worker_incomplete_result'));
  assert.deepEqual(movingSpeechFailureReceipt({...base,error:Object.assign(Error(secret),{code:'moving_speech_publication_changed'})}),expected('moving_speech_publication_changed'));
  assert.deepEqual(movingSpeechFailureReceipt({...base,error:new DOMException(secret,'AbortError')}),expected('moving_speech_cancelled',null));
  let reads = 0;
  assert.deepEqual(movingSpeechFailureReceipt({...base,error:{get code(){return reads++ ? secret : 'moving_worker_read_timeout';}}}),expected('moving_worker_read_timeout'));
  // A code outside the allowlist stays generic in code; cause names it when it is ours (journal, drift, transport and,
  // 10 Nov 2026, any identifier: the room chat's stale_round_revision and shared_room_chat_* codes).
  for (const error of [Object.assign(Error(secret),{code:'generated_speech_moving_session_inactive'}),Error('drift_not_admitting'),
    Error('moving_speech_authorization_timeout'),Object.assign(Error('moving_idle_source_mismatch'),{code:'ECONNRESET'}),
    Object.assign(Error(secret),{code:'stale_round_revision'}),Object.assign(Error(secret),{code:'shared_room_chat_member_changed'}),Error('speech_moving_x')]) {
    const original = /^[a-z]/.test(error.code ?? '') ? error.code : error.message;
    assert.deepEqual(movingSpeechFailureReceipt({...base,error}),expected('moving_speech_unavailable',original));
  }
  for (const error of [Error(secret),{code:'moving_worker_read_timeout '+secret,message:secret},secret,null,
    {get code(){throw Error(secret);}},Error('moving_'+'x'.repeat(75)),Error('Moving_worker_read_timeout'),Error('ab'),Error('9_moving'),
    Error('moving-x'),{code:'moving_x\n',message:'drift x'}]) {
    assert.deepEqual(movingSpeechFailureReceipt({...base,error}),expected('moving_speech_unavailable',null));
  }
  for (const invalid of [secret,'x'.repeat(129),sessionId+'\n',{},undefined]) {
    assert.deepEqual(movingSpeechFailureReceipt({error:Error(secret),phase:invalid,streamId:invalid,requestId:invalid}),
      {event:'moving_speech_stream_interrupted',code:'moving_speech_unavailable',cause:null,phase:'unknown',streamId:null,requestId:null});
  }
});

test('partial stream failure logs the server cause once and preserves generic client error and cleanup', async t => {
  for (const kind of ['known','ours','foreign']) {
    const f = await setup(t,{afterChunk:()=>{throw kind === 'known' ? Error('moving_worker_incomplete_result')
      : kind === 'ours' ? Object.assign(Error('private spoken text'),{code:'generated_speech_moving_session_inactive',url:'https://private.example'})
      : Object.assign(Error('private spoken text'),{code:'provider-secret',token:'secret',url:'https://private.example'});}});
    const d = await f.prepare(), client = f.connect(d); await client.opened;
    await until(()=>client.messages.length===3);
    client.send({t:'credit',id:client.messages[0].plan.start.id,frames:12}); await client.close;
    assert.equal(f.state.chunks,1); assert.equal(f.state.cancelled,1);
    assert.deepEqual(f.failures,[{event:'moving_speech_stream_interrupted',code:kind==='known'?'moving_worker_incomplete_result':'moving_speech_unavailable',
      cause:{known:'moving_worker_incomplete_result',ours:'generated_speech_moving_session_inactive',foreign:null}[kind],
      phase:'dispatch',streamId:d.id,requestId:f.input.requestId}]);
    assert.equal(client.messages.filter(m=>m.t==='lapp').length,1);
    assert.equal(client.messages.some(m=>m.t==='done'),false);
    // The browser gets the generic code only: the cause stays in the engine log.
    assert.deepEqual(client.messages.at(-1),{t:'error',code:'moving_speech_unavailable'});
    const seen=JSON.stringify(client.messages.filter(m=>!Buffer.isBuffer(m)));
    assert.equal(seen.includes('cause'),false);assert.equal(seen.includes('session_inactive'),false);assert.equal(seen.includes('incomplete_result'),false);
  }
});

test('invalid credit keeps its first reason through cancellation and failed cleanup', async t => {
  const f = await setup(t,{cancelFails:true}), d = await f.prepare(), client = f.connect(d); await client.opened;
  await until(()=>client.messages.length===3);
  client.send({t:'credit',id:client.messages[0].plan.start.id,frames:49}); await client.close;
  await until(()=>f.trace.includes('cleanup-recovery'));
  assert.deepEqual(f.failures,[{event:'moving_speech_stream_interrupted',code:'moving_speech_invalid_credit',cause:'moving_speech_invalid_credit',
    phase:'client-message',streamId:d.id,requestId:f.input.requestId}]);
  assert.equal(f.state.cancelled,1); assert.equal(f.state.chunks,0);
});

test('dispatch retains its original failure when transport cleanup closes the browser before rethrowing', async t => {
  const f = await setup(t,{afterChunk:async()=>{
    await f.runtime.cancelOwner(f.input.owner);
    throw Error('moving_worker_read_timeout');
  }}), d = await f.prepare(), client = f.connect(d); await client.opened;
  await until(()=>client.messages.length===3);
  client.send({t:'credit',id:client.messages[0].plan.start.id,frames:12}); await client.close;
  await until(()=>f.failures.length===1);
  assert.deepEqual(f.failures,[{event:'moving_speech_stream_interrupted',code:'moving_worker_read_timeout',cause:'moving_worker_read_timeout',
    phase:'dispatch',streamId:d.id,requestId:f.input.requestId}]);
  assert.equal(f.state.cancelled,1); assert.equal(f.state.chunks,1);
});

test('throwing or rejecting diagnostic sinks cannot prevent the existing stream error and cancellation', async t => {
  for (const onStreamFailure of [()=>{throw Error('logger unavailable');},()=>Promise.reject(Error('logger unavailable'))]) {
    const f = await setup(t,{afterChunk:()=>{throw Error('moving_worker_read_timeout');},onStreamFailure});
    const d = await f.prepare(), client = f.connect(d); await client.opened;
    await until(()=>client.messages.length===3);
    client.send({t:'credit',id:client.messages[0].plan.start.id,frames:12}); await client.close;
    assert.equal(f.state.cancelled,1); assert.equal(f.failures.length,1);
    assert.deepEqual(client.messages.at(-1),{t:'error',code:'moving_speech_unavailable'});
  }
});
test('fresh opening binds exact box3 sequence once; short speech retains reservation until played ACK',async t=>{
  const f=await setup(t,{deal:true}),d=await f.prepare();
  assert.equal(d.presentationVersion,7);assert.throws(()=>f.runtime.normalPresentation(f.input.playerId,7),/reserved/);
  await assert.rejects(f.prepare({requestId:'replay'}),/not_available/);
  const client=f.connect(d);await client.opened;await until(()=>client.messages.length===3);
  const ready=client.messages[0];assert.equal(ready.sequence.frames.length,183);
  assert.equal(d.sequenceSha256,digest(JSON.stringify(ready.sequence)));
  assert.deepEqual(ready.sequence.steps.map(s=>s.video.filmedTake.takeKey),['4:i','dealer:base','4:base','hole:base']);
  assert.ok(ready.plan.timeline.every((r,k)=>r.take===ready.sequence.frames[k].take&&r.frame===k));
  client.send({t:'credit',id:ready.plan.start.id,frames:36});await until(()=>client.messages.some(m=>m.t==='done'));
  assert.equal(f.state.cancelled,0);assert.throws(()=>f.runtime.normalPresentation(f.input.playerId,7),/reserved/);
  client.send({t:'played',id:ready.plan.start.id});assert.equal((await client.close).code,1000);
  assert.equal(f.state.cancelled,1);await assert.rejects(f.prepare({requestId:'after-play'}),/not_available/);
});
test('normal playback, other player, changed round and publication revoke a moving reservation before further output',async t=>{
  for(const mode of ['normal','other','other-room','other-session','other-owner','changed-before','changed-tail','publication-tail']){
    const f=await setup(t,{deal:true});
    if(mode==='normal'){f.runtime.normalPresentation(f.input.playerId,7);await assert.rejects(f.prepare(),/not_available/);continue;}
    if(mode==='other'){await assert.rejects(f.prepare({playerId:'other'}),/not_available/);assert.equal(f.trace.includes('tts'),false);continue;}
    if(mode.startsWith('other-')){await assert.rejects(f.prepare(mode==='other-room'?{context:{...f.input.context,roomId:'two'}}:
      mode==='other-session'?{sessionRevision:'browser-2'}:{owner:'owner-two'}),/not_available/);assert.equal(f.trace.includes('tts'),false);continue;}
    const d=await f.prepare();
    if(mode==='changed-before'){f.state.receipt.version++;assert.equal((await f.connect(d).opened).status,403);continue;}
    const client=f.connect(d);await client.opened;await until(()=>client.messages.length===3);
    client.send({t:'credit',id:client.messages[0].plan.start.id,frames:36});await until(()=>client.messages.some(m=>m.t==='done'));
    if(mode==='changed-tail')f.state.receipt.version++;else f.state.projectRevision++;
    await client.close;assert.equal(f.state.cancelled,1);
  }
});

test('committed deal changes during freshness reads stop admission, audio and subsequent frames',async t=>{
  for(const boundary of ['onPresentation','onEvidence'])for(const phase of ['admission','audio','frames']){
    await t.test(boundary+' before '+phase,async t=>{
      let armed=false,entered=false,remaining=phase==='audio'?2:1;
      const barrier=Promise.withResolvers();
      t.after(()=>barrier.resolve());
      const f=await setup(t,{deal:true,[boundary]:async()=>{
        if(armed&&--remaining===0){entered=true;await barrier.promise;}
      }}),d=await f.prepare();
      if(phase!=='frames')armed=true;
      const client=f.connect(d);
      if(phase==='frames'){
        assert.equal((await client.opened).status,101);
        await until(()=>client.messages.length===3);
        armed=true;client.send({t:'credit',id:client.messages[0].plan.start.id,frames:12});
      }
      await until(()=>entered);
      f.state.receipt={...f.state.receipt,version:8};
      f.runtime.observeCommitted({playerId:f.input.playerId,command:{op:'hit',dealer:'dragan'},view:{version:8},
        session:{movingSpeech:{ownerHash:digest(f.input.owner),context:f.input.context,sessionRevision:f.input.sessionRevision}}});
      barrier.resolve();
      if(phase==='admission')assert.equal((await client.opened).status,403);
      else{
        await until(()=>f.state.cancelled>0||client.messages.some(m=>m.t==='lapp')||(phase==='audio'&&client.messages.some(m=>m.t==='pcm')));
        assert.equal(client.messages.filter(Buffer.isBuffer).length,phase==='frames'?1:0);
        assert.equal(client.messages.some(m=>m.t==='lapp'||m.t==='done'),false);
        if(phase==='audio')assert.equal(client.messages.some(m=>m.t==='ready'||m.t==='pcm'),false);
      }
      await until(()=>f.state.cancelled===1);
      assert.equal(f.state.chunks,0);
      assert.equal(f.admitted.signal.aborted,true);
    });
  }
});

test('new committed deal aborts a waiting worker immediately without another chunk',async t=>{
  let waiting=false;
  const f=await setup(t,{deal:true,afterChunk:async(_state,signal)=>{
    waiting=true;
    await new Promise(resolve=>{
      signal.addEventListener('abort',resolve,{once:true});
      if(signal.aborted)resolve();
    });
  }}),d=await f.prepare(),client=f.connect(d);
  assert.equal((await client.opened).status,101);
  await until(()=>client.messages.length===3);
  client.send({t:'credit',id:client.messages[0].plan.start.id,frames:12});
  await until(()=>waiting&&client.messages.some(m=>m.t==='lapp'));
  const commit=(playerId,version)=>f.runtime.observeCommitted({playerId,command:{op:'hit',dealer:'dragan'},view:{version},
    session:{movingSpeech:{ownerHash:digest(f.input.owner),context:f.input.context,sessionRevision:f.input.sessionRevision}}});
  commit('other-player',8);commit(f.input.playerId,7);
  await Promise.resolve();
  assert.equal(f.admitted.signal.aborted,false);
  assert.equal(f.state.cancelled,0);
  f.state.receipt={...f.state.receipt,version:8};
  commit(f.input.playerId,8);
  await Promise.resolve();
  assert.equal(f.admitted.signal.aborted,true);
  assert.equal(f.state.cancelled,1);
  await client.close;
  assert.equal(f.state.chunks,1);
  assert.equal(client.messages.filter(m=>m.t==='lapp').length,1);
  assert.equal(client.messages.some(m=>m.t==='done'),false);
});

test('current owner is required for both rest HTTP and single-use WebSocket ticket, without dispatch', async t => {
  const f = await setup(t), d = await f.prepare();
  for (const path of [`/api/moving-speech/${d.id}/rest`, `/api/moving-speech/${d.id}/rest?other=1`]) {
    const response = await fetch(f.base + path, { headers: { cookie: 'owner=other' } }); assert.equal(response.status, 403);
  }
  const bad = f.connect(d, { headers: { cookie: 'owner=other' } }); assert.equal((await bad.opened).status, 403);
  const retry = f.connect(d); assert.equal((await retry.opened).status, 403); assert.equal(f.state.dispatched, 0);
});

test('wrong origin, substituted signature, protocol and expired ticket fail before dispatch', async t => {
  for (const change of [
    (f, d) => [d, { headers: { origin: 'https://other.example' } }],
    (f, d) => [{ ...d, ticket: d.ticket.slice(0, -1) + (d.ticket.endsWith('a') ? 'b' : 'a') }, {}],
    (f, d) => [d, { protocols: ['astrid-v2', `ticket.${d.ticket}`] }],
    (f, d) => { f.state.now = d.expiresAt + 1; return [d, {}]; },
  ]) {
    const f = await setup(t), d = await f.prepare(); const [descriptor, overrides] = change(f, d);
    const client = f.connect(descriptor, overrides); assert.equal((await client.opened).status, 403); assert.equal(f.state.dispatched, 0);
  }
});

test('a replay is rejected while the first socket owns the prepared session', async t => {
  const f = await setup(t), d = await f.prepare(), first = f.connect(d); assert.equal((await first.opened).status, 101);
  const again = f.connect(d); assert.equal((await again.opened).status, 403);
  first.send({ t: 'abort', id: d.id }); await first.close; await until(() => f.state.cancelled === 1);
  assert.equal(f.state.chunks, 0);
});

test('failed ready/profile/publication checks never start TTS and cancel admitted work', async t => {
  for (const onReady of [() => { throw Error('bank_unverified'); }, state => { state.profileChanged = true; }, state => { state.projectRevision++; }]) {
    const f = await setup(t, { onReady }); await assert.rejects(f.prepare(), /bank_unverified|profile_changed|context_changed/);
    assert.equal(f.trace.includes('tts'), false); assert.equal(f.state.cancelled, 1);
  }
});

test('profile/publication change while waiting for credit prevents the next patch and cancels the worker', async t => {
  for (const change of [state => state.profileChanged = true, state => state.projectRevision++]) {
    const f = await setup(t), d = await f.prepare(), client = f.connect(d); await client.opened; await until(() => client.messages.length === 3);
    change(f.state); client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 12 }); await client.close;
    assert.equal(f.state.chunks, 0); assert.equal(f.state.cancelled, 1); assert.equal(client.messages.some(m => m.t === 'done'), false);
    const code=f.state.profileChanged?'generated_speech_profile_changed':'moving_speech_context_changed';
    assert.deepEqual(f.failures,[{event:'moving_speech_stream_interrupted',code,cause:code,
      phase:'chunk-current',streamId:d.id,requestId:f.input.requestId}]);
  }
});

test('profile/publication revocation at browser admission immediately cancels the already admitted worker', async t => {
  for (const change of [state => state.profileChanged = true, state => state.projectRevision++]) {
    const f = await setup(t), d = await f.prepare(); change(f.state);
    const client = f.connect(d); assert.equal((await client.opened).status, 403);
    assert.equal(f.state.dispatched, 0); assert.equal(f.state.cancelled, 1);
  }
});

test('a confirmed publication revocation while fetching the owned rest also cancels admitted work', async t => {
  const f = await setup(t), d = await f.prepare(); f.state.projectRevision++;
  const response = await fetch(f.base + `/api/moving-speech/${d.id}/rest`, { headers: { cookie: 'owner=one' } });
  assert.equal(response.status, 403); assert.equal(f.state.cancelled, 1);
});

test('oversized credit, wrong plan and explicit abort stop the session without another chunk', async t => {
  for (const make of [ready => ({ t: 'credit', id: ready.plan.start.id, frames: 49 }),
    () => ({ t: 'credit', id: 'wrong-plan', frames: 12 }), () => ({ t: 'abort', id: sessionId })]) {
    const f = await setup(t), d = await f.prepare(), client = f.connect(d); await client.opened; await until(() => client.messages.length === 3);
    client.send(make(client.messages[0])); await client.close; assert.equal(f.state.cancelled, 1); assert.equal(f.state.chunks, 0);
  }
});

test('owner cancellation invalidates unused descriptors and cannot affect another owner', async t => {
  const f = await setup(t), d = await f.prepare(); await f.runtime.cancelOwner('unrelated'); assert.equal(f.state.cancelled, 0);
  await f.runtime.cancelOwner('owner-one'); assert.equal(f.state.cancelled, 1);
  assert.equal((await f.connect(d).opened).status, 403);
});

test('failed cancellation on disconnect or ticket expiry is contained and requires durable recovery', async t => {
  for (const expiry of [false,true]) {
    const f=await setup(t,{cancelFails:true,connectionMs:expiry?20:15000}),d=await f.prepare();
    if(!expiry){const client=f.connect(d);await client.opened;await until(()=>client.messages.length===3);client.socket.terminate();}
    await until(()=>f.trace.includes('cleanup-recovery'));
    assert.equal(f.state.cancelled,1); assert.equal(f.state.chunks,0);
    assert.equal((await f.connect(d).opened).status,403);
    const rest=await fetch(f.base+`/api/moving-speech/${d.id}/rest`,{headers:{cookie:'owner=one'}});
    assert.equal(rest.status,403);
  }
});


test('296 second cold wait generates no TTS; bank transfer remains bound to the session abort',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  let attest;const attestation=new Promise(resolve=>attest=resolve);
  const f=await setup(t,{onReady:()=>attestation,bankRead:async record=>new Response(new Uint8Array(record.size),
    {headers:{'content-length':String(record.size)}})});
  const prepared=f.prepare();
  for(let i=0;i<100&&!f.trace.includes('ready');i++)await new Promise(setImmediate);
  assert.ok(f.trace.includes('ready'));const session=new AbortController();
  const bank=await f.admitted.bankDownload({sessionSignal:session.signal,ttlMs:480000});
  t.mock.timers.tick(296000);f.state.now+=296000;assert.equal(f.trace.includes('tts'),false);
  const local=path=>f.base+new URL(path).pathname;
  const late=await fetch(local(bank.archive.url));assert.equal(late.status,200);await late.arrayBuffer();
  session.abort();assert.equal((await fetch(local(bank.receipt.url))).status,403);
  attest();await prepared;assert.equal(f.trace.filter(x=>x==='tts').length,1);
});

test('owner abort during cold wait prevents late attestation from starting paid voice',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  let attest;const attestation=new Promise(resolve=>attest=resolve),abort=new AbortController();
  const f=await setup(t,{onReady:()=>attestation});const prepared=f.prepare({signal:abort.signal});
  const rejected=assert.rejects(prepared,/abort|cancel/i);
  for(let i=0;i<100&&!f.trace.includes('ready');i++)await new Promise(setImmediate);
  t.mock.timers.tick(296000);abort.abort();attest();await rejected;
  assert.equal(f.trace.includes('tts'),false);assert.ok(f.state.cancelled>0);
});

test('Off gates ordinary moving preparation before voice, and cancelActive preserves the service for later Saving',async t=>{
  let enabled=false,checks=0;
  const f=await setup(t,{admissionCheck:async()=>{checks++;if(!enabled)throw Error('drift_not_admitting');}});
  await assert.rejects(f.prepare(),/drift_not_admitting/);
  assert.equal(f.trace.includes('voice-prepared'),false);assert.equal(f.trace.includes('admit'),false);
  enabled=true;
  const first=await f.prepare();
  await f.runtime.cancelActive();assert.equal(f.state.cancelled,1);
  const old=f.connect(first);assert.equal((await old.opened).status,403);
  // This fixture deliberately has a fixed session ID; real sessions use fresh
  // random IDs. Verify revocation before creating the next fixture descriptor.
  await f.prepare({requestId:'request-2'});
  assert.equal(checks,3);assert.equal(f.state.cancelled,1);
});

test('beforeCostly uses the pinned session check before voice source after a late Off',async t=>{
  let valid=true;
  const f=await setup(t,{onReady:()=>{valid=false;},
    assertSessionCurrent:async()=>{if(!valid)throw Error('drift_not_admitting');}});
  await assert.rejects(f.prepare(),/drift_not_admitting/);
  assert.equal(f.trace.includes('tts'),false);assert.equal(f.state.cancelled,1);
});

test('product freshness inside submit does not reenter the ordinary reserved/running session check',async t=>{
  let checks=0;
  const f=await setup(t,{assertSessionCurrent:async state=>{
    assert.equal(state.submitting,false);checks++;
  }});
  await f.prepare();assert.ok(checks>0);assert.ok(f.trace.includes('submit'));assert.ok(f.trace.includes('tts'));
});

test('ordinary preparation retains its first admission token across slow profile preparation',async t=>{
  const admission=Object.freeze({revision:1,operationId:'original-op'});let revision=1,pins=0;
  const f=await setup(t,{admissionCheck:async()=>{pins++;return admission;},
    onPrepare:async()=>{revision=3;},
    onAdmit:async args=>{
      assert.equal(revision,3);assert.equal(args.driftAdmission,admission);
      throw Error('drift_not_admitting');
    }});
  await assert.rejects(f.prepare(),/drift_not_admitting/);
  assert.equal(pins,1);assert.equal(f.trace.includes('submit'),false);assert.equal(f.trace.includes('tts'),false);
});

test('private bank read keeps the pinned SQL fence while permitting submission_started before attach COMMIT',async t=>{
  let finish;const ready=new Promise(resolve=>finish=resolve);let allowed=true,checks=0;
  const f=await setup(t,{onReady:()=>ready,
    bankRead:async record=>new Response(new Uint8Array(record.size),{headers:{'content-length':String(record.size)}}),
    assertSessionCurrent:async(_state,options)=>{
      checks++;assert.equal(options.submissionPhase,true);
      if(!allowed)throw Error('drift_not_admitting');
    }});
  t.after(()=>finish());
  const prepared=f.prepare();prepared.catch(()=>{});
  await until(()=>f.trace.includes('ready'));
  const session=new AbortController();
  const bank=await f.admitted.bankDownload({sessionSignal:session.signal,ttlMs:1000});
  const local=path=>f.base+new URL(path).pathname;
  const archive=await fetch(local(bank.archive.url));assert.equal(archive.status,200);await archive.arrayBuffer();
  allowed=false;
  assert.equal((await fetch(local(bank.receipt.url))).status,403);assert.ok(checks>=2);
  await f.runtime.cancelActive();finish();await assert.rejects(prepared);
});

test('two dealers are two lanes: each attempt uses only its own bank, sessions, drift admission and bank capability', async t => {
  const { request: get } = await import('node:http');
  const lane = (dealerId, videoId) => {
    const original = Buffer.from('synthetic-original-' + dealerId), archive = Buffer.from('bank-' + dealerId);
    const artifact = (extension, type, bytes) => ({ provider: 'vercel-blob', contentType: type, size: bytes.length, sha256: digest(bytes),
      pathname: `croupier/media/dealers/${dealerId}/runtime/moving-bank/${videoId}/${digest(bytes)}.${extension}` });
    const sourceSet = createMovingSpeechSourceSet({ dealerId, clips: [{ videoId, sha256: digest(original), bytes: original.length,
      fps: 24, frameCount: 24, width: 1080, height: 1920 }], rest: { videoId, frame: 3 } });
    const bank = { schemaVersion: 1, sourceSet, archive: artifact('bin', 'application/octet-stream', archive),
      receipt: artifact('json', 'application/json', Buffer.from('{}')) };
    const video = { id: videoId, dealer: dealerId, sha256: digest(original), bytes: original.length, available: true,
      storage: 'private-blob', contentType: 'video/mp4', classification: idleClassification(dealerId) };
    const seen = { admitted: [], admissions: 0, cancelled: 0 };
    const sessions = { async admit(args) {
      seen.admitted.push(args);
      if (args.requestId.startsWith('hold')) await new Promise((_, reject) => args.signal.addEventListener('abort', () => reject(Error('moving_speech_cancelled')), { once: true }));
      seen.descriptor = await args.bankDownload({ sessionSignal: new AbortController().signal, ttlMs: 5000 });
      seen.fetched = await seen.fetch(new URL(seen.descriptor.archive.url).pathname);
      throw Error('fixture_stop_after_admission');
    } };
    return { dealerId, bank, archive, video, seen, sessions, admissionCheck: async () => { seen.admissions++; return { dealerId }; } };
  };
  const dragan = lane('dragan', '11111111-1111-4111-8111-111111111111'), paow = lane('paow', '22222222-2222-4222-8222-222222222222');
  const lanes = [dragan, paow], byDealer = id => lanes.find(entry => entry.dealerId === id);
  const evidenceFor = bank => ({ projectRevision: 1, mediaReferences: [{ id: bank.sourceSet.rest.videoId, sha256: bank.sourceSet.clips[0].sha256 }],
    frozenContext: { schemaVersion: 3, context:{dealerId:bank.sourceSet.dealerId},dealer: { id: bank.sourceSet.dealerId },
      project:idleProject(bank.sourceSet.dealerId,bank.sourceSet.rest.videoId),inventory:{videos:[byDealer(bank.sourceSet.dealerId).video]},
      records:[{...byDealer(bank.sourceSet.dealerId).video,size:bank.sourceSet.clips[0].bytes}] } });
  const evidenceBanks = [], reads = [];
  let runtime;
  const server = createServer(async (req, res) => { if (!await runtime.handleHttp(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const fetchPath = path => new Promise((resolve, reject) => get({ host: '127.0.0.1', port: server.address().port, path }, res => {
    const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
  }).on('error', reject).end());
  for (const entry of lanes) entry.seen.fetch = fetchPath;
  const options = { server, origin, releaseSha256: h, ticketSecret: 'fixture-only'.repeat(4),
    lanes: lanes.map(({ bank, sessions, admissionCheck }) => ({ bank, sessions, admissionCheck })),
    resolveOwner: async () => 'owner-one', readRegistry: async () => ({ videos: lanes.map(entry => entry.video) }),
    publicVideo:(_frozen,id)=>({id,sha256:lanes.find(l=>l.video.id===id).video.sha256,src:'/api/presentation/registered-video/fixture/'+id}),
    readEvidence: async (_context, mediaId, bank) => { evidenceBanks.push([mediaId, bank.sourceSet.dealerId]); return evidenceFor(bank); },
    readRest: async () => new Response(null, { status: 404 }), onPreparationFailure: () => {},
    bankRead: async record => { reads.push(record.pathname); const owner = lanes.find(entry => entry.bank.archive.pathname === record.pathname);
      return new Response(owner.archive, { headers: { 'content-length': String(owner.archive.length) } }); },
    dealerRuntime: { async prepareMoving(input) {
      assert.equal(input.sourceSet, byDealer(input.dealerId).bank.sourceSet);
      return { profileRevision: h, compositing: null, async assertFresh() {}, async *source() {} };
    } } };
  // No lane at all is valid since the bank registry (release 1: every bank in the project document); see the last test.
  for (const invalid of [[options.lanes[0], options.lanes[0]], Array(9).fill(options.lanes[0]), [{ ...options.lanes[0], sessions: {} }]])
    assert.throws(() => createMovingSpeechRuntime({ ...options, lanes: invalid }), /moving_speech_configuration/);
  runtime = createMovingSpeechRuntime(options);
  t.after(async () => { await runtime.close(); await new Promise(resolve => server.close(resolve)); });
  assert.equal(runtime.supports('dragan'), true); assert.equal(runtime.supports('paow'), true);
  for (const unknown of ['astrid', undefined, '__proto__', 'constructor']) assert.equal(runtime.supports(unknown), false);
  const input = dealerId => ({ owner: 'owner-one', playerId: 'player-one', requestId: 'request-' + dealerId, dealerId, text: 'Hej.',
    context: { dealerId }, beforeCostly: async () => {} });
  await assert.rejects(runtime.prepare(input('astrid')), error => error.code === 'moving_speech_dealer_unavailable');
  await assert.rejects(runtime.prepare(input('paow')), /fixture_stop_after_admission/);
  assert.equal(paow.seen.admissions, 1); assert.equal(dragan.seen.admissions, 0); assert.equal(dragan.seen.admitted.length, 0);
  const [admitted] = paow.seen.admitted;
  assert.equal(admitted.binding.dealerId, 'paow'); assert.equal(admitted.binding.avatarSha256, paow.bank.archive.sha256);
  assert.equal(admitted.binding.bankReceiptSha256, paow.bank.receipt.sha256); assert.equal(admitted.binding.workerAvatar, 'paow');
  assert.equal(admitted.binding.releaseSha256, h); assert.deepEqual(admitted.driftAdmission, { dealerId: 'paow' });
  assert.deepEqual(evidenceBanks.map(([, dealerId]) => dealerId), ['paow', 'paow']);
  // The worker's bank capability resolves to Paow's archive and nothing else.
  assert.equal(paow.seen.descriptor.archive.sha256, paow.bank.archive.sha256);
  assert.equal(paow.seen.fetched.status, 200); assert.deepEqual(paow.seen.fetched.body, paow.archive);
  assert.deepEqual(reads, [paow.bank.archive.pathname]);
  assert.equal((await fetchPath('/api/moving-speech/bank/' + 'f'.repeat(64) + '/archive')).status, 403);
  await assert.rejects(runtime.prepare(input('dragan')), /fixture_stop_after_admission/);
  assert.equal(dragan.seen.admitted[0].binding.avatarSha256, dragan.bank.archive.sha256); assert.equal(dragan.seen.fetched.status, 200);
  assert.deepEqual(dragan.seen.fetched.body, dragan.archive);
  // One dealer's drift Off cancels only that dealer's attempts.
  const held = runtime.prepare({ ...input('paow'), requestId: 'hold-paow' });
  await until(() => paow.seen.admitted.length === 2);
  await runtime.cancelDealer('dragan'); await pause(10);
  assert.equal(paow.seen.admitted[1].signal.aborted, false);
  await runtime.cancelDealer('paow');
  await assert.rejects(held, /moving_speech_cancelled/);
});

// Rättelser efter oberoende granskning (PR 4a).
const room4 = Object.freeze({ operatorSlug: 'kasino', roomId: 'room-a', packageRevision: 2, dealerId: 'dragan' });
const roomPrepare = (f, overrides = {}) => f.runtime.forContext(room4, undefined, 's-room', { room: true }).prepare({ ...f.input, context: undefined, ...overrides });

test('room: 296 s cold wait generates no TTS; voice starts after ready as in solo, and a warm TTS failure never meets a running submit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000000 });
  let attest; const attestation = new Promise(resolve => attest = resolve), abort = new AbortController();
  const f = await setup(t, { onReady: () => attestation });
  const rejected = assert.rejects(roomPrepare(f, { signal: abort.signal }), /abort|cancel/i);
  for (let i = 0; i < 100 && !f.trace.includes('ready'); i++) await new Promise(setImmediate);
  assert.ok(f.trace.includes('ready'));
  t.mock.timers.tick(296000); assert.equal(f.trace.includes('tts'), false, 'cold admission: no voice during the cold start');
  // B2 (11 Nov 2026): the asker leaving ends the question, not a job whose worker has not called yet; that job ends
  // in order once the worker has called.
  abort.abort(); await rejected; assert.equal(f.state.cancelled, 0);
  attest(); for (let i = 0; i < 100 && f.state.cancelled === 0; i++) await new Promise(setImmediate);
  assert.equal(f.trace.includes('tts'), false); assert.ok(f.state.cancelled > 0);
  t.mock.timers.reset();
  // Cold but completed: TTS after ready, exactly like solo.
  const cold = await setup(t); await roomPrepare(cold);
  assert.deepEqual([...new Set(cold.trace.filter(x => ['submit', 'ready', 'tts'].includes(x)))].slice(0, 3), ['submit', 'ready', 'tts']);
  // Warm: a TTS failure starts only after submit has finished and keeps its own code.
  const error = Object.assign(Error('private'), { code: 'generated_speech_voice_unavailable' });
  const warm = await setup(t, { warm: true, onTts: state => { assert.equal(state.submitting, false); throw error; } });
  await assert.rejects(roomPrepare(warm), actual => actual === error);
  assert.deepEqual(warm.trace.filter(x => ['submit', 'tts'].includes(x)), ['submit', 'tts']);
  assert.equal(warm.preparationFailures[0].phase, 'voice'); assert.equal(warm.state.dispatched, 0);
});

// 10 Nov 2026: the fixture's voice runs the asker's check in assertFresh, as dealer-speech-runtime.mjs does; before,
// that made asker:false a dead letter (a released seat or a new round cut the table off 72-77 s after the question).
test('room: the asker going stale (seat released, new round) or their request ending after chunk 1 does not end the answer for the table', async t => {
  let stale = false, transport = null; const asker = new AbortController();
  const f = await setup(t, { beforeCostly: () => { if (stale) throw Object.assign(Error('private'), { code: 'stale_round_revision' }); },
    afterChunk: async state => {
      if (state.chunks === 1) { stale = true; asker.abort(); }
      // The session's transport check (the real transfer/output phases call admit's beforeCostly) skips the asker too.
      if (state.chunks === 2) transport = await f.admitted.beforeCostly().then(() => 'passed', error => error.code ?? error.message);
    } });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true });
  const d = await service.prepare({ ...f.input, context: undefined, signal: asker.signal });
  await until(() => f.state.cancelled === 1);
  assert.equal(f.state.chunks, 3, 'the worker finished the answer'); assert.deepEqual(f.failures, []);
  assert.equal(transport, 'passed');
  const other = service.issue(d, { owner: 'other-owner', playerId: 'player-two' });
  const bob = f.connect(other, { headers: { cookie: 'owner=two' } }); assert.equal((await bob.opened).status, 101);
  await until(() => bob.messages.length === 3); bob.send({ t: 'credit', id: bob.messages[0].plan.start.id, frames: 36 });
  await bob.played(); assert.equal((await bob.close).code, 1000); assert.deepEqual(bob.messages.at(-1), { t: 'done', id: bob.messages[0].plan.start.id, frames: 36 });
  assert.equal((await f.connect(d).opened).status, 403, 'the stale asker\'s own ticket is checked with the asker\'s freshness');
});

test('room: nobody listening and no ticket left stops the GPU at the next chunk', async t => {
  const f = await setup(t, { afterChunk: async state => { if (state.chunks === 1) state.now += 16000; } });
  await roomPrepare(f);
  await until(() => f.state.cancelled === 1);
  assert.equal(f.state.chunks, 1, 'no chunk after the asker\'s ticket expired unredeemed');
  assert.equal(f.failures[0].code, 'moving_speech_no_listeners');
});

test('room: a publication change after chunk 1 stops the answer for every listener', async t => {
  // Chunk 2 starts the background check that finds the change; chunk 2 is already out, nothing after it.
  const f = await setup(t, { streamCheckIntervalMs: 0, afterChunk: async state => { if (state.chunks === 1) state.projectRevision = 2; } });
  const d = await roomPrepare(f);
  await until(() => f.state.cancelled === 1);
  assert.equal(f.state.chunks, 2); assert.equal(f.failures[0].code, 'moving_speech_context_changed');
  assert.equal(f.failures[0].phase, 'chunk-current'); assert.equal(f.admitted.signal.aborted, true);
  assert.equal((await f.connect(d).opened).status, 403, 'the failed buffer is gone');
});

// 10 Nov 2026: the per-chunk freshness check no longer sets the pace (2-4 s per 12 frames in production).
const within = async (check, ms = 5000) => { const end = Date.now() + ms; while (!check()) { if (Date.now() > end) assert.fail('stream fixture did not settle'); await pause(5); } };
test('room: a slow current() no longer paces the chunks; the relay gets every chunk in order and one timing line', async t => {
  const f = await setup(t, { streamCheckIntervalMs: 0, pcm: Buffer.alloc(204000, 1),
    onEvidence: async state => { if (state.dispatched) await pause(300); } });
  const d = await roomPrepare(f), started = performance.now();
  await within(() => f.state.chunks === 10);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 1500, `10 chunks took ${Math.round(elapsed)} ms with a 300 ms check (awaited: >= 3000 ms)`);
  await within(() => f.timings.length === 1);
  const [timing] = f.timings;
  assert.deepEqual({ ...timing, firstChunkMs: 0, totalMs: 0, maxGapMs: 0, meanGapMs: 0, currentMaxMs: 0 }, { event: 'moving_speech_stream_timing',
    streamId: d.id, dealerId: 'dragan', room: true, outcome: 'complete', chunks: 10, frames: 120, firstChunkMs: 0, totalMs: 0, maxGapMs: 0, meanGapMs: 0,
    transferChecks: 0, transferMaxMs: null, outputChecks: 0, outputMaxMs: null, currentChecks: timing.currentChecks, currentMaxMs: 0 });
  // The first chunk waited for its check; one more ran in the background and the final chunk waited for it.
  assert.ok(timing.currentChecks >= 2 && timing.currentChecks <= 3, String(timing.currentChecks));
  assert.ok(timing.firstChunkMs >= 0 && timing.currentMaxMs >= 280 && timing.totalMs >= timing.firstChunkMs);
  assert.ok(timing.maxGapMs >= timing.meanGapMs && timing.meanGapMs >= 0);
  const client = f.connect(d); assert.equal((await client.opened).status, 101);
  await until(() => client.messages.length === 3); client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 48 });
  client.socket.on('message', (data, binary) => { if (!binary) { const m = JSON.parse(data.toString()); if (m.t === 'lapp') client.send({ t: 'credit', id: m.id, frames: m.rutor.length }); } });
  await within(() => client.messages.some(m => m.t === 'done'));
  const chunks = client.messages.filter(m => m.t === 'lapp');
  assert.deepEqual(chunks.map(m => m.del), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(chunks.map(m => m.fran), [0, 12, 24, 36, 48, 60, 72, 84, 96, 108]);
  assert.deepEqual(f.failures, []);
});

test('room: a background current() that fails after chunk 3 ends the answer at once with its own code', async t => {
  for (const [change, code] of [['publication', 'moving_speech_context_changed'], ['voice', 'generated_speech_profile_changed'],
    ['session', 'generated_speech_moving_session_inactive']]) {
    const f = await setup(t, { streamCheckIntervalMs: 0, chunkDelayMs: 30, pcm: Buffer.alloc(204000, 1),
      assertSessionCurrent: state => { if (state.revoked) throw Object.assign(Error('private journal detail'), { code: 'generated_speech_moving_session_inactive' }); },
      // After chunk 3's own check has ended, so chunk 4's check is the first to see it.
      afterChunk: async state => { if (state.chunks !== 3) return; await pause(10);
        if (change === 'publication') state.projectRevision = 2; else if (change === 'voice') state.profileChanged = true; else state.revoked = true; } });
    await roomPrepare(f);
    await within(() => f.state.cancelled === 1);
    // Chunk 4's check finds it; no chunk after that one, and the session got the abort.
    assert.equal(f.state.chunks, 4, change); assert.equal(f.admitted.signal.aborted, true, change);
    assert.deepEqual(f.failures.map(({ code, cause, phase }) => ({ code, cause, phase })),
      [{ code: change === 'session' ? 'moving_speech_unavailable' : code, cause: code, phase: 'chunk-current' }], change);
    await within(() => f.timings.length === 1);
    assert.equal(f.timings[0].outcome, 'interrupted'); assert.equal(f.timings[0].chunks, 5, 'chunk 5 was received, never sent');
  }
});

// 10 Nov 2026: the asker's check no longer runs in the table's stream, so it can no longer hide the dealer's own finding.
test('room: with the asker stale since chunk 1, a dealer swap, a publication or a voice change still ends the answer with its own code', async t => {
  for (const [change, code] of [['dealer', 'moving_speech_publication_changed'], ['publication', 'moving_speech_context_changed'],
    ['voice', 'generated_speech_profile_changed']]) {
    let stale = false;
    const f = await setup(t, { streamCheckIntervalMs: 0, chunkDelayMs: 30, pcm: Buffer.alloc(204000, 1),
      beforeCostly: () => { if (stale) throw Object.assign(Error('private'), { code: 'stale_round_revision' }); },
      // The room's publication reader (moving-speech-evidence.mjs) refuses a retired or replaced dealer with this code.
      onEvidence: state => { if (state.dealerSwapped) throw Object.assign(Error('private'), { code: 'moving_speech_publication_changed' }); },
      afterChunk: async state => { if (state.chunks === 1) stale = true; if (state.chunks !== 3) return; await pause(10);
        if (change === 'dealer') state.dealerSwapped = true; else if (change === 'publication') state.projectRevision = 2; else state.profileChanged = true; } });
    await roomPrepare(f);
    await within(() => f.state.cancelled === 1);
    assert.equal(f.state.chunks, 4, change); assert.equal(f.admitted.signal.aborted, true, change);
    assert.deepEqual(f.failures.map(({ code, cause, phase }) => ({ code, cause, phase })), [{ code, cause: code, phase: 'chunk-current' }], change);
  }
});

test('room: the asker leaving the room (their socket closed) with nobody else listening stops the GPU at the next chunk', async t => {
  let release; const left = new Promise(resolve => { release = resolve; });
  const f = await setup(t, { pcm: Buffer.alloc(204000, 1), afterChunk: async state => { if (state.chunks === 2) await left; } });
  const d = await roomPrepare(f), client = f.connect(d);
  assert.equal((await client.opened).status, 101);
  await until(() => client.messages.length >= 3);
  client.socket.close(); await client.close; await pause(20); release();
  await within(() => f.state.cancelled === 1);
  assert.equal(f.state.chunks, 2, 'no chunk after the only listener left');
  assert.equal(f.failures[0].code, 'moving_speech_no_listeners'); assert.equal(f.admitted.signal.aborted, true);
});

test('solo: unchanged, a stale asker still ends the stream at the next check, named as cause', async t => {
  let stale = false;
  const f = await setup(t, { streamCheckIntervalMs: 0, beforeCostly: () => { if (stale) throw Object.assign(Error('private'), { code: 'stale_round_revision' }); },
    afterChunk: async state => { if (state.chunks === 1) stale = true; } });
  const d = await f.prepare(), client = f.connect(d); await client.opened;
  await until(() => client.messages.length === 3); client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 36 });
  await client.close;
  assert.ok(f.state.chunks < 3, String(f.state.chunks)); assert.equal(client.messages.some(m => m.t === 'done'), false);
  assert.deepEqual(f.failures.map(({ code, cause, phase }) => ({ code, cause, phase })),
    [{ code: 'moving_speech_unavailable', cause: 'stale_round_revision', phase: 'chunk-current' }]);
});

test('solo: a chunk that waited for the browser\'s credit is not sent once the transport has ended (review of #1262)', async t => {
  const transport = new AbortController();
  const f = await setup(t, { transportSignal: transport.signal });
  const d = await f.prepare(), client = f.connect(d); await client.opened;
  await until(() => client.messages.length === 3);
  client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 12 });
  await until(() => f.state.chunks === 1);
  // Chunk 2 now waits for credit; the transport ends meanwhile (its signal's reason is the transport's own error).
  transport.abort(Object.assign(Error('private'), { code: 'moving_worker_disconnected' }));
  client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 12 });
  await client.close;
  assert.equal(client.messages.filter(m => m.t === 'lapp').length, 1, 'no chunk after the transport ended');
  assert.equal(f.state.chunks, 1);
  assert.deepEqual(f.failures.map(({ code, phase }) => ({ code, phase })), [{ code: 'moving_worker_disconnected', phase: 'chunk-current' }]);
});

test('room: cancelDealer, cancelOwner, cancelPlayer and close end a finished answer\'s connected listeners', async t => {
  for (const stop of [r => r.cancelDealer('dragan'), r => r.cancelOwner('owner-one'), r => r.cancelPlayer('player-one'), r => r.close()]) {
    const f = await setup(t), d = await roomPrepare(f);
    await until(() => f.state.cancelled === 1 && f.state.chunks === 3);
    const client = f.connect(d); assert.equal((await client.opened).status, 101);
    await until(() => client.messages.length === 3);
    await stop(f.runtime);
    const closed = await Promise.race([client.close, pause(1000).then(() => 'still open')]);
    assert.notEqual(closed, 'still open', String(stop)); assert.notEqual(closed.code, 1000, String(stop));
    assert.equal(client.messages.some(m => m.t === 'done'), false);
  }
});

test('room: issue needs the answer\'s own attempt and nonce', async t => {
  const f = await setup(t), service = f.runtime.forContext(room4, undefined, 's-room', { room: true });
  const d = await service.prepare({ ...f.input, context: undefined }), bob = { owner: 'other-owner', playerId: 'player-two' };
  assert.equal(service.issue({ ...d, nonce: '3'.repeat(64) }, bob), null);
  assert.equal(service.issue({ ...d, attemptId: 'attempt-0' }, bob), null);
  assert.ok(service.issue(d, bob));
});


test('idle retains authorized cancellation and fresh voice/publication after producer done, for solo and every room listener', async t => {
  for (const room of [false,true]) for (const change of ['drift','voice','publication','idle-policy']) {
    const f=await setup(t,{assertSessionCurrent:state=>{if(state.producerDone)throw Error('completed producer lease');}});
    const d=room?await roomPrepare(f):await f.prepare();
    const client=f.connect(d);assert.equal((await client.opened).status,101);
    await until(()=>client.messages.length===3);
    client.send({t:'credit',id:client.messages[0].plan.start.id,frames:36});
    await until(()=>client.messages.some(m=>m.t==='done'));
    assert.equal(client.socket.readyState,WebSocket.OPEN,'producer done is not playback done');
    if(change==='drift')await f.runtime.cancelDealer('dragan');
    else if(change==='voice')f.state.profileChanged=true;
    else if(change==='publication')f.state.projectRevision++;
    else f.state.idleDurationMs=2000;
    assert.notEqual((await client.close).code,1000,room+' '+change);
    assert.equal(f.state.cancelled,1,'producer cleanup is idempotent across playback cancel');
    if(change!=='drift')assert.equal(f.failures[0].code,change==='voice'?'generated_speech_profile_changed':'moving_speech_context_changed');
  }
});

test('room played acknowledgement belongs to one authenticated listener; disconnect stops only that listener', async t => {
  const f=await setup(t),d=await roomPrepare(f);
  const other=f.runtime.issue(d,{owner:'other-owner',playerId:'player-two'});
  const alice=f.connect(d),bob=f.connect(other,{headers:{cookie:'owner=two'}});
  for(const client of [alice,bob]){
    assert.equal((await client.opened).status,101);await until(()=>client.messages.length===3);
    client.send({t:'credit',id:client.messages[0].plan.start.id,frames:36});
    await until(()=>client.messages.some(m=>m.t==='done'));
  }
  alice.socket.terminate();await alice.close;
  assert.equal(bob.socket.readyState,WebSocket.OPEN);
  await bob.played();assert.equal((await bob.close).code,1000);
  await until(()=>f.runtime.issue(d,{owner:'owner-one',playerId:'player-one'})===null);
  assert.equal(f.state.cancelled,1);
});

test('solo idle waiting for playback ack expires without another producer read', async t => {
  const f=await setup(t,{assertSessionCurrent:state=>{if(state.producerDone)throw Error('completed producer lease');}});
  const client=f.connect(await f.prepare());await client.opened;await until(()=>client.messages.length===3);
  client.send({t:'credit',id:client.messages[0].plan.start.id,frames:36});
  await until(()=>client.messages.some(m=>m.t==='done'));
  f.state.now+=53000;
  assert.notEqual((await client.close).code,1000);
  assert.equal(f.failures[0].code,'moving_speech_playback_timeout');assert.equal(f.state.cancelled,1);
});


test('idle hard watchdog closes solo and room sockets even when post-done freshness never resolves', async t => {
  for(const room of [false,true]){
    let release;const held=new Promise(resolve=>{release=resolve;});let blocked=false,entered=false;
    const f=await setup(t,{onEvidence:async()=>{if(blocked){entered=true;await held;}}});
    t.mock.timers.enable({apis:['setTimeout']});
    const d=room?await roomPrepare(f):await f.prepare(),client=f.connect(d);
    await client.opened;await until(()=>client.messages.length===3);
    client.send({t:'credit',id:client.messages[0].plan.start.id,frames:36});
    await until(()=>client.messages.some(m=>m.t==='done'));
    blocked=true;t.mock.timers.tick(500);await until(()=>entered);
    t.mock.timers.tick(70000);
    assert.notEqual((await client.close).code,1000,'hard timer bypasses blocked freshness read');
    await until(()=>f.state.cancelled===1);
    assert.equal(f.admitted.signal.aborted,true);
    if(room)assert.equal(f.runtime.issue(d,{owner:'owner-one',playerId:'player-one'}),null);
    else assert.equal(f.failures[0].code,'moving_speech_playback_timeout');
    release();t.mock.timers.reset();
  }
});

// Parallel speech (7 Nov 2026): prewarm while the model answers, voice in parallel with worker-ready.
const question = f => { const { text: _text, ...rest } = { ...f.input, context: undefined }; return rest; };
const settle = async (check, rounds = 200) => { for (let i = 0; i < rounds && !check(); i++) await new Promise(setImmediate); return check(); };

test('prewarm: the GPU job is admitted and submitted before the text exists; prepare adopts it and binds the text into plan and descriptor', async t => {
  const timings = []; let release; const ready = new Promise(resolve => release = resolve);
  const f = await setup(t, { warm: true, onReady: () => ready }), service = f.runtime.forContext(room4, undefined, 's-room', { room: true });
  const q = { ...question(f), onTiming: (stage, ms) => timings.push([stage, ms]) };
  assert.equal(await service.prewarm(q), true);
  assert.deepEqual(f.trace.filter(x => ['admit', 'submit', 'tts'].includes(x)), ['admit', 'submit'], 'admission and submit run while the model answers');
  const prepared = service.prepare({ ...q, text: 'Ett nytt svar.' });
  assert.ok(await settle(() => f.trace.includes('tts')), 'the voice starts while the worker is still starting');
  assert.equal(f.state.dispatched, 0, 'nothing renders before ready');
  release();
  const d = await prepared;
  assert.equal(f.trace.filter(x => x === 'admit').length, 1); assert.equal(f.trace.filter(x => x === 'submit').length, 1);
  assert.equal(d.exactText, 'Ett nytt svar.'); assert.equal(d.textSha256, digest('Ett nytt svar.'));
  await until(() => f.state.chunks === 3);
  const stages = timings.map(([stage]) => stage);
  for (const stage of ['prewarm_ms', 'warm_hit', 'worker_ready_ms', 'tts_first_byte_ms', 'first_frame_ms']) assert.ok(stages.includes(stage), stage);
  assert.deepEqual(timings.find(([stage]) => stage === 'warm_hit'), ['warm_hit', 1]);
  assert.ok(stages.indexOf('tts_first_byte_ms') < stages.indexOf('worker_ready_ms'), 'first PCM byte before the worker was ready');
  assert.deepEqual(timings.find(([stage]) => stage === 'tts_started_before_ready'), ['tts_started_before_ready', 1], 'warm admission: the voice risk is booked');
  assert.ok(timings.every(([, ms]) => Number.isSafeInteger(ms) && ms >= 0));
});

test('the admission fingerprint carries no text; the text is bound by the plan', async t => {
  const one = await setup(t), other = await setup(t);
  const a = await one.prepare(), b = await other.prepare({ text: 'En helt annan replik.' });
  assert.equal(one.admitted.fingerprint, other.admitted.fingerprint);
  assert.notEqual(a.textSha256, b.textSha256);
  const client = one.connect(a); await until(() => client.messages.length === 3);
  assert.equal(client.messages[0].plan.binding.textSha256, digest(one.input.text));
});

test('an unused prewarm stops once: discard (silence or stale answer), the request signal and its 45 s bound', async t => {
  const a = await setup(t), service = a.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(a);
  assert.equal(await service.prewarm(q), true);
  assert.equal(await service.discardPrewarm({ dealerId: 'dragan', owner: q.owner, requestId: 'another-question' }), false);
  assert.equal(await service.discardPrewarm({ dealerId: 'dragan', owner: 'other-owner', requestId: q.requestId }), false);
  assert.equal(await service.discardPrewarm({ dealerId: 'dragan', owner: q.owner, requestId: q.requestId }), true);
  assert.equal(a.state.cancelled, 1); assert.equal(a.admitted.signal.aborted, true);
  assert.equal(a.trace.includes('tts'), false); assert.equal(a.state.dispatched, 0); assert.deepEqual(a.preparationFailures, []);
  // A prepare for the discarded question admits afresh (the journal's request dedupe decides), never reuses the job.
  await a.prepare({ requestId: 'request-2' }); assert.equal(a.trace.filter(x => x === 'admit').length, 2);

  const b = await setup(t), abort = new AbortController();
  assert.equal(await b.runtime.forContext(room4, undefined, 's-room', { room: true }).prewarm({ ...question(b), signal: abort.signal }), true);
  abort.abort(); assert.ok(await settle(() => b.state.cancelled === 1)); assert.equal(b.state.dispatched, 0);

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000000 });
  const c = await setup(t);
  assert.equal(await c.runtime.forContext(room4, undefined, 's-room', { room: true }).prewarm(question(c)), true);
  t.mock.timers.tick(44999); await settle(() => false, 20); assert.equal(c.state.cancelled, 0);
  t.mock.timers.tick(1); assert.ok(await settle(() => c.state.cancelled === 1), 'an unused prewarm is cancelled after 45 s');
  assert.equal(c.trace.includes('tts'), false);
});

test('one prewarmed job per dealer: another owner never replaces it, and no prewarm opens a second GPU beside a running answer', async t => {
  const f = await setup(t, { busy: true, uniqueSessions: true }), service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  const other = { ...q, owner: 'other-owner', playerId: 'player-two', requestId: 'request-2' };
  assert.equal(await service.prewarm(q), true);
  assert.equal(await service.prewarm(other), false); assert.equal(f.trace.filter(x => x === 'admit').length, 1);
  // (The fixture's worker has called by now; a job whose worker had not would be kept loading, see the B2 tests.)
  await pause(5);
  assert.equal(await service.discardPrewarm({ dealerId: 'dragan', owner: q.owner, requestId: q.requestId }), true);
  // A prepared solo answer holds the dealer's GPU; the session's busy rule refuses a prewarm beside it.
  await f.prepare({ requestId: 'request-3' }); assert.equal(f.state.active, 1);
  assert.equal(await service.prewarm({ ...other, requestId: 'request-4' }), false);
  assert.equal(f.state.active, 1, 'never a second GPU beside a running answer');
  assert.equal(f.trace.filter(x => x === 'admit').length, 2, 'the prewarm beside a running answer makes no admission attempt');
  assert.deepEqual(f.preparationFailures, [], 'and no failure receipt: the question\'s prepare makes the one attempt');
});

test('a new question first lets the owner\'s cancelled answer release the dealer, then prewarms', async t => {
  const f = await setup(t, { busy: true, uniqueSessions: true, onCancel: () => pause(30) });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  await f.prepare({ requestId: 'request-0' }); assert.equal(f.state.active, 1);
  void f.runtime.cancelOwner(q.owner);
  assert.equal(await service.prewarm(q), true, 'the prewarm waited for the cancellation instead of failing busy');
  assert.equal(f.state.active, 1);
});

test('a prewarm that never submitted falls back to an ordinary admission when the text arrives', async t => {
  let admits = 0; const timings = [];
  const f = await setup(t, { onAdmit: () => { if (admits++ === 0) throw Object.assign(Error('generated_speech_session_busy'), { code: 'generated_speech_session_busy' }); } });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = { ...question(f), onTiming: (stage, ms) => timings.push([stage, ms]) };
  assert.equal(await service.prewarm(q), false);
  const d = await service.prepare({ ...q, text: f.input.text });
  assert.equal(admits, 2); assert.equal(d.exactText, f.input.text);
  assert.deepEqual(f.preparationFailures, [], 'a busy prewarm leaves no receipt');
  assert.deepEqual(timings.find(([stage]) => stage === 'warm_hit'), ['warm_hit', 0]);
});

test('PCM chunks are hashed as they arrive; the plan follows the final length and the verified hash', async t => {
  const chunks = [Buffer.alloc(12000, 3), Buffer.alloc(12000, 4), Buffer.alloc(12002, 5)], order = [];
  const f = await setup(t, { pcmChunks: chunks, onTtsChunk: () => order.push('chunk') });
  const d = await f.prepare({ onTiming: stage => { if (stage === 'tts_first_byte_ms') order.push('first-byte'); } });
  assert.deepEqual(order, ['chunk', 'first-byte', 'chunk', 'chunk']);
  const whole = Buffer.concat(chunks), client = f.connect(d); await until(() => client.messages.length === 3);
  const [ready, meta, pcm] = client.messages;
  assert.equal(ready.plan.binding.audioSha256, digest(whole)); assert.deepEqual(pcm, whole);
  assert.equal(meta.byteLength, whole.length); assert.equal(ready.plan.timeline.length, movingSpeechPcmFrameCount(whole.length));
});

test('cold admission never pays for voice before ready, unless the prewarm already made its worker ready', async t => {
  let release; const ready = new Promise(resolve => release = resolve), timings = [];
  const cold = await setup(t, { onReady: () => ready }), service = cold.runtime.forContext(room4, undefined, 's-room', { room: true });
  const q = { ...question(cold), onTiming: (stage, ms) => timings.push([stage, ms]) };
  assert.equal(await service.prewarm(q), true);
  const prepared = service.prepare({ ...q, text: cold.input.text });
  await settle(() => false, 50); assert.equal(cold.trace.includes('tts'), false, 'a cold worker that has not attested: no voice yet');
  release(); await prepared;
  assert.deepEqual(timings.find(([stage]) => stage === 'tts_started_before_ready'), ['tts_started_before_ready', 0]);
  // Ready during the model (the prewarm's worker attested): voice starts at once when the text arrives.
  const early = await setup(t), warmed = early.runtime.forContext(room4, undefined, 's-room', { room: true }), marks = [];
  const q2 = { ...question(early), onTiming: stage => marks.push(stage) };
  assert.equal(await warmed.prewarm(q2), true); await settle(() => marks.includes('worker_ready_ms'));
  await warmed.prepare({ ...q2, text: early.input.text });
  assert.ok(marks.indexOf('worker_ready_ms') < marks.indexOf('tts_first_byte_ms'));
});

test('a prewarm that reserved and then failed: the fallback is a new attempt with its own journal key; a solo deal window is given back', async t => {
  let submits = 0;
  const f = await setup(t, { deal: true, dedupe: true, onSubmit: () => { if (submits++ === 0) throw Error('generated_speech_moving_submission_unknown'); } });
  const service = f.runtime.forContext(f.input.context, 7, 'browser-1'), { text, ...q } = f.input;
  assert.equal(await service.prewarm(q), false);
  const d = await service.prepare({ ...q, text });
  assert.equal(f.admitted.requestId, fallbackRequestId(q.requestId), 'the journal sees a new attempt');
  assert.equal(d.requestId, q.requestId); assert.equal(d.presentationVersion, 7, 'the deal window was released by the failed prewarm and claimed again');
  assert.equal(f.preparationFailures.length, 1); assert.equal(f.preparationFailures[0].prewarm, true);
});

const fallbackRequestId = requestId => requestId.slice(0, 80) + ':p:' + digest(requestId).slice(0, 32);
const journalId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

test('review fix: a 127-128 character request id still gets a valid, deterministic fallback key and the answer stays spoken', async t => {
  for (const length of [126, 127, 128]) {
    let submits = 0;
    const f = await setup(t, { dedupe: true, onSubmit: () => { if (submits++ === 0) throw Error('generated_speech_moving_submission_unknown'); } });
    const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = { ...question(f), requestId: 'r'.repeat(length) };
    assert.equal(await service.prewarm(q), false);
    const d = await service.prepare({ ...q, text: f.input.text });
    assert.equal(d.kind, 'moving-speech-stream', 'the fallback is spoken, never text-only');
    assert.notEqual(f.admitted.requestId, q.requestId, 'never the spent key');
    assert.ok(journalId.test(f.admitted.requestId) && f.admitted.requestId.length <= 115);
    assert.equal(f.admitted.requestId, fallbackRequestId(q.requestId), 'deterministic per request id');
    assert.equal(d.requestId, q.requestId);
  }
  assert.notEqual(fallbackRequestId('r'.repeat(127)), fallbackRequestId('r'.repeat(128)));
});

test('review fix: live spent markers are never evicted by size', async t => {
  let submits = 0;
  const f = await setup(t, { dedupe: true, onSubmit: () => { if (submits++ < 257) throw Error('generated_speech_moving_submission_unknown'); } });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  for (let i = 0; i < 257; i++) assert.equal(await service.prewarm({ ...q, requestId: 'spent-' + i }), false);
  // The oldest marker is still live: its question admits under the fallback key, not the spent one.
  const d = await service.prepare({ ...q, requestId: 'spent-0', text: f.input.text });
  assert.equal(d.kind, 'moving-speech-stream');
  assert.equal(f.admitted.requestId, fallbackRequestId('spent-0'));
});

test('a discarded or failed prewarm never ends the question\'s timing early', async t => {
  const f = await setup(t), service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), stages = [];
  const q = { ...question(f), onTiming: stage => stages.push(stage) };
  assert.equal(await service.prewarm(q), true);
  await service.discardPrewarm({ dealerId: 'dragan', owner: q.owner, requestId: q.requestId });
  assert.equal(stages.includes('speech_end_ms'), false);
  await service.prepare({ ...q, requestId: 'request-2', text: f.input.text }); await until(() => f.state.chunks === 3);
  await f.runtime.cancelOwner(q.owner);
  assert.equal(stages.filter(stage => stage === 'speech_end_ms').length, 1, 'the answer\'s own record ends the timing');
  assert.ok(stages.indexOf('first_frame_ms') < stages.indexOf('speech_end_ms'));
});

test('drift Off: the prewarm starts no admission and leaves no receipt; the question\'s prepare reports the one refusal', async t => {
  const f = await setup(t, { admissionCheck: async () => { throw Error('drift_not_admitting'); } });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  assert.equal(await service.prewarm(q), false);
  assert.equal(f.trace.includes('admit'), false); assert.deepEqual(f.preparationFailures, []);
  await assert.rejects(service.prepare({ ...q, text: f.input.text }), /drift_not_admitting/);
  assert.equal(f.preparationFailures.length, 1); assert.equal(f.preparationFailures[0].prewarm, undefined);
});

// Latency (10 Nov 2026): 24.6 s from a warm table question to its voice in production; the prewarm reached the journal
// only after the text and three checks in a row held the first chunk.
// Review of #1268: the session's finalize runs inside dispatch (moving-speech-transport.mjs finish('complete')), so the
// answer is neither cancelled nor released while admission answers busy. The fake does the same (onFinalize).
test('latency: a question while the previous answer\'s session finalizes inside dispatch prewarms once it has ended, instead of being refused busy', async t => {
  let finalizing = null, release;
  const f = await setup(t, { busy: true, uniqueSessions: true,
    onFinalize: () => { finalizing ??= new Promise(resolve => { release = resolve; }); return finalizing; } });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true });
  await service.prepare({ ...f.input, context: undefined });
  await until(() => finalizing !== null);
  assert.equal(f.state.active, 1, 'the finished answer\'s session is still finalizing, inside dispatch');
  assert.equal(f.state.cancelled, 0, 'neither cancelled nor released yet');
  const warmed = service.prewarm({ ...question(f), owner: 'other-owner', playerId: 'player-two', requestId: 'request-2' });
  await settle(() => false, 30);
  assert.equal(f.trace.filter(x => x === 'admit').length, 1, 'no admission beside the finalizing session');
  release();
  assert.equal(await warmed, true, 'the prewarm waited for the finalize instead of being refused (and the question then admitting after its text)');
  assert.equal(f.trace.filter(x => x === 'admit').length, 2); assert.deepEqual(f.preparationFailures, []);
});

test('review of #1268: a prewarm whose question is already cancelled does not wait for another answer\'s finalize', async t => {
  const f = await setup(t, { busy: true, uniqueSessions: true, onFinalize: () => new Promise(() => {}) });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true });
  await service.prepare({ ...f.input, context: undefined });
  await until(() => f.state.producerDone === true);
  const cancelled = service.prewarm({ ...question(f), owner: 'other-owner', playerId: 'player-two', requestId: 'request-2', signal: AbortSignal.abort() });
  assert.equal(await Promise.race([cancelled, pause(1000).then(() => 'waited')]), false, 'resolved at once, not after the drain bound');
  assert.equal(f.trace.filter(x => x === 'admit').length, 1);
});

test('latency: one freshness check reads asker, journal, voice and publication side by side; the first failure in that order is its error', async t => {
  let slow = false;
  const f = await setup(t, { beforeCostly: () => slow && pause(80), assertSessionCurrent: () => slow && pause(80), onEvidence: () => slow && pause(80) });
  await f.prepare(); slow = true;
  const at = performance.now(); await f.admitted.beforeCostly(); const elapsed = performance.now() - at;
  // The transport's check (admit's beforeCostly): the asker (80 ms), the voice (its own asker check, 80 ms) and the
  // publication (80 ms) were 240 ms or more in a row.
  assert.ok(elapsed < 200, `one check took ${Math.round(elapsed)} ms`);
  f.state.profileChanged = true; f.state.projectRevision++;
  await assert.rejects(f.admitted.beforeCostly(), /generated_speech_profile_changed/, 'the voice before the publication, as in the series');
});

test('latency: a warm answer gets no separate check after ready (its voice checked when it started); a cold one checks before its voice, as before', async t => {
  for (const [warm, expected] of [[true, 1], [false, 3]]) {
    let release; const ready = new Promise(resolve => { release = resolve; });
    const f = await setup(t, { warm, onReady: () => ready });
    const prepared = f.prepare();
    await settle(() => f.trace.includes('ready'));
    if (warm) assert.ok(await settle(() => f.trace.includes('tts')), 'a warm voice starts before ready');
    await settle(() => false, 30); assert.equal(f.trace.includes('tts'), warm, 'a cold voice waits for ready');
    const before = f.state.reads; release(); await prepared;
    // warm: the check after the plan; cold: after ready, before the paid voice, and after the plan.
    assert.equal(f.state.reads - before, expected, warm ? 'warm' : 'cold');
  }
});

test('latency: the first chunk to the table stands on the transport check that just passed; an older one, or none, is awaited', async t => {
  for (const [label, checkedAt, expected] of [['fresh', () => performance.now(), 0], ['older than the window', () => performance.now() - 5000, 1], ['none', null, 1]]) {
    const f = await setup(t, { ...(checkedAt ? { checkedAt } : {}),
      onEvidence: state => { if (state.dispatched && !state.chunks) state.beforeFirst = (state.beforeFirst ?? 0) + 1; } });
    await roomPrepare(f); await until(() => f.state.chunks >= 1);
    assert.equal(f.state.beforeFirst ?? 0, expected, label);
    assert.deepEqual(f.failures, [], label);
  }
});

test('latency: after a first chunk that stood on the transport check, a publication change is found by the next background check and ends the answer', async t => {
  const f = await setup(t, { checkedAt: () => performance.now(), streamCheckIntervalMs: 20, chunkDelayMs: 40, pcm: Buffer.alloc(204000, 1),
    afterChunk: async state => { if (state.chunks === 1) state.projectRevision = 2; } });
  await roomPrepare(f);
  await within(() => f.state.cancelled === 1);
  assert.ok(f.state.chunks >= 1 && f.state.chunks <= 3, String(f.state.chunks)); assert.equal(f.admitted.signal.aborted, true);
  assert.deepEqual(f.failures.map(({ code, phase }) => ({ code, phase })), [{ code: 'moving_speech_context_changed', phase: 'chunk-current' }]);
});

test('a lane whose bank archive is not verified yet is unsupported and never reaches admission', async t => {
  let ready = false, admissions = 0;
  const original = Buffer.from('synthetic-original');
  const sourceSet = createMovingSpeechSourceSet({ dealerId: 'dragan', clips: [{ videoId, sha256: digest(original), bytes: original.length,
    fps: 24, frameCount: 24, width: 1080, height: 1920 }], rest: { videoId, frame: 7 } });
  const bank = { schemaVersion: 1, sourceSet, archive: record('bin', 'application/octet-stream', Buffer.from('bank')),
    receipt: record('json', 'application/json', Buffer.from('{}')) };
  const { EventEmitter } = await import('node:events');
  const options = { server: new EventEmitter(), origin, releaseSha256: h, ticketSecret: 'fixture-only'.repeat(4),
    lanes: [{ bank, sessions: { admit: async () => { admissions++; throw Error('fixture_no_admission'); } }, ready: () => ready }],
    resolveOwner: async () => 'owner-one', readRegistry: async () => ({ videos: [] }), readEvidence: async () => { throw Error('fixture_no_evidence'); },
    readRest: async () => new Response(null, { status: 404 }), onPreparationFailure: () => {},
    dealerRuntime: { async prepareMoving() { throw Error('fixture_no_voice'); } } };
  assert.throws(() => createMovingSpeechRuntime({ ...options, lanes: [{ ...options.lanes[0], ready: true }] }), /moving_speech_configuration/);
  const runtime = createMovingSpeechRuntime(options);
  t.after(() => runtime.close());
  const input = { owner: 'owner-one', playerId: 'player-one', requestId: 'request-dragan', dealerId: 'dragan', text: 'Hej.',
    context: { dealerId: 'dragan' }, beforeCostly: async () => {} };
  assert.equal(runtime.supports('dragan'), false);
  // Verifying or rejected: the server answers text-only for this dealer, never with still-image speech.
  assert.equal(runtime.withholds('dragan'), true); assert.equal(runtime.withholds('paow'), false);
  await assert.rejects(runtime.prepare(input), error => error.code === 'moving_speech_dealer_unavailable');
  assert.equal(await runtime.prewarm(input), false);
  assert.equal(admissions, 0);
  ready = true;
  assert.equal(runtime.supports('dragan'), true); assert.equal(runtime.withholds('dragan'), false);
});

test('a room answer reads only its own evidence reader from forContext, with the answer signal; a solo answer the generic one',async t=>{
  const f=await setup(t,{warm:true}),room=Object.freeze({operatorSlug:'kasino',roomId:'room-a',packageRevision:2,dealerId:'dragan'}),calls=[];
  const evidence=async(mediaId,bank,{signal}={})=>{calls.push({mediaId,dealerId:bank.sourceSet.dealerId,signal});const snapshot=f.evidence();
    snapshot.publicVideo=id=>({id,sha256:f.registry.videos.find(v=>v.id===id).sha256,src:'/api/presentation/room-video/kasino/room-a/2/dragan/'+id});return snapshot;};
  const d=await f.runtime.forContext(room,undefined,'s-room',{room:true,evidence}).prepare({...f.input,context:undefined});
  assert.equal(f.state.reads,0,'the generic reader is never asked for a room answer');
  assert.ok(calls.length>0&&calls.every(call=>call.mediaId===f.sourceSet.rest.videoId&&call.dealerId==='dragan'&&call.signal instanceof AbortSignal));
  const asker=f.connect(d);assert.equal((await asker.opened).status,101);await until(()=>asker.messages.length>0);
  assert.ok(asker.messages[0].sequence.sources.length>0);
  assert.ok(asker.messages[0].sequence.sources.every(source=>source.url.startsWith('/api/presentation/room-video/kasino/room-a/2/dragan/')));
  const solo=await setup(t,{warm:true});await solo.runtime.prepare(solo.input);
  assert.ok(solo.state.reads>0&&solo.state.evidenceSignals.every(signal=>signal instanceof AbortSignal));
});

test('room: with the real room reader, a retired dealer or an archived bank clip after chunk 1 stops the answer', async t => {
  for (const change of ['retired', 'archived']) {
    let archived = false;
    const f = await setup(t, { streamCheckIntervalMs: 0, afterChunk: async state => { if (state.chunks === 1) { if (change === 'retired') state.projectRevision = 2; else archived = true; } } });
    const rest = f.evidence().frozenContext.records.find(row => row.id === videoId);
    const evidence = createRoomSpeechEvidence({
      capture: async () => ({ configVersion: 'room-config-a', projectRevision: f.state.projectRevision, frozenContext: f.evidence().frozenContext }),
      unchanged: async () => true, readProjectRevision: async () => f.state.projectRevision,
      readMedia: async () => [{ id: videoId, revision: archived ? 'media-2' : 'media-1', record: { ...structuredClone(rest),
        classification: { ...rest.classification, ...(archived ? { archived: true } : {}) } } }] });
    await f.runtime.forContext(room4, undefined, 's-room', { room: true, evidence }).prepare({ ...f.input, context: undefined });
    await until(() => f.state.cancelled === 1);
    // Chunk 2's background check finds the change: chunk 2 is already out, nothing after it.
    assert.equal(f.state.chunks, 2, change);
    // The receipt names a changed publication; an unknown room-path error is reported generically.
    assert.equal(f.failures.length, 1, change); assert.equal(f.failures[0].phase, 'chunk-current', change);
    if (change === 'retired') assert.equal(f.failures[0].code, 'moving_speech_context_changed');
  }
});

test('bank registry: addLane takes a dealer into service without a restart, replaces its bank for new questions only, removeLane turns it off', async t => {
  const original = Buffer.from('synthetic-original'), admissions = [];
  const bankFor = (dealerId, label) => {
    const sourceSet = createMovingSpeechSourceSet({ dealerId, clips: [{ videoId, sha256: digest(original), bytes: original.length,
      fps: 24, frameCount: 24, width: 1080, height: 1920 }], rest: { videoId, frame: 7 } });
    const own = (extension, type, bytes) => ({ ...record(extension, type, bytes), pathname: record(extension, type, bytes).pathname.replace('/dragan/', `/${dealerId}/`) });
    return { schemaVersion: 1, sourceSet, archive: own('bin', 'application/octet-stream', Buffer.from('bank ' + label)),
      receipt: own('json', 'application/json', Buffer.from('{}')) };
  };
  const checks = [], gates = new Map();
  const laneFor = (bank, name) => ({ bank, sessions: { admit: async () => { admissions.push(name); throw Error('fixture_stop_after_admission'); } },
    admissionCheck: async () => { checks.push(name); await gates.get(name)?.promise; return { dealerId: bank.sourceSet.dealerId }; } });
  const ask = requestId => runtime.prepare({ owner: 'owner-one', playerId: 'player-one', requestId, dealerId: 'paow', text: 'Hej.',
    context: { dealerId: 'paow' }, beforeCostly: async () => {} });
  const { EventEmitter } = await import('node:events');
  const runtime = createMovingSpeechRuntime({ server: new EventEmitter(), origin, releaseSha256: h, ticketSecret: 'fixture-only'.repeat(4),
    lanes: [laneFor(bankFor('dragan', 'env'), 'dragan')],
    resolveOwner: async () => 'owner-one', readRegistry: async () => ({ videos: [] }), readEvidence: async () => { throw Error('fixture_no_evidence'); },
    readRest: async () => new Response(null, { status: 404 }), onPreparationFailure: () => {},
    dealerRuntime: { async prepareMoving() { throw Error('fixture_no_voice'); } } });
  t.after(() => runtime.close());
  assert.equal(runtime.supports('paow'), false); assert.equal(runtime.withholds('paow'), false);
  runtime.addLane(laneFor(bankFor('paow', 'one'), 'paow-one'));
  assert.equal(runtime.supports('paow'), true); assert.equal(runtime.supports('dragan'), true);
  // An attempt under way keeps its lane when the bank is replaced; the next question uses the new lane.
  let release; gates.set('paow-one', { promise: new Promise(resolve => { release = resolve; }) });
  const running = ask('request-running');
  await until(() => checks.includes('paow-one'));
  runtime.addLane(laneFor(bankFor('paow', 'two'), 'paow-two'));
  assert.equal(runtime.supports('paow'), true);
  release(); await assert.rejects(running);
  await assert.rejects(ask('request-next'));
  assert.deepEqual(checks, ['paow-one', 'paow-two']);
  for (const invalid of [{}, { bank: bankFor('paow', 'x'), sessions: {} }, { bank: { schemaVersion: 2 }, sessions: { admit: async () => {} } }])
    assert.throws(() => runtime.addLane(invalid), /moving_speech_configuration|moving_bank_artifacts_invalid/);
  assert.equal(runtime.supports('paow'), true, 'a refused lane leaves the current one in place');
  await runtime.removeLane('paow');
  assert.equal(runtime.supports('paow'), false); assert.equal(runtime.withholds('paow'), false, 'a removed dealer is unsupported, not withheld');
  assert.deepEqual(await runtime.removeLane('paow'), []);
  // At most 32 dealers while running.
  for (let i = 1; i < 32; i++) runtime.addLane(laneFor(bankFor('d' + i, 'n'), 'd' + i));
  assert.throws(() => runtime.addLane(laneFor(bankFor('extra', 'n'), 'extra')), /moving_speech_configuration/);
  runtime.addLane(laneFor(bankFor('d1', 'again'), 'd1-again'));
  assert.equal(admissions.length, 0);
});

test('bank registry: with every bank in the project document the runtime starts without a lane and denies a capability no bank issued', async t => {
  const { EventEmitter } = await import('node:events');
  const runtime = createMovingSpeechRuntime({ server: new EventEmitter(), origin, releaseSha256: h, ticketSecret: 'fixture-only'.repeat(4), lanes: [],
    resolveOwner: async () => 'owner-one', readRegistry: async () => ({ videos: [] }), readEvidence: async () => { throw Error('fixture_no_evidence'); },
    readRest: async () => new Response(null, { status: 404 }), onPreparationFailure: () => {},
    dealerRuntime: { async prepareMoving() { throw Error('fixture_no_voice'); } } });
  t.after(() => runtime.close());
  assert.equal(runtime.supports('paow'), false);
  for (const url of [`/api/moving-speech/${'a'.repeat(32)}/rest`, '/api/moving-speech/bank/archive']) {
    const statuses = [];
    assert.equal(await runtime.handleHttp({ url, method: 'GET', headers: {} }, { writeHead: status => statuses.push(status), end: () => {} }), true);
    assert.deepEqual(statuses, [403]);
  }
});

// PR E (tal under given, 9 Nov 2026): the shared table's opening line in the runtime (forRoomOpening), the port the
// opening line (shared-room-opening-line.mjs) uses: plan over the predicted opening, reservation bound to its take key,
// the cue's silence before the voice, a relay bound to that plan.
const waitFor = async (check, ms = 4000) => { const end = Date.now() + ms; while (!check()) { if (Date.now() > end) assert.fail('opening fixture did not settle'); await pause(5); } };
function openingRound(roomId = 'room-a', roundKey = 'window-a') {
  const rooms = createRoomDealReservations(); rooms.committed(roomId, roundKey);
  let claim = null;
  const reservation = { bind: takeKey => (claim = rooms.claim(roomId, roundKey, takeKey)),
    assertCurrent: () => { if (!claim) throw Object.assign(Error('moving_deal_changed'), { code: 'moving_deal_changed' }); claim.assertCurrent(); } };
  return { rooms, reservation, get claim() { return claim; } };
}
const openingInput = (round, overrides = {}) => ({ roomId: 'room-a', roundKey: 'window-a', requestId: 'opening-1', dealerId: 'dragan', context: room4,
  operatorId: 'operator-a', text: 'Lycka till, Jakob!', receipt: { version: 7, payload: JSON.stringify(predictOpeningEvents([3])) },
  cueFor: plan => openingSpeechCue(plan), reservation: round.reservation, ...overrides });
const warmInput = input => { const { text: _t, receipt: _r, cueFor: _c, reservation: _v, ...rest } = input; return rest; };

test('opening line: the plan over the predicted deal is bound to its take key, the cue\'s silence precedes the voice, and every socket gets its own ticket at the start', async t => {
  const f = await setup(t, { deal: true }), round = openingRound(), port = f.runtime.forRoomOpening();
  const { descriptor, takeKey, cue } = await port.prepare(openingInput(round));
  const expected = prepareMovingDealPlan({ receipt: openingInput(round).receipt, version: 7, frozenContext: f.evidence().frozenContext, sourceSet: f.sourceSet,
    publicVideo: id => ({ id, src: '/api/presentation/registered-video/fixture/' + id }) });
  assert.equal(takeKey, preparedOpeningTakeKey(expected), 'the reservation is bound to the planned opening\'s takes');
  assert.deepEqual({ ...cue }, { after: 0, frame: 9, silenceMs: 375, audioLeadMs: 220 });
  assert.equal(descriptor.presentationVersion, 7); assert.equal(descriptor.ticket, null, 'no asker: the descriptor itself is no ticket');
  assert.equal(descriptor.exactText, 'Lycka till, Jakob!');
  assert.equal(f.admitted.requestId, 'opening-1'); assert.equal(f.admitted.ownerHash, digest('room-opening:room-a'));
  assert.throws(() => round.rooms.claim('room-a', 'window-a', takeKey), /not_available/, 'one line per round');
  // Rendered during the betting window: nobody listens yet, and the GPU keeps going to the end (the finished producer
  // releases its journal lease); the buffer waits for the start.
  await waitFor(() => f.state.producerDone); await pause(600);
  assert.equal(f.state.chunks, 4); assert.deepEqual(f.failures, []);
  // The committed start deals exactly these takes: each socket gets its ticket.
  assert.equal(round.rooms.planned('room-a', 'window-a', takeKey), true); round.claim.finish();
  const ticket = port.issue(descriptor, { owner: 'owner-one', playerId: 'player-one' });
  const client = f.connect(ticket); assert.equal((await client.opened).status, 101);
  await waitFor(() => client.messages.length >= 3);
  const [ready, pcm, bytes] = client.messages;
  assert.equal(ready.sequence.version, 7); assert.deepEqual(ready.sequence.steps.map(s => s.video.filmedTake.takeKey), ['4:i', 'dealer:base', '4:base', 'hole:base']);
  assert.ok(ready.plan.timeline.every((row, k) => k >= ready.sequence.frames.length || row.take === ready.sequence.frames[k].take && row.frame === ready.sequence.frames[k].frame),
    'speech frame k is plan frame k');
  assert.equal(pcm.byteLength, 375 * 48 + f.pcm.length); assert.equal(bytes.length, pcm.byteLength);
  assert.ok(bytes.subarray(0, 375 * 48).every(b => b === 0), '375 ms of silence before the voice');
  assert.deepEqual(bytes.subarray(375 * 48), f.pcm);
  client.send({ t: 'credit', id: ready.plan.start.id, frames: 48 }); await client.played();
  assert.equal((await client.close).code, 1000);
});

test('opening line: once the plan no longer holds, late packets are dropped and no ticket is issued', async t => {
  for (const change of ['round', 'takes', 'release']) {
    let hold; const first = new Promise(resolve => { hold = resolve; });
    const round = openingRound();
    const f = await setup(t, { deal: true, afterChunk: async state => { if (state.chunks === 1) { hold(); await pause(20); } } });
    const port = f.runtime.forRoomOpening();
    const { descriptor, takeKey } = await port.prepare(openingInput(round));
    await first;
    if (change === 'round') round.rooms.committed('room-a', 'window-b');
    else if (change === 'takes') round.rooms.planned('room-a', 'window-a', 'b'.repeat(64));
    else round.claim.release();
    await waitFor(() => f.state.cancelled === 1);
    assert.equal(f.state.chunks, 1, change + ': no packet after the plan changed');
    assert.equal(f.failures[0].code, 'moving_deal_changed', change);
    assert.equal(port.issue(descriptor, { owner: 'owner-one', playerId: 'player-one' }), null, change);
    assert.match(takeKey, /^[a-f0-9]{64}$/);
  }
});

test('opening line: a bank without the deal takes falls back before any paid work; a prewarmed job is stopped', async t => {
  const f = await setup(t, { deal: true, bankDealClips: false }), round = openingRound(), port = f.runtime.forRoomOpening();
  await assert.rejects(port.prepare(openingInput(round)), error => error.code === 'moving_deal_source_mismatch');
  assert.equal(f.trace.includes('admit'), false, 'no admission, no reservation of the budget');
  assert.equal(f.trace.includes('tts'), false); assert.equal(round.claim, null, 'the round stays open');
  // Prewarmed while the text was asked for: the job is admitted, then stopped when the plan fails; no voice, no dispatch.
  const g = await setup(t, { deal: true, bankDealClips: false }), round2 = openingRound(), port2 = g.runtime.forRoomOpening();
  assert.equal(await port2.prewarm(warmInput(openingInput(round2))), true);
  await assert.rejects(port2.prepare(openingInput(round2)), error => error.code === 'moving_deal_source_mismatch');
  assert.equal(g.trace.filter(x => x === 'admit').length, 1, 'the prewarm was adopted, never a second admission');
  assert.equal(g.state.cancelled, 1); assert.equal(g.trace.includes('tts'), false); assert.equal(g.state.dispatched, 0);
});

test('opening line: a dealer without a lane gets no job; prewarm adoption, discard and a second render keep their own keys', async t => {
  const f = await setup(t, { deal: true, uniqueSessions: true }), port = f.runtime.forRoomOpening();
  const astrid = { ...room4, dealerId: 'astrid' }, round = openingRound();
  assert.equal(await port.prewarm(warmInput(openingInput(round, { dealerId: 'astrid', context: astrid }))), false);
  await assert.rejects(port.prepare(openingInput(round, { dealerId: 'astrid', context: astrid })), /moving_speech_dealer_unavailable/);
  assert.equal(f.trace.includes('admit'), false, 'no paid job for a dealer without moving speech');
  // A dropped line before its render: discard stops the prewarm.
  assert.equal(await port.prewarm(warmInput(openingInput(round))), true);
  assert.equal(await port.discard({ roomId: 'room-a', requestId: 'opening-1', descriptor: null }), true);
  await waitFor(() => f.state.cancelled === 1);
  // Prewarm adopted by the render; the seats change and the second render is a new attempt under its own journal key.
  assert.equal(await port.prewarm(warmInput(openingInput(round, { requestId: 'opening-2' }))), true);
  const one = await port.prepare(openingInput(round, { requestId: 'opening-2' }));
  assert.equal(f.trace.filter(x => x === 'admit').length, 2); assert.equal(f.admitted.requestId, 'opening-2');
  round.claim.release();
  await port.discard({ roomId: 'room-a', requestId: 'opening-2', descriptor: one.descriptor });
  const two = await port.prepare(openingInput(round, { requestId: 'opening-2', receipt: { version: 7, payload: JSON.stringify(predictOpeningEvents([3, 5])) } }));
  assert.notEqual(two.takeKey, one.takeKey); assert.notEqual(two.descriptor.id, one.descriptor.id);
  assert.match(f.admitted.requestId, /^opening-2:r2:[a-f0-9]{24}$/);
  assert.equal(port.issue(one.descriptor, { owner: 'owner-one', playerId: 'player-one' }), null, 'the discarded render is gone');
  assert.ok(port.issue(two.descriptor, { owner: 'owner-one', playerId: 'player-one' }));
});

test("opening line: the line's signal stops a submitted prewarm; the dealer's warm hold grows only once the line plays", async t => {
  const holds = [];
  // The fixture's own solo round starts hold too ('solo'); only spoken lines count here.
  t.after(movingSpeechWarmPolicy.register('dragan', { hold: async ({ reason }) => { if (reason === 'speech') holds.push(reason); }, holdMs: 1 }));
  const g = await setup(t, { deal: true }), warmPort = g.runtime.forRoomOpening(), controller = new AbortController();
  assert.equal(await warmPort.prewarm({ ...warmInput(openingInput(openingRound())), signal: controller.signal }), true);
  controller.abort();
  await waitFor(() => g.state.cancelled === 1);
  assert.equal(g.state.dispatched, 0); assert.equal(g.trace.includes('tts'), false);
  // Rendered during the window: no hold yet (nobody hears it), and none from the stopped prewarm.
  const f = await setup(t, { deal: true }), round = openingRound(), port = f.runtime.forRoomOpening();
  const { descriptor, takeKey } = await port.prepare(openingInput(round));
  await waitFor(() => f.state.producerDone); await pause(20);
  assert.deepEqual(holds, []);
  round.rooms.planned('room-a', 'window-a', takeKey); round.claim.finish();
  assert.ok(port.issue(descriptor, { owner: 'owner-one', playerId: 'player-one' }));
  assert.ok(port.issue(descriptor, { owner: 'owner-two', playerId: 'player-two' }));
  await pause(5);
  assert.deepEqual(holds, ['speech'], 'the first ticket holds the dealer warm, once');
  await port.discard({ roomId: 'room-a', requestId: 'opening-1', descriptor });
});

// Förbuffring (11 Nov 2026): a socket that asked for it gets the rendered line's ticket before the start and buffers the
// line from the relay. Such a ticket is no play: the line renders to its end, waits for the start and is ended by the
// same reasons as without it, whatever the buffering browser does.
test('opening line: a ticket before the start buffers the line from the relay, decides nothing about the line and is not issued after the start', async t => {
  const holds = [];
  t.after(movingSpeechWarmPolicy.register('dragan', { hold: async ({ reason }) => { if (reason === 'speech') holds.push(reason); }, holdMs: 1 }));
  const f = await setup(t, { deal: true }), round = openingRound(), port = f.runtime.forRoomOpening();
  const { descriptor, takeKey } = await port.prepare(openingInput(round));
  const early = port.buffer(descriptor, { owner: 'owner-one', playerId: 'player-one' });
  assert.match(early.ticket, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/); assert.equal(early.id, descriptor.id);
  const client = f.connect(early); assert.equal((await client.opened).status, 101);
  await waitFor(() => client.messages.length >= 3);
  const ready = client.messages[0];
  client.send({ t: 'credit', id: ready.plan.start.id, frames: 48 });
  await waitFor(() => f.state.producerDone && client.messages.filter(message => message.t === 'lapp').length === 4);
  // The whole line is in the browser; the start has not come: no done, nobody counts as hearing it, nothing is held warm.
  await pause(700);
  assert.equal(client.messages.some(message => message.t === 'done'), false, 'the line is not closed before its start');
  assert.deepEqual(holds, []); assert.deepEqual(f.failures, []); assert.equal(client.socket.readyState, WebSocket.OPEN);
  // The committed start deals these takes: its own tickets go out, and the buffered line is played from the buffer.
  assert.equal(round.rooms.planned('room-a', 'window-a', takeKey), true); round.claim.finish();
  // Every socket gets the start's ticket, also the one that buffers; that browser plays from its buffer and leaves it unused.
  assert.ok(port.issue(descriptor, { owner: 'owner-one', playerId: 'player-one' }));
  assert.equal(port.buffer(descriptor, { owner: 'owner-one', playerId: 'player-one' }), null, 'no buffer ticket once the start has its own');
  await pause(5); assert.deepEqual(holds, ['speech'], 'the start holds the dealer warm, the buffer ticket did not');
  await client.played();
  assert.equal((await client.close).code, 1000);
  // The unused start ticket is spare: the line ends when it was played, not when that ticket expires (15 s).
  await waitFor(() => port.issue(descriptor, { owner: 'owner-two', playerId: 'player-two' }) === null, 1500);
  assert.deepEqual(f.failures, []);
});

test('opening line: a buffering browser that leaves does not end the line, and a line without a start ends its buffering browsers', async t => {
  // It leaves before the start: the line still waits for the start, whose ticket plays it.
  const f = await setup(t, { deal: true }), round = openingRound(), port = f.runtime.forRoomOpening();
  const { descriptor, takeKey } = await port.prepare(openingInput(round));
  const gone = f.connect(port.buffer(descriptor, { owner: 'owner-one', playerId: 'player-one' })); assert.equal((await gone.opened).status, 101);
  await waitFor(() => gone.messages.length >= 3);
  gone.socket.close(); await gone.close;
  // An unredeemed buffer ticket decides nothing either.
  assert.ok(port.buffer(descriptor, { owner: 'owner-one', playerId: 'player-one' }));
  await waitFor(() => f.state.producerDone); await pause(700);
  assert.deepEqual(f.failures, []); assert.equal(f.state.chunks, 4, 'the line rendered to its end');
  round.rooms.planned('room-a', 'window-a', takeKey); round.claim.finish();
  const client = f.connect(port.issue(descriptor, { owner: 'owner-one', playerId: 'player-one' })); assert.equal((await client.opened).status, 101);
  await waitFor(() => client.messages.length >= 3);
  client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 48 }); await client.played();
  assert.equal((await client.close).code, 1000);
  // No start (the bet was taken back, the plan changed, the round ended): the line's discard closes the buffering stream.
  const g = await setup(t, { deal: true }), other = openingRound(), second = g.runtime.forRoomOpening();
  const rendered = await second.prepare(openingInput(other));
  const waiting = g.connect(second.buffer(rendered.descriptor, { owner: 'owner-one', playerId: 'player-one' })); assert.equal((await waiting.opened).status, 101);
  await waitFor(() => waiting.messages.length >= 3 && g.state.producerDone);
  assert.equal(await second.discard({ roomId: 'room-a', requestId: 'opening-1', descriptor: rendered.descriptor }), true);
  await waiting.close;
  assert.equal(waiting.messages.some(message => message.t === 'done'), false);
  assert.equal(second.buffer(rendered.descriptor, { owner: 'owner-one', playerId: 'player-one' }), null);
  assert.equal(g.state.cancelled, 1, 'the one session is released once, as for a line nobody buffered');
});

// A (10 Nov 2026): the start line names the admission's phases, so the prewarm's 7.9 s can be split after deploy.
test('the start line names the admission phases in ms, the session\'s beside the runtime\'s; unsafe values are left out', async t => {
  const { MOVING_SPEECH_START_PHASES } = await import('../../../services/game/speech/moving/moving-speech-runtime.mjs');
  const { MOVING_SPEECH_START_PHASES: forwarded, safeChildDiagnosticLine } = await import('../../../ops/cloud/child-diagnostics.mjs');
  assert.deepEqual(forwarded, MOVING_SPEECH_START_PHASES, 'the platform log forwards exactly these fields');
  const lines = [];
  t.mock.method(console, 'info', line => { try { const value = JSON.parse(line); if (value.event === 'moving_speech_start') lines.push(value); } catch {} });
  const f = await setup(t, { sessionTimings: () => ({ capacityMs: 12, runpodPostMs: 34, reserveMs: -1, leaseMs: 1.5, bogusMs: 9 }) });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  assert.equal(await service.prewarm(q), true);
  await service.prepare({ ...q, text: f.input.text });
  await until(() => lines.length === 1);
  const [line] = lines;
  for (const key of ['drainMs', 'guardMs', 'voiceMs', 'publicationMs', 'sourceMs', 'admitMs', 'submitMs', 'admissionMs'])
    assert.ok(Number.isSafeInteger(line[key]) && line[key] >= 0, key);
  assert.equal(line.capacityMs, 12); assert.equal(line.runpodPostMs, 34); assert.equal(line.warmHit, true);
  for (const key of ['reserveMs', 'leaseMs', 'bogusMs']) assert.equal(Object.hasOwn(line, key), false, key);
  assert.ok(line.admissionMs >= line.submitMs && line.admissionMs >= line.admitMs);
  const kept = JSON.parse(safeChildDiagnosticLine(JSON.stringify(line)));
  for (const key of MOVING_SPEECH_START_PHASES) assert.equal(kept[key], line[key], key);
});

// D (10 Nov 2026): the asker's check and the drift admission run beside the publication and registry reads; the voice
// waits for them (its first check is the guard itself), so Off still stops it before any voice step.
test('latency: the guard runs beside the reads; the first check of the voice is the guard, later ones wait for it', async t => {
  let asked = 0, askedAtAdmit = null, admittedAt = null, voiceStarted = null, guardDone = null;
  const f = await setup(t, {
    beforeCostly: async () => { asked++; await pause(60); },
    admissionCheck: async () => { await pause(60); guardDone = performance.now(); },
    onEvidence: () => pause(100),
    onPrepare: () => { voiceStarted = performance.now(); },
    onAdmit: () => { admittedAt ??= performance.now(); askedAtAdmit ??= asked; },
  });
  const at = performance.now(); await f.prepare();
  // In a row the guard (60 + 60 ms) and then the publication (100 ms) were 220 ms or more before the admission.
  assert.ok(admittedAt - at < 200, `admission after ${Math.round(admittedAt - at)} ms`);
  assert.ok(voiceStarted >= guardDone, 'the voice began only after the drift admission passed');
  assert.equal(askedAtAdmit, 1, 'the asker check of the guard stood in for the first one of the voice');
});

// A (10 Nov 2026): the opening port's free check. Production showed the round's first bet prewarming a GPU job for a
// line the dealer's material could not carry; the render found out, the job was cancelled at the provider and a
// question asked at the same moment got text only. The check runs the render's own planning and starts nothing.
test('opening line: the free check plans the opening exactly as the render does, and admits, reserves and journals nothing', async t => {
  const f = await setup(t, { deal: true }), round = openingRound(), port = f.runtime.forRoomOpening();
  const planned = await port.plannable(openingInput(round));
  assert.deepEqual(f.trace, [], 'no asker check, no voice, no admission, no submit');
  assert.equal(round.claim, null, 'the round is not reserved'); assert.equal(f.state.reads, 1, 'one publication read');
  assert.equal(Object.isFrozen(planned), true); assert.deepEqual(Object.keys(planned), ['takeKey', 'cue']);
  // The render that follows plans the same take key and cue: one planning function, not two.
  const rendered = await port.prepare(openingInput(round));
  assert.equal(planned.takeKey, rendered.takeKey); assert.deepEqual({ ...planned.cue }, { ...rendered.cue });
  await port.discard({ roomId: 'room-a', requestId: 'opening-1', descriptor: rendered.descriptor });
  // An aborted line and a context of another dealer are refused before any read.
  const reads = f.state.reads;
  await assert.rejects(port.plannable({ ...openingInput(round), signal: AbortSignal.abort() }));
  await assert.rejects(port.plannable(openingInput(round, { context: { ...room4, dealerId: 'maud' } })), /moving_speech_input/);
  await assert.rejects(port.plannable(openingInput(round, { dealerId: 'astrid', context: { ...room4, dealerId: 'astrid' } })), /moving_speech_dealer_unavailable/);
  assert.equal(f.state.reads, reads);
});

test('opening line: the free check names the plan\'s own code when the material cannot carry the line; a failed read is not such a code', async t => {
  // The bank lacks the deal takes the publication has.
  const bankless = await setup(t, { deal: true, bankDealClips: false });
  await assert.rejects(bankless.runtime.forRoomOpening().plannable(openingInput(openingRound())), error => error.code === 'moving_deal_source_mismatch');
  // The publication has no deal takes linked to the project's rows (Maud and Vera, 10 Nov 2026).
  const unlinked = await setup(t, { deal: true, dealLines: false });
  await assert.rejects(unlinked.runtime.forRoomOpening().plannable(openingInput(openingRound())), error => error.code === 'moving_deal_exact_video_missing');
  // The same code as the render gives, which the room pauses on.
  await assert.rejects(unlinked.runtime.forRoomOpening().prepare(openingInput(openingRound())), error => error.code === 'moving_deal_exact_video_missing');
  for (const f of [bankless, unlinked]) { assert.equal(f.trace.includes('admit'), false); assert.equal(f.trace.includes('tts'), false); }
  // A receipt that is no opening is the plan's code as well; a publication that cannot be read is the read's own error.
  await assert.rejects(unlinked.runtime.forRoomOpening().plannable(openingInput(openingRound(), { receipt: { version: 7, payload: '[]' } })),
    error => error.code === 'moving_deal_opening_required');
  const unread = await setup(t, { deal: true, onEvidence: () => { throw Object.assign(Error('moving_speech_publication_changed'), { code: 'moving_speech_publication_changed' }); } });
  await assert.rejects(unread.runtime.forRoomOpening().plannable(openingInput(openingRound())), error => error.code === 'moving_speech_publication_changed');
  assert.deepEqual(unread.trace, []);
});

// 10 Nov 2026 (tal under given): the table plans its opening with the dealer's shoe transitions (the reach for the shoe,
// then the base takes and the hole card). The free check and the render share one planning (openingDealPlan), so both
// plan with those transitions; else the check would drop every line with moving_deal_exact_video_missing before the
// render could try.
// The table's committed start for the fixture's publication: every deal event with the take the shared room films
// (filmedDealSelection with shoeTransitions, as shared-room-presentation-selection.mjs).
function committedStart(f, events) {
  const { project, inventory } = f.evidence().frozenContext;
  return events.map(event => {
    if (event.type !== 'deal') return event;
    const chosen = filmedDealSelection({ project, inventory, dealerId: 'dragan', sourceEvent: event, published: events, shoeTransitions: true, profile: DRAGAN_KEVIN_PROFILE });
    assert.ok(chosen?.video, 'the table films every opening card');
    return { ...event, filmedTake: { ...chosen.filmedTake, id: chosen.video.id, sha256: chosen.video.sha256 }, filmedTransitions: chosen.transitions };
  });
}
const TO_SHOE = '00000000-0000-4000-9000-000000000001';
test('opening line with shoe transitions: the free check and the render plan the table\'s own opening, the reach for the shoe first', async t => {
  const f = await setup(t, { deal: true, shoe: true }), round = openingRound(), port = f.runtime.forRoomOpening(), input = openingInput(round);
  const committed = committedStart(f, JSON.parse(input.receipt.payload)), deals = committed.filter(event => event.type === 'deal');
  assert.deepEqual(deals.map(event => event.filmedTake.takeKey), ['4:base', 'dealer:base', '4:base', 'hole:base'], 'the table deals the base takes');
  assert.equal(deals[0].filmedTransitions.before.id, TO_SHOE, 'after the reach for the shoe');
  const planned = await port.plannable(input);
  assert.deepEqual(f.trace, [], 'the check is still free');
  assert.equal(planned.takeKey, committedOpeningTakeKey(committed), 'the check plans the takes the table commits');
  const rendered = await port.prepare(input);
  assert.equal(rendered.takeKey, planned.takeKey); assert.deepEqual({ ...rendered.cue }, { ...planned.cue });
  assert.equal(round.rooms.planned('room-a', 'window-a', committedOpeningTakeKey(committed)), true, 'the committed start finds the line planned for its takes');
  // The rendered sequence: the to-shoe clip whole (24 frames, no card), then the four takes; the voice 600 ms into the reach.
  const frozenContext = f.evidence().frozenContext;
  const expected = prepareMovingDealPlan({ receipt: input.receipt, version: 7, frozenContext, sourceSet: f.sourceSet,
    publicVideo: id => ({ id, src: '/api/presentation/registered-video/fixture/' + id }), transitions: movingDealTransitions(frozenContext, 'dragan') });
  assert.equal(rendered.takeKey, preparedOpeningTakeKey(expected));
  assert.deepEqual(expected.steps.map(step => [step.transition ?? step.video.filmedTake.takeKey, step.end - step.first]),
    [['before', 24], ...['4:base', 'dealer:base', '4:base', 'hole:base'].map(key => [key, DRAGAN_KEVIN_PROFILE.takes.find(take => take.key === key).frames])]);
  assert.deepEqual({ ...rendered.cue }, { after: 0, frame: 9, silenceMs: 375, audioLeadMs: 220 });
  await waitFor(() => f.state.producerDone); round.claim.finish();
  const client = f.connect(port.issue(rendered.descriptor, { owner: 'owner-one', playerId: 'player-one' })); assert.equal((await client.opened).status, 101);
  await waitFor(() => client.messages.length >= 1);
  const [ready] = client.messages;
  assert.deepEqual(ready.sequence.steps.map(step => step.transition ?? step.video.filmedTake.takeKey), ['before', '4:base', 'dealer:base', '4:base', 'hole:base']);
  assert.equal(Object.hasOwn(ready.sequence.steps[0], 'event'), false, 'the transition step carries no card');
  assert.ok(ready.sequence.frames.slice(0, 24).every((row, k) => row.take === 'clip-' + TO_SHOE && row.frame === k));
  assert.ok(ready.plan.timeline.every((row, k) => k >= ready.sequence.frames.length || row.take === ready.sequence.frames[k].take && row.frame === ready.sequence.frames[k].frame),
    'speech frame k is plan frame k, the transition included');
  client.socket.terminate();
  await port.discard({ roomId: 'room-a', requestId: 'opening-1', descriptor: rendered.descriptor });
});

test('opening line with shoe transitions: a bank built before it held them is refused by the free check, structurally and before any prewarm', async t => {
  const f = await setup(t, { deal: true, shoe: true, bankShoeClips: false }), port = f.runtime.forRoomOpening();
  await assert.rejects(port.plannable(openingInput(openingRound())), error => error.code === 'moving_deal_source_mismatch');
  // The render gives the same code, so the pause is the same whichever of the two finds it.
  await assert.rejects(port.prepare(openingInput(openingRound())), error => error.code === 'moving_deal_source_mismatch');
  assert.equal(f.trace.includes('admit'), false); assert.equal(f.trace.includes('tts'), false);
  // At the table (shared-room-opening-line.mjs over this very port): the line is dropped with that code and the room
  // paused, and neither the prewarm nor the model was asked.
  const g = await setup(t, { deal: true, shoe: true, bankShoeClips: false }), real = g.runtime.forRoomOpening(), calls = [], traces = [];
  const line = createSharedRoomOpeningLine({ pauseMs: 60000, onTrace: value => traces.push([value.event, value.reason ?? null]),
    requestLine: async () => { calls.push('text'); return 'Lycka till!'; },
    speech: { plannable: input => real.plannable(input), prewarm: async input => { calls.push('prewarm'); return real.prewarm(input); },
      prepare: async input => { calls.push('prepare'); return real.prepare(input); }, issue: real.issue, discard: real.discard } });
  t.after(() => line.close());
  const bet = roundKey => line.observeBets({ roomId: 'room-a', roundKey, version: 7, dealerId: 'dragan', context: room4, operatorId: 'operator-a', boxes: [3], names: ['Jakob'] });
  assert.equal(bet('window-a'), 'asking');
  await waitFor(() => traces.some(([event]) => event === 'opening_line_dropped'));
  assert.deepEqual(traces, [['opening_line_requested', null], ['opening_line_dropped', 'moving_deal_source_mismatch']]);
  assert.deepEqual(calls, [], 'no prewarm, no text, no render'); assert.deepEqual(g.trace, []);
  assert.equal(bet('window-b'), null, 'the room is paused');
});

// Review of the 10 Nov merge: the engine's wiring (server.mjs) runs only with rörligt tal on, so no other test loads it.
// A misspelt name there shows only in production: a preload whose evidence read always fails (moving_speech_preload
// failed, reason publication), or an opening line whose free check always throws and so never decides anything.
test('engine wiring: every name server.mjs takes from the moving modules exists, and its opening port calls only the runtime\'s own methods', async t => {
  const source = await readFile(new URL('../../../services/game/server.mjs', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/const\s*\{([^}]+)\}\s*=\s*await import\('\.\/(speech\/moving\/[a-z-]+\.mjs)'\)/g)];
  assert.ok(imports.some(([, names]) => /\bmovingBankEvidence\b/.test(names)), 'the preload\'s evidence import is found');
  for (const [, names, path] of imports) {
    const module = await import(new URL('../../../services/game/' + path, import.meta.url));
    for (const name of names.split(',').map(value => value.trim()).filter(Boolean)) assert.equal(typeof module[name], 'function', `${path} exports ${name}`);
  }
  const port = (await setup(t, { deal: true })).runtime.forRoomOpening();
  const called = new Set([...source.matchAll(/\bopening\(\)\??\.(\w+)\(/g)].map(([, name]) => name));
  assert.ok(called.has('plannable') && called.has('prepare'), 'the opening port is found');
  for (const name of called) assert.equal(typeof port[name], 'function', `forRoomOpening().${name}`);
});

// B (10 Nov 2026): the model is loaded when the warm hold begins. Production: the first answer after a rest took
// 122.7 s and 83.8 s from a cold worker and 51.6 s from a worker that was already kept warm, because the lip-sync
// model is loaded by the dealer's first job; warm answers in a row take 8-9 s.
const selfEnded = () => ({ released: true, status: 'FAILED', cancel: 'worker' });
const modes = f => f.preloadEvents.map(event => event.mode);
const count = (f, step) => f.trace.filter(x => x === step).length;

test('preload: one job on the prewarm path, without text and without voice; it ends only after the worker has called, in order, once per period', async t => {
  const holds = [];
  t.after(movingSpeechWarmPolicy.register('dragan', { hold: async ({ reason }) => { holds.push(reason); }, holdMs: 1 }));
  let release; const ready = new Promise(resolve => { release = resolve; });
  const f = await setup(t, { onReady: () => ready, cancelResult: selfEnded });
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => f.trace.includes('ready')));
  assert.deepEqual(f.trace.filter(x => ['admit', 'submit', 'ready', 'tts', 'dispatch', 'cancel'].includes(x)), ['admit', 'submit', 'ready']);
  assert.equal(f.admitted.ownerHash, digest('preload:dragan')); assert.match(f.admitted.requestId, /^preload-[a-f0-9]{24}$/);
  assert.deepEqual(f.admitted.mediaReferences, f.evidence().mediaReferences); assert.equal(f.admitted.projectRevision, 1);
  assert.equal(f.state.reads, 0, 'no table: only the bank\'s own evidence is read'); assert.ok(f.state.bankReads >= 1);
  // The worker has not called yet (a cold start and the model, 50-120 s): nothing cancels the job, and a second
  // request in the same period starts no second one.
  await pause(40);
  assert.equal(f.state.cancelled, 0);
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), 'later', 'asked again later, never a second job');
  assert.equal(count(f, 'admit'), 1);
  release();
  assert.ok(await settle(() => f.state.cancelled === 1), 'the orderly end follows the worker\'s call');
  await settle(() => false, 20);
  assert.equal(f.state.cancelled, 1); assert.equal(f.state.dispatched, 0); assert.equal(f.trace.includes('tts'), false);
  assert.equal(f.admitted.signal.aborted, true, 'the session is ended through its own cancel (finalize settles the reservation)');
  assert.deepEqual(f.preloadEvents.map(({ event, dealerId, mode, reason }) => [event, dealerId, mode, reason ?? null]), [
    ['moving_speech_preload', 'dragan', 'started', 'auto'], ['moving_speech_preload', 'dragan', 'skipped', 'running'], ['moving_speech_preload', 'dragan', 'ready', null]]);
  // The lines carry the dealer, a mode, ms and our own identifiers only, and pass the production log allowlist as they are.
  for (const event of f.preloadEvents) {
    assert.ok(Number.isSafeInteger(event.ms) && event.ms >= 0);
    assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(event))), { ...event, source: 'game' });
  }
  assert.deepEqual(holds, [], 'a preload is no spoken line: it neither starts nor extends a warm hold');
  assert.deepEqual(f.preparationFailures, []); assert.deepEqual(f.failures, []);
  // The model now counts as loaded: the next period asks and is told so, without a job.
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), false);
  assert.equal(f.preloadEvents.at(-1).reason, 'loaded'); assert.equal(count(f, 'admit'), 1);
  // Until the endpoint is seen without any worker (the drift executor, through the warm policy): then the next
  // granted period preloads again.
  movingSpeechWarmPolicy.workerDown('dragan');
  assert.equal(movingSpeechWarmPolicy.warmed('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => f.state.cancelled === 2));
  assert.equal(count(f, 'admit'), 2);
});

test('preload: an end that needed a provider cancel, or was not released, is reported; the model does not count as loaded and nothing retries by itself', async t => {
  for (const [result, code] of [[{ released: true, status: 'CANCELLED', cancel: 'provider' }, 'provider_cancel'],
    [{ released: false, reason: 'provider_not_terminal', cancel: 'provider' }, 'provider_cancel'],
    [{ released: false, reason: 'provider_status_unknown', cancel: 'worker' }, 'provider_status_unknown'], [undefined, 'release_unverified']]) {
    const f = await setup(t, { cancelResult: () => result });
    assert.equal(f.runtime.preload('dragan'), true);
    assert.ok(await settle(() => modes(f).includes('failed')), code);
    assert.deepEqual(modes(f), ['started', 'ready', 'failed']);
    assert.deepEqual([f.preloadEvents[2].reason, f.preloadEvents[2].code], ['end', code]);
    assert.notEqual(safeChildDiagnosticLine(JSON.stringify(f.preloadEvents[2])), null);
    await pause(20);
    assert.equal(count(f, 'admit'), 1, 'a failed preload is not tried again in its period');
    // The next period (the executor asks again) is not told the model is loaded.
    assert.equal(f.runtime.preload('dragan'), true, code);
    assert.ok(await settle(() => f.state.cancelled === 2));
  }
});

test('preload: a question whose text arrives meanwhile is never refused as busy and never cancels it; it waits for the worker\'s call and takes the job over, with one reservation', async t => {
  let release; const ready = new Promise(resolve => { release = resolve; }), timings = [];
  // busy: the real session's one-attempt-per-dealer rule, so an admission beside the preload would be refused.
  const f = await setup(t, { busy: true, uniqueSessions: true, onReady: () => ready, cancelResult: selfEnded });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = { ...question(f), onTiming: (stage, ms) => timings.push([stage, ms]) };
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => f.trace.includes('ready')));
  // The question arrives: its own prewarm starts no second job, and a chat that ends without speech leaves the preload alone.
  assert.equal(await service.prewarm(q), false);
  assert.equal(await service.discardPrewarm({ dealerId: 'dragan', owner: q.owner, requestId: q.requestId }), false);
  let outcome = null;
  const prepared = service.prepare({ ...q, text: 'Ett svar.' });
  prepared.then(() => { outcome = 'spoken'; }, error => { outcome = error; });
  await pause(40);
  assert.equal(outcome, null, 'the question waits: neither refused nor answered yet');
  assert.equal(f.state.cancelled, 0, 'the preload is not cancelled'); assert.equal(count(f, 'admit'), 1);
  assert.equal(f.trace.includes('tts'), false, 'no voice is paid for before the worker has called');
  release();
  const descriptor = await prepared;
  assert.equal(descriptor.exactText, 'Ett svar.'); assert.equal(descriptor.requestId, q.requestId);
  assert.equal(count(f, 'admit'), 1, 'one admission and so one reservation: the preload\'s own');
  assert.equal(count(f, 'submit'), 1); assert.equal(f.admitted.ownerHash, digest('preload:dragan'));
  assert.equal(f.state.cancelled, 0, 'taken over, not ended'); assert.equal(f.state.active, 1);
  assert.deepEqual(modes(f), ['started', 'ready', 'adopted']);
  assert.deepEqual(f.preparationFailures, []);
  await until(() => f.state.chunks === 3);
  assert.deepEqual(timings.find(([stage]) => stage === 'warm_hit'), ['warm_hit', 1]);
  assert.ok(timings.some(([stage]) => stage === 'first_frame_ms'));
  // It is the question's answer now: nothing of it answers to the preload's owner any more, and the asker's ticket
  // plays it as any room answer.
  await f.runtime.cancelOwner('preload:dragan');
  const client = f.connect(descriptor); assert.equal((await client.opened).status, 101);
  await until(() => client.messages.length === 3);
  client.send({ t: 'credit', id: client.messages[0].plan.start.id, frames: 36 });
  await client.played(); assert.equal((await client.close).code, 1000);
  assert.equal(f.state.cancelled, 1, 'the GPU session was released once, by the answer itself');
  assert.ok(await settle(() => f.state.active === 0));
  // The model was loaded by this job: the next period preloads nothing.
  // (Once the answer's record has ended; until then a request is skipped as busy.)
  await waitFor(() => f.runtime.preload('dragan', { reason: 'auto' }) === false && f.preloadEvents.at(-1).reason === 'loaded');
  assert.ok(f.preloadEvents.slice(3).every(event => event.mode === 'skipped'));
  assert.equal(count(f, 'admit'), 1);
});

test('preload: a waiting question that goes away, or whose publication is not the preload\'s, leaves the job alone; it ends in order and the question admits itself', async t => {
  let release; const ready = new Promise(resolve => { release = resolve; });
  const f = await setup(t, { busy: true, uniqueSessions: true, onReady: () => ready, cancelResult: selfEnded });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f), abort = new AbortController();
  assert.equal(f.runtime.preload('dragan'), true);
  assert.ok(await settle(() => f.trace.includes('ready')));
  // The asker leaves while waiting (their request ends): the question ends, the preload goes on.
  const left = service.prepare({ ...q, text: 'Hej.', signal: abort.signal });
  await pause(10); abort.abort();
  await assert.rejects(left);
  assert.equal(f.state.cancelled, 0); assert.equal(count(f, 'admit'), 1);
  // A second question waits too. The project changes before the worker calls: the preload's reservation was made
  // for other evidence, so it is not this question's job. The preload ends in order, then the question admits.
  const second = service.prepare({ ...q, requestId: 'request-2', text: 'Hej igen.' });
  await pause(10);
  f.state.projectRevision = 2;
  release();
  const descriptor = await second;
  assert.equal(descriptor.exactText, 'Hej igen.');
  assert.equal(count(f, 'admit'), 2, 'its own admission'); assert.equal(f.admitted.requestId, 'request-2'); assert.equal(f.admitted.ownerHash, digest(q.owner));
  assert.equal(f.state.cancelled, 1, 'the preload ended by itself, after the worker\'s call');
  assert.equal(f.state.active, 1, 'and only then was the question admitted (the session refuses a second attempt as busy)');
  assert.deepEqual(modes(f), ['started', 'ready']);
});

test('preload: skipped when a question is already on its way, without the bank evidence port and for a dealer without a lane; a refused or failed one is one line', async t => {
  const f = await setup(t), service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  assert.equal(await service.prewarm(q), true);
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), 'later', 'the lane holds the question\'s job: asked again later');
  assert.equal(f.runtime.preload('astrid', { reason: 'auto' }), false); assert.equal(f.runtime.preload(null), false);
  assert.deepEqual(f.preloadEvents.map(event => [event.dealerId, event.mode, event.reason]),
    [['dragan', 'skipped', 'busy'], ['astrid', 'skipped', 'unsupported'], [null, 'skipped', 'unsupported']]);
  assert.equal(count(f, 'admit'), 1, 'the question\'s own job loads the model');
  const bare = await setup(t, { bankEvidence: false });
  assert.equal(bare.runtime.preload('dragan'), false);
  assert.equal(bare.preloadEvents[0].reason, 'unconfigured'); assert.equal(bare.trace.includes('admit'), false);
  // Drift Off (or a lane that does not admit): nothing is reserved and the refusal is one line (no drift runtime is
  // registered here, so nothing asks again; the retry is the next test).
  const off = await setup(t, { admissionCheck: async () => { throw Object.assign(Error('drift_not_admitting'), { code: 'drift_not_admitting' }); } });
  assert.equal(off.runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => off.preloadEvents.length === 2));
  assert.deepEqual(off.preloadEvents.map(event => [event.mode, event.reason, event.code ?? null]), [['started', 'auto', null], ['failed', 'guard', 'drift_not_admitting']]);
  assert.notEqual(safeChildDiagnosticLine(JSON.stringify(off.preloadEvents[1])), null);
  await pause(30);
  assert.equal(off.preloadEvents.length, 2); assert.equal(off.trace.includes('admit'), false); assert.equal(off.state.cancelled, 0);
  assert.deepEqual(off.preparationFailures, [], 'no answer failed: the preload has its own line');
  // The worker never calls (its start timed out): the reserved job is released through the session's cancel, once.
  const cold = await setup(t, { onReady: () => { throw Object.assign(Error('moving_worker_startup_timeout'), { code: 'moving_worker_startup_timeout' }); } });
  assert.equal(cold.runtime.preload('dragan'), true);
  assert.ok(await settle(() => cold.state.cancelled === 1));
  await settle(() => false, 20);
  assert.deepEqual(cold.preloadEvents.map(event => [event.mode, event.reason ?? null, event.code ?? null]),
    [['started', null, null], ['failed', 'worker_ready', 'moving_worker_startup_timeout']]);
  assert.equal(cold.state.cancelled, 1); assert.equal(count(cold, 'admit'), 1);
  // A question afterwards is not held up by the failed preload.
  const descriptor = await cold.runtime.forContext(room4, undefined, 's-room', { room: true }).prepare({ ...question(cold), text: 'Hej.' }).catch(error => error);
  assert.equal(descriptor?.code ?? descriptor?.message, 'moving_worker_startup_timeout', 'it made its own attempt (and met the same worker)');
  assert.equal(count(cold, 'admit'), 2);
});

test('preload: before the worker has called only the dealer\'s own stop ends it (drift Off, shutdown), never a player; a waiting question then admits as any other', async t => {
  const f = await setup(t, { busy: true, uniqueSessions: true, onReady: state => state.sessions === 1 ? new Promise(() => {}) : undefined, cancelResult: selfEnded });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => f.trace.includes('ready')));
  await f.runtime.cancelOwner(q.owner); await f.runtime.cancelPlayer(q.playerId); await f.runtime.cancelOwner('preload:maud');
  assert.equal(f.state.cancelled, 0, 'no player\'s cancellation names the preload');
  const waiting = service.prepare({ ...q, text: 'Hej.' });
  await pause(10);
  // The executor's Off (cancelDealer through cancelActive) drains the dealer: the preload goes, as every attempt does.
  await f.runtime.cancelDealer('dragan');
  assert.equal(f.state.cancelled, 1);
  assert.ok(await settle(() => modes(f).includes('failed')));
  assert.deepEqual(f.preloadEvents.map(event => [event.mode, event.reason ?? null, event.code ?? null]),
    [['started', 'auto', null], ['failed', 'worker_ready', 'moving_speech_cancelled']]);
  // The question that waited for it is not left hanging: it admits by itself (here the lane admits again).
  const descriptor = await waiting;
  assert.equal(descriptor.exactText, 'Hej.'); assert.equal(count(f, 'admit'), 2); assert.equal(f.admitted.ownerHash, digest(q.owner));
});

test('preload: a dealer whose bank is still being verified (after a deploy) is asked again, logged once, and preloads when the bank is ready', async t => {
  let ready = false, admissions = 0; const events = [];
  const original = Buffer.from('synthetic-original');
  const sourceSet = createMovingSpeechSourceSet({ dealerId: 'dragan', clips: [{ videoId, sha256: digest(original), bytes: original.length,
    fps: 24, frameCount: 24, width: 1080, height: 1920 }], rest: { videoId, frame: 7 } });
  const bank = { schemaVersion: 1, sourceSet, archive: record('bin', 'application/octet-stream', Buffer.from('bank')),
    receipt: record('json', 'application/json', Buffer.from('{}')) };
  const { EventEmitter } = await import('node:events');
  const runtime = createMovingSpeechRuntime({ server: new EventEmitter(), origin, releaseSha256: h, ticketSecret: 'fixture-only'.repeat(4),
    lanes: [{ bank, sessions: { admit: async () => { admissions++; throw Error('fixture_no_admission'); } }, ready: () => ready }],
    resolveOwner: async () => 'owner-one', readRegistry: async () => ({ videos: [] }), readEvidence: async () => { throw Error('fixture_no_evidence'); },
    readBankEvidence: async () => { throw Error('fixture_no_evidence'); }, onPreload: event => { events.push(event); },
    readRest: async () => new Response(null, { status: 404 }), onPreparationFailure: () => {},
    dealerRuntime: { async prepareMoving() { throw Error('fixture_no_voice'); } } });
  t.after(() => runtime.close());
  // The executor's ticks while the archive is verified: null each time (ask again), one line in the log.
  for (let tick = 0; tick < 3; tick++) assert.equal(runtime.preload('dragan', { reason: 'auto' }), null);
  assert.equal(movingSpeechWarmPolicy.warmed('dragan', { reason: 'auto' }), null, 'the null reaches the executor through the policy');
  assert.deepEqual(events.map(event => [event.mode, event.reason]), [['skipped', 'bank_not_ready']]);
  assert.notEqual(safeChildDiagnosticLine(JSON.stringify(events[0])), null);
  // A dealer without any lane is decided at once.
  assert.equal(runtime.preload('paow', { reason: 'auto' }), false); assert.equal(events.at(-1).reason, 'unsupported');
  ready = true;
  assert.equal(runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => events.at(-1).mode === 'failed'));
  assert.deepEqual(events.slice(2).map(event => event.mode), ['started', 'failed']);
  assert.equal(admissions, 0, 'the fixture\'s voice is unavailable: nothing was reserved');
});

// A (11 Nov 2026): four of five preloads in production were refused within a second, before anything was paid or
// sent, and the warm period then went without. Such a refusal now reaches the dealer's drift executor (through the
// warm policy), which asks again on its next whole ticks while the period lasts.
test('preload retry: a refusal before anything was paid or sent is reported for a retry; an uncertain submission, an exhausted budget and the dealer\'s own stop are not', async t => {
  let retries = 0;
  t.after(movingSpeechWarmPolicy.register('dragan', { hold: async () => {}, holdMs: 1, retryPreload: () => { retries++; return true; } }));
  const coded = (code, extra = {}) => Object.assign(Error(code), { code, ...extra });
  // The lane does not admit: the kept-warm worker is still starting (the drift controller's sub-reason).
  let admitting = false;
  const refused = () => Object.defineProperty(coded('drift_not_admitting'), 'driftReason', { value: 'worker_starting' });
  const f = await setup(t, { cancelResult: selfEnded, admissionCheck: async () => { if (!admitting) throw refused(); } });
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => modes(f).includes('failed')));
  assert.deepEqual(f.preloadEvents.map(({ mode, reason, code, detail, attempt }) => [mode, reason ?? null, code ?? null, detail ?? null, attempt ?? null]),
    [['started', 'auto', null, null, null], ['failed', 'guard', 'drift_not_admitting', 'worker_starting', null]]);
  assert.equal(retries, 1); assert.equal(f.trace.includes('admit'), false, 'nothing was reserved');
  // The executor asks again (attempt 1): still refused. One line, the failure; and one more retry asked for.
  assert.equal(f.runtime.preload('dragan', { reason: 'auto', attempt: 1 }), true);
  assert.ok(await settle(() => f.preloadEvents.length === 3));
  assert.deepEqual([f.preloadEvents[2].mode, f.preloadEvents[2].detail, f.preloadEvents[2].attempt], ['failed', 'worker_starting', 1]);
  assert.equal(retries, 2);
  // The worker is up: the retry is admitted. Its started line comes once the job is submitted, then ready.
  admitting = true;
  assert.equal(f.runtime.preload('dragan', { reason: 'auto', attempt: 2 }), true);
  assert.ok(await settle(() => f.state.cancelled === 1));
  assert.deepEqual(f.preloadEvents.slice(3).map(({ mode, attempt }) => [mode, attempt ?? null]), [['started', 2], ['ready', null]]);
  assert.equal(retries, 2, 'a preload that got its job asks for nothing more'); assert.equal(count(f, 'admit'), 1);
  for (const event of f.preloadEvents) assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(event))), { ...event, source: 'game' });
  assert.equal(f.runtime.preload('dragan', { reason: 'auto', attempt: 3 }), false, 'loaded: this period needs no more');
  // Refused by the journal or the session (another dealer's session, a busy lane): retried as well.
  for (const code of ['generated_speech_session_busy', 'generated_speech_lease_busy', 'generated_speech_moving_capacity_unverified']) {
    retries = 0;
    const busy = await setup(t, { onAdmit: () => { throw coded(code); } });
    assert.equal(busy.runtime.preload('dragan'), true);
    assert.ok(await settle(() => modes(busy).includes('failed')), code);
    assert.deepEqual([busy.preloadEvents[1].reason, busy.preloadEvents[1].code], ['admission', code]);
    assert.equal(retries, 1, code);
  }
  // Never retried blindly: an uncertain submission (the POST may have reached the provider) and an exhausted budget.
  for (const [options, phase, code] of [[{ onSubmit: () => { throw coded('generated_speech_moving_submission_unknown'); } }, 'submit', 'generated_speech_moving_submission_unknown'],
    [{ onAdmit: () => { throw coded('generated_speech_total_budget_exhausted'); } }, 'admission', 'generated_speech_total_budget_exhausted'],
    [{ onAdmit: () => { throw coded('generated_speech_daily_budget_exhausted'); } }, 'admission', 'generated_speech_daily_budget_exhausted']]) {
    retries = 0;
    const g = await setup(t, options);
    assert.equal(g.runtime.preload('dragan'), true);
    assert.ok(await settle(() => modes(g).includes('failed')), code);
    assert.deepEqual([g.preloadEvents[1].reason, g.preloadEvents[1].code], [phase, code]);
    await pause(10); assert.equal(retries, 0, code);
  }
  // A submit that failed before its POST (any other code) sent nothing: retried.
  retries = 0;
  const early = await setup(t, { onSubmit: () => { throw coded('generated_speech_moving_admission_timeout'); } });
  assert.equal(early.runtime.preload('dragan'), true);
  assert.ok(await settle(() => modes(early).includes('failed')));
  assert.equal(retries, 1);
  // The dealer's own stop (drift Off) and a worker that never calls are no refusals: nothing asks again.
  retries = 0;
  const stopped = await setup(t, { onReady: () => new Promise(() => {}), cancelResult: selfEnded });
  assert.equal(stopped.runtime.preload('dragan'), true);
  assert.ok(await settle(() => stopped.trace.includes('ready')));
  await stopped.runtime.cancelDealer('dragan');
  assert.ok(await settle(() => modes(stopped).includes('failed')));
  const cold = await setup(t, { onReady: () => { throw coded('moving_worker_startup_timeout'); } });
  assert.equal(cold.runtime.preload('dragan'), true);
  assert.ok(await settle(() => modes(cold).includes('failed')));
  await pause(10); assert.equal(retries, 0);
});

// B2 (11 Nov 2026): at a cold table every late opening line's job was cancelled at the provider 20 s into the model's
// 40-50 s (moving_speech_session_end with cancel provider and no grace), the container restarted and the next round
// was as cold. A submitted job whose worker has not called yet is now handed to the dealer and ends as a preload does.
test('kept loading: a late opening line leaves its job to load the model; it ends in order after the worker\'s call and the model counts as loaded', async t => {
  const holds = [];
  t.after(movingSpeechWarmPolicy.register('dragan', { hold: async ({ reason }) => { if (reason === 'speech') holds.push(reason); }, holdMs: 1 }));
  let release; const ready = new Promise(resolve => { release = resolve; });
  const f = await setup(t, { deal: true, onReady: () => ready, cancelResult: selfEnded }), round = openingRound(), port = f.runtime.forRoomOpening();
  const line = new AbortController(), input = openingInput(round, { signal: line.signal });
  assert.equal(await port.prewarm(warmInput(input)), true);
  let outcome = null;
  const rendering = port.prepare(input); rendering.then(() => { outcome = 'rendered'; }, error => { outcome = error; });
  await pause(30);
  assert.equal(outcome, null, 'the render waits for the cold worker');
  // The deal starts: the line is late. As shared-room-opening-line.mjs drops it: its signal first, then discard.
  line.abort(); assert.equal(await port.discard({ roomId: 'room-a', requestId: 'opening-1', descriptor: null }), false, 'nothing of the line is left to stop');
  await assert.rejects(rendering, error => error.code === 'moving_speech_cancelled');
  assert.equal(f.state.cancelled, 0, 'no cancel: the job goes on'); assert.equal(f.admitted.signal.aborted, false);
  assert.deepEqual(f.preloadEvents.map(({ mode, reason }) => [mode, reason ?? null]), [['kept', 'opening_dropped']]);
  assert.equal(f.trace.includes('tts'), false, 'a cold line never paid for voice');
  assert.deepEqual(f.preparationFailures.map(({ code, phase }) => [code, phase]), [['moving_speech_cancelled', 'worker-ready']]);
  // Nothing of the line names the job any more, and no player's cancellation does.
  await f.runtime.cancelOwner('room-opening:room-a'); await f.runtime.cancelPlayer('room-opening:room-a');
  assert.equal(await port.discard({ roomId: 'room-a', requestId: 'opening-1', descriptor: null }), false);
  await pause(20); assert.equal(f.state.cancelled, 0);
  // No second job beside it: a preload asked for now waits, a new line's prewarm starts none.
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), 'later'); assert.equal(f.preloadEvents.at(-1).reason, 'running');
  assert.equal(await port.prewarm(warmInput(openingInput(openingRound('room-a', 'window-b'), { roundKey: 'window-b', requestId: 'opening-2' }))), false);
  assert.equal(count(f, 'admit'), 1);
  // The worker calls: the model is loaded. The job ends in order, through the session's own cancel, once.
  release();
  assert.ok(await settle(() => f.state.cancelled === 1));
  await settle(() => false, 20);
  assert.equal(f.state.cancelled, 1); assert.equal(f.state.dispatched, 0);
  assert.deepEqual(modes(f).filter(mode => mode !== 'skipped'), ['kept', 'ready']);
  for (const event of f.preloadEvents) assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(event))), { ...event, source: 'game' });
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), false); assert.equal(f.preloadEvents.at(-1).reason, 'loaded');
  assert.deepEqual(holds, [], 'a line nobody heard and a kept job never extend the warm hold');
  assert.equal(count(f, 'admit'), 1, 'one job, one reservation, from the line\'s own admission');
});

test('kept loading: a question that goes away leaves its job; the next question takes it over when the worker calls, with one reservation', async t => {
  let release; const ready = new Promise(resolve => { release = resolve; });
  const f = await setup(t, { busy: true, uniqueSessions: true, onReady: () => ready, cancelResult: selfEnded });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  // The chat ends without speech (a stale round, silence): its prewarmed job is not stopped.
  assert.equal(await service.prewarm(q), true);
  assert.equal(await service.discardPrewarm({ dealerId: 'dragan', owner: q.owner, requestId: q.requestId }), true);
  assert.equal(f.state.cancelled, 0);
  assert.deepEqual(f.preloadEvents.map(({ mode, reason }) => [mode, reason ?? null]), [['kept', 'question_gone']]);
  await f.runtime.cancelOwner(q.owner); await f.runtime.cancelPlayer(q.playerId);
  assert.equal(f.state.cancelled, 0, 'the asker\'s own cancellation no longer names it');
  // Another player's question arrives while the model loads: no second job, it waits and takes this one over.
  const other = { ...q, owner: 'other-owner', playerId: 'player-two', requestId: 'request-2' };
  assert.equal(await service.prewarm(other), false);
  let outcome = null;
  const prepared = service.prepare({ ...other, text: 'Ett svar.' }); prepared.then(() => { outcome = 'spoken'; }, error => { outcome = error; });
  await pause(30);
  assert.equal(outcome, null); assert.equal(f.state.cancelled, 0); assert.equal(count(f, 'admit'), 1);
  release();
  const descriptor = await prepared;
  assert.equal(descriptor.exactText, 'Ett svar.'); assert.equal(descriptor.requestId, 'request-2');
  assert.equal(count(f, 'admit'), 1, 'one admission and one reservation: the first question\'s'); assert.equal(f.admitted.requestId, q.requestId);
  assert.equal(f.state.cancelled, 0); assert.deepEqual(modes(f), ['kept', 'ready', 'adopted']);
  await until(() => f.state.chunks === 3);
  assert.deepEqual(f.failures, []);
});

// Review of #1301: a submit that failed after the journal's submission mark (a lost attach COMMIT after an accepted
// POST, a failed uncertain mark) carries the journal's own code, not the uncertain one. Such a preload may have sent
// its job: it is never asked for again, whatever the code. The same code before the mark is retried.
test('preload retry: never after the journal\'s submission mark, whatever the code', async t => {
  let retries = 0;
  t.after(movingSpeechWarmPolicy.register('dragan', { hold: async () => {}, holdMs: 1, retryPreload: () => { retries++; return true; } }));
  const journalError = (marked) => {
    const error = Object.assign(Error('generated_speech_journal_unavailable'), { code: 'generated_speech_journal_unavailable' });
    return marked ? Object.defineProperty(error, 'submissionMarked', { value: true }) : error;
  };
  for (const [marked, expected] of [[true, 0], [false, 1]]) {
    retries = 0;
    const f = await setup(t, { onSubmit: () => { throw journalError(marked); } });
    assert.equal(f.runtime.preload('dragan'), true);
    assert.ok(await settle(() => modes(f).includes('failed')));
    assert.deepEqual([f.preloadEvents.at(-1).reason, f.preloadEvents.at(-1).code], ['submit', 'generated_speech_journal_unavailable']);
    await pause(10); assert.equal(retries, expected, marked ? 'after the mark' : 'before the mark');
  }
});

// 11 Nov 2026, production 03:55Z and 04:07Z: the preload's capacity proof failed after the journal's mark and before
// the POST. The session (moving-speech-session.mjs) now releases such a submit as never sent: the failure carries the
// proof's own code and no mark. This side asks for it again, and the next ask gets its job. A failure of the POST
// itself still arrives as the uncertain code, marked, and is never asked for again.
test('preload retry: a submit that failed before its POST is asked for again and then gets its job; a failure of the POST is not', async t => {
  let retries = 0, submits = 0;
  t.after(movingSpeechWarmPolicy.register('dragan', { hold: async () => {}, holdMs: 1, retryPreload: () => { retries++; return true; } }));
  const coded = code => Object.assign(Error(code), { code, statusCode: 409 });
  const f = await setup(t, { uniqueSessions: true, cancelResult: state => state.cancelled === 1 ? { released: true, reason: 'not_submitted' } : selfEnded(state),
    onSubmit: () => { if (submits++ === 0) throw coded('generated_speech_moving_capacity_unverified'); } });
  assert.equal(f.runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => modes(f).includes('failed')));
  assert.deepEqual(f.preloadEvents.map(({ mode, reason, code, attempt }) => [mode, reason ?? null, code ?? null, attempt ?? null]),
    [['started', 'auto', null, null], ['failed', 'submit', 'generated_speech_moving_capacity_unverified', null]]);
  assert.ok(await settle(() => retries === 1), 'never sent: asked for again');
  assert.equal(f.state.cancelled, 1, 'the refused attempt is closed');
  // The executor asks again once the kept-warm worker runs: this attempt is submitted and loads the model.
  assert.equal(f.runtime.preload('dragan', { reason: 'auto', attempt: 1 }), true);
  assert.ok(await settle(() => f.state.cancelled === 2));
  assert.deepEqual(f.preloadEvents.slice(2).map(({ mode, attempt }) => [mode, attempt ?? null]), [['started', 1], ['ready', null]]);
  assert.equal(retries, 1, 'a preload that got its job asks for nothing more'); assert.equal(count(f, 'admit'), 2);
  assert.equal(f.runtime.preload('dragan', { reason: 'auto', attempt: 2 }), false, 'the model is loaded');
  for (const event of f.preloadEvents) assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(event))), { ...event, source: 'game' });
  // The POST itself failed (no answer, an answer without a job): uncertain and marked, so never asked for again.
  retries = 0;
  const posted = await setup(t, { onSubmit: () => { throw Object.defineProperty(coded('generated_speech_moving_submission_unknown'), 'submissionMarked', { value: true }); } });
  assert.equal(posted.runtime.preload('dragan', { reason: 'auto' }), true);
  assert.ok(await settle(() => modes(posted).includes('failed')));
  assert.deepEqual([posted.preloadEvents.at(-1).reason, posted.preloadEvents.at(-1).code], ['submit', 'generated_speech_moving_submission_unknown']);
  await pause(10); assert.equal(retries, 0);
});

test('kept loading: the same question whose prewarm was let go still gets its answer from that job', async t => {
  let release; const ready = new Promise(resolve => { release = resolve; });
  const f = await setup(t, { busy: true, dedupe: true, uniqueSessions: true, onReady: () => ready, cancelResult: selfEnded });
  const service = f.runtime.forContext(room4, undefined, 's-room', { room: true }), q = question(f);
  assert.equal(await service.prewarm(q), true);
  // A second prewarm of the same owner replaces the first (a new question); the first one's job is kept, not cancelled.
  assert.equal(await service.prewarm({ ...q, requestId: 'request-2' }), false, 'no second job beside the kept one');
  assert.equal(f.state.cancelled, 0); assert.deepEqual(modes(f), ['kept']);
  const prepared = service.prepare({ ...q, requestId: 'request-2', text: 'Hej.' });
  await pause(20); release();
  assert.equal((await prepared).requestId, 'request-2');
  assert.equal(count(f, 'admit'), 1); assert.equal(f.state.cancelled, 0);
});

test('kept loading: only before the worker has called, and never when the dealer stops, the job fails or the bank evidence cannot be read', async t => {
  const room = f => f.runtime.forContext(room4, undefined, 's-room', { room: true });
  // The worker has called: the question's end cancels the job as before (a worker that reads the channel ends its own job).
  const called = await setup(t, { cancelResult: selfEnded });
  assert.equal(await room(called).prewarm(question(called)), true); await pause(5);
  assert.equal(await room(called).discardPrewarm({ dealerId: 'dragan', owner: 'owner-one', requestId: 'request-1' }), true);
  assert.equal(called.state.cancelled, 1); assert.deepEqual(called.preloadEvents, []);
  // The dealer's own stop (drift Off through cancelDealer) ends a kept job at once, as it ends a preload.
  const stopped = await setup(t, { onReady: () => new Promise(() => {}), cancelResult: selfEnded });
  assert.equal(await room(stopped).prewarm(question(stopped)), true);
  await room(stopped).discardPrewarm({ dealerId: 'dragan', owner: 'owner-one', requestId: 'request-1' });
  assert.equal(stopped.state.cancelled, 0); assert.deepEqual(modes(stopped), ['kept']);
  await stopped.runtime.cancelDealer('dragan');
  assert.equal(stopped.state.cancelled, 1);
  assert.ok(await settle(() => modes(stopped).includes('failed')));
  assert.deepEqual([stopped.preloadEvents.at(-1).reason, stopped.preloadEvents.at(-1).code], ['worker_ready', 'moving_speech_cancelled']);
  // Drift Off before the question ends: the job was cancelled by the dealer, nothing is kept afterwards.
  const off = await setup(t, { onReady: () => new Promise(() => {}), cancelResult: selfEnded });
  assert.equal(await room(off).prewarm(question(off)), true);
  await off.runtime.cancelDealer('dragan');
  assert.equal(off.state.cancelled, 1); assert.deepEqual(off.preloadEvents, []);
  // A worker that will never call (its start failed) is released, not kept.
  const failed = await setup(t, { onReady: () => { throw Object.assign(Error('moving_worker_startup_timeout'), { code: 'moving_worker_startup_timeout' }); } });
  assert.equal(await room(failed).prewarm(question(failed)), true);
  assert.ok(await settle(() => failed.state.cancelled === 1)); assert.deepEqual(failed.preloadEvents, []);
  // Without the bank evidence port (no preload can exist either) the job is cancelled as before.
  const bare = await setup(t, { bankEvidence: false, onReady: () => new Promise(() => {}) });
  assert.equal(await room(bare).prewarm(question(bare)), true);
  assert.equal(await room(bare).discardPrewarm({ dealerId: 'dragan', owner: 'owner-one', requestId: 'request-1' }), true);
  assert.equal(bare.state.cancelled, 1); assert.deepEqual(bare.preloadEvents, []);
  // A solo answer follows its own request: its abort cancels the job as before.
  // (As the real session: its wait for the worker ends when the attempt's signal aborts.)
  const solo = await setup(t, { onReady: () => new Promise((_, reject) => solo.admitted.signal.addEventListener('abort',
    () => reject(Object.assign(Error('moving_speech_cancelled'), { code: 'moving_speech_cancelled' })))) }), abort = new AbortController();
  const answer = solo.prepare({ signal: abort.signal }); answer.catch(() => {});
  assert.ok(await settle(() => solo.trace.includes('ready')));
  abort.abort(); await assert.rejects(answer);
  assert.equal(solo.state.cancelled, 1); assert.deepEqual(solo.preloadEvents, []);
  // Shutdown ends a kept job with everything else.
  const closing = await setup(t, { onReady: () => new Promise(() => {}), cancelResult: selfEnded });
  assert.equal(await room(closing).prewarm(question(closing)), true);
  await closing.runtime.cancelOwner('owner-one');
  assert.equal(closing.state.cancelled, 0); assert.deepEqual(modes(closing), ['kept']);
  await closing.runtime.close();
  assert.equal(closing.state.cancelled, 1);
});

test('kept loading: a warm answer whose voice fails before the worker has called keeps the job; the question fails with the voice\'s own code', async t => {
  let release; const ready = new Promise(resolve => { release = resolve; });
  const error = Object.assign(Error('private'), { code: 'generated_speech_voice_unavailable' });
  const f = await setup(t, { warm: true, onReady: () => ready, cancelResult: selfEnded, onTts: () => { throw error; } });
  await assert.rejects(roomPrepare(f), actual => actual === error);
  assert.equal(f.preparationFailures[0].phase, 'voice'); assert.equal(f.state.cancelled, 0);
  assert.deepEqual(modes(f), ['kept']);
  release();
  assert.ok(await settle(() => f.state.cancelled === 1));
  assert.deepEqual(modes(f), ['kept', 'ready']); assert.equal(f.state.dispatched, 0);
});

test('preparation receipt: a lane that does not admit names why, and the line passes the production log allowlist', () => {
  const error = Object.defineProperty(Object.assign(Error('drift_not_admitting'), { code: 'drift_not_admitting' }), 'driftReason', { value: 'worker_starting' });
  const receipt = movingSpeechPreparationFailureReceipt({ error, phase: 'guard', streamId: null, requestId: 'request-1' });
  assert.deepEqual(receipt, { event: 'moving_speech_preparation_failed', code: 'moving_speech_unavailable', cause: 'drift_not_admitting', detail: 'worker_starting',
    phase: 'guard', streamId: null, requestId: 'request-1' });
  assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify(receipt))).detail, 'worker_starting');
  for (const unsafe of ['Worker Starting', 'x', 'a'.repeat(60), 7, null]) {
    const other = Object.defineProperty(Error('drift_not_admitting'), 'driftReason', { value: unsafe });
    assert.equal(Object.hasOwn(movingSpeechPreparationFailureReceipt({ error: other, phase: 'guard' }), 'detail'), false, String(unsafe));
  }
  assert.equal(Object.hasOwn(movingSpeechPreparationFailureReceipt({ error: Error('moving_speech_cancelled'), phase: 'guard' }), 'detail'), false);
});
