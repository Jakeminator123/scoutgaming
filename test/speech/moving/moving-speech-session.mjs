import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { createMovingSpeechSession, EXPIRED_HEALTH_MS } from '../../../services/game/speech/moving/moving-speech-session.mjs';
import { createSpeechJournal, GPU_RESERVATION_WINDOW_MS, speechRequestKey } from '../../../services/game/speech/postgres-speech-journal.mjs';
import { loadPGlite, PGLITE_QUERY_OPTIONS } from '../../fixtures/pglite-pool.mjs';
import { createMovingSpeechRunPod, summarizeMovingWorkerHealth } from '../../../services/game/speech/moving/moving-speech-runpod.mjs';
import { movingCapacityFixture } from '../../fixtures/moving-capacity.mjs';
import { movingTrialBudget } from '../../../services/game/speech/moving/moving-speech-budget.mjs';
import { safeChildDiagnosticLine } from '../../../ops/cloud/child-diagnostics.mjs';
const DRAGAN_BUDGET = movingTrialBudget('dragan');

const sha = digit => digit.repeat(64);
const image = `ghcr.io/jakeminator123/moving-gpu-worker@sha256:${sha('a')}`;
const binding = { releaseSha256:sha('b'),dealerId:'dragan',workerAvatar:'dragan',profileRevision:sha('c'),
  sourceSetSha256:sha('d'),avatarSha256:sha('e'),bankReceiptSha256:sha('f') };
const receipt = () => ({ expectedImage:image,endpoint:{id:'endpointfixture',image},observedAtMs:Date.now(),
  workers:{endpointVersion:0,workers:[]} });
function fixture(overrides={}) {
  const events=[],state={state:null,released:false,cost:0,request:null}, callbacks={};
  const journal=Object.fromEntries(['findRequest','getCompletedPackageById','retireExpiredMissingSession',
    'getBudgetPolicy','claimRequest','reserveSession','listRecoverableSessions'].map(key=>[key,async()=>{}]));
  Object.assign(journal,{
    async listMovingSessions(){return overrides.recoverable??[];},
    async acquireLease(input){if(overrides.leaseBusy)throw Object.assign(Error('generated_speech_lease_busy'),{code:'generated_speech_lease_busy'});
      if(overrides.acquireLease)return overrides.acquireLease(input,events);events.push('lease');return{resource:'stream-session',holderId:'fixture',fence:1};},
    async renewLease({lease}){if(overrides.renewLease)return overrides.renewLease(lease);return lease;},async releaseLease(){events.push('release');await overrides.releaseLease?.();state.released=true;},
    async reserveMovingSession(input){await overrides.driftGuard?.({phase:'reserve',...input});events.push('reserve');state.cost+=input.reserveMicroUsd;state.state='reserved';
      state.input=input;return{key:sha('1'),workerId:`croupier-${input.sessionId}`,...input};},
    async assertMovingSession(input){await overrides.driftGuard?.({phase:input.submissionPhase?'dispatch':'current',...input});
      if(state.state!=='reserved'&&state.state!=='running'&&!(input.submissionPhase&&state.state==='submission_started'))throw Error('inactive');return{};},
    async markRequestSubmissionStarted(){events.push('request-start');state.request='submission_started';},
    async markSubmissionStarted(input){await overrides.driftGuard?.({phase:'submit',...input});events.push('submit-start');state.state='submission_started';await overrides.onMarkSubmission?.();},
    async attachJob({jobId}){events.push('attach');if(overrides.attachFailure)throw Error('generated_speech_journal_unavailable');state.state='running';state.jobId=jobId;},
    async markSubmissionUncertain(){events.push('unknown');state.state='submission_uncertain';},
    async releaseUnsubmittedMovingSession({sessionId,lease}){assert.ok(lease);events.push('release-unsubmitted');
      await overrides.releaseUnsubmitted?.(sessionId);
      const saved=overrides.recoverable?.find(item=>item.sessionId===sessionId);
      // As the journal: its own never-sent release answers again (idempotent); anything else that is not reserved is refused.
      if(!saved&&state.state==='terminal'&&state.sessionReleased&&state.request==='failed'&&!state.jobId)return{};
      if((saved?saved.state:state.state)!=='reserved')throw Error('generated_speech_session_already_attempted');
      if(saved)saved.state='terminal';else{state.state='terminal';state.request='failed';}state.sessionReleased=true;return{};},
    // Marked but never sent: only a submission_started session with its request, under the lease it was marked with.
    async releaseUnsentMovingSession({sessionId,lease}){assert.ok(lease);events.push('release-unsent');
      await overrides.releaseUnsent?.(sessionId,events);
      if(state.state!=='submission_started'||state.request!=='submission_started'||state.jobId)throw Error('generated_speech_session_already_attempted');
      state.state='terminal';state.request='failed';state.sessionReleased=true;return{};},
    async releaseExpiredSubmissionMovingSession({sessionId,endpointId,lease,proof}){assert.ok(lease);assert.equal(endpointId,'endpointfixture');
      // The raw health snapshot is the journal's evidence, not two caller-picked numbers.
      assert.deepEqual([proof.workers,proof.busy,proof.available,proof.raw.jobs.inProgress,proof.raw.jobs.inQueue],[0,0,0,0,0]);
      events.push('release-expired');state.proof=proof;
      const saved=overrides.recoverable?.find(item=>item.sessionId===sessionId);
      assert.equal(proof.workerId,saved?.workerId);
      if(!saved||saved.jobId||!['submission_started','submission_uncertain'].includes(saved.state))throw Error('generated_speech_session_already_attempted');
      saved.state='terminal';return{evidence:{raw:proof.raw}};},
    async failRequest(){state.request='submission_uncertain';},
    async requestCancel(){events.push('cancel-intent');},
    async recordProviderStatus({status}){events.push('terminal');state.terminal=status;},
    async confirmWorkerDrained(){assert.ok(state.terminal);events.push('drained');state.released=true;},
    async completeRequest(){events.push('request-complete');state.request='completed';},
  });
  if(overrides.settle)journal.settleMovingSession=async input=>{events.push('settle');return overrides.settle(input);};
  const provider={async submit(input){events.push('provider-submit');state.post=input;return overrides.submit?overrides.submit(input):{id:'accepted-job'};},
    async cancel(){events.push('provider-cancel');},async status(input){events.push('provider-status');return overrides.providerStatus?overrides.providerStatus(input):{status:overrides.status??'COMPLETED'};}};
  const create=createMovingSpeechSession({journal,provider,scope:{environment:'qa_moving',workspaceId:'fixture'},
    origin:'https://fixture.example',endpointId:'endpointfixture',release:async()=>receipt(),budgetId:'same-authorized-run',
    totalBudgetMicroUsd:5000000,reserveMicroUsd:250000,currentDailyBudgetMicroUsd:5000000,
    workerState:async()=>({workers:0,busy:0,available:0}),cleanupMs:30,pollMs:1,
    ...overrides.configuration, connectionFactory:async options=>{
      callbacks.options=options;await options.authorize({phase:'prepare',signal:options.signal});
      let finish;const closed=new Promise(resolve=>{finish=resolve;});let finalization;
      // transportEnd: what the real transport reports with its end (workerConnected, cancelSent).
      const finalize=reason=>finalization??=(async()=>{const result=await options.finalize({reason,...overrides.transportEnd});finish(result);return result;})();
      return{callbackUrl:'wss://fixture.example/private',handleUpgrade:()=>true,closed,
        async ready(){events.push('worker-ready');await overrides.onReady?.(options);if(overrides.readyFailure){await finalize('cancelled');throw Error('moving_worker_attestation_mismatch');}
          await options.authorize({phase:'send',signal:options.signal});return{jobId:state.jobId};},
        async dispatch(input,{onChunk}){events.push('dispatch');await options.authorize({phase:'output',signal:options.signal});await onChunk({},Buffer.from([1]),{signal:options.signal});await finalize('complete');return{frames:12};},
        cancel:()=>finalize('cancelled')};
    }});
  const admit=(extra={})=>create.admit({ownerHash:sha('1'),userId:'owner',requestId:'request-1',fingerprint:sha('2'),
    binding,mediaReferences:[{id:'fixture'}],projectRevision:'project-fixture',beforeCostly:async({phase})=>events.push(`guard:${phase}`),...extra});
  return{create,admit,state,events,callbacks};
}

test('durable admission and accepted job precede worker readiness, paid voice and awaited chunk delivery',async()=>{
  const f=fixture(),attempt=await f.admit({bankDownload:async({binding,callbackUrl})=>{
    assert.equal(binding.sessionId,attempt.sessionId);assert.match(callbackUrl,/private/);return{schemaVersion:1};}});
  assert.equal(f.state.cost,250000);assert.equal(f.events.includes('provider-submit'),false);
  assert.match(attempt.sessionId,/^[a-f0-9]{32}$/);assert.notEqual(attempt.binding.nonce,binding.nonce);
  assert.deepEqual(await attempt.submit(),{jobId:'accepted-job',sessionId:attempt.sessionId});
  await attempt.ready(); f.events.push('paid-voice');
  let consumed=false;
  const done=await attempt.dispatch({cancel(){}},{onChunk:async()=>{await Promise.resolve();consumed=true;}});
  assert.equal(done.frames,12);assert.equal(consumed,true);
  assert.ok(f.events.indexOf('reserve')<f.events.indexOf('provider-submit'));
  assert.ok(f.events.indexOf('attach')<f.events.indexOf('worker-ready'));
  assert.ok(f.events.indexOf('worker-ready')<f.events.indexOf('paid-voice'));
  assert.equal(f.state.post.input.ttlSeconds,180);assert.equal(f.state.post.input.binding,attempt.binding);
  assert.equal(f.state.released,true);assert.equal(f.state.request,'completed');assert.equal(f.state.cost,250000);
  assert.equal((await attempt.closed).released,true);
});

test('duplicate submit shares one accepted request and never creates another paid POST',async()=>{
  const f=fixture(),attempt=await f.admit();
  const result=await Promise.all([attempt.submit(),attempt.submit(),attempt.ready()]);
  assert.equal(result[0].jobId,result[1].jobId);assert.equal(f.events.filter(x=>x==='provider-submit').length,1);
  await attempt.cancel();assert.equal(f.events.filter(x=>x==='provider-cancel').length,1);
});

test('lost provider response stays uncertain, pinned and charged; raw provider diagnostics do not escape',async()=>{
  const f=fixture({submit:async()=>{throw Error('private provider diagnostic');}}),attempt=await f.admit();
  await assert.rejects(attempt.ready(),{message:'generated_speech_moving_submission_unknown'});
  await assert.rejects(attempt.submit(),{message:'generated_speech_moving_submission_unknown'});
  assert.equal(f.state.state,'submission_uncertain');assert.equal(f.state.released,false);assert.equal(f.state.cost,250000);
  assert.equal(f.events.filter(x=>x==='provider-submit').length,1);assert.equal(f.events.includes('worker-ready'),false);
  assert.equal((await attempt.closed).released,false);
});

test('lost attach COMMIT cancels the observed exact job but never treats its outcome as released',async()=>{
  const f=fixture({attachFailure:true}),attempt=await f.admit();
  await assert.rejects(attempt.submit(),/journal_unavailable/);
  assert.equal(f.events.includes('provider-cancel'),true);assert.equal(f.state.released,false);
  assert.equal(f.events.includes('worker-ready'),false);assert.equal(f.state.cost,250000);
});

// Review of #1301: a failure after the journal's submission mark may follow a POST (here the job was accepted and its
// attach failed) without being the uncertain code. It says so, never enumerably, so the runtime's preload is not
// retried after it; a failure before the mark sent nothing and says nothing.
test('a submit that fails after the journal\'s submission mark says so; one that fails before it does not',async()=>{
  const after=fixture({attachFailure:true}),attempt=await after.admit();
  const error=await attempt.submit().then(()=>null,value=>value);
  assert.match(error?.message??'',/journal_unavailable/);assert.equal(after.events.includes('provider-submit'),true);
  assert.equal(error.submissionMarked,true);assert.equal(Object.keys(error).includes('submissionMarked'),false);
  const lost=fixture({submit:async()=>{throw Error('private provider diagnostic');}});
  const uncertain=await (await lost.admit()).submit().then(()=>null,value=>value);
  assert.equal(uncertain?.code,'generated_speech_moving_submission_unknown');assert.equal(uncertain.submissionMarked,true);
  const refuse=Object.assign(Error('drift_not_admitting'),{code:'drift_not_admitting'});
  const before=fixture(),early=await before.admit({beforeCostly:async({phase})=>{if(phase==='submit')throw refuse;}});
  const refused=await early.submit().then(()=>null,value=>value);
  assert.equal(refused,refuse);assert.equal(refused.submissionMarked,undefined);
  assert.equal(before.events.includes('submit-start'),false);assert.equal(before.events.includes('provider-submit'),false);
});

