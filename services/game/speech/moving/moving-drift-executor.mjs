import {randomUUID} from 'node:crypto';
import {createMovingDriftController} from './moving-drift-controller.mjs';
import {createPostgresMovingDriftStore} from './postgres-moving-drift.mjs';
import {createSpeechJournal} from '../postgres-speech-journal.mjs';
import {createMovingSpeechSession} from './moving-speech-session.mjs';
import {createMovingDriftObserver} from './moving-drift-observer.mjs';
import {driftReadDurationClass} from '../../moving-drift-diagnostics.mjs';
import {validateStudioScope} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {driftError,movingDriftDealerProfile,MOVING_DRIFT_OBSERVATION_MAX_AGE_MS as MAX_AGE} from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';

/** Admission requires an observation at most 15 s old. Rounds start 10 s
 * apart, measured from the start of the previous round, so a read shorter than
 * 5 s never lets the last observation age past 15 s before the next one. */
export const MOVING_DRIFT_MAX_INTERVAL_MS=MAX_AGE-5000;
/** When the provider observation itself failed (drift_observation_unverified
 * in the provider_observation phase) the next try comes this soon, at most
 * MOVING_DRIFT_QUICK_RETRIES times in a row (reset by a success). Anything else
 * (configuration, profile, budget or rate-limit refusal, controller errors)
 * waits for the next round. Quick retries use the schedule's budget share. */
export const MOVING_DRIFT_RETRY_MS=3000;
export const MOVING_DRIFT_QUICK_RETRIES=2;
/** Observation interval: every profile observes every 10 s. The API's
 * observation share (MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE) is sized for
 * that: v2 reads one GET per observation, so eight profiles need 48 a minute;
 * v1 reads two, so one profile needs 12. More profiles than the share covers
 * rely on the control plane's hard ceiling, never on a longer interval. */
export function movingDriftObservationIntervalMs() {
  return MOVING_DRIFT_MAX_INTERVAL_MS;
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
    ||!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>MOVING_DRIFT_MAX_INTERVAL_MS) throw driftError('drift_invalid_configuration',422);
  let pending=null,timer=null,stopped=false,failedPhase=null;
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
  // priority 'demand' marks an admission's on-demand observation: its reads
  // use the demand share of the control-plane budget, never the schedule's.
  const tick=({priority='scheduled'}={})=>{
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
      const snapshot=await observer.observe({priority});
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
      const event=readbackEvent(phase,'failure',startedAt);failedPhase=phase;
      // A read refused by our own budget read nothing: earlier evidence simply
      // ages out instead of being invalidated (that would revoke admissions).
      const refused=phase==='provider_observation'&&error?.code==='drift_busy';
      if(execution&&!refused) try {await controller.invalidateExecution(execution);} catch {}
      report(event);
      throw error;
    }).finally(()=>{pending=null;});
    return pending;
  };
  let quickRetries=0;
  const loop=async()=>{
    let quick=false;
    const roundStartedAt=readClock();
    try {await tick();quickRetries=0;}
    catch(error) {
      try {onError(error);} catch {}
      quick=failedPhase==='provider_observation'&&error?.code==='drift_observation_unverified'&&quickRetries<MOVING_DRIFT_QUICK_RETRIES;
      if(quick) quickRetries++;
    }
    if(stopped) return;
    // The next round is armed from this round's start, not its end.
    const elapsed=readClock()-roundStartedAt;
    const delay=quick?Math.min(intervalMs,MOVING_DRIFT_RETRY_MS)
      :Math.max(0,intervalMs-(Number.isFinite(elapsed)&&elapsed>0?elapsed:0));
    timer=setTimeout(loop,delay);timer.unref?.();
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
  observerFactory=createMovingDriftObserver,now=Date.now}={}) {
  scope=validateStudioScope(scope);
  const profile=movingDriftDealerProfile(configuration,dealerId);
  if(!profile||profile.endpointId!==endpointId||profile.releaseDigest!==releaseDigest||profile.bankHash!==bankHash) {
    throw driftError('drift_invalid_configuration',422);
  }
  const profiles=[profile],caps={connected:true,requireExecutor:true};
  const foreignEndpoints=new Set(configuration.profiles.filter(other=>other!==profile).map(other=>other.endpointId));
  const make=store=>createMovingDriftController({store,profiles,capabilities:caps});
  const controller=make(storeFactory({pool,environmentId:scope.environment,dealerId}));
  // A failed or slow scheduled observation can leave admission without fresh
  // evidence. In saving/warm one on-demand observation per profile and 15 s
  // window may refresh it; concurrent admissions share that read, and later
  // attempts in the window wait for the schedule. A read refused by the
  // budget makes this attempt busy without touching the schedule's share.
  let demand=null,demandAtMs=-Infinity;
  const refresh=()=>{
    if(demand) return demand;
    const at=now();
    if(at-demandAtMs<MAX_AGE&&at>=demandAtMs) return null;
    demandAtMs=at;
    demand=executor.tick({priority:'demand'}).finally(()=>{demand=null;});
    return demand;
  };
  const pin=async({endpointId:requested,signal}={})=>{
    signal?.throwIfAborted();
    if(requested!==profile.endpointId) throw driftError('drift_not_admitting');
    let status=await controller.status();
    if(!status.admission.allowed&&status.desired?.mode!=='off'
      &&(['drift_observation_stale','drift_observation_missing'].includes(status.observed?.reasonCode)
        ||status.capabilities?.connected===false)) {
      const read=refresh();
      if(read) {
        try {await read;} catch(error) {if(error?.code==='drift_busy') throw driftError('drift_busy');}
        signal?.throwIfAborted();
        status=await controller.status();
      }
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
  const intervalMs=movingDriftObservationIntervalMs();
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
