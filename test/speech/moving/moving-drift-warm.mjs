import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovingDriftController} from '../../../services/game/speech/moving/moving-drift-controller.mjs';
import {createMovingDriftExecutor} from '../../../services/game/speech/moving/moving-drift-executor.mjs';
import {createMovingDriftWarm} from '../../../services/game/speech/moving/moving-drift-warm.mjs';
import {createMovingSpeechWarmPolicy} from '../../../services/game/speech/moving/moving-speech-warm-policy.mjs';
import {createMovingRunPodControlPlane,createMovingSpeechRunPod} from '../../../services/game/speech/moving/moving-speech-runpod.mjs';
import {verifyMovingCapacity} from '../../../services/game/speech/moving/moving-speech-capacity.mjs';
import {createSpeechJournal} from '../../../services/game/speech/postgres-speech-journal.mjs';
import {movingSpeechWarmSettings,movingSpeechWarmQuote,MOVING_WARM_CHUNK_MS} from '../../../packages/presentation/contracts/moving-drift/moving-drift-warm.mjs';
import {movingCapacityFixture} from '../../fixtures/moving-capacity.mjs';
import {speechMemoryPool} from '../../fixtures/speech-memory-pool.mjs';

// Warm worker (PR B, 9 Nov 2026). Fake provider, journal and clocks only: no RunPod, no database.
const epoch=Date.parse('2026-11-09T10:00:00Z');
const profile={id:'base',label:'Bas',dealerId:'dragan',endpointId:'endpointbase',releaseDigest:'a'.repeat(64),bankHash:'b'.repeat(64)};
const settings=movingSpeechWarmSettings({});
const rejects=code=>error=>error.code===code;
const silent=()=>{};