test('wrong worker attestation prevents voice and keeps reservations until provider terminal plus drain',async()=>{
  const f=fixture({readyFailure:true,status:'IN_PROGRESS'}),attempt=await f.admit();let voice=0;
  await assert.rejects((async()=>{await attempt.ready();voice++;})(),/attestation_mismatch/);
  assert.equal(voice,0);assert.equal(f.state.released,false);assert.equal(f.state.cost,250000);
  assert.equal((await attempt.closed).reason,'provider_not_terminal');
});

test('aborted admission performs no provider submit and a later attempt can acquire the factory',async()=>{
  const f=fixture();await assert.rejects(f.admit({signal:AbortSignal.abort()}),/admission_timeout/);
  assert.equal(f.events.includes('reserve'),false);assert.equal(f.events.includes('provider-submit'),false);
  // Cancelled while still 'reserved': never posted, so it is released terminally.
  const next=await f.admit();await next.cancel();assert.deepEqual(await next.closed,{released:true,reason:'not_submitted'});
  assert.equal(f.state.sessionReleased,true);assert.equal(f.state.request,'failed');assert.equal(f.state.cost,250000);
});

test('Dragan admission forwards its bounded initial grant independently of technical capacity',async()=>{
  const f=fixture({configuration:DRAGAN_BUDGET}),attempt=await f.admit();
  assert.equal(f.state.input.budgetId,DRAGAN_BUDGET.budgetId);
  assert.equal(f.state.input.initialBudgetMicroUsd,13200000);
  assert.equal(f.state.input.totalBudgetMicroUsd,150000000);
  assert.equal(f.state.input.reserveMicroUsd,1200000);
  await attempt.cancel();
});

test('configuration bounds technical capacity and retains per-job, daily and moving-window limits',()=>{
  assert.doesNotThrow(()=>fixture({configuration:{totalBudgetMicroUsd:150000000,currentDailyBudgetMicroUsd:80000000}}));
  for(const configuration of [{totalBudgetMicroUsd:150000001},{totalBudgetMicroUsd:150000000,reserveMicroUsd:5000001},
    {initialBudgetMicroUsd:0},{initialBudgetMicroUsd:5000001},{initialBudgetMicroUsd:'13200000'},
    {currentDailyBudgetMicroUsd:80000001},{currentDailyBudgetMicroUsd:80010000},{lifetimeMs:480001},{startupMs:450001},
    {startupMs:0},{startupMs:1001,lifetimeMs:1000},{idleMs:15001}])assert.throws(()=>fixture({configuration}),/configuration/);
});

test('restart recovery uses provider health: cache is drained, outstanding work retains ownership',async()=>{
  const saved={sessionId:'1'.repeat(32),endpointId:'endpointfixture',jobId:'prior-job',workerId:'prior-worker'};
  for(const [workers,jobs,blocked] of [[{},{},false],[{running:1},{},true],[{},{inQueue:1},true],
    [{},{inProgress:1},true],[{running:1},{inProgress:2},true],[{unhealthy:1},{},true]]){
    const health={workers:{idle:1,ready:1,running:0,initializing:0,throttled:0,unhealthy:0,...workers},
      jobs:{completed:1,failed:0,inProgress:0,inQueue:0,retried:0,...jobs}};
    const provider=createMovingSpeechRunPod({endpointId:'endpointfixture',apiKey:'fixture-credential',expectedImage:image,
      fetchImpl:async(url,options)=>{assert.equal(options.method,'GET');assert.ok(url.endsWith('/health'));return Response.json(health);}});
    const f=fixture({recoverable:[saved],configuration:{workerState:provider.workerState}});
    assert.deepEqual(await f.create.reconcile(),blocked
      ? {recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'worker_not_drained'}]}
      : {recovered:[saved.sessionId],unresolved:[]},JSON.stringify(health));
    assert.equal(f.state.released,!blocked);assert.equal(f.events.includes('drained'),!blocked);
    assert.equal(f.events.includes('provider-submit'),false);
  }
});

test('restart recovery cancels only the exact known owned job and requires terminal plus empty worker',async()=>{
  const saved={sessionId:'1'.repeat(32),endpointId:'endpointfixture',jobId:'prior-job',workerId:'prior-worker'};
  const f=fixture({recoverable:[saved]});
  assert.deepEqual(await f.create.reconcile(),{recovered:[saved.sessionId],unresolved:[]});
  assert.equal(f.state.released,true);assert.equal(f.events.includes('provider-submit'),false);
  const unknown=fixture({recoverable:[{...saved,jobId:null}]});
  assert.deepEqual(await unknown.create.reconcile(),{recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'submission_unresolved'}]});
  assert.equal(unknown.events.includes('lease'),false);assert.equal(unknown.state.released,false);
  const running=fixture({recoverable:[saved],status:'IN_PROGRESS'});
  assert.deepEqual(await running.create.reconcile(),{recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'provider_not_terminal'}]});
  assert.equal(running.events.includes('provider-cancel'),true);assert.equal(running.state.released,false);
});

test('restart recovery releases only a never-submitted reserved session; started or uncertain ones stay unresolved',async()=>{
  const base={endpointId:'endpointfixture',jobId:null,workerId:'prior-worker'};
  const reserved={...base,sessionId:'1'.repeat(32),state:'reserved'},started={...base,sessionId:'2'.repeat(32),state:'submission_started'};
  const uncertain={...base,sessionId:'3'.repeat(32),state:'submission_uncertain'},retired={...reserved,sessionId:'4'.repeat(32),endpointId:'endpointretired'};
  const f=fixture({recoverable:[reserved,started,uncertain,retired]});
  assert.deepEqual(await f.create.reconcile(),{recovered:[reserved.sessionId],unresolved:[
    {sessionId:started.sessionId,reason:'submission_unresolved'},{sessionId:uncertain.sessionId,reason:'submission_unresolved'},
    {sessionId:retired.sessionId,reason:'submission_unresolved'}]});
  assert.equal(f.events.filter(event=>event==='release-unsubmitted').length,1);assert.equal(reserved.state,'terminal');
  assert.equal(started.state,'submission_started');assert.equal(uncertain.state,'submission_uncertain');
  for(const event of ['provider-submit','provider-status','provider-cancel'])assert.equal(f.events.includes(event),false);
  // A live owner's lease cannot be adopted, so its reserved session is left alone.
  const owned={...reserved,state:'reserved'},busy=fixture({recoverable:[owned],leaseBusy:true});
  assert.deepEqual(await busy.create.reconcile(),{recovered:[],unresolved:[{sessionId:owned.sessionId,reason:'recovery_unverified'}]});
  assert.equal(owned.state,'reserved');assert.equal(busy.events.includes('release-unsubmitted'),false);
});

test('review fix (#1193): a lease-release error after the unsubmitted release is retried; a persistent one is reported, never released:true',async()=>{
  let failures=1;
  const f=fixture({releaseLease:()=>{if(failures-->0)throw Error('generated_speech_journal_unavailable');}});
  const attempt=await f.admit(),before=f.events.filter(event=>event==='release').length;
  await attempt.cancel();
  assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'});
  assert.equal(f.events.filter(event=>event==='release').length-before,2,'the transient error was retried');
  assert.equal(f.state.released,true);
  const g=fixture({releaseLease:()=>{throw Error('generated_speech_journal_unavailable');}}),stuck=await g.admit();
  await stuck.cancel();
  assert.deepEqual(await stuck.closed,{released:false,reason:'lease_release_unverified'},'a held lease is never reported released');
  assert.equal(g.state.sessionReleased,true);assert.equal(g.state.released,false);
});

test('review fix (#1193): recovery whose unsubmitted release throws still releases its recovery-only lease',async()=>{
  const reserved={endpointId:'endpointfixture',jobId:null,workerId:'prior-worker',sessionId:'5'.repeat(32),state:'reserved'};
  const f=fixture({recoverable:[reserved],releaseUnsubmitted:()=>{throw Error('generated_speech_journal_unavailable');}});
  assert.deepEqual(await f.create.reconcile(),{recovered:[],unresolved:[{sessionId:reserved.sessionId,reason:'recovery_unverified'}]});
  assert.equal(f.state.released,true,'the recovery lease was released in finally');
  // The next admission acquires a fresh lease instead of renewing the recovery-only one.
  const leases=f.events.filter(event=>event==='lease').length;
  await (await f.admit()).cancel();
  assert.equal(f.events.filter(event=>event==='lease').length,leases+1);
});

test('a cancel after submission_started without a job stays unresolved, pinned and charged',async()=>{
  let started;const posted=new Promise(resolve=>{started=resolve;});
  const f=fixture({submit:({signal})=>{started();return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));}});
  const attempt=await f.admit(),submitted=attempt.submit();
  await posted;assert.equal(f.state.state,'submission_started');
  await attempt.cancel();
  assert.deepEqual(await attempt.closed,{released:false,reason:'submission_unresolved'});
  await assert.rejects(submitted,/submission_unknown/);
  assert.equal(f.state.sessionReleased,undefined);assert.equal(f.state.released,false);assert.equal(f.state.cost,250000);
});

// 8 November 02:39Z: a lost POST reply left submission_uncertain without a job
// and blocked every moving reply. Past the reservation window, a fresh 0/0
// health read of the own endpoint proves no job can still exist.
const DEAD_AFTER_MS=GPU_RESERVATION_WINDOW_MS;
const idleWorkers={idle:1,ready:1,running:0,initializing:0,throttled:0,unhealthy:0};
const healthProvider=(jobs,reads=[],workers={})=>createMovingSpeechRunPod({endpointId:'endpointfixture',apiKey:'fixture-credential',expectedImage:image,
  fetchImpl:async(url,options)=>{assert.equal(options.method,'GET');assert.ok(url.endsWith('/health'));reads.push(url);
    const value=typeof jobs==='function'?jobs():jobs;if(value instanceof Error)throw value;
    return Response.json({workers:{...idleWorkers,...workers},
      jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0,...value}});}});
const idleRaw={workers:idleWorkers,jobs:{completed:0,failed:0,inProgress:0,inQueue:0,retried:0}};
const lostReply=(extra={})=>({endpointId:'endpointfixture',jobId:null,workerId:'prior-worker',sessionId:'6'.repeat(32),
  state:'submission_uncertain',createdAt:Date.now()-DEAD_AFTER_MS-1000,...extra});

test('lost-reply recovery: an expired submission_uncertain session without a job is released after a 0/0 health read',async()=>{
  const logs=[],reads=[],uncertain=lostReply(),started=lostReply({sessionId:'7'.repeat(32),state:'submission_started'});
  for(const saved of [uncertain,started]){
    const f=fixture({recoverable:[saved],configuration:{workerState:healthProvider({},reads).workerState,log:event=>logs.push(event)}});
    assert.deepEqual(await f.create.reconcile(),{recovered:[saved.sessionId],unresolved:[]});
    assert.equal(saved.state,'terminal');assert.deepEqual(f.events.filter(event=>event.startsWith('release')),['release-expired','release']);
    assert.equal(f.state.released,true,'the recovery lease is released');
    for(const event of ['provider-submit','provider-status','provider-cancel','release-unsubmitted'])assert.equal(f.events.includes(event),false);
  }
  assert.equal(reads.length,2,'one fresh health read per session');
  assert.deepEqual(logs,[{event:'moving_speech_submission_expired_released',state:'submission_uncertain',evidence:{raw:idleRaw}},
    {event:'moving_speech_submission_expired_released',state:'submission_started',evidence:{raw:idleRaw}}]);
});

