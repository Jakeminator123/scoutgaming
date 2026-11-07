import {randomUUID} from 'node:crypto';
import {createMovingDriftController} from './moving-drift-controller.mjs';
import {createPostgresMovingDriftStore} from './postgres-moving-drift.mjs';
import {createSpeechJournal} from '../postgres-speech-journal.mjs';
import {createMovingSpeechSession} from './moving-speech-session.mjs';
import {createMovingDriftObserver} from './moving-drift-observer.mjs';
import {driftReadDurationClass} from '../../moving-drift-diagnostics.mjs';
import {validateStudioScope} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {driftError,movingDriftDealerProfile} from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE,MOVING_RUNPOD_READS_PER_OBSERVATION} from './moving-speech-runpod.mjs';

/** Observation interval that keeps every configured profile's scheduled
 * control-plane reads within MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE (12)
 * for the whole process: v2 reads one GET per observation, v1 two. One or two
 * v2 profiles observe every 10 s; three every 15 s; eight every 40 s (12 GET a
 * minute). Admission still requires an observation at most 15 s old
 * (MOVING_DRIFT_OBSERVATION_MAX_AGE_MS), so above that the runtime refreshes
 * the observation on demand when an admission finds it stale. */
export function movingDriftObservationIntervalMs({profiles=1,readsPerObservation=MOVING_RUNPOD_READS_PER_OBSERVATION.v1}={}) {
  const count=Number.isSafeInteger(profiles)&&profiles>0?profiles:1;
  const reads=Number.isSafeInteger(readsPerObservation)&&readsPerObservation>0?readsPerObservation:MOVING_RUNPOD_READS_PER_OBSERVATION.v1;
  const seconds=Math.ceil(60*count*reads/MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE);
  return Math.min(60000,Math.max(10000,seconds*1000));
}

/**
 * One existing min0/max1 endpoint, read-only control plane. Off closes admission
 * through the shared row before cancelling owned sessions. Provider cancel ACKs
 * never prove shutdown: both durable sessions and a fresh provider read must drain.
 * No endpoint creation, PATCH, warm keepalive, refund or automatic paid retry.
 */
export function createMovingDriftExecutor({controller,profile,observer,sessions,cancelActive,readOpenSessions,
  holderId,intervalMs=10000,onError=()=>{},now=Date.now,onReadback=()=>{}}={}) {
  if(['claimExecution','observe','status'].some(key=>typeof controller?.[key]!=='function')
    ||typeof observer?.observe!=='function'||typeof sessions?.reconcile!=='function'
    ||typeof cancelActive!=='function'||typeof readOpenSessions!=='function'
    ||typeof profile?.id!=='string'||typeof holderId!=='string'||typeof now!=='function'||typeof onReadback!=='function'
    ||!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>60000) throw driftError('drift_invalid_configuration',422);
  let pending=null,timer=null,stopped=false;
  const readClock=()=>{try {return now();} catch {return NaN;}};
  const readbackEvent=(phase,result,startedAt)=>{
    const finishedAt=readClock(),elapsed=typeof startedAt==='number'&&typeof finishedAt==='number'?finishedAt-startedAt:NaN;
    const durationClass=driftReadDurationClass(elapsed);
    if(result==='success'&&!['slow','overdue'].includes(durationClass)) return null;
    return Object.freeze({phase,result,durationClass});
  };
  const report=event=>{
    // Diagnostics never renew evidence or change the tick result.
    if(event)try {Promise.resolve(onReadback(event)).catch(()=>{});} catch {}
  };
  const tick=()=>{
    if(pending) return pending;
    let execution,phase='claim';
    const startedAt=readClock();
    pending=(async()=>{
      execution=await controller.claimExecution({holderId,profileId:profile.id,leaseMs:60000});
      phase='configuration';
      if(!['off','saving'].includes(execution.desired.mode)
        ||execution.desired.mode==='saving'&&execution.desired.profileId!==profile.id) throw driftError('drift_profile_unavailable');
      if(execution.desired.mode==='off'||execution.drainRequired) {
        phase='cancel';
        await cancelActive();
        // Unknown/in-flight submissions remain journal-owned. Recovery never
        // guesses a job ID and never converts a timeout into an unused budget.
        phase='reconcile';
        await sessions.reconcile();
      }
      phase='provider_observation';
      const snapshot=await observer.observe();
      phase='session_read';
      const open=await readOpenSessions();
      if(!Array.isArray(open)||open.length>10000) throw driftError('drift_invalid_observation',422);
      const busyJobs=Math.max(snapshot.busyJobs,open.length);
      phase='controller_observe';
      const status=await controller.observe({revision:execution.revision,operationId:execution.operationId,execution,
        observedProfileIds:[profile.id],observedAtMs:snapshot.observedAtMs,workers:snapshot.workers,
        busyJobs,queuedJobs:snapshot.queuedJobs,
        applied:{revision:execution.revision,operationId:execution.operationId,mode:execution.desired.mode,
          profileId:execution.desired.profileId,workersMin:snapshot.workersMin,workersMax:snapshot.workersMax}});
      report(readbackEvent(phase,'success',startedAt));
      return status;
    })().catch(async error=>{
      const event=readbackEvent(phase,'failure',startedAt);
      if(execution) try {await controller.invalidateExecution(execution);} catch {}
      report(event);
      throw error;
    }).finally(()=>{pending=null;});
    return pending;
  };
  const loop=async()=>{
    try {await tick();} catch(error) {try {onError(error);} catch {}}
    if(!stopped) {timer=setTimeout(loop,intervalMs);timer.unref?.();}
  };
  return Object.freeze({
    tick,
    start(){if(timer||stopped||pending) return;timer=setTimeout(loop,0);timer.unref?.();},
    async close(){stopped=true;clearTimeout(timer);timer=null;await pending?.catch(()=>{});},
  });
}