function fixture({journalError=null,warmSettings=settings,hookError=null,answers=[]}={}) {
  let time=epoch,row=null,queue=Promise.resolve(),min=0,timerCallback=null,timerDelay=null,claimError=null,writeFailure=null;
  // workerState: how the kept-warm worker is observed; open: the journal's open sessions; onReconcile: the recovery.
  let workerState='running',open=[],onReconcile=null;
  const writes=[],reservations=[],events=[],started=[],observed=[],reconciles=[];
  const store={transact(fn){const task=queue.then(()=>{if(claimError)throw claimError;
    const result=fn(structuredClone(row),time);row=structuredClone(result.state);return structuredClone(result.value);});
    queue=task.catch(()=>{});return task;}};
  const capabilities={connected:true,requireExecutor:true,warm:true,independentDeadline:true,warmBudget:movingSpeechWarmQuote(warmSettings)};
  const controller=createMovingDriftController({store,profiles:[profile],capabilities});
  // writeFailure(workersMin) => {error, landed}: the PATCH fails (landed: it still took effect, e.g. a timeout).
  const provider={async setWorkersMin({workersMin}){writes.push(workersMin);const failure=writeFailure?.(workersMin);
    if(!failure||failure.landed)min=workersMin;if(failure)throw failure.error;}};
  const journal={async reserveMovingWarmTime(input){if(journalError)throw journalError;reservations.push(input);return {existing:false};}};
  const warm=createMovingDriftWarm({provider,journal,dealerId:'dragan',endpointId:profile.endpointId,settings:warmSettings,
    currentBudgetMicroUsd:80000000,now:()=>time,log:event=>events.push(event),
    timer:(callback,ms)=>{timerCallback=callback;timerDelay=ms;return ()=>{if(timerCallback===callback){timerCallback=null;timerDelay=null;}};}});
  const workers=()=>min===1?[{id:'pod-warm',profileId:'base',state:workerState,gpu:'',releaseDigest:null,bankHash:null,modelReady:false}]:[];
  const observer={async observe(){return {observedAtMs:time,workers:workers(),busyJobs:0,queuedJobs:0,workersMin:min,workersMax:1};}};
  // The preload hooks: every observation's worker count, and each reported warm period (hookError: the hook throws;
  // answers: what onWarmStarted returns per call, null = could not be taken yet).
  const executor=createMovingDriftExecutor({controller,profile,observer,warm,holderId:'server-a',now:()=>time,
    onObserved:snapshot=>{observed.push(snapshot.workers.length);if(hookError)throw hookError;},
    onWarmStarted:info=>{started.push(info);if(hookError)throw hookError;return answers.shift();},
    sessions:{reconcile:async()=>{reconciles.push(time);await onReconcile?.();return {recovered:[],unresolved:[]};}},cancelActive:async()=>{},
    readOpenSessions:async()=>structuredClone(open)});
  return {controller,executor,warm,writes,reservations,events,started,observed,reconciles,row:()=>row,advance:ms=>{time+=ms;},now:()=>time,
    setWorkerState:value=>{workerState=value;},setOpen:value=>{open=value;},onReconcile:fn=>{onReconcile=fn;},answers,
    setMin:value=>{min=value;},min:()=>min,fireTimer:()=>timerCallback?.(),timerDelay:()=>timerDelay,
    failClaims:error=>{claimError=error;},failWrites:fn=>{writeFailure=fn;}};
}
const saving=status=>({expectedRevision:status.revision,commandId:'save-'+status.revision,mode:'saving',profileId:'base'});
const off=status=>({expectedRevision:status.revision,commandId:'off-'+status.revision,mode:'off'});
const warmCommand=(status,durationSeconds=1800)=>({expectedRevision:status.revision,commandId:'warm-'+status.revision,mode:'warm',profileId:'base',durationSeconds});
async function savingFixture(options) {
  const f=fixture(options);await f.executor.tick();
  await f.controller.command(saving(await f.controller.status()));await f.executor.tick();
  return f;
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('warm settings: defaults, a zero cap turns warm off, malformed values never enable it',()=>{
  assert.deepEqual({...settings},{enabled:true,reason:null,rateMicroUsdPerHour:1100000,dailyBudgetMicroUsd:10000000,
    holdMs:900000,idleMaxMs:3600000,shutdownTailMs:60000,chunkMs:MOVING_WARM_CHUNK_MS});
  assert.equal(movingSpeechWarmSettings({CROUPIER_MOVING_SPEECH_WARM_IDLE_MAX_MS:'1800000'}).idleMaxMs,1800000);
  assert.equal(movingSpeechWarmSettings({CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD:'0'}).enabled,false);
  assert.equal(movingSpeechWarmQuote(movingSpeechWarmSettings({CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD:'0'})),undefined);
  for(const env of [{CROUPIER_MOVING_SPEECH_WARM_RATE_USD_PER_HOUR:'abc'},{CROUPIER_MOVING_SPEECH_WARM_RATE_USD_PER_HOUR:'0'},
    {CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD:'81'},{CROUPIER_MOVING_SPEECH_WARM_HOLD_MS:'1000'},{CROUPIER_MOVING_SPEECH_WARM_HOLD_MS:'90000.5'},
    {CROUPIER_MOVING_SPEECH_WARM_IDLE_MAX_MS:'59999'},{CROUPIER_MOVING_SPEECH_WARM_IDLE_MAX_MS:'86400001'},{CROUPIER_MOVING_SPEECH_WARM_IDLE_MAX_MS:'1h'}]) {
    assert.deepEqual({...movingSpeechWarmSettings(env)},{enabled:false,reason:'configuration_invalid'},JSON.stringify(env));
  }
  const custom=movingSpeechWarmSettings({CROUPIER_MOVING_SPEECH_WARM_RATE_USD_PER_HOUR:'0.89',CROUPIER_MOVING_SPEECH_WARM_HOLD_MS:'600000'});
  assert.equal(custom.rateMicroUsdPerHour,890000);assert.equal(custom.holdMs,600000);
});

test('the quoted warm grant prices time plus tail under the daily warm cap; 24 h is refused up front',async()=>{
  const f=fixture();await f.executor.tick();
  let status=await f.controller.status();
  assert.deepEqual(status.capabilities.allowedModes,['off','saving','warm']);
  await assert.rejects(f.controller.command(warmCommand(status,86400)),rejects('drift_warm_budget_unavailable'));
  status=await f.controller.command(warmCommand(status,7200));
  // (7200 s + 60 s tail) at 1.10 USD/h.
  assert.equal(status.cost.estimatedMicroUsd,2218334);assert.equal(status.cost.source,'configured-warm-rate');
  assert.equal(status.cost.shutdownTailMs,60000);
});

test('Saving: a hold warms the endpoint, journals its chunk and reports coverage; the deadline cools it',async()=>{
  const f=await savingFixture();
  const before=await f.controller.status();
  const held=await f.controller.holdWarm({holdMs:settings.holdMs});
  assert.deepEqual(held,{held:true,started:true,untilMs:epoch+settings.holdMs});
  const after=await f.controller.status();
  assert.equal(after.revision,before.revision,'a hold is not a command');assert.equal(after.operationId,before.operationId);
  let status=await f.executor.tick();
  assert.deepEqual(f.writes,[1]);
  // Chunks [10:00, 10:15) and [10:15, 10:30) cover the hold plus its shutdown tail.
  assert.deepEqual(f.reservations.map(r=>r.chunkStartMs),[epoch,epoch+MOVING_WARM_CHUNK_MS]);
  assert.equal(f.reservations[0].reserveMicroUsd,275000);assert.equal(f.reservations[0].warmBudgetMicroUsd,10000000);
  assert.equal(status.observed.status,'loading');assert.equal(status.admission.allowed,true,'a kept-warm worker admits in Saving');
  assert.equal(f.events.at(-1).mode,'warm');assert.equal(f.events.at(-1).reason,'auto');assert.equal(f.events.at(-1).estimatedMicroUsd,293334);
  assert.equal(f.events.at(-1).dealerId,'dragan');assert.equal('endpointId' in f.events.at(-1),false,'the endpoint id is never logged');
  assert.equal(f.timerDelay(),settings.holdMs+250);
  // A second tick neither writes nor books again.
  await f.executor.tick();assert.deepEqual(f.writes,[1]);assert.equal(f.reservations.length,2);
  f.advance(settings.holdMs);
  status=await f.executor.tick();
  assert.deepEqual(f.writes,[1,0]);assert.equal(f.events.at(-1).mode,'cold');assert.equal(f.events.at(-1).reason,'idle');
  assert.equal(status.admission.allowed,true);
});

test('a newer hold extends the deadline; Off ends it, never warms and cools a warm worker',async()=>{
  const f=await savingFixture();
  await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();
  f.advance(600000);
  const extended=await f.controller.holdWarm({holdMs:settings.holdMs});
  assert.equal(extended.started,false);assert.equal(extended.untilMs,epoch+600000+settings.holdMs);
  await f.executor.tick();assert.deepEqual(f.writes,[1]);
  const stopped=await f.controller.command(off(await f.controller.status()));
  assert.equal(stopped.desired.mode,'off');
  assert.deepEqual(await f.controller.holdWarm({holdMs:settings.holdMs}),{held:false,started:false,reasonCode:'drift_auto_warm_not_saving'});
  await f.executor.tick();
  assert.deepEqual(f.writes,[1,0]);assert.equal(f.events.at(-1).reason,'drain');
  assert.equal(f.row()?.autoWarm,undefined);
});

test('the independent deadline timer re-runs the executor, and writes 0 directly when that run fails',async()=>{
  const f=await savingFixture();
  await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();
  f.advance(settings.holdMs+250);
  f.fireTimer();await settle();await settle();
  assert.deepEqual(f.writes,[1,0]);
  const g=await savingFixture();
  await g.controller.holdWarm({holdMs:settings.holdMs});await g.executor.tick();
  g.advance(settings.holdMs+250);g.failClaims(Object.assign(Error('db down'),{code:'drift_store_unavailable'}));
  g.fireTimer();for(let i=0;i<6;i++) await settle();
  assert.deepEqual(g.writes,[1,0]);assert.equal(g.events.at(-1).reason,'fail_safe_tick_failed');
});

test('restart reconciliation: workersMin 1 without a live warm wish is set to 0; a failed first tick does the same',async()=>{
  const f=fixture();f.setMin(1);
  await f.executor.tick();
  assert.deepEqual(f.writes,[0]);assert.equal(f.events.at(-1).reason,'off');
  const g=fixture();g.setMin(1);g.failClaims(Object.assign(Error('db down'),{code:'drift_store_unavailable'}));
  await assert.rejects(g.executor.tick(),rejects('drift_store_unavailable'));
  assert.deepEqual(g.writes,[0],'unknown minimum after restart: never left warm');
  await assert.rejects(g.executor.tick());assert.deepEqual(g.writes,[0],'fail-safe writes at most once a minute');
  // Another process's lease is not a failure of ours.
  const h=fixture();h.setMin(1);h.failClaims(Object.assign(Error('busy'),{code:'drift_executor_busy'}));
  await assert.rejects(h.executor.tick());assert.deepEqual(h.writes,[]);
});

test('budget refusal keeps the worker cold and is logged once; refused chunks are asked again after a minute',async()=>{
  const error=Object.assign(Error('generated_speech_warm_budget_exhausted'),{code:'generated_speech_warm_budget_exhausted'});
  const f=await savingFixture({journalError:error});
  await f.controller.holdWarm({holdMs:settings.holdMs});
  await f.executor.tick();await f.executor.tick();
  assert.deepEqual(f.writes,[]);
  const refused=f.events.filter(event=>event.mode==='refused');
  assert.equal(refused.length,1);assert.equal(refused[0].code,'generated_speech_warm_budget_exhausted');
});

test('Admin Warm: full coverage admits a control-plane worker; missing coverage refuses with drift_warm_coverage_missing',async()=>{
  const f=fixture();await f.executor.tick();
  let status=await f.controller.command(warmCommand(await f.controller.status()));
  status=await f.executor.tick();
  assert.deepEqual(f.writes,[1]);assert.equal(f.events.at(-1).reason,'admin');
  status=await f.executor.tick();
  assert.equal(status.observed.reasonCode,null);assert.equal(status.admission.allowed,true);
  const admission=await f.controller.authorizeAdmission({revision:status.revision,profileId:'base'});
  await f.controller.guardAdmission({phase:'reserve',sessionId:'session-1',endpointId:profile.endpointId,admission});
  // Past endsAtMs the controller itself returns to Off and the executor cools the worker.
  f.advance(1800000);status=await f.executor.tick();
  assert.equal(status.desired.mode,'off');assert.deepEqual(f.writes,[1,0]);
  // Without journal coverage Warm is refused at the controller.
  const error=Object.assign(Error('generated_speech_daily_budget_exhausted'),{code:'generated_speech_daily_budget_exhausted'});
  const g=fixture({journalError:error});await g.executor.tick();
  await g.controller.command(warmCommand(await g.controller.status()));
  status=await g.executor.tick();
  assert.deepEqual(g.writes,[]);assert.equal(status.observed.reasonCode,'drift_warm_coverage_missing');
  assert.equal(status.admission.allowed,false);
});

test('without the warm capability, Warm stays unavailable and admission refuses it as before',async()=>{
  let row=null;const time=epoch;
  const store={async transact(work){const result=work(structuredClone(row),time);row=structuredClone(result.state);return structuredClone(result.value);}};
  const controller=createMovingDriftController({store,profiles:[profile],capabilities:{connected:true}});
  await controller.command({expectedRevision:0,commandId:'s',mode:'saving',profileId:'base'});
  assert.deepEqual(await controller.holdWarm({holdMs:900000}),{held:false,started:false,reasonCode:'drift_warm_unavailable'});
  await assert.rejects(controller.holdWarm({holdMs:10}),rejects('drift_invalid_configuration'));
});

test('close() cools a warm worker; a cold one is left alone',async()=>{
  const f=await savingFixture();
  await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();
  await f.executor.close();
  assert.deepEqual(f.writes,[1,0]);assert.equal(f.events.at(-1).reason,'shutdown');
  const g=await savingFixture();await g.executor.close();assert.deepEqual(g.writes,[]);
});

test('an unconfirmed write (timed-out PATCH that landed) leaves the minimum unknown: shutdown and the fail-safe still set 0',async()=>{
  const timeout=Object.assign(Error('timeout'),{code:'moving_runpod_unavailable'});
  const f=await savingFixture();
  f.failWrites(workersMin=>workersMin===1?{error:timeout,landed:true}:null);
  await f.controller.holdWarm({holdMs:settings.holdMs});
  await assert.rejects(f.executor.tick(),rejects('moving_runpod_unavailable'));
  assert.equal(f.min(),1);
  await f.executor.close();
  assert.deepEqual(f.writes,[1,0]);assert.equal(f.min(),0);assert.equal(f.events.at(-1).reason,'shutdown');
  // The independent deadline's fail-safe also acts on an unknown minimum.
  const g=await savingFixture();
  g.failWrites(workersMin=>workersMin===1?{error:timeout,landed:true}:null);
  await g.controller.holdWarm({holdMs:settings.holdMs});
  await assert.rejects(g.executor.tick());
  g.failWrites(null);g.advance(settings.holdMs+250);g.failClaims(Object.assign(Error('db down'),{code:'drift_store_unavailable'}));
  g.fireTimer();for(let i=0;i<6;i++) await settle();
  assert.deepEqual(g.writes,[1,0]);assert.equal(g.min(),0);assert.equal(g.events.at(-1).reason,'fail_safe_tick_failed');
});

test('a failed write is not retried for a minute: no GET+PATCH on every 10 s tick',async()=>{
  const f=await savingFixture();
  f.failWrites(()=>({error:Object.assign(Error('down'),{code:'moving_runpod_unavailable'})}));
  await f.controller.holdWarm({holdMs:settings.holdMs});
  await assert.rejects(f.executor.tick(),rejects('moving_runpod_unavailable'));
  for(let i=0;i<5;i++) {f.advance(10000);await assert.rejects(f.executor.tick(),rejects('drift_busy'));}
  assert.deepEqual(f.writes,[1],'within a minute: no new write request');
  f.advance(10000);f.failWrites(null);
  await f.executor.tick();
  assert.deepEqual(f.writes,[1,1]);assert.equal(f.min(),1);
});

test('warm off in this process: an endpoint found at workersMin 1 is cooled (once a minute) and never counts as evidence',async()=>{
  let row=null,min=1,time=epoch;const writes=[],observed=[];
  const store={async transact(work){const result=work(structuredClone(row),time);row=structuredClone(result.state);return structuredClone(result.value);}};
  const controller=createMovingDriftController({store,profiles:[profile],capabilities:{connected:true,requireExecutor:true}});
  const observer={async observe(){observed.push(min);return {observedAtMs:time,workers:[],busyJobs:0,queuedJobs:0,workersMin:min,workersMax:1};}};
  let landed=false;
  const executor=createMovingDriftExecutor({controller,profile,observer,holderId:'server-a',now:()=>time,
    coolStray:async()=>{writes.push(0);if(landed)min=0;},
    sessions:{reconcile:async()=>({recovered:[],unresolved:[]})},cancelActive:async()=>{},readOpenSessions:async()=>[]});
  // The write did not take effect yet: the tick fails, and the next one within a minute does not write again.
  await assert.rejects(executor.tick(),rejects('drift_observation_unverified'));
  assert.deepEqual(writes,[0]);assert.deepEqual(observed,[1,1],'the write is followed by a fresh read');
  time+=10000;await assert.rejects(executor.tick(),rejects('drift_observation_unverified'));
  assert.deepEqual(writes,[0]);
  time+=50000;landed=true;
  const status=await executor.tick();
  assert.deepEqual(writes,[0,0]);assert.equal(min,0);assert.equal(status.observed.reasonCode,null);
  // Without a provider write the tick still refuses the evidence.
  min=1;const plain=createMovingDriftExecutor({controller,profile,observer,holderId:'server-a',now:()=>time,
    sessions:{reconcile:async()=>({recovered:[],unresolved:[]})},cancelActive:async()=>{},readOpenSessions:async()=>[]});
  await assert.rejects(plain.tick(),rejects('drift_observation_unverified'));
  assert.throws(()=>createMovingDriftExecutor({controller,profile,observer,holderId:'server-a',coolStray:'yes',
    sessions:{reconcile:async()=>({})},cancelActive:async()=>{},readOpenSessions:async()=>[]}),rejects('drift_invalid_configuration'));
});

test('policy: room presence alone holds a dealer at most idleMaxMs after its last line or solo round',async()=>{
  let time=epoch;const holds=[];
  const policy=createMovingSpeechWarmPolicy({now:()=>time});
  policy.register('dragan',{holdMs:900000,idleMaxMs:3600000,hold:async({reason})=>{holds.push(reason);return {held:true};}});
  const resolve=async()=>'dragan';
  policy.presence('room-1',resolve);await settle();await settle();
  for(let minute=1;minute<60;minute++) {time+=60000;policy.presence('room-1',resolve);await settle();}
  assert.equal(holds.length,60);
  time+=60000;policy.presence('room-1',resolve);await settle();
  assert.equal(holds.length,60,'a forgotten tab stops holding after an hour');
  time+=7200000;policy.presence('room-1',resolve);await settle();assert.equal(holds.length,60);
  assert.equal(policy.activity('dragan','speech'),true);await settle();
  time+=60000;policy.presence('room-1',resolve);await settle();
  assert.deepEqual(holds.slice(-2),['speech','room'],'a spoken line starts a new hour');
  assert.throws(()=>policy.register('paow',{holdMs:900000,idleMaxMs:0,hold:async()=>{}}),/moving_speech_warm_configuration/);
});

test('policy: room presence resolves its dealer once, activity is throttled, unsupported dealers are never held',async()=>{
  let time=epoch;const holds=[];
  const policy=createMovingSpeechWarmPolicy({now:()=>time});
  let resolved=0;const resolve=async()=>{resolved++;return 'dragan';};
  policy.presence('room-1',resolve);await settle();
  assert.equal(resolved,0,'no registered lane: nothing is read');
  const unregister=policy.register('dragan',{holdMs:900000,hold:async({reason})=>{holds.push(reason);return {held:true};}});
  policy.presence('room-1',resolve);await settle();await settle();
  assert.equal(resolved,1);assert.deepEqual(holds,['room']);
  time+=10000;policy.presence('room-1',resolve);await settle();
  assert.equal(resolved,1);assert.deepEqual(holds,['room'],'within a minute: no new hold');
  time+=60000;policy.presence('room-1',resolve);await settle();
  assert.deepEqual(holds,['room','room']);
  time+=60000;assert.equal(policy.activity('dragan','speech'),true);await settle();
  assert.equal(policy.activity('paow','speech'),false);
  const release=policy.gate(dealerId=>dealerId!=='dragan');
  time+=60000;assert.equal(policy.activity('dragan','solo'),false,'a dealer whose bank is not ready is not warmed');
  release();time+=60000;assert.equal(policy.activity('dragan','solo'),true);
  await settle();assert.deepEqual(holds,['room','room','speech','solo']);
  // A failing hold or resolver never throws into the caller.
  policy.register('paow',{holdMs:900000,hold:async()=>{throw Error('db down');}});
  assert.equal(policy.activity('paow','speech'),true);
  policy.presence('room-2',async()=>{throw Error('db down');});await settle();
  unregister();time+=60000;assert.equal(policy.activity('dragan','speech'),false);
});

test('RunPod v2 write: reads its own limits, PATCHes the read workers object with only min changed (max 1) and drops the cached receipt',async()=>{
  const image='ghcr.io/jakeminator123/moving-gpu-worker@sha256:'+'a'.repeat(64);
  let endpoint={id:'owned123',image,workers:{min:0,max:1,idleTimeout:5,scalerType:'QUEUE_DELAY',scalerValue:4},timeout:180000,gpu:{count:1}};
  const calls=[];
  const fetchImpl=async(url,options)=>{
    calls.push({url,method:options.method,body:options.body?JSON.parse(options.body):undefined});
    if(options.method==='PATCH'){endpoint={...endpoint,workers:{...endpoint.workers,...JSON.parse(options.body).workers}};return new Response(null,{status:200});}
    if(url.endsWith('/workers'))return Response.json({endpointVersion:4,workers:[]});
    if(url.includes('api.runpod.ai'))return Response.json({workers:{running:0,initializing:0,throttled:0}});
    return Response.json(endpoint);
  };
  const control=createMovingRunPodControlPlane({apiKey:'test-credential',fetchImpl,now:()=>100000,budgetPerMinute:4,observationBudgetPerMinute:0});
  const client=createMovingSpeechRunPod({endpointId:'owned123',apiKey:'test-credential',expectedImage:image,fetchImpl,controlPlane:control});
  assert.equal((await client.release()).capacity.workersMin,0);
  await client.setWorkersMin({workersMin:1});
  assert.deepEqual(calls.slice(-2).map(call=>[call.method,call.url,call.body]),[
    ['GET','https://api.runpod.io/v2/serverless/owned123',undefined],
    ['PATCH','https://api.runpod.io/v2/serverless/owned123',{workers:{min:1,max:1,idleTimeout:5,scalerType:'QUEUE_DELAY',scalerValue:4}}]]);
  // Our own read ceiling (4 a minute) is spent; the write still went out, and the next read is refused.
  await assert.rejects(client.release(),error=>error.rateBudget===true);
  for(const bad of [2,-1,'1',null]) await assert.rejects(client.setWorkersMin({workersMin:bad}),/moving_runpod_configuration/);
  endpoint={...endpoint,workers:{min:1,max:3,idleTimeout:5}};
  await assert.rejects(control.setWorkersMin({endpointId:'owned123',workersMin:0}),/moving_runpod_limits_changed/);
});

test('RunPod v2 write drops the cached configuration, so the next observation reads workersMin 1',async()=>{
  const image='ghcr.io/jakeminator123/moving-gpu-worker@sha256:'+'a'.repeat(64);
  let endpoint={id:'owned123',image,workers:{min:0,max:1,idleTimeout:5},timeout:180000,gpu:{count:1}},time=100000;
  const fetchImpl=async(url,options)=>{
    if(options.method==='PATCH'){endpoint={...endpoint,workers:{...endpoint.workers,...JSON.parse(options.body).workers}};return new Response(null,{status:200});}
    if(url.endsWith('/workers'))return Response.json({endpointVersion:4,workers:[]});
    if(url.includes('api.runpod.ai'))return Response.json({workers:{running:0,initializing:0,throttled:0}});
    return Response.json(endpoint);
  };
  const control=createMovingRunPodControlPlane({apiKey:'test-credential',fetchImpl,now:()=>time});
  const client=createMovingSpeechRunPod({endpointId:'owned123',apiKey:'test-credential',expectedImage:image,fetchImpl,now:()=>time,controlPlane:control});
  assert.equal((await client.release()).capacity.workersMin,0);
  await client.setWorkersMin({workersMin:1});
  assert.equal((await client.release()).capacity.workersMin,1,'not a reused receipt or configuration');
});

test('RunPod v1 write PATCHes workersMin alone; a provider 429 block refuses it without a request',async()=>{
  const calls=[];let status=200;
  const fetchImpl=async(url,options)=>{calls.push({url,method:options.method,body:options.body});
    return status===429?new Response('limit exceeded for the minute window',{status:429,headers:{'retry-after':'30'}}):new Response(null,{status});};
  const control=createMovingRunPodControlPlane({apiKey:'test-credential',api:'v1',fetchImpl,now:()=>100000,random:()=>0,log:silent});
  await control.setWorkersMin({endpointId:'owned123',workersMin:1});
  assert.deepEqual(calls,[{url:'https://rest.runpod.io/v1/endpoints/owned123',method:'PATCH',body:'{"workersMin":1}'}]);
  status=429;await assert.rejects(control.setWorkersMin({endpointId:'owned123',workersMin:0}),error=>error.rateLimited===true);
  await assert.rejects(control.setWorkersMin({endpointId:'owned123',workersMin:0}),error=>error.rateLimited===true);
  assert.equal(calls.length,2,'blocked: no second request');
});

test('a kept-warm endpoint (workersMin 1) still proves one running worker for admission',()=>{
  const now=Date.now();
  for(const api of ['v1','v2']) {
    const proof=movingCapacityFixture({warm:true,now,api});proof.release.capacity.workersMin=1;
    assert.equal(verifyMovingCapacity(proof,{endpointId:'endpointfixture',now}).mode,'warm');
  }
});

test('journal: warm chunks are idempotent, count in the shared daily cap and stop at the warm cap',async()=>{
  let time=epoch;
  const pool=speechMemoryPool(()=>time),journal=await createSpeechJournal({pool,environmentId:'isolated-qa',now:()=>time});
  await journal.initializeBudgetPolicy({dailyBudgetMicroUsd:1000000,confirmation:'verified-new-empty-cost-journal'});
  const input={endpointId:'endpointbase',chunkStartMs:epoch,chunkMs:MOVING_WARM_CHUNK_MS,reserveMicroUsd:275000,
    currentBudgetMicroUsd:1000000,warmBudgetMicroUsd:600000};
  const first=await journal.reserveMovingWarmTime(input);
  assert.equal(first.existing,false);assert.equal(first.day,'2026-11-09');assert.match(first.sessionId,/^[a-f0-9]{32}$/);
  assert.deepEqual(await journal.reserveMovingWarmTime(input),{sessionId:first.sessionId,existing:true});
  const saved=pool.state.sessions.get(['isolated-qa',first.sessionId].join('\0'));
  assert.equal(saved.state,'terminal');assert.notEqual(saved.released_at_ms,null);
  assert.deepEqual(await journal.listRecoverableSessions(),[],'a warm row is never an open session');
  await journal.reserveMovingWarmTime({...input,chunkStartMs:epoch+MOVING_WARM_CHUNK_MS});
  await assert.rejects(journal.reserveMovingWarmTime({...input,chunkStartMs:epoch+2*MOVING_WARM_CHUNK_MS}),
    rejects('generated_speech_warm_budget_exhausted'));
  await assert.rejects(journal.reserveMovingWarmTime({...input,chunkStartMs:epoch+2*MOVING_WARM_CHUNK_MS,warmBudgetMicroUsd:1000000,reserveMicroUsd:500000}),
    rejects('generated_speech_daily_budget_exhausted'));
  await assert.rejects(journal.reserveMovingWarmTime({...input,chunkStartMs:epoch-MOVING_WARM_CHUNK_MS}),rejects('generated_speech_warm_window_invalid'));
  await assert.rejects(journal.reserveMovingWarmTime({...input,chunkStartMs:epoch+1}),rejects('invalid_generated_speech_journal_input'));
});

test('runtime factory: warm needs the provider write, the journal reservation and an enabled cap; start registers the hold',async()=>{
  const {createMovingDriftRuntime}=await import('../../../services/game/speech/moving/moving-drift-executor.mjs');
  const make=async({provider={},journal={},env={},observer=()=>0}={})=>{
    let row=null;const registered=[];
    const runtime=await createMovingDriftRuntime({pool:{},scope:{environment:'isolated-drift',workspaceId:'qa'},configuration:{profiles:[profile]},
      dealerId:'dragan',endpointId:profile.endpointId,releaseDigest:profile.releaseDigest,bankHash:profile.bankHash,env,
      provider:{release(){},workerState(){},...provider},sessionOptions:{currentDailyBudgetMicroUsd:80000000},
      journalFactory:async()=>({listMovingSessions:async()=>[],...journal}),sessionFactory:()=>({reconcile:async()=>({recovered:[],unresolved:[]})}),
      observerFactory:()=>({observe:async()=>({observedAtMs:epoch,workers:[],busyJobs:0,queuedJobs:0,workersMin:observer(),workersMax:1})}),
      storeFactory:()=>({transact:work=>Promise.resolve().then(()=>{const next=work(structuredClone(row),epoch);row=structuredClone(next.state);return next.value;})}),
      warmPolicy:{register:(dealerId,lane)=>{registered.push([dealerId,lane.holdMs]);return ()=>registered.push('unregistered');}}});
    return {runtime,registered};
  };
  const writable={provider:{setWorkersMin:async()=>{}},journal:{reserveMovingWarmTime:async()=>({existing:false})}};
  const on=await make(writable);
  assert.deepEqual((await on.runtime.tick()).capabilities.allowedModes,['off','saving','warm']);
  assert.equal(typeof on.runtime.hold,'function');
  on.runtime.start(async()=>{});assert.deepEqual(on.registered,[['dragan',900000]]);
  await on.runtime.close();assert.deepEqual(on.registered.at(-1),'unregistered');
  for(const options of [{},{provider:writable.provider},{journal:writable.journal},
    {...writable,env:{CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD:'0'}}]) {
    const off=await make(options);
    assert.deepEqual((await off.runtime.tick()).capabilities.allowedModes,['off','saving']);
    assert.equal(off.runtime.hold,undefined);off.runtime.start(async()=>{});assert.deepEqual(off.registered,[]);
    await off.runtime.close();
  }
  // Warm off (cap 0 or malformed WARM_*) with a provider write: an endpoint at workersMin 1 is set to 0.
  for(const env of [{CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD:'0'},{CROUPIER_MOVING_SPEECH_WARM_HOLD_MS:'oops'}]) {
    let min=1;const written=[];
    const {runtime}=await make({...writable,env,provider:{setWorkersMin:async({workersMin})=>{written.push(workersMin);min=workersMin;}},
      observer:()=>min});
    const status=await runtime.tick();
    assert.deepEqual(written,[0]);assert.equal(status.capabilities.allowedModes.includes('warm'),false);
    await runtime.close();
  }
});

// Preload (10 Nov 2026): workersMin 1 starts the container, not the lip-sync model; the first answer after a rest took
// 50-120 s in production. The executor tells the speech runtime when a warm period has begun (onWarmStarted) and what
// each observation saw (onObserved), through the warm policy.
test('preload hook: a granted hold reports its warm period once, after the tick that warmed; a longer hold or a later tick never again',async()=>{
  const f=await savingFixture();
  assert.deepEqual(f.started,[],'Saving without a hold reports nothing');
  assert.ok(f.observed.length>=2&&f.observed.every(count=>count===0),'every observation reaches the hook, none with a worker yet');
  await f.controller.holdWarm({holdMs:settings.holdMs});
  await f.executor.tick();
  assert.deepEqual(f.writes,[1]);assert.deepEqual(f.started,[{reason:'auto',attempt:0}]);
  assert.equal(f.observed.at(-1),0,'the hook sees the observation before the write, when no worker ran');
  await f.executor.tick();f.advance(600000);
  await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();await f.executor.tick();
  assert.deepEqual(f.started,[{reason:'auto',attempt:0}],'one report per period, however long it is held');
  assert.equal(f.observed.at(-1),1);
  // The deadline cools the worker; the next hold is a new period.
  f.advance(settings.holdMs);await f.executor.tick();
  assert.deepEqual(f.writes,[1,0]);assert.equal(f.started.length,1);
  await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();
  assert.deepEqual(f.writes,[1,0,1]);assert.deepEqual(f.started,[{reason:'auto',attempt:0},{reason:'auto',attempt:0}]);
  // Admin's Warm is a warm period too.
  const admin=fixture();await admin.executor.tick();
  await admin.controller.command(warmCommand(await admin.controller.status()));await admin.executor.tick();await admin.executor.tick();
  assert.deepEqual(admin.started,[{reason:'admin',attempt:0}]);
});

test('preload hook: a refused hold (budget), Off and a failed tick report nothing; the first whole tick of the period does',async()=>{
  const error=Object.assign(Error('generated_speech_warm_budget_exhausted'),{code:'generated_speech_warm_budget_exhausted'});
  const refused=await savingFixture({journalError:error});
  await refused.controller.holdWarm({holdMs:settings.holdMs});
  await refused.executor.tick();await refused.executor.tick();
  assert.deepEqual(refused.writes,[]);assert.deepEqual(refused.started,[],'no warm worker, no preload');
  const stopped=await savingFixture();
  await stopped.controller.command(off(await stopped.controller.status()));
  assert.equal((await stopped.controller.holdWarm({holdMs:settings.holdMs})).held,false);
  await stopped.executor.tick();await stopped.executor.tick();
  assert.deepEqual(stopped.writes,[]);assert.deepEqual(stopped.started,[]);
  // The PATCH timed out but landed: that tick fails and reports nothing; the next whole tick finds the period.
  const f=await savingFixture();
  f.failWrites(workersMin=>workersMin===1?{error:Object.assign(Error('timeout'),{code:'moving_runpod_unavailable'}),landed:true}:null);
  await f.controller.holdWarm({holdMs:settings.holdMs});
  await assert.rejects(f.executor.tick(),rejects('moving_runpod_unavailable'));
  assert.deepEqual(f.started,[]);
  f.failWrites(null);f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.started,[{reason:'auto',attempt:0}]);
  await f.executor.tick();assert.equal(f.started.length,1);
  // A throwing hook changes nothing for the executor.
  const g=await savingFixture({hookError:Error('hook failed')});
  await g.controller.holdWarm({holdMs:settings.holdMs});
  const status=await g.executor.tick();
  assert.deepEqual(g.writes,[1]);assert.equal(status.admission.allowed,true);assert.equal(g.started.length,1);
  // After a deploy the dealer's bank is still being verified: the hook answers null and is asked again on the next
  // whole ticks, until it takes the report; then never again in the period.
  const h=await savingFixture({answers:[null,null,false]});
  await h.controller.holdWarm({holdMs:settings.holdMs});
  for(let tick=0;tick<5;tick++){await h.executor.tick();h.advance(10000);}
  assert.deepEqual(h.writes,[1]);assert.equal(h.started.length,3,'asked until it was taken, then left alone');
  assert.throws(()=>createMovingDriftExecutor({controller:g.controller,profile,observer:{observe:async()=>({})},holderId:'server-a',onWarmStarted:'yes',
    sessions:{reconcile:async()=>({})},cancelActive:async()=>{},readOpenSessions:async()=>[]}),rejects('drift_invalid_configuration'));
});