test('lost-reply recovery: a session younger than the reservation window stays unresolved without health read or lease',async()=>{
  const reads=[],young=lostReply({createdAt:Date.now()-DEAD_AFTER_MS+60000}),old=lostReply({sessionId:'7'.repeat(32)});
  const f=fixture({recoverable:[young],configuration:{workerState:healthProvider({},reads).workerState}});
  assert.deepEqual(await f.create.reconcile(),{recovered:[],unresolved:[{sessionId:young.sessionId,reason:'submission_unresolved'}]});
  assert.equal(young.state,'submission_uncertain');assert.equal(reads.length,0);assert.equal(f.events.includes('lease'),false);
  const g=fixture({recoverable:[old],configuration:{workerState:healthProvider({},reads).workerState}});
  assert.deepEqual(await g.create.reconcile(),{recovered:[old.sessionId],unresolved:[]},'the same session past the bound is released');
});

test('lost-reply recovery: any in-progress or queued job on the endpoint keeps the session unresolved',async()=>{
  for(const jobs of [{inProgress:1},{inQueue:1},{inProgress:2,inQueue:3}]){
    let current=jobs;const saved=lostReply();
    const f=fixture({recoverable:[saved],configuration:{workerState:healthProvider(()=>current).workerState}});
    assert.deepEqual(await f.create.reconcile(),{recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'submission_unresolved'}]},JSON.stringify(jobs));
    assert.equal(saved.state,'submission_uncertain');assert.equal(f.events.includes('release-expired'),false);assert.equal(f.events.includes('lease'),false);
    current={};
    assert.deepEqual(await f.create.reconcile(),{recovered:[saved.sessionId],unresolved:[]},'released once health is 0/0');
  }
});

test('lost-reply recovery: a failed or malformed health read keeps the session unresolved',async()=>{
  for(const failure of [Error('private provider diagnostic'),{inQueue:-1}]){
    let current=failure;const saved=lostReply();
    const f=fixture({recoverable:[saved],configuration:{workerState:healthProvider(()=>current).workerState}});
    assert.deepEqual(await f.create.reconcile(),{recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'submission_unresolved'}]});
    assert.equal(saved.state,'submission_uncertain');assert.equal(f.events.includes('lease'),false);
    current={};
    assert.deepEqual(await f.create.reconcile(),{recovered:[saved.sessionId],unresolved:[]});
  }
  // A workerState without raw job counters is no proof either.
  const saved=lostReply(),bare=fixture({recoverable:[saved]});
  assert.deepEqual(await bare.create.reconcile(),{recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'submission_unresolved'}]});
});

test('lost-reply recovery never touches a known job and leaves the reserved release (#1193) unchanged',async()=>{
  const withJob=lostReply({sessionId:'8'.repeat(32),jobId:'prior-job',state:'running'});
  const reserved=lostReply({sessionId:'9'.repeat(32),state:'reserved'}),uncertain=lostReply();
  const f=fixture({recoverable:[withJob],configuration:{workerState:healthProvider({}).workerState}});
  assert.deepEqual(await f.create.reconcile(),{recovered:[withJob.sessionId],unresolved:[]});
  assert.equal(f.events.includes('release-expired'),false);assert.equal(f.events.includes('provider-status'),true,'known-job path');
  const g=fixture({recoverable:[reserved],configuration:{workerState:healthProvider({}).workerState}});
  assert.deepEqual(await g.create.reconcile(),{recovered:[reserved.sessionId],unresolved:[]});
  assert.deepEqual(g.events.filter(event=>event.startsWith('release-')),['release-unsubmitted']);
  const h=fixture({recoverable:[uncertain],configuration:{workerState:healthProvider({}).workerState}});
  assert.deepEqual(await h.create.reconcile(),{recovered:[uncertain.sessionId],unresolved:[]});
  assert.deepEqual(h.events.filter(event=>event.startsWith('release-')),['release-expired']);
  // A live owner lease cannot be adopted: reported, never released.
  const busy=lostReply(),locked=fixture({recoverable:[busy],leaseBusy:true,configuration:{workerState:healthProvider({}).workerState}});
  assert.deepEqual(await locked.create.reconcile(),{recovered:[],unresolved:[{sessionId:busy.sessionId,reason:'recovery_unverified'}]});
  assert.equal(busy.state,'submission_uncertain');
});

// Review #1218 (1): health jobs 0/0 is not drain. A started (running) or
// unhealthy worker may still bill for the lost job, as confirmWorkerDrained requires.
test('lost-reply recovery requires confirmWorkerDrained drain: a running or unhealthy worker with 0/0 jobs keeps the session',async()=>{
  for(const workers of [{running:1},{unhealthy:1},{running:2,idle:0}]){
    const saved=lostReply(),f=fixture({recoverable:[saved],configuration:{workerState:healthProvider({},[],workers).workerState}});
    assert.deepEqual(await f.create.reconcile(),{recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'submission_unresolved'}]},JSON.stringify(workers));
    assert.equal(saved.state,'submission_uncertain');assert.equal(f.events.includes('release-expired'),false);assert.equal(f.events.includes('lease'),false);
  }
  // A bare drain without the raw counters is no evidence either.
  const saved=lostReply(),bare=fixture({recoverable:[saved],configuration:{workerState:async()=>({workers:0,busy:0,available:0,raw:{workers:idleWorkers}})}});
  assert.deepEqual((await bare.create.reconcile()).unresolved,[{sessionId:saved.sessionId,reason:'submission_unresolved'}]);
});

// Review #1218 (2): at process start the provider read must not delay listen.
test('lost-reply recovery at startup returns before the health read and releases in the background',async()=>{
  let answer;const held=new Promise(resolve=>{answer=resolve;});
  const reads=[],provider=healthProvider({},reads),saved=lostReply(),logs=[];
  const f=fixture({recoverable:[saved],configuration:{log:event=>logs.push(event),workerState:async options=>{await held;return provider.workerState(options);}}});
  const result=await f.create.reconcile({deferExpiredRelease:true});
  assert.deepEqual(result.unresolved,[{sessionId:saved.sessionId,reason:'submission_release_deferred'}]);
  assert.deepEqual(result.recovered,[]);assert.equal(f.events.includes('lease'),false,'nothing acquired before listen');
  await assert.rejects(f.admit(),/generated_speech_session_busy/,'admission waits for the background release');
  answer();
  assert.deepEqual(await result.deferred,{recovered:[saved.sessionId],unresolved:[]});
  assert.equal(saved.state,'terminal');assert.equal(f.state.released,true);assert.equal(reads.length,1);
  assert.equal(logs[0].event,'moving_speech_submission_expired_released');
  // A younger session is not deferred; its reconcile stays synchronous and unresolved.
  const young=lostReply({createdAt:Date.now()-60000}),g=fixture({recoverable:[young]});
  assert.deepEqual(await g.create.reconcile({deferExpiredRelease:true}),{recovered:[],unresolved:[{sessionId:young.sessionId,reason:'submission_unresolved'}]});
});

test('lost-reply background health read is bounded by EXPIRED_HEALTH_MS, not cleanupMs; a later reconcile waits for it',{timeout:15000},async()=>{
  assert.ok(EXPIRED_HEALTH_MS<=5000);
  const saved=lostReply(),logs=[],began=performance.now();
  const f=fixture({recoverable:[saved],configuration:{cleanupMs:30000,log:event=>logs.push(event),workerState:({signal})=>new Promise(()=>{})}});
  const result=await f.create.reconcile({deferExpiredRelease:true});
  assert.ok(performance.now()-began<1000,'reconcile itself returns at once');
  const next=f.create.reconcile();
  assert.deepEqual(await result.deferred,{recovered:[],unresolved:[{sessionId:saved.sessionId,reason:'submission_unresolved'}]});
  assert.ok(performance.now()-began<EXPIRED_HEALTH_MS+2000,'never the 30 s cleanup bound');
  assert.deepEqual(logs,[{event:'moving_speech_submission_expired_kept',reason:'submission_unresolved'}]);
  assert.equal(saved.state,'submission_uncertain');
  assert.equal((await next).unresolved.length,1,'the waiting reconcile ran after the background one');
});

// Review #1218 (3): the lease release is its own step. A committed journal
// release is recovered, and the recovery lease is retried, never left for 720 s.
test('a lease-release error after a committed no-job release still reports recovered and retries the lease',async()=>{
  const reserved={endpointId:'endpointfixture',jobId:null,workerId:'prior-worker',sessionId:'5'.repeat(32),state:'reserved'};
  for(const saved of [reserved,lostReply()]){const original=saved.state;
    let failures=1;const logs=[];
    const f=fixture({recoverable:[saved],releaseLease:()=>{if(failures-->0)throw Error('generated_speech_journal_unavailable');},
      configuration:{workerState:healthProvider({}).workerState,log:event=>logs.push(event)}});
    assert.deepEqual(await f.create.reconcile(),{recovered:[saved.sessionId],unresolved:[]},saved.state);
    assert.equal(f.events.filter(event=>event==='release').length,2,'the transient lease error was retried');
    assert.equal(f.state.released,true);
    const stuck={...saved,state:original};
    const g=fixture({recoverable:[stuck],releaseLease:()=>{throw Error('generated_speech_journal_unavailable');},
      configuration:{workerState:healthProvider({}).workerState,log:event=>logs.push(event)}});
    assert.deepEqual(await g.create.reconcile(),{recovered:[stuck.sessionId],unresolved:[]},'the journal release is not reported unverified');
    assert.equal(g.events.filter(event=>event==='release').length,3);
    assert.ok(logs.some(event=>event.event==='moving_speech_recovery_lease_unverified'));
  }
});

test('restart recovery leaves sessions of another configured dealer to that dealer; unknown endpoints stay unresolved',async()=>{
  const own={sessionId:'1'.repeat(32),endpointId:'endpointfixture',jobId:'prior-job',workerId:'prior-worker'};
  const paow={sessionId:'2'.repeat(32),endpointId:'endpointpaow',jobId:'paow-job',workerId:'paow-worker'};
  const paowUnsubmitted={...paow,sessionId:'3'.repeat(32),jobId:null};
  const retired={sessionId:'4'.repeat(32),endpointId:'endpointretired',jobId:'old-job',workerId:'old-worker'};
  const f=fixture({recoverable:[own,paow,paowUnsubmitted,retired],configuration:{foreignEndpointIds:['endpointpaow']}});
  assert.deepEqual(await f.create.reconcile(),{recovered:[own.sessionId],unresolved:[{sessionId:retired.sessionId,reason:'endpoint_changed'}]});
  // Paow's jobs are neither cancelled nor polled by this dealer.
  assert.equal(f.events.filter(event=>event==='provider-status').length,1);assert.equal(f.events.includes('provider-cancel'),false);
  const single=fixture({recoverable:[own,paow]});
  assert.deepEqual((await single.create.reconcile()).unresolved,[{sessionId:paow.sessionId,reason:'endpoint_changed'}]);
  for(const foreignEndpointIds of [['endpointfixture'],[''],[null],'endpointpaow',Array(9).fill('x')])
    assert.throws(()=>fixture({configuration:{foreignEndpointIds}}),/configuration/);
  // A function is read at each recovery (dealers get endpoints while the engine runs); the own endpoint is never foreign.
  const known=[],live=fixture({recoverable:[own,paow],configuration:{foreignEndpointIds:()=>known}});
  assert.deepEqual((await live.create.reconcile()).unresolved,[{sessionId:paow.sessionId,reason:'endpoint_changed'}]);
  known.push('endpointpaow','endpointfixture');
  const later=fixture({recoverable:[own,paow],configuration:{foreignEndpointIds:()=>known}});
  assert.deepEqual(await later.create.reconcile(),{recovered:[own.sessionId],unresolved:[]});
});

test('296 second cold start retains admitted ownership and keeps worker execution at 180 seconds',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  const f=fixture(),attempt=await f.admit();await attempt.submit();
  assert.equal(attempt.warm,false,'no capacity proof of a running worker: not warm');
  t.mock.timers.tick(296000);
  assert.equal(f.callbacks.options.signal.aborted,false);
  assert.equal(f.callbacks.options.startupMs,450000);assert.equal(f.callbacks.options.lifetimeMs,480000);
  assert.equal(f.state.post.input.ttlSeconds,180);assert.equal(f.state.cost,250000);
  await attempt.ready();await attempt.cancel();
  assert.equal(f.events.filter(x=>x==='provider-submit').length,1);
});