/** Server-only factory for one dealer. This does not start a loop or make a provider call.
 * The original Astrid journal remains untouched; only this moving journal has
 * the SQL drift guard. Runtime hashes bind this dealer's configured immutable bank.
 * Sessions on another configured dealer's endpoint are that dealer's paid jobs:
 * they neither keep this dealer busy nor hold its Off drain.
 */
export async function createMovingDriftRuntime({pool,scope,configuration,dealerId,endpointId,releaseDigest,bankHash,
  provider,sessionOptions={},holderId=randomUUID(),journalFactory=createSpeechJournal,
  sessionFactory=createMovingSpeechSession,storeFactory=createPostgresMovingDriftStore,
  observerFactory=createMovingDriftObserver}={}) {
  scope=validateStudioScope(scope);
  const profile=movingDriftDealerProfile(configuration,dealerId);
  if(!profile||profile.endpointId!==endpointId||profile.releaseDigest!==releaseDigest||profile.bankHash!==bankHash) {
    throw driftError('drift_invalid_configuration',422);
  }
  const profiles=[profile],caps={connected:true,requireExecutor:true};
  const foreignEndpoints=new Set(configuration.profiles.filter(other=>other!==profile).map(other=>other.endpointId));
  const make=store=>createMovingDriftController({store,profiles,capabilities:caps});
  const controller=make(storeFactory({pool,environmentId:scope.environment,dealerId}));
  const pin=async({endpointId:requested,signal}={})=>{
    signal?.throwIfAborted();
    if(requested!==profile.endpointId) throw driftError('drift_not_admitting');
    let status=await controller.status();
    // Observations run on a budgeted interval that may exceed the 15 s admission
    // freshness. A stale or missing observation in saving/warm is refreshed once,
    // through the same deduplicated tick and shared release receipt.
    if(!status.admission.allowed&&status.desired?.mode!=='off'
      &&(['drift_observation_stale','drift_observation_missing'].includes(status.observed?.reasonCode)
        ||status.capabilities?.connected===false)) {
      try {await executor.tick();} catch {/* The refreshed status below decides. */}
      signal?.throwIfAborted();
      status=await controller.status();
    }
    const admission=await controller.authorizeAdmission({revision:status.revision,profileId:profile.id});
    signal?.throwIfAborted();
    return Object.freeze(admission);
  };
  const journal=await journalFactory({pool,environmentId:scope.environment,driftControl:{scope,
    onRejection:diagnostic=>console.warn(JSON.stringify({event:'moving_drift_guard_rejected',...diagnostic})),
    guard:({client,...input})=>make(storeFactory({environmentId:scope.environment,dealerId,
      transaction:work=>work(client)})).guardAdmission(input)}});
  const sessions=sessionFactory({...sessionOptions,journal,scope,endpointId,provider,foreignEndpointIds:[...foreignEndpoints],
    release:provider.release,workerState:provider.workerState,driftControl:{pin}});
  let cancelActive=async()=>{};
  const intervalMs=movingDriftObservationIntervalMs({profiles:configuration.profiles.length,
    readsPerObservation:provider?.readsPerObservation});
  const executor=createMovingDriftExecutor({controller,profile,holderId,sessions,intervalMs,
    observer:observerFactory({profile,provider}),cancelActive:()=>cancelActive(),
    readOpenSessions:async()=>{
      const open=await journal.listMovingSessions({scope});
      return Array.isArray(open)?open.filter(session=>!foreignEndpoints.has(session?.endpointId)):open;
    },
    onReadback:({phase,result,durationClass})=>console.warn(JSON.stringify({event:'moving_drift_readback_timing',phase,result,durationClass})),
    onError:error=>console.warn(JSON.stringify({event:'moving_drift_readback_failed',
      code:/^drift_[a-z_]+$/.test(error?.code??'')?error.code:'drift_observation_unverified'}))});
  return Object.freeze({controller,sessions,assertAvailable:()=>pin({endpointId}),
    start(cancel){if(typeof cancel!=='function') throw driftError('drift_invalid_configuration',422);cancelActive=cancel;executor.start();},
    tick:executor.tick,close:executor.close});
}