test('policy: a warm period and a worker seen down reach the one registered preloader, and never throw into the executor',()=>{
  const policy=createMovingSpeechWarmPolicy(),calls=[];
  assert.equal(policy.warmed('dragan',{reason:'auto'}),null,'no speech runtime registered yet: the executor asks again');
  policy.workerDown('dragan');
  assert.equal(typeof policy.preloader({start:'nope',down(){}}),'function','an invalid handler is ignored');
  assert.equal(policy.warmed('dragan',{reason:'auto'}),null);
  let answer=true;
  const release=policy.preloader({start:(dealerId,info)=>{calls.push(['start',dealerId,info.reason]);if(answer==='throw')throw Error('runtime closing');return answer;},
    down:dealerId=>{calls.push(['down',dealerId]);throw Error('never reaches the executor');}});
  assert.equal(policy.warmed('dragan',{reason:'auto'}),true);
  answer=false;assert.equal(policy.warmed('dragan',{reason:'admin'}),false,'skipped by the runtime');
  answer='throw';assert.equal(policy.warmed('dragan'),false,'a throwing runtime decides the period: no loop');
  answer=null;assert.equal(policy.warmed('dragan',{reason:'auto'}),null,'the bank is not verified yet: asked again');
  assert.equal(policy.warmed('Not A Dealer',{reason:'auto'}),false);
  policy.workerDown('dragan');
  assert.deepEqual(calls,[['start','dragan','auto'],['start','dragan','admin'],['start','dragan',undefined],['start','dragan','auto'],['down','dragan']]);
  release();assert.equal(policy.warmed('dragan',{reason:'auto'}),null);assert.equal(calls.length,5);
});