test('absolute session deadline aborts the bank capability signal even without a callback',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  let download;
  const f=fixture(),attempt=await f.admit({bankDownload:async args=>{download=args;return{schemaVersion:1};}});
  await attempt.submit();assert.equal(download.ttlMs,480000);
  t.mock.timers.tick(479999);assert.equal(download.sessionSignal.aborted,false);
  t.mock.timers.tick(1);assert.equal(download.sessionSignal.aborted,true);
  await attempt.cancel();assert.equal(f.events.filter(x=>x==='provider-cancel').length,1);
});


test('cancellation during cold start immediately revokes bank access and retains uncertain cost/ownership',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  const abort=new AbortController();let download;
  const f=fixture({status:'UNKNOWN'}),attempt=await f.admit({signal:abort.signal,bankDownload:async args=>{download=args;return{};}});
  await attempt.submit();t.mock.timers.tick(296000);abort.abort();
  assert.equal(download.sessionSignal.aborted,true);await attempt.cancel();
  await assert.rejects(attempt.ready(),/cancelled/);
  assert.equal(f.state.released,false);assert.equal(f.state.cost,250000);
  assert.equal(f.events.filter(x=>x==='provider-cancel').length,1);
  assert.equal(f.events.filter(x=>x==='provider-submit').length,1);
});


test('a delayed submit cannot move provider TTL plus paid idle tail outside the original twelve-minute budget coverage',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  const f=fixture(),attempt=await f.admit();t.mock.timers.tick(105001);
  await assert.rejects(attempt.submit(),/submission_expired/);
  assert.equal(f.events.includes('provider-submit'),false);assert.equal(f.events.includes('submit-start'),false);
  assert.equal(f.state.cost,250000);assert.equal((await attempt.closed).reason,'not_submitted');
});


test('a slow submission journal write cannot bypass the final budget-window check before POST',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});
  const f=fixture({onMarkSubmission:()=>t.mock.timers.tick(105001)}),attempt=await f.admit();
  // 11 Nov 2026: the check failed after the mark and before the POST, so the session is released as never sent
  // under the check's own code; the reservation stays (settled like any never-submitted attempt).
  await assert.rejects(attempt.submit(),/submission_expired/);
  assert.equal(f.events.includes('provider-submit'),false);assert.equal(f.events.includes('unknown'),false);
  assert.equal(f.state.state,'terminal');assert.equal(f.state.request,'failed');
  assert.equal(f.state.cost,250000);assert.equal(f.state.released,true);
  assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'});
});

test('journal lease precedes capacity reads and a completed job permits the next owned warm job',async()=>{
  let observations=0;const reads=[];
  const f=fixture({configuration:{release:async({signal,...options}={})=>{
    assert.ok(f.events.includes('lease'));observations++;reads.push(options);return movingCapacityFixture().release;
  },workerState:async()=>summarizeMovingWorkerHealth(movingCapacityFixture().health)}});
  for(const requestId of ['warm-one','warm-two']){
    const attempt=await f.admit({requestId});
    assert.equal(attempt.warm,true,'one running owned worker: a warm admission');
    assert.equal(f.state.input.movingCapacity.release.capacity.activePods[0].id,'owned-pod');
    // The real worker count remains one. It is never relabelled as drained.
    assert.equal(f.state.input.workerState.workers,1);
    await attempt.dispatch({cancel(){}},{onChunk:async()=>{}});
    assert.equal((await attempt.closed).released,true);
  }
  assert.equal(f.events.filter(x=>x==='provider-submit').length,2);
  assert.equal(f.state.cost,500000);assert.ok(observations>=4);
  // Admission may share a receipt; the check before POST always reads the receipt anew (maxAgeMs 0), also after a
  // warm admission (review of #1269); send needs the started worker.
  assert.deepEqual(reads.slice(0,3),[{},{maxAgeMs:0},{requireWorkers:true}]);
});

// Latency (10 Nov 2026): the receipt and the health are read side by side, at admission and before POST; a cold
// admission's check before POST still reads the receipt anew (maxAgeMs 0), and every proof is still verified.
test('latency: capacity reads run side by side after the lease; a cold admission still reads the receipt anew before POST',async()=>{
  let open=0,overlap=false;
  const read=async(name,value)=>{assert.ok(warm.events.includes('lease'),name+' after the journal fence');
    open++;if(open>1)overlap=true;await pause(20);open--;return value;};
  const warm=fixture({configuration:{release:async({signal,...options}={})=>read('release',movingCapacityFixture().release),
    workerState:async()=>read('health',summarizeMovingWorkerHealth(movingCapacityFixture().health))}});
  const attempt=await warm.admit();
  assert.equal(overlap,true,'the receipt and the health overlap');
  const timings=attempt.timings();
  for(const key of ['admitCheckMs','leaseMs','capacityMs','reserveMs'])assert.ok(Number.isSafeInteger(timings[key])&&timings[key]>=0,key);
  assert.ok(timings.capacityMs<38,`capacity took ${timings.capacityMs} ms: two 20 ms reads side by side`);
  await attempt.submit();
  for(const key of ['submitGuardMs','submitMarkMs','submitCapacityMs','submitCheckMs','runpodPostMs','attachMs'])assert.ok(Number.isSafeInteger(attempt.timings()[key]),key);
  // Cold: a proof without a running worker; the check before POST asks for a fresh receipt.
  const reads=[];
  const cold=fixture({configuration:{release:async({signal,...options}={})=>{reads.push(options);return movingCapacityFixture({warm:false}).release;},
    workerState:async()=>summarizeMovingWorkerHealth(movingCapacityFixture({warm:false}).health)}});
  const coldAttempt=await cold.admit();
  assert.equal(coldAttempt.warm,false);
  await coldAttempt.submit();
  assert.deepEqual(reads.slice(0,2),[{},{maxAgeMs:0}]);
});

// 11 Nov 2026: the proof fails after the journal's mark but before the POST. Nothing was sent, so the session is
// released as never sent (not kept as a lost reply) and the failure carries the proof's own code.
test('changed capacity immediately before POST never submits; the marked session is released as never sent',async()=>{
  for(const [changed,code] of [['queue','generated_speech_moving_capacity_unverified'],['version','generated_speech_moving_capacity_changed'],
    ['missing-proof','generated_speech_moving_capacity_changed']]){
    let marked=false;
    const current=()=>{
      const value=movingCapacityFixture();
      if(marked&&changed==='queue')value.health.jobs.inQueue=1;
      if(marked&&changed==='version'){
        value.release.workers.endpointVersion++;
        value.release.workers.workers[0].version++;
      }
      if(marked&&changed==='missing-proof')delete value.release.capacity;
      return value;
    };
    const f=fixture({onMarkSubmission:()=>{marked=true;},configuration:{
      release:async()=>current().release,workerState:async()=>summarizeMovingWorkerHealth(current().health)}});
    const attempt=await f.admit();
    const error=await attempt.submit().then(()=>null,value=>value);
    assert.equal(error?.code,code,changed);assert.equal(error.submissionMarked,undefined,changed);
    assert.equal(f.events.includes('provider-submit'),false,changed);
    assert.ok(f.events.indexOf('submit-start')<f.events.indexOf('release-unsent'),changed);
    assert.equal(f.events.includes('unknown'),false,changed);
    assert.equal(f.state.state,'terminal');assert.equal(f.state.request,'failed');assert.equal(f.state.released,true);
    assert.equal(f.state.cost,250000);
    assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'},changed);
  }
});


function driftFixture(overrides={}) {
  const token=Object.freeze({revision:1,operationId:'drift-one',profileId:'fixture',endpointId:'endpointfixture'});
  const drift={current:token,pins:0,phases:[]};
  let f;
  const guard=async input=>{
    drift.phases.push(input.phase);
    assert.equal(input.driftAdmission,token,'the original admission token must survive every await');
    assert.equal(input.endpointId,'endpointfixture');
    if(drift.current!==token)throw Object.assign(Error('drift_not_admitting'),{code:'drift_not_admitting',statusCode:409});
    await overrides.onDriftGuard?.(input);
  };
  f=fixture({...overrides,driftGuard:guard,configuration:{...overrides.configuration,driftControl:{pin:async({endpointId,signal})=>{
    drift.pins++;f.events.push('drift-pin');assert.equal(endpointId,'endpointfixture');assert.equal(signal.aborted,false);
    if(drift.current!==token)throw Object.assign(Error('drift_not_admitting'),{code:'drift_not_admitting',statusCode:409});
    return token;
  }}}});
  return {...f,drift,token};
}

test('moving drift admission pins once before any lease or provider read and guards dispatch immediately before POST',async()=>{
  const f=driftFixture(),attempt=await f.admit();
  assert.ok(f.events.indexOf('guard:admit')<f.events.indexOf('drift-pin'));
  assert.ok(f.events.indexOf('drift-pin')<f.events.indexOf('lease'));
  await attempt.submit();assert.equal(f.drift.pins,1);
  assert.ok(f.drift.phases.includes('reserve'));assert.ok(f.drift.phases.includes('submit'));assert.ok(f.drift.phases.includes('dispatch'));
  await attempt.cancel();assert.equal(f.state.released,true);assert.equal(f.state.cost,250000);
});

test('moving drift off before admission does not acquire a lease or reserve budget',async()=>{
  const f=driftFixture();f.drift.current=null;
  await assert.rejects(f.admit(),/drift_not_admitting/);
  assert.equal(f.drift.pins,1);assert.equal(f.events.includes('lease'),false);
  assert.equal(f.events.includes('reserve'),false);assert.equal(f.events.includes('provider-submit'),false);assert.equal(f.state.cost,0);
});

test('moving drift token changed during delayed provider release rejects reservation without repinning',async()=>{
  let resume,started;
  const wait=new Promise(resolve=>{resume=resolve;}),entered=new Promise(resolve=>{started=resolve;});
  const f=driftFixture({configuration:{release:async()=>{started();await wait;return receipt();}}});
  const pending=f.admit();await entered;f.drift.current={...f.token,revision:2};resume();
  await assert.rejects(pending,/drift_not_admitting/);
  assert.equal(f.drift.pins,1);assert.equal(f.state.cost,0);assert.equal(f.events.includes('provider-submit'),false);
});

test('moving drift off during bank download blocks the prepared submit and never refreshes its token',async()=>{
  const f=driftFixture(),attempt=await f.admit({bankDownload:async()=>{f.drift.current=null;return{};}});
  await assert.rejects(attempt.submit(),/drift_not_admitting/);
  assert.equal(f.drift.pins,1);assert.equal(f.events.includes('provider-submit'),false);
  assert.equal(f.state.cost,250000);assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'});
});

test('moving drift final dispatch guard blocks old tokens for both legacy and verified-capacity paths',async()=>{
  for(const verified of [false,true]){
    let f;
    f=driftFixture({onMarkSubmission:()=>{f.drift.current={...f.token,revision:2};},configuration:verified?{
      release:async()=>movingCapacityFixture().release,
      workerState:async()=>summarizeMovingWorkerHealth(movingCapacityFixture().health)}:{}});
    // 11 Nov 2026: refused at the last guard, so never sent: released as such, under the guard's own code.
    const attempt=await f.admit();await assert.rejects(attempt.submit(),/drift_not_admitting/);
    assert.ok(f.drift.phases.includes('dispatch'));assert.equal(f.drift.pins,1);
    assert.equal(f.events.includes('provider-submit'),false);assert.equal(f.state.cost,250000);
    assert.equal(f.state.state,'terminal');assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'});
  }
});

test('moving drift change after POST leaves unknown paid work pinned and never retries or refunds',async()=>{
  let f;
  f=driftFixture({submit:async()=>{f.drift.current=null;throw Error('lost provider reply');}});
  const attempt=await f.admit();await assert.rejects(attempt.submit(),/submission_unknown/);
  await assert.rejects(attempt.submit(),/submission_unknown/);
  assert.equal(f.events.filter(value=>value==='provider-submit').length,1);
  assert.equal(f.drift.pins,1);assert.equal(f.state.cost,250000);assert.equal(f.state.state,'submission_uncertain');
  assert.equal((await attempt.closed).released,false);
});