test('runtime factory: the executor of a dealer tells the warm policy when its period begins and when no worker is left',async()=>{
  const {createMovingDriftRuntime}=await import('../../../services/game/speech/moving/moving-drift-executor.mjs');
  let row=null,min=0;const calls=[];
  const runtime=await createMovingDriftRuntime({pool:{},scope:{environment:'isolated-drift',workspaceId:'qa'},configuration:{profiles:[profile]},
    dealerId:'dragan',endpointId:profile.endpointId,releaseDigest:profile.releaseDigest,bankHash:profile.bankHash,env:{},
    provider:{release(){},workerState(){},setWorkersMin:async({workersMin})=>{min=workersMin;}},sessionOptions:{currentDailyBudgetMicroUsd:80000000},
    journalFactory:async()=>({listMovingSessions:async()=>[],reserveMovingWarmTime:async()=>({existing:false})}),
    sessionFactory:()=>({reconcile:async()=>({recovered:[],unresolved:[]})}),
    observerFactory:()=>({observe:async()=>({observedAtMs:epoch,busyJobs:0,queuedJobs:0,workersMin:min,workersMax:1,
      workers:min===1?[{id:'pod-warm',profileId:'base',state:'running',gpu:'',releaseDigest:null,bankHash:null,modelReady:false}]:[]})}),
    storeFactory:()=>({transact:work=>Promise.resolve().then(()=>{const next=work(structuredClone(row),epoch);row=structuredClone(next.state);return next.value;})}),
    now:()=>epoch,
    warmPolicy:{register:()=>()=>{},warmed:(dealerId,info)=>{calls.push(['warmed',dealerId,info.reason]);},workerDown:dealerId=>{calls.push(['down',dealerId]);}}});
  await runtime.tick();
  await runtime.controller.command(saving(await runtime.controller.status()));await runtime.tick();
  assert.ok(calls.length>=2&&calls.every(call=>call[0]==='down'&&call[1]==='dragan'),'an endpoint without workers is reported down on every observation');
  calls.length=0;
  assert.equal((await runtime.controller.holdWarm({holdMs:settings.holdMs})).started,true);
  await runtime.tick();
  assert.deepEqual(calls,[['down','dragan'],['warmed','dragan','auto']],'down before the write, the period once the tick is whole');
  calls.length=0;await runtime.tick();
  assert.deepEqual(calls,[],'a running worker is not down, and the period is reported once');
  await runtime.close();
});

// A (11 Nov 2026): a preload refused before anything was paid or sent is asked for again in its warm period.
// Production 10-11 Nov: four of five preloads were refused within a second and the period then went without.
test('preload retry: a refused preload is asked for again on whole ticks, counted and spaced, never beyond its period',async()=>{
  const {MOVING_WARM_START_RETRIES,MOVING_WARM_START_QUICK_RETRIES,MOVING_WARM_START_SLOW_TICKS}=await import('../../../services/game/speech/moving/moving-drift-executor.mjs');
  const f=await savingFixture();
  assert.equal(f.executor.retryWarmStart(),false,'no period: nothing to ask again');
  await f.controller.holdWarm({holdMs:settings.holdMs});
  await f.executor.tick();
  assert.deepEqual(f.started,[{reason:'auto',attempt:0}]);
  // The started preload was refused (the runtime, through the warm policy): the next whole tick asks again.
  assert.equal(f.executor.retryWarmStart(),true);
  assert.equal(f.executor.retryWarmStart(),false,'one retry is armed at a time');
  f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.started.at(-1),{reason:'auto',attempt:1});
  f.advance(10000);await f.executor.tick();
  assert.equal(f.started.length,2,'a taken report is not asked again');
  // The lane holds another job right now ('later'): asked again as a counted retry, without any call back.
  f.answers.push('later','later');
  assert.equal(f.executor.retryWarmStart(),true);
  for(let tick=0;tick<4;tick++){f.advance(10000);await f.executor.tick();}
  assert.deepEqual(f.started.slice(2).map(info=>info.attempt),[2,3,4],'two later answers, then the report is taken');
  // The quick retries come on the next tick; the later ones on every third; the count is bounded.
  const g=await savingFixture(),asked=[];
  await g.controller.holdWarm({holdMs:settings.holdMs});
  for(let tick=0;tick<60;tick++){
    const before=g.started.length;
    await g.executor.tick();
    if(g.started.length>before){asked.push(tick);g.executor.retryWarmStart();}
    g.advance(10000);
    if(tick%6===5)await g.controller.holdWarm({holdMs:settings.holdMs});
  }
  assert.equal(g.started.length,1+MOVING_WARM_START_RETRIES,'the first ask and at most the retries');
  assert.deepEqual(g.started.map(info=>info.attempt),Array.from({length:1+MOVING_WARM_START_RETRIES},(_,n)=>n));
  const gaps=asked.slice(1).map((tick,index)=>tick-asked[index]);
  assert.deepEqual(gaps,[...Array(MOVING_WARM_START_QUICK_RETRIES).fill(1),
    ...Array(MOVING_WARM_START_RETRIES-MOVING_WARM_START_QUICK_RETRIES).fill(MOVING_WARM_START_SLOW_TICKS)]);
  assert.equal(g.executor.retryWarmStart(),false,'used up: the period goes without');
  assert.deepEqual(g.writes,[1],'retries never write the provider');
  // The period ends (the hold runs out): an armed retry is never asked, and the next period starts from attempt 0.
  const h=await savingFixture();
  await h.controller.holdWarm({holdMs:settings.holdMs});await h.executor.tick();
  assert.equal(h.executor.retryWarmStart(),true);
  h.advance(settings.holdMs);await h.executor.tick();
  assert.deepEqual(h.writes,[1,0]);assert.equal(h.started.length,1,'no ask after the period ended');
  assert.equal(h.executor.retryWarmStart(),false);
  await h.controller.holdWarm({holdMs:settings.holdMs});await h.executor.tick();
  assert.deepEqual(h.started.at(-1),{reason:'auto',attempt:0});
  // Off ends the period as well: nothing is asked while the dealer is stopped.
  assert.equal(h.executor.retryWarmStart(),true);
  await h.controller.command(off(await h.controller.status()));
  h.advance(10000);await h.executor.tick();h.advance(10000);await h.executor.tick();
  assert.equal(h.started.length,2);
});