test('invalid optional moving drift hooks are rejected without changing default configuration',()=>{
  for(const driftControl of [null,{}, {pin:1}])assert.throws(()=>fixture({configuration:{driftControl}}),/configuration/);
  assert.doesNotThrow(()=>fixture());
});


test('SQL-only current admission reuses the started session token without reentering beforeCostly after Off',async()=>{
  for(const changed of [null,{revision:2}]){
    const f=driftFixture(),attempt=await f.admit();await attempt.submit();
    const costly=f.events.filter(value=>value.startsWith('guard:')).length;
    await attempt.assertCurrent();
    assert.equal(f.events.filter(value=>value.startsWith('guard:')).length,costly,'SQL-only assertion must not recurse into runtime.current');
    f.drift.current=changed;
    await assert.rejects(attempt.assertCurrent(),/drift_not_admitting/);
    assert.equal(f.events.filter(value=>value.startsWith('guard:')).length,costly);
    assert.equal(f.drift.pins,1);assert.equal(f.events.filter(value=>value==='provider-submit').length,1);
    assert.equal(f.state.cost,250000);await attempt.cancel();
    await assert.rejects(attempt.assertCurrent(),{name:'AbortError'});
  }
});


test('prepared Saving1 admission survives voice wait through Off2 and Saving3 without silently repinning',async()=>{
  const f=driftFixture(),early=f.token;
  f.drift.current={...early,revision:3,operationId:'saving-three'};
  await assert.rejects(f.admit({driftAdmission:early}),/drift_not_admitting/);
  assert.equal(f.drift.pins,0);assert.equal(f.state.cost,0);
  assert.equal(f.events.includes('reserve'),false);assert.equal(f.events.includes('provider-submit'),false);
});

test('explicit null prepared admission fails closed without repinning or leasing',async()=>{
  const f=driftFixture();
  await assert.rejects(f.admit({driftAdmission:null}),/invalid_generated_speech_moving_admission/);
  assert.equal(f.drift.pins,0);assert.equal(f.events.includes('lease'),false);assert.equal(f.state.cost,0);
});

test('a mutable prepared admission is copied once so caller mutation cannot refresh a prepared attempt',async()=>{
  const early={revision:1,operationId:'saving-one',profileId:'fixture',endpointId:'endpointfixture'},original={...early};
  const tokens=[];
  const f=fixture({driftGuard:input=>{
    assert.ok(Object.isFrozen(input.driftAdmission));assert.deepEqual(input.driftAdmission,original);tokens.push(input.driftAdmission);
  },configuration:{driftControl:{pin:()=>assert.fail('prepared admission must never repin')}}});
  const attempt=await f.admit({driftAdmission:early,bankDownload:async()=>{early.revision=3;return{};}});
  await attempt.submit();
  assert.notEqual(tokens[0],early);assert.ok(tokens.every(token=>token===tokens[0]));
  await attempt.cancel();
});


test('private bank authorization accepts submission_started before attach with the original token while normal output and Off fail closed',async()=>{
  let resume,entered;
  const waiting=new Promise(resolve=>{resume=resolve;}),posted=new Promise(resolve=>{entered=resolve;});
  const f=driftFixture({submit:async()=>{entered();await waiting;return{id:'accepted-job'};}}),attempt=await f.admit();
  const submitting=attempt.submit();submitting.catch(()=>{});
  try{
    await posted;assert.equal(f.state.state,'submission_started');assert.equal(f.state.jobId,undefined);
    await assert.rejects(attempt.assertCurrent(),/inactive/);
    const costly=f.events.filter(value=>value.startsWith('guard:')).length;
    await attempt.assertCurrent({submissionPhase:true});
    assert.equal(f.events.filter(value=>value.startsWith('guard:')).length,costly);
    f.drift.current=null;
    await assert.rejects(attempt.assertCurrent({submissionPhase:true}),/drift_not_admitting/);
    assert.equal(f.drift.pins,1);assert.equal(f.events.filter(value=>value==='provider-submit').length,1);
    assert.equal(f.state.cost,250000);assert.equal(f.state.released,false);
  }finally{resume();await submitting;await attempt.cancel();}
});

test('SQL-only current admission requires an explicit boolean submissionPhase',async()=>{
  const f=driftFixture(),attempt=await f.admit();
  for(const submissionPhase of [null,1,'true',{}]){
    await assert.rejects(attempt.assertCurrent({submissionPhase}),{code:'invalid_generated_speech_journal_input',statusCode:422});
  }
  assert.equal(f.drift.pins,1);assert.equal(f.events.includes('provider-submit'),false);await attempt.cancel();
});


test('a terminal provider job before callback rejects preparation promptly without retrying or refunding',async t=>{
  for(const status of ['FAILED','CANCELLED','TIMED_OUT','COMPLETED'])await t.test(status,async()=>{
    const f=fixture({status,onReady:({signal})=>new Promise((resolve,reject)=>{
      if(signal.aborted)reject(signal.reason);
      else signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    })});
    const attempt=await f.admit();
    try{
      const outcome=await Promise.race([
        attempt.ready().then(()=>({ready:true}),error=>({error})),
        new Promise(resolve=>setTimeout(()=>resolve({pending:true}),150)),
      ]);
      assert.equal(outcome.error?.code,'moving_worker_closed');
      assert.equal(f.events.filter(event=>event==='provider-submit').length,1);
      assert.equal(f.state.cost,250000);
      assert.equal((await attempt.closed).released,true);
      assert.equal(f.state.terminal,status);
      assert.ok(f.events.indexOf('terminal')<f.events.indexOf('drained'));
    }finally{await attempt.cancel();}
  });
});

test('a pending live job can attest normally and terminal monitoring stops after readiness',async()=>{
  let releaseReady,observed,status='IN_PROGRESS';
  const firstStatus=new Promise(resolve=>observed=resolve);
  const f=fixture({onReady:()=>new Promise(resolve=>releaseReady=resolve),
    providerStatus:async()=>{observed();return{status};}});
  const attempt=await f.admit();
  try{
    const waiting=attempt.ready();waiting.catch(()=>{});
    await Promise.race([firstStatus,new Promise((_,reject)=>setTimeout(()=>reject(Error('provider not monitored')),150))]);
    assert.equal(f.state.released,false);assert.equal(f.state.cost,250000);
    releaseReady();assert.equal((await waiting).jobId,'accepted-job');
    const reads=f.events.filter(event=>event==='provider-status').length;
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(f.events.filter(event=>event==='provider-status').length,reads);
    assert.equal(f.state.released,false);
  }finally{status='COMPLETED';releaseReady?.();await attempt.cancel();}
});


test('unknown provider observations cannot hide the callback startup failure or refund ownership',async()=>{
  const f=fixture({providerStatus:async()=>{throw Error('private provider diagnostic');},
    onReady:()=>new Promise((_,reject)=>setTimeout(()=>reject(Object.assign(Error('moving_worker_startup_timeout'),{code:'moving_worker_startup_timeout'})),15))});
  const attempt=await f.admit();
  await assert.rejects(attempt.ready(),{code:'moving_worker_startup_timeout'});
  assert.equal(f.state.released,false);assert.equal(f.state.cost,250000);
  assert.equal((await attempt.closed).reason,'provider_status_unknown');
  assert.equal(f.events.filter(event=>event==='provider-submit').length,1);
});

test('user abort during an in-flight status read preserves cancellation and ignores a late terminal reply',async()=>{
  const abort=new AbortController();let observed,late,reads=0;
  const statusStarted=new Promise(resolve=>observed=resolve);
  const statusReply=new Promise(resolve=>late=resolve);
  const f=fixture({onReady:({signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(Object.assign(Error('generated_speech_cancelled'),{code:'generated_speech_cancelled'})),{once:true});
  }),providerStatus:async()=>{
    if(++reads===1){observed();await statusReply;return{status:'COMPLETED'};}
    return{status:'UNKNOWN'};
  }});
  const attempt=await f.admit({signal:abort.signal});
  const waiting=attempt.ready();waiting.catch(()=>{});
  try{
    await Promise.race([statusStarted,new Promise((_,reject)=>setTimeout(()=>reject(Error('status read not started')),150))]);
    abort.abort();
    await assert.rejects(waiting,{code:'generated_speech_cancelled'});
    assert.equal((await attempt.closed).released,false);
    const stoppedReads=reads;
    late();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(reads,stoppedReads);assert.equal(f.state.released,false);
    assert.equal(f.state.cost,250000);assert.equal(f.events.includes('terminal'),false);
    assert.equal(f.events.filter(event=>event==='provider-submit').length,1);
  }finally{late();await attempt.cancel();}
});
// PR F (9 November 2026): the reservation follows the worker and the cost.
test('a warm capacity proof reserves the warm amount, a cold admission the cold one; both settle after release',async()=>{
  const logs=[],settled=[];
  const settle=input=>{settled.push(input);return{budgetId:'same-authorized-run',beforeMicroUsd:100000,afterMicroUsd:53284,dayBeforeMicroUsd:100000,
    dayAfterMicroUsd:53284,estimateMicroUsd:53284,basis:input.executionMs===undefined?'no_job':'execution_time',terminalStatus:'COMPLETED',terminalReason:'provider',changed:true,bindingKept:false};};
  const warm=fixture({settle,providerStatus:()=>({status:'COMPLETED',executionTime:4321,delayTime:91234.4}),configuration:{warmReserveMicroUsd:100000,log:event=>logs.push(event),
    release:async()=>movingCapacityFixture().release,workerState:async()=>summarizeMovingWorkerHealth(movingCapacityFixture().health)}});
  const attempt=await warm.admit();
  assert.deepEqual([attempt.warm,attempt.reserveMicroUsd,attempt.reserveReason,warm.state.input.reserveMicroUsd],[true,100000,'warm',100000]);
  await attempt.dispatch({cancel(){}},{onChunk:async()=>{}});
  assert.equal((await attempt.closed).released,true);
  assert.deepEqual(settled.map(({sessionId,executionMs,delayMs,policy})=>[sessionId,executionMs,delayMs,{...policy}]),
    [[attempt.sessionId,4321,91234,{gpuRateMicroUsdPerSecond:760,minChargeMicroUsd:50000}]],'the provider execution and cold-start delay reach the journal');
  assert.ok(warm.events.indexOf('settle')>warm.events.indexOf('drained'),'settled only after the release');
  const line=logs.find(event=>event.event==='moving_speech_budget_settled');
  assert.deepEqual(line,{event:'moving_speech_budget_settled',budgetId:'same-authorized-run',beforeMicroUsd:100000,afterMicroUsd:53284,
    dayBeforeMicroUsd:100000,dayAfterMicroUsd:53284,estimateMicroUsd:53284,basis:'execution_time',reason:'COMPLETED/provider',changed:true,bindingKept:false});
  assert.equal(JSON.stringify(logs).includes(attempt.sessionId),false,'no session id in the log');
  // No capacity proof of a running worker: the cold amount, and a never-submitted release also settles.
  const cold=fixture({settle,configuration:{warmReserveMicroUsd:100000}}),next=await cold.admit();
  assert.deepEqual([next.warm,next.reserveMicroUsd,next.reserveReason,cold.state.input.reserveMicroUsd],[false,250000,'cold',250000]);
  await next.cancel();assert.deepEqual(await next.closed,{released:true,reason:'not_submitted'});
  assert.deepEqual(cold.events.slice(-3),['release-unsubmitted','settle','release']);
  assert.equal(settled.at(-1).executionMs,undefined);assert.equal(Object.hasOwn(settled.at(-1),'delayMs'),false);
});