// 11 Nov 2026, production 00:39Z, 03:55Z and 04:07Z: the tick that wrote workersMin 1 reported the period at once,
// against an endpoint the provider had not started the worker on yet. The preload was admitted there, and its capacity
// proof before the POST, one to three seconds later, met the worker in the middle of its start and failed every time.
test('preload hook: the ask waits until the kept-warm worker is observed running, for a bounded number of ticks',async()=>{
  const {MOVING_WARM_START_SETTLE_TICKS}=await import('../../../services/game/speech/moving/moving-drift-executor.mjs');
  const f=await savingFixture();
  f.setWorkerState('initializing');
  await f.controller.holdWarm({holdMs:settings.holdMs});
  await f.executor.tick();
  assert.deepEqual(f.writes,[1]);assert.deepEqual(f.started,[],'written, but the worker is not running yet: nothing is asked');
  f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.started,[]);
  f.setWorkerState('running');f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.started,[{reason:'auto',attempt:0}],'asked in the first tick that observes the worker running');
  f.advance(10000);await f.executor.tick();
  assert.equal(f.started.length,1);
  // A retry waits for a running worker as well, and is still the counted retry it was.
  f.setWorkerState('initializing');
  assert.equal(f.executor.retryWarmStart(),true);
  f.advance(10000);await f.executor.tick();
  assert.equal(f.started.length,1);
  f.setWorkerState('running');f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.started.at(-1),{reason:'auto',attempt:1});
  assert.deepEqual(f.writes,[1],'waiting never writes the provider');
  // A worker that never shows as running does not cost the period its preload: after the bound the ask is made anyway.
  const g=await savingFixture(),asked=[];
  g.setWorkerState('initializing');
  await g.controller.holdWarm({holdMs:settings.holdMs});
  for(let tick=0;tick<MOVING_WARM_START_SETTLE_TICKS+4;tick++){
    const before=g.started.length;
    await g.executor.tick();
    if(g.started.length>before)asked.push(tick);
    g.advance(10000);
  }
  assert.deepEqual(asked,[MOVING_WARM_START_SETTLE_TICKS],'one ask, after the bounded wait');
  // A new period waits anew.
  g.advance(settings.holdMs);await g.executor.tick();
  assert.deepEqual(g.writes,[1,0]);
  await g.controller.holdWarm({holdMs:settings.holdMs});await g.executor.tick();
  assert.equal(g.started.length,1,'the next period\'s ask waits for its own worker');
  // An endpoint already warm and running when its period is first met (after a restart) is asked at once.
  const h=await savingFixture();
  await h.controller.holdWarm({holdMs:settings.holdMs});await h.executor.tick();
  assert.deepEqual(h.started,[{reason:'auto',attempt:0}]);
});