test('a failed settlement keeps the reservation and the release; invalid warm or cost settings are refused',async()=>{
  const logs=[];
  const f=fixture({settle:async()=>{throw Object.assign(Error('generated_speech_journal_unavailable'),{code:'generated_speech_journal_unavailable'});},
    configuration:{log:event=>logs.push(event)}});
  const attempt=await f.admit();
  assert.equal(attempt.reserveMicroUsd,250000,'without a warm amount the cold reserve stays');
  await attempt.dispatch({cancel(){}},{onChunk:async()=>{}});
  assert.equal((await attempt.closed).released,true);
  assert.deepEqual(logs.filter(event=>event.event.startsWith('moving_speech_budget')),[{event:'moving_speech_budget_settle_failed',code:'generated_speech_journal_unavailable'}]);
  for(const configuration of [{warmReserveMicroUsd:250001},{warmReserveMicroUsd:0},{costPolicy:{gpuRateMicroUsdPerSecond:0,minChargeMicroUsd:50000}},{costPolicy:null}])
    assert.throws(()=>fixture({configuration}),/configuration/,JSON.stringify(configuration));
});

// 10 Nov 2026: a provider cancel restarted the worker's container (lastStart changed 13 s after the cancel), so the next
// answer downloaded the bank again and reloaded the model. A worker that reads our channel first gets the grace to end
// its own job; terminal provider status, never the worker's reply, still proves the end.
const sessionEnd=logs=>logs.filter(event=>event.event==='moving_speech_session_end');
async function interrupted(overrides){
  const logs=[];let f;
  f=fixture({...overrides,providerStatus:()=>overrides.status(f),configuration:{log:event=>logs.push(event),...overrides.configuration}});
  const attempt=await f.admit();await attempt.submit();await attempt.ready();
  const began=performance.now();await attempt.cancel();
  return {f,attempt,logs,closed:await attempt.closed,elapsed:performance.now()-began};
}

test('(a) an interrupted answer whose worker ends its own job within the grace is released without any provider cancel',async()=>{
  let reads=0;
  const {f,attempt,logs,closed}=await interrupted({transportEnd:{workerConnected:true,cancelSent:true},configuration:{cleanupMs:4000,pollMs:5},
    // The worker answers avbryt with done/aborted and returns {status:'cancelled'}: RunPod reports COMPLETED.
    status:f=>({status:f.events.includes('cancel-intent')&&++reads>=3?'COMPLETED':'IN_PROGRESS'})});
  assert.deepEqual(closed,{released:true,status:'COMPLETED',cancel:'worker'});
  assert.equal(f.events.includes('provider-cancel'),false,'no provider cancel, so no container restart');
  for(const [before,after] of [['cancel-intent','terminal'],['terminal','drained'],['drained','request-complete']])
    assert.ok(f.events.indexOf(before)<f.events.indexOf(after),`${before} before ${after}`);
  assert.equal(f.state.terminal,'COMPLETED');assert.equal(f.state.released,true);assert.equal(f.state.request,'completed');
  assert.equal(f.state.cost,250000,'the reservation is unchanged');
  const [line]=sessionEnd(logs);
  assert.deepEqual({...line,graceMs:typeof line.graceMs,ms:typeof line.ms},{event:'moving_speech_session_end',streamId:attempt.sessionId,
    reason:'cancelled',avbryt:true,cancel:'worker',graceMs:'number',status:'COMPLETED',outcome:'released',ms:'number'});
  assert.ok(line.graceMs<2000,'the worker ended well inside the grace');
  // The exact line passes the production log allowlist.
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(line))),{...line,source:'game'});
});

test('(b) a job still running after the grace, or an unknown status read in it, is cancelled once and then observed as before',async()=>{
  for(const failing of [false,true]){
    const {f,logs,closed}=await interrupted({transportEnd:{workerConnected:true,cancelSent:true},configuration:{cleanupMs:200,pollMs:5},
      status:f=>{
        if(f.events.includes('provider-cancel'))return{status:'CANCELLED'};
        if(failing&&f.events.includes('cancel-intent'))throw Error('private provider diagnostic');
        return{status:'IN_PROGRESS'};
      }});
    assert.deepEqual(closed,{released:true,status:'CANCELLED',cancel:'provider'},String(failing));
    assert.equal(f.events.filter(event=>event==='provider-cancel').length,1);
    assert.ok(f.events.indexOf('cancel-intent')<f.events.indexOf('provider-cancel'),'the cancel intent is journalled first');
    const graceReads=f.events.slice(f.events.indexOf('cancel-intent'),f.events.indexOf('provider-cancel')).filter(event=>event==='provider-status').length;
    assert.ok(failing?graceReads===1:graceReads>=2,`grace reads ${graceReads}`);
    assert.equal(f.state.terminal,'CANCELLED');assert.equal(f.state.released,true);assert.equal(f.state.cost,250000);
    const [line]=sessionEnd(logs);
    assert.equal(line.cancel,'provider');assert.equal(line.status,'CANCELLED');assert.equal(line.outcome,'released');
    assert.ok(failing?line.graceMs<100:line.graceMs>=90,`graceMs ${line.graceMs}`);
    assert.notEqual(safeChildDiagnosticLine(JSON.stringify(line)),null);
  }
});

test('(c) an answer cancelled before its worker answered on the channel is cancelled at once, with no grace',async()=>{
  for(const transportEnd of [undefined,{workerConnected:false,cancelSent:false}]){
    const {f,logs,closed}=await interrupted({transportEnd,configuration:{cleanupMs:4000,pollMs:5},
      status:f=>({status:f.events.includes('provider-cancel')?'CANCELLED':'IN_PROGRESS'})});
    assert.deepEqual(closed,{released:true,status:'CANCELLED',cancel:'provider'});
    assert.equal(f.events[f.events.indexOf('cancel-intent')+1],'provider-cancel','no status read between the intent and the cancel');
    assert.equal(f.events.filter(event=>event==='provider-cancel').length,1);
    assert.deepEqual(sessionEnd(logs).map(({cancel,graceMs,avbryt,outcome})=>({cancel,graceMs,avbryt,outcome})),
      [{cancel:'provider',graceMs:null,avbryt:false,outcome:'released'}]);
  }
});

test('(d) a complete answer never requests a cancel and writes no session end line, connected worker or not',async()=>{
  const logs=[],f=fixture({transportEnd:{workerConnected:true,cancelSent:false},configuration:{log:event=>logs.push(event)}});
  const attempt=await f.admit();
  await attempt.dispatch({cancel(){}},{onChunk:async()=>{}});
  assert.deepEqual(await attempt.closed,{released:true,status:'COMPLETED'});
  for(const event of ['cancel-intent','provider-cancel'])assert.equal(f.events.includes(event),false,event);
  assert.equal(f.state.request,'completed');assert.deepEqual(sessionEnd(logs),[]);
});

test('(e) the grace is counted off cleanupMs: a job that never turns terminal still ends within the old bound',async()=>{
  const {f,logs,closed,elapsed}=await interrupted({transportEnd:{workerConnected:true,cancelSent:true},configuration:{cleanupMs:1000,pollMs:5},
    status:()=>({status:'IN_PROGRESS'})});
  assert.deepEqual(closed,{released:false,reason:'provider_not_terminal',cancel:'provider'});
  assert.equal(f.events.filter(event=>event==='provider-cancel').length,1);
  assert.equal(f.state.released,false,'ownership and reservation stay for recovery');assert.equal(f.state.cost,250000);
  // Grace (at most half of cleanupMs) plus the remaining observation is cleanupMs; without the deduction it would be 1500 ms.
  assert.ok(elapsed>=900&&elapsed<1350,`elapsed ${Math.round(elapsed)} ms`);
  const [line]=sessionEnd(logs);
  assert.ok(line.graceMs>=490&&line.graceMs<700,`graceMs ${line.graceMs}`);
  assert.deepEqual([line.cancel,line.status,line.outcome],['provider',null,'provider_not_terminal']);
  assert.notEqual(safeChildDiagnosticLine(JSON.stringify(line)),null);
});

// Preload (10 Nov 2026, moving-speech-runtime.mjs preload): a job that is admitted, submitted and waited for like a
// question's prewarm, and then ended without any start message once the worker has called (the model is loaded). Its
// end is the interrupted answer's: the worker reads our channel, so it ends its own job on the closed channel.
test('(f) a preload\'s orderly end: no avbryt was sent, the worker ends its own job, no provider cancel, and the reservation is settled once',async()=>{
  let reads=0,f;const logs=[],settled=[];
  f=fixture({transportEnd:{workerConnected:true,cancelSent:false},configuration:{cleanupMs:4000,pollMs:5,log:event=>logs.push(event)},
    // The worker's wait for the start ends with the closed channel: it keeps its engine and its job turns FAILED.
    providerStatus:()=>({status:f.events.includes('cancel-intent')&&++reads>=2?'FAILED':'IN_PROGRESS',executionTime:85000,delayTime:0}),
    settle:async input=>{settled.push(input);return {budgetId:'same-authorized-run',beforeMicroUsd:250000,afterMicroUsd:114600,dayBeforeMicroUsd:250000,
      dayAfterMicroUsd:114600,estimateMicroUsd:114600,basis:'execution_time',terminalStatus:'FAILED',terminalReason:'provider',changed:true,bindingKept:false};}});
  const attempt=await f.admit();await attempt.submit();await attempt.ready();
  assert.equal(f.state.cost,250000,'one reservation, made at admission');
  const result=await attempt.cancel();
  assert.deepEqual(result,{released:true,status:'FAILED',cancel:'worker'},'the result names who ended the job');
  assert.deepEqual(await attempt.closed,result);
  for(const never of ['provider-cancel','dispatch'])assert.equal(f.events.includes(never),false,never);
  for(const [before,after] of [['reserve','provider-submit'],['provider-submit','worker-ready'],['worker-ready','cancel-intent'],['cancel-intent','terminal'],
    ['terminal','drained'],['drained','request-complete'],['request-complete','settle']])
    assert.ok(f.events.indexOf(before)<f.events.indexOf(after),`${before} before ${after}`);
  assert.equal(f.events.filter(event=>event==='provider-submit').length,1);assert.equal(f.state.released,true);assert.equal(f.state.request,'completed');
  // Settled exactly once, with the provider's own execution time: nothing is left reserved and nothing counted twice.
  assert.equal(settled.length,1);assert.equal(settled[0].sessionId,attempt.sessionId);
  assert.equal(settled[0].executionMs,85000);assert.equal(settled[0].delayMs,0);
  assert.deepEqual(logs.filter(event=>event.event==='moving_speech_budget_settled').map(event=>[event.beforeMicroUsd,event.afterMicroUsd,event.basis]),
    [[250000,114600,'execution_time']]);
  const [line]=sessionEnd(logs);
  assert.deepEqual([line.reason,line.avbryt,line.cancel,line.status,line.outcome],['cancelled',false,'worker','FAILED','released']);
  // A later admission is free at once: the preload holds nothing.
  const next=await f.admit({requestId:'request-2'});await next.cancel();
});

test('(g) the result names a provider cancel too, so a caller never counts a restarted worker as loaded',async()=>{
  const {closed,f}=await interrupted({transportEnd:{workerConnected:false,cancelSent:false},configuration:{cleanupMs:4000,pollMs:5},
    status:f=>({status:f.events.includes('provider-cancel')?'CANCELLED':'IN_PROGRESS'})});
  assert.equal(closed.cancel,'provider');assert.equal(f.events.filter(event=>event==='provider-cancel').length,1);
  // A complete answer and a never-submitted attempt name none: nothing was cancelled.
  const done=fixture({transportEnd:{workerConnected:true,cancelSent:false}}),attempt=await done.admit();
  await attempt.dispatch({cancel(){}},{onChunk:async()=>{}});
  assert.equal('cancel' in await attempt.closed,false);
  const unsent=fixture(),idle=await unsent.admit();await idle.cancel();
  assert.deepEqual(await idle.closed,{released:true,reason:'not_submitted'});
});