test('policy: a refused preload reaches the dealer\'s own drift runtime, and only that one',()=>{
  const policy=createMovingSpeechWarmPolicy(),calls=[];
  assert.equal(policy.preloadRefused('dragan'),false,'no drift runtime registered');
  const release=policy.register('dragan',{hold:async()=>{},holdMs:1000,retryPreload:()=>{calls.push('dragan');return true;}});
  policy.register('maud',{hold:async()=>{},holdMs:1000});
  assert.equal(policy.preloadRefused('dragan'),true);assert.equal(policy.preloadRefused('maud'),false,'a lane without the hook');
  assert.equal(policy.preloadRefused('vera'),false);assert.deepEqual(calls,['dragan']);
  release();assert.equal(policy.preloadRefused('dragan'),false);
  policy.register('dragan',{hold:async()=>{},holdMs:1000,retryPreload:()=>{throw Error('executor closed');}});
  assert.equal(policy.preloadRefused('dragan'),false,'never throws into the speech runtime');
  assert.throws(()=>policy.register('dragan',{hold:async()=>{},holdMs:1000,retryPreload:'yes'}),rejects('moving_speech_warm_configuration'));
  // The runtime's answer 'later' passes through to the executor as it is.
  policy.preloader({start:()=>'later',down(){}});
  assert.equal(policy.warmed('dragan',{reason:'auto',attempt:2}),'later');
});

// C (11 Nov 2026): drift_not_admitting said nothing. Production 01:27:21-01:29:51Z: every tick was whole, the hold was
// granted and workersMin 1 written, and the lane still refused: the kept-warm worker's own start closes the admission.
test('admission refusal: the error names why the lane does not admit, as one fixed code',async()=>{
  const refusal=async f=>{
    const status=await f.controller.status();
    try {await f.controller.authorizeAdmission({revision:status.revision,profileId:'base'});return null;}
    catch(error){assert.equal(error.code,'drift_not_admitting');assert.deepEqual(Object.keys(error).sort(),['code','statusCode'],'never an enumerable field');return error.driftReason;}
  };
  const f=await savingFixture();
  assert.equal(await refusal(f),null,'Saving without a worker admits');
  // The hold is granted and written; the worker is observed starting (its container, 2.5 minutes in production).
  f.setWorkerState('initializing');
  await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();
  assert.deepEqual(f.writes,[1]);assert.equal(await refusal(f),'worker_starting');
  assert.deepEqual(f.started,[],'the period\'s preload is not asked for while the worker is still starting');
  f.setWorkerState('running');f.advance(10000);await f.executor.tick();
  assert.equal(await refusal(f),null,'admitting once the worker runs');
  assert.deepEqual(f.started,[{reason:'auto',attempt:0}],'the period is reported once the worker is observed running');
  f.setWorkerState('unknown');f.advance(10000);await f.executor.tick();
  assert.equal(await refusal(f),'worker_unknown');
  f.setWorkerState('running');
  // A session open in the journal: the controller's busy count.
  f.setOpen([{sessionId:'1'.repeat(32),endpointId:profile.endpointId,state:'running',jobId:'job-1',createdAt:f.now()}]);
  f.advance(10000);await f.executor.tick();
  assert.equal(await refusal(f),'busy_jobs');
  assert.deepEqual(f.executor.sessionsSeen(),{open:1,pending:false});
  f.setOpen([]);
  // No fresh observation; Off; and a guard rejection inside the journal's transaction carries its reason too.
  f.advance(20000);
  assert.equal(await refusal(f),'observation_stale');
  await f.executor.tick();
  const admission=await f.controller.authorizeAdmission({revision:(await f.controller.status()).revision,profileId:'base'});
  await f.controller.command(off(await f.controller.status()));
  assert.equal(await refusal(f),'off');
  const guarded=await f.controller.guardAdmission({phase:'reserve',sessionId:'2'.repeat(32),endpointId:profile.endpointId,admission}).catch(error=>error);
  assert.equal(guarded.code,'drift_not_admitting');assert.equal(guarded.driftReason,'profile_missing','the guard\'s own reason (Off names no profile)');
});

// D2 (11 Nov 2026): a lost POST reply blocked all speech for 42 minutes in production. Only an Off tick or a restart
// ran the recovery, and a seated table held the worker warm meanwhile, so the endpoint was never seen empty.
test('lost reply: no warm worker while it waits for its release, and the live executor asks for the recovery once it has expired',async()=>{
  const {MOVING_EXPIRED_RELEASE_INTERVAL_MS}=await import('../../../services/game/speech/moving/moving-drift-executor.mjs');
  const WINDOW=720000;
  const f=await savingFixture();
  // (The fixture's first tick is an Off tick, which always ran the recovery: counted from here.)
  const recoveries=()=>f.reconciles.length-before,before=f.reconciles.length;
  await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();
  assert.deepEqual(f.writes,[1]);assert.equal(f.reservations.length>0,true);
  const lost={sessionId:'3'.repeat(32),endpointId:profile.endpointId,state:'submission_uncertain',jobId:null,createdAt:f.now()};
  f.setOpen([lost]);
  // The tick that first sees it records it; the next one keeps no worker warm, though the hold in the row still stands.
  f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.executor.sessionsSeen(),{open:1,pending:true});
  const reserved=f.reservations.length;
  f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.writes,[1,0]);
  assert.deepEqual(f.events.at(-1),{event:'moving_speech_warm',dealerId:'dragan',mode:'cold',reason:'submission_pending',untilMs:null,estimatedMicroUsd:0});
  // A table keeps the dealer held while it waits: still no worker, no warm time reserved, no preload asked for.
  for(let tick=0;tick<12;tick++){f.advance(30000);await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();}
  assert.deepEqual(f.writes,[1,0]);assert.equal(f.reservations.length,reserved);assert.equal(f.started.length,1);
  assert.equal(recoveries(),0,'not expired yet: the recovery is not asked for');
  // Expired: the tick asks for the recovery, at most once a minute while it is kept.
  f.advance(WINDOW);await f.controller.holdWarm({holdMs:settings.holdMs});await f.executor.tick();
  assert.equal(recoveries(),1);
  f.advance(10000);await f.executor.tick();assert.equal(recoveries(),1,'not on every tick');
  f.advance(MOVING_EXPIRED_RELEASE_INTERVAL_MS);await f.controller.holdWarm({holdMs:settings.holdMs});
  // This time the endpoint is empty and the recovery releases it: the same tick sees the lane free.
  f.onReconcile(()=>{f.setOpen([]);});
  await f.executor.tick();
  assert.equal(recoveries(),2);assert.deepEqual(f.executor.sessionsSeen(),{open:0,pending:false});
  // The hold was never dropped: the worker returns on the next tick, as a new period with its preload.
  f.advance(10000);await f.executor.tick();
  assert.deepEqual(f.writes,[1,0,1]);assert.deepEqual(f.started.at(-1),{reason:'auto',attempt:0});assert.equal(f.started.length,2);
  // A recovery that throws (the lane is busy, the lease is another process's) never fails the tick.
  const g=await savingFixture(),gBefore=g.reconciles.length;
  g.setOpen([{...lost,state:'submission_started',createdAt:g.now()-WINDOW}]);g.onReconcile(()=>{throw Object.assign(Error('generated_speech_session_busy'),{code:'generated_speech_session_busy'});});
  g.advance(10000);const status=await g.executor.tick();
  assert.equal(g.reconciles.length-gBefore,1);assert.equal(status.admission.allowed,false);
  // A submission in flight (started seconds ago), a session with a job and another dealer's endpoint are none of this.
  const h=await savingFixture(),hBefore=h.reconciles.length;
  await h.controller.holdWarm({holdMs:settings.holdMs});await h.executor.tick();
  h.setOpen([{...lost,state:'submission_started',createdAt:h.now()},{...lost,sessionId:'4'.repeat(32),state:'running',jobId:'job-2',createdAt:h.now()-WINDOW},
    {...lost,sessionId:'5'.repeat(32),endpointId:'endpointother',createdAt:h.now()-WINDOW}]);
  h.advance(10000);await h.executor.tick();h.advance(10000);await h.executor.tick();
  assert.deepEqual(h.executor.sessionsSeen(),{open:3,pending:false});assert.deepEqual(h.writes,[1]);assert.equal(h.reconciles.length,hBefore);
});