// D1 (11 Nov 2026): production 00:39Z, a submission without a job blocked all speech for 42 minutes and the log could
// not say what the provider had answered, or whether the POST had been sent at all.
test('uncertain submission: one log line says whether the POST was sent and the class of the answer, never more of it',async()=>{
  const http=status=>Object.assign(Error('moving_runpod_unavailable'),{code:'moving_runpod_unavailable',httpStatus:status,body:'private provider text'});
  const cases=[
    [{submit:async()=>{throw http(404);}},{stage:'post',response:'http_4xx',status:404,code:'moving_runpod_unavailable'}],
    [{submit:async()=>{throw http(429);}},{stage:'post',response:'http_4xx',status:429,code:'moving_runpod_unavailable'}],
    [{submit:async()=>{throw http(502);}},{stage:'post',response:'http_5xx',status:502,code:'moving_runpod_unavailable'}],
    [{submit:async()=>{throw new TypeError('fetch failed: private host');}},{stage:'post',response:'network'}],
    [{submit:async()=>{throw Object.assign(new Error('The operation timed out'),{name:'TimeoutError'});}},{stage:'post',response:'timeout'}],
    [{submit:async()=>({id:'not a job id!'})},{stage:'post',response:'invalid_reply',code:'moving_runpod_submission_uncertain'}],
    // The last check before the POST fails (here the drift guard at dispatch) and the journal does not take the
    // never-sent release (a stale fence): nothing was sent, but the session stays a marked submission, so it is
    // uncertain as before. (When the journal takes the release there is no uncertain line: see the tests below.)
    [{driftGuard:async({phase})=>{if(phase==='dispatch')throw Object.assign(Error('drift_not_admitting'),{code:'drift_not_admitting'});},
      releaseUnsent:async()=>{throw Object.assign(Error('generated_speech_stale_fence'),{code:'generated_speech_stale_fence'});}},
      {stage:'before_post',response:'not_sent',code:'drift_not_admitting'}],
  ];
  for(const [overrides,expected] of cases){
    const logs=[],f=fixture({...overrides,configuration:{log:event=>logs.push(event)}}),attempt=await f.admit({driftAdmission:{revision:1}});
    await assert.rejects(attempt.submit(),{message:'generated_speech_moving_submission_unknown'},expected.response);
    const line=logs.find(event=>event.event==='moving_speech_submission_uncertain');
    assert.ok(line,expected.response);
    const {ms,...rest}=line;
    assert.deepEqual(rest,{event:'moving_speech_submission_uncertain',streamId:attempt.sessionId,...expected});
    assert.equal(expected.stage==='post'?Number.isSafeInteger(ms)&&ms>=0:ms===undefined,true);
    assert.equal(f.events.includes('provider-submit'),expected.stage==='post',expected.response);
    // A failure of the POST itself never asks for the never-sent release; one before it asks exactly once here.
    assert.equal(f.events.filter(event=>event==='release-unsent').length,expected.stage==='post'?0:1,expected.response);
    assert.equal(logs.some(event=>event.event==='moving_speech_submission_unsent'),false,expected.response);
    assert.equal(f.state.state,'submission_uncertain','the journal\'s rule is unchanged: a marked submission is uncertain');
    assert.equal(/private/.test(JSON.stringify(line)),false);
    assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(line))),{...line,source:'game'},'passes the production log allowlist as it is');
  }
  // A cancelled attempt (the request ended during the POST) is named as such.
  const logs=[],abort=new AbortController();
  const f=fixture({submit:()=>new Promise((_,reject)=>{abort.abort();setImmediate(()=>reject(Error('aborted')));}),configuration:{log:event=>logs.push(event)}});
  const attempt=await f.admit({signal:abort.signal});
  await assert.rejects(attempt.submit(),/submission_unknown/);
  assert.equal(logs.find(event=>event.event==='moving_speech_submission_uncertain').response,'cancelled');
});

// 11 Nov 2026, production 03:55Z and 04:07Z: the preload started seconds after the warm hold had set workersMin 1. Its
// admission saw an empty endpoint; its capacity proof before the POST met the kept-warm worker in the middle of its
// start (listed as running, not yet counted by health) and failed. Nothing was sent, yet the session was kept as a
// lost reply and no dealer line could be spoken for twelve minutes, twice in a row.
const noJobSettlement=settled=>async input=>{settled.push(input);return {budgetId:'same-authorized-run',beforeMicroUsd:250000,afterMicroUsd:50000,
  dayBeforeMicroUsd:250000,dayAfterMicroUsd:50000,estimateMicroUsd:50000,basis:'no_job',terminalStatus:'CANCELLED',terminalReason:'expired_missing_status',changed:true,bindingKept:false};};
test('never sent: a check that fails after the mark and before the POST releases the session, settles it once and says why',async()=>{
  let worker='none';const settled=[],logs=[];
  const current=()=>{
    const value=movingCapacityFixture({warm:worker!=='none'});
    // Starting: the receipt lists the worker as running, the health counters still say idle.
    if(worker==='starting'){value.health.workers.running=0;value.health.workers.idle=1;}
    return value;
  };
  const f=fixture({onMarkSubmission:()=>{if(worker==='none')worker='starting';},settle:noJobSettlement(settled),configuration:{log:event=>logs.push(event),
    release:async()=>current().release,workerState:async()=>summarizeMovingWorkerHealth(current().health)}});
  const attempt=await f.admit();
  assert.equal(attempt.warm,false,'admitted against an empty endpoint');
  const error=await attempt.submit().then(()=>null,value=>value);
  assert.equal(error?.code,'generated_speech_moving_capacity_unverified','the failure keeps its own code');
  assert.equal(error.submissionMarked,undefined,'nothing is left marked, so a preload may be asked again');
  assert.equal(await attempt.submit().then(()=>null,value=>value),error,'one submission, one outcome');
  assert.equal(f.events.includes('provider-submit'),false);assert.equal(f.events.includes('unknown'),false,'never an uncertain row');
  for(const [before,after] of [['request-start','submit-start'],['submit-start','release-unsent'],['release-unsent','settle'],['settle','release']])
    assert.ok(f.events.indexOf(before)>=0&&f.events.indexOf(before)<f.events.indexOf(after),`${before} before ${after}`);
  assert.equal(f.state.state,'terminal');assert.equal(f.state.request,'failed');assert.equal(f.state.released,true,'the lease is free');
  // Settled exactly once, although the finalizer runs after the release as well.
  assert.equal(settled.length,1);assert.equal(settled[0].sessionId,attempt.sessionId);
  assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'});
  assert.equal(f.events.filter(event=>event==='settle').length,1);assert.equal(f.events.filter(event=>event==='release').length,1);
  // One line of its own, with the proof's counters; never the uncertain line.
  assert.equal(logs.some(event=>event.event==='moving_speech_submission_uncertain'),false);
  const line=logs.find(event=>event.event==='moving_speech_submission_unsent');
  assert.deepEqual(line,{event:'moving_speech_submission_unsent',streamId:attempt.sessionId,code:'generated_speech_moving_capacity_unverified',
    running:0,initializing:0,throttled:0,pods:1,starting:0,workersMin:0});
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(line))),{...line,source:'game'},'passes the production log allowlist as it is');
  // The lane is free at once: the next attempt meets the started worker and is admitted warm.
  worker='running';
  const next=await f.admit({requestId:'request-2'});
  assert.equal(next.warm,true);await next.submit();await next.cancel();
  assert.equal(f.events.filter(event=>event==='provider-submit').length,1);
});

test('never sent: the journal decides; an answer lost on the way is asked again, a refusal keeps the submission uncertain',async()=>{
  const unavailable=()=>Object.assign(Error('generated_speech_journal_unavailable'),{code:'generated_speech_journal_unavailable'});
  // The asker's own check (a question whose round ended) runs once before the mark and once before the POST; here
  // only the second one fails.
  const staleAtPost=()=>{let checks=0;return async({phase})=>{if(phase==='submit'&&++checks===2)throw Object.assign(Error('stale_round_revision'),{code:'stale_round_revision'});};};
  // The first release's answer is lost: the release is idempotent, so it is asked again and the session is released.
  let calls=0;
  const lost=fixture({releaseUnsent:async()=>{if(++calls===1)throw unavailable();}});
  const attempt=await lost.admit({beforeCostly:staleAtPost()});
  const error=await attempt.submit().then(()=>null,value=>value);
  assert.equal(error?.code,'stale_round_revision');assert.equal(error.submissionMarked,undefined);
  assert.equal(lost.events.filter(event=>event==='release-unsent').length,2);
  assert.equal(lost.state.state,'terminal');assert.equal(lost.events.includes('unknown'),false);assert.equal(lost.events.includes('provider-submit'),false);
  assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'});
  // The journal stays unavailable, or refuses (here: a recovery lease is not the owner's): the session is what the
  // journal says it is, a marked submission, and is kept as an uncertain one exactly as before.
  for(const [failure,asked] of [[unavailable,3],[()=>Object.assign(Error('generated_speech_recovery_only'),{code:'generated_speech_recovery_only'}),1]]){
    const logs=[];
    const f=fixture({releaseUnsent:async()=>{throw failure();},configuration:{log:event=>logs.push(event)}});
    const kept=await f.admit({beforeCostly:staleAtPost()});
    const uncertain=await kept.submit().then(()=>null,value=>value);
    assert.equal(uncertain?.code,'generated_speech_moving_submission_unknown');assert.equal(uncertain.submissionMarked,true);
    assert.equal(f.events.filter(event=>event==='release-unsent').length,asked);
    assert.equal(f.state.state,'submission_uncertain');assert.equal(f.state.released,false);assert.equal(f.events.includes('provider-submit'),false);
    assert.equal((await kept.closed).released,false);
    assert.deepEqual(logs.filter(event=>event.event.startsWith('moving_speech_submission_')).map(event=>[event.event,event.stage,event.response,event.code]),
      [['moving_speech_submission_uncertain','before_post','not_sent','stale_round_revision']]);
  }
});

test('never sent: a request cancelled, or checks out of time, between the mark and the POST is released and can never post later',async()=>{
  const settled=[];let marked=false,open,entered;
  const blocked=new Promise(resolve=>{open=resolve;}),reached=new Promise(resolve=>{entered=resolve;});
  // The finalizer of the cancellation meets the marked session first (unresolved to it); the submit then releases it.
  const f=fixture({onMarkSubmission:()=>{marked=true;},settle:noJobSettlement(settled),
    releaseUnsent:async(_id,events)=>{while(!events.includes('release-unsubmitted'))await pause(1);},
    configuration:{release:async()=>{if(marked){entered();await blocked;}return movingCapacityFixture().release;},
      workerState:async()=>summarizeMovingWorkerHealth(movingCapacityFixture().health)}});
  const attempt=await f.admit(),pending=attempt.submit().then(()=>null,value=>value);
  await reached;
  assert.deepEqual(await attempt.cancel(),{released:false,reason:'submission_unresolved'},'the journal still shows a marked submission then');
  const error=await pending;
  assert.equal(error?.code,'generated_speech_cancelled','the wait\'s own label is never the code of a submission that was not sent');
  assert.equal(error.submissionMarked,undefined);
  assert.equal(f.state.state,'terminal');assert.equal(f.state.released,true);assert.equal(settled.length,1);
  // The capacity read answers after all: the POST still never starts.
  open();await pause(10);
  assert.equal(f.events.includes('provider-submit'),false);assert.equal(f.events.includes('unknown'),false);
  // Out of time before the POST (no cancellation): the admission's timeout code, never the POST's.
  let late=false;
  const slow=fixture({onMarkSubmission:()=>{late=true;},configuration:{idleMs:40,
    release:async()=>{if(late)await new Promise(()=>{});return movingCapacityFixture().release;},
    workerState:async()=>summarizeMovingWorkerHealth(movingCapacityFixture().health)}});
  const timed=await slow.admit(),timeout=await timed.submit().then(()=>null,value=>value);
  assert.equal(timeout?.code,'generated_speech_moving_admission_timeout');assert.equal(timeout.submissionMarked,undefined);
  assert.equal(slow.state.state,'terminal');assert.equal(slow.events.includes('provider-submit'),false);
  assert.deepEqual(await timed.closed,{released:true,reason:'not_submitted'});
});

// Review of #1306: the never-sent release has dropped the stream-session lease before the transport's finalizer runs.
// The finalizer then asked the journal again under currentLease(), which acquired a new lease (a new fence): the real
// journal refuses that fence (generated_speech_stale_fence), the attempt closed as 'submission_unresolved', and the new
// lease was never released, so every other holder (another dealer's lane, the next process after a deploy) was refused
// generated_speech_lease_busy for GPU_RESERVATION_WINDOW_MS. The fixture's journal above does not check fences; this one is
// the real journal on PostgreSQL (PGlite), with only the admission rows written directly.
test('never sent on PostgreSQL: the finalizer takes no new lease, and another holder may take the lane at once',async t=>{
  const db=await (await loadPGlite()).create();
  t.after(()=>db.close());
  await db.exec('CREATE SCHEMA croupier_studio;');
  for(const file of ['002-generation-journals.sql','004-fullfile-reservations.sql','013-moving-speech-admission.sql'])
    await db.exec(await readFile(new URL(`../../../ops/neon-studio/${file}`,import.meta.url),'utf8'));
  const client={query:(sql,values=[])=>db.query(sql,values.map(value=>value===null||value===undefined||typeof value==='string'?value??null:String(value)),PGLITE_QUERY_OPTIONS)};
  const real=await createSpeechJournal({pool:client,environmentId:'qa_moving'});
  await real.initializeBudgetPolicy({dailyBudgetMicroUsd:5000000,confirmation:'verified-new-empty-cost-journal'});
  const leases=[];
  const journal={...real,
    async acquireLease(input){const lease=await real.acquireLease(input);leases.push(lease.fence);return lease;},
    // The rows reserveMovingSession writes, under the caller's lease (its own checks are tested in the journal's tests).
    async reserveMovingSession({ownerHash,requestId,fingerprint,sessionId,endpointId,lease,reserveMicroUsd}){
      const key=speechRequestKey(ownerHash,requestId),time=Date.now();
      await db.query(`INSERT INTO croupier_studio.gpu_sessions (environment_id,session_id,endpoint_id,worker_id,holder_id,lease_fence,state,created_at_ms)
        VALUES ('qa_moving',$1,$2,$3,$4,$5,'reserved',$6)`,[sessionId,endpointId,`croupier-${sessionId}`,lease.holderId,lease.fence,time]);
      await db.query(`INSERT INTO croupier_studio.gpu_reservations VALUES ('qa_moving',$1,$2::date,$3)`,[sessionId,new Date(time).toISOString().slice(0,10),reserveMicroUsd]);
      await db.query(`INSERT INTO croupier_studio.speech_requests (environment_id,request_key,owner_hash,request_id,fingerprint,capability,state,lease_resource,holder_id,lease_fence,created_at_ms,updated_at_ms)
        VALUES ('qa_moving',$1,$2,$3,$4,'stream','reserved','stream-session',$5,$6,$7,$7)`,[key,ownerHash,requestId,fingerprint,lease.holderId,lease.fence,time]);
      await db.query(`INSERT INTO croupier_studio.moving_speech_bindings (environment_id,workspace_id,session_id,request_key,project_revision,binding,media_references,budget_id,budget_limit_micro_usd,reserved_micro_usd,created_at_ms)
        VALUES ('qa_moving','fixture',$1,$2,'project-fixture','{}','[{}]','same-authorized-run',5000000,$3,$4)`,[sessionId,key,reserveMicroUsd,time]);
      return {key,workerId:`croupier-${sessionId}`};
    },
    async assertMovingSession(){return {};}};
  const posts=[];
  const create=createMovingSpeechSession({journal,scope:{environment:'qa_moving',workspaceId:'fixture'},origin:'https://fixture.example',
    endpointId:'endpointfixture',release:async()=>receipt(),budgetId:'same-authorized-run',totalBudgetMicroUsd:5000000,reserveMicroUsd:250000,
    currentDailyBudgetMicroUsd:5000000,workerState:async()=>({workers:0,busy:0,available:0}),cleanupMs:30,pollMs:1,log:()=>{},
    provider:{async submit(){posts.push('post');return {id:'accepted-job'};},async cancel(){},async status(){return {status:'COMPLETED'};}},
    connectionFactory:async options=>{
      await options.authorize({phase:'prepare',signal:options.signal});
      let finish,finalization;const closed=new Promise(resolve=>{finish=resolve;});
      const finalize=reason=>finalization??=(async()=>{const result=await options.finalize({reason});finish(result);return result;})();
      return {callbackUrl:'wss://fixture.example/private',handleUpgrade:()=>true,closed,cancel:()=>finalize('cancelled'),
        async ready(){},async dispatch(){}};
    }});
  // The asker's own check fails the second time it runs for 'submit': after the journal's mark, before the POST.
  let checks=0;
  const attempt=await create.admit({ownerHash:sha('1'),userId:'owner',requestId:'request-1',fingerprint:sha('2'),binding,
    mediaReferences:[{id:'fixture'}],projectRevision:'project-fixture',
    beforeCostly:async({phase})=>{if(phase==='submit'&&++checks===2)throw Object.assign(Error('stale_round_revision'),{code:'stale_round_revision'});}});
  const error=await attempt.submit().then(()=>null,value=>value);
  assert.equal(error?.code,'stale_round_revision');assert.equal(posts.length,0);
  const {rows:[session]}=await db.query('SELECT state,released_at_ms FROM croupier_studio.gpu_sessions');
  assert.equal(session.state,'terminal');assert.notEqual(session.released_at_ms,null);
  assert.deepEqual(await attempt.closed,{released:true,reason:'not_submitted'});
  assert.equal(leases.length,1,'the finalizer never acquires a lease for a session the submit has already released');
  // Settled once, as never submitted: the minimum charge on the binding and on the day.
  const {rows:[amounts]}=await db.query(`SELECT b.reserved_micro_usd::int AS binding,r.reserved_micro_usd::int AS day,q.safe_error FROM croupier_studio.moving_speech_bindings b
    JOIN croupier_studio.gpu_reservations r USING (environment_id,session_id) JOIN croupier_studio.speech_requests q USING (environment_id,request_key)`);
  assert.deepEqual({...amounts},{binding:50000,day:50000,safe_error:'generated_speech_moving_not_submitted'});
  // The lane is free for every holder at once, not only for this process's next attempt.
  const other=await real.acquireLease({resource:'stream-session',holderId:'runtime-b',ttlMs:GPU_RESERVATION_WINDOW_MS});
  assert.equal(other.recoveryOnly,false);
});

test('runpod: a refused request carries its status code and nothing else of the answer',async()=>{
  const provider=createMovingSpeechRunPod({endpointId:'endpointfixture',apiKey:'fixture-credential',expectedImage:image,
    fetchImpl:async()=>new Response('private provider text',{status:404,headers:{'x-private':'yes'}})});
  const error=await provider.submit({input:{}}).catch(failure=>failure);
  assert.equal(error.code,'moving_runpod_unavailable');assert.equal(error.httpStatus,404);
  assert.deepEqual(Object.keys(error).sort(),['code','httpStatus']);assert.equal(/private/.test(error.message),false);
});

// D2 (11 Nov 2026): production 01:11-01:21Z. The lost reply of 00:39Z had expired and the endpoint was empty, but ten
// minutes of Off ticks did not release it; the restart at 01:21Z did at once (the journal's fence went 90 -> 91 only
// then). The live process still held its lease object from the failed attempt: the session stayed open, so the lease
// could not be released and ran out, every renewal failed as a stale fence, and the recovery acquisition was never
// reached.
test('lost-reply recovery in the live process: a lease that ran out is forgotten, so the recovery lease is acquired without a restart',async()=>{
  let fence=1,expired=false,open=false;const acquired=[];
  const stale=()=>Object.assign(Error('generated_speech_stale_fence'),{code:'generated_speech_stale_fence',statusCode:409});
  const saved=lostReply({createdAt:Date.now()});
  const recoverable=[];
  const f=fixture({recoverable,submit:async()=>{throw Error('lost reply');},
    configuration:{workerState:healthProvider({}).workerState,log:()=>{}},
    // As the journal: an expired fence is refused; with an open session only a recovery lease can be acquired.
    renewLease:lease=>{if(expired||lease.fence!==fence)throw stale();return lease;},
    acquireLease:({recoveryOnly=false})=>{
      if(open&&!recoveryOnly)throw Object.assign(Error('generated_speech_recovery_required'),{code:'generated_speech_recovery_required',statusCode:409});
      acquired.push(recoveryOnly);expired=false;return{resource:'stream-session',holderId:'fixture',fence:++fence,recoveryOnly};},
    releaseLease:async()=>{if(expired)throw stale();if(recoverable.some(item=>item.state!=='terminal'))throw Object.assign(Error('generated_speech_recovery_required'),{code:'generated_speech_recovery_required'});}});
  const attempt=await f.admit();
  await assert.rejects(attempt.submit(),/submission_unknown/);
  assert.equal((await attempt.closed).released,false);
  // The session is open in the journal; twelve minutes later it has expired, and so has the process's lease.
  open=true;recoverable.push(saved);
  assert.deepEqual((await f.create.reconcile()).unresolved,[{sessionId:saved.sessionId,reason:'submission_unresolved'}],'younger than the window: kept, no lease touched');
  saved.createdAt=Date.now()-DEAD_AFTER_MS-1000;expired=true;
  acquired.length=0;
  assert.deepEqual(await f.create.reconcile(),{recovered:[saved.sessionId],unresolved:[]},'released by the live process');
  assert.deepEqual(acquired,[true],'the stale fence was dropped and the recovery lease acquired');
  assert.equal(saved.state,'terminal');assert.ok(f.events.includes('release-expired'));
  // The lane is usable again at once: the next admission acquires a fresh paid lease.
  open=false;acquired.length=0;
  const next=fixture({});void next;
  await f.admit({requestId:'request-2'}).then(again=>again.cancel());
  assert.deepEqual(acquired,[false]);
});

test('lease: a stale fence fails the call that met it and is never presented again; only a recovery goes on to acquire',async()=>{
  const {createSpeechJournalLease,requireSpeechJournal}=await import('../../../packages/presentation/server/speech-journal-lease.mjs');
  const names=['findRequest','acquireLease','renewLease','releaseLease','claimRequest','getCompletedPackageById','markRequestSubmissionStarted','completeRequest',
    'failRequest','getBudgetPolicy','listRecoverableSessions','reserveSession','markSubmissionStarted','attachJob','markSubmissionUncertain','requestCancel',
    'recordProviderStatus','confirmWorkerDrained','retireExpiredMissingSession'];
  let fence=0,expired=false,open=false;const calls=[];
  const coded=code=>Object.assign(Error(code),{code});
  const journal=Object.fromEntries(names.map(name=>[name,async()=>{}]));
  Object.assign(journal,{
    async acquireLease({recoveryOnly=false}){calls.push(recoveryOnly?'acquire-recovery':'acquire');
      if(open&&!recoveryOnly)throw coded('generated_speech_recovery_required');expired=false;return{resource:'stream-session',holderId:'h',fence:++fence};},
    async renewLease({lease}){calls.push('renew');if(expired||lease.fence!==fence)throw coded('generated_speech_stale_fence');return lease;},
    async releaseLease(){calls.push('release');}});
  requireSpeechJournal(journal);
  const ownership=createSpeechJournalLease({journal,resource:'stream-session',holderId:'h'});
  assert.equal((await ownership.get()).fence,1);assert.equal((await ownership.get()).fence,1);
  // The fence ran out. A paid caller fails (no attempt continues under another fence), and the stale fence is gone.
  expired=true;calls.length=0;
  await assert.rejects(ownership.get(),{code:'generated_speech_stale_fence'});
  assert.equal(ownership.current(),null);assert.deepEqual(calls,['renew']);
  // The next paid call acquires as from the start.
  assert.equal((await ownership.get()).fence,2);
  // With an open session a recovery gets the recovery lease in the same call, also from a stale fence.
  expired=true;open=true;calls.length=0;
  assert.equal((await ownership.get({recover:true})).fence,3);
  assert.deepEqual(calls,['renew','acquire','acquire-recovery']);
  // Any other journal error keeps the lease as before.
  journal.renewLease=async()=>{throw coded('generated_speech_journal_unavailable');};
  await assert.rejects(ownership.get(),{code:'generated_speech_journal_unavailable'});
  assert.equal(ownership.current().fence,3);
  // Another resource never recovers.
  const file=createSpeechJournalLease({journal,resource:'fullfile-provider',holderId:'h'});
  journal.renewLease=async()=>{throw coded('generated_speech_stale_fence');};open=false;
  await file.get();
  await assert.rejects(file.get({recover:true}),{code:'generated_speech_stale_fence'});assert.equal(file.current(),null);
});
