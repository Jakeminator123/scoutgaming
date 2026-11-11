import {randomUUID} from 'node:crypto';
import {createMovingDriftController} from './moving-drift-controller.mjs';
import {createPostgresMovingDriftStore} from './postgres-moving-drift.mjs';
import {createSpeechJournal} from '../postgres-speech-journal.mjs';
import {createMovingSpeechSession} from './moving-speech-session.mjs';
import {createMovingDriftObserver} from './moving-drift-observer.mjs';
import {driftReadDurationClass} from '../../moving-drift-diagnostics.mjs';
import {createMovingDriftWarm} from './moving-drift-warm.mjs';
import {movingSpeechWarmPolicy} from './moving-speech-warm-policy.mjs';
import {movingSpeechWarmSettings,movingSpeechWarmQuote} from '../../../../packages/presentation/contracts/moving-drift/moving-drift-warm.mjs';
import {validateStudioScope} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {driftError,movingDriftDealerProfile,MOVING_DRIFT_OBSERVATION_MAX_AGE_MS as MAX_AGE} from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {GPU_RESERVATION_WINDOW_MS} from '../../../../packages/presentation/contracts/speech-journal-constants.mjs';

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
/** Preload retries (11 November 2026): a preload refused before anything was
 * paid or sent is asked for again at most this many times in one warm period.
 * The first MOVING_WARM_START_QUICK_RETRIES come on the next whole tick (10 s
 * apart), the rest on every MOVING_WARM_START_SLOW_TICKS:th (30 s apart): about
 * four minutes in all, enough for a kept-warm worker whose container start took
 * 2.5 minutes in production (11 November 01:27-01:30Z), and never a stream. */
export const MOVING_WARM_START_RETRIES=12;
export const MOVING_WARM_START_QUICK_RETRIES=6;
export const MOVING_WARM_START_SLOW_TICKS=3;
/** The warm period is reported (and a retry asked) only once the kept-warm
 * worker is observed running; until then the ask waits, uncounted, for at most
 * this many whole ticks in a period (about a minute), then it is made anyway
 * and the counted retries above take over (11 November 2026, see the hooks). */
export const MOVING_WARM_START_SETTLE_TICKS=6;
/** A submission_started session this old without a job ID is a lost reply, not
 * a POST in flight (the session bounds its POST by 15 s). */
export const MOVING_SUBMISSION_PENDING_MS=60000;
/** A due release of an expired lost reply is tried at most this often (it
 * reads the endpoint's health and takes the journal's recovery lease). */
export const MOVING_EXPIRED_RELEASE_INTERVAL_MS=60000;

/**
 * One existing max1 endpoint. Off closes admission through the shared row
 * before cancelling owned sessions. Provider cancel ACKs never prove shutdown:
 * both durable sessions and a fresh provider read must drain. No endpoint
 * creation, refund or automatic paid retry. The one provider write is the
 * optional warm worker (moving-drift-warm.mjs): workersMin 0|1 with its own
 * journalled budget and independent deadline. Without `warm` an observed
 * workersMin 1 (left by an earlier process or set by hand) is never evidence:
 * `coolStray` (workersMin 0, when the provider can write) runs at most once a
 * minute and the tick fails until a fresh read shows 0.
 * Preload hooks (10 November 2026, moving-speech-runtime.mjs preload), both
 * optional, synchronous and never awaited; a throwing hook changes nothing:
 * - onObserved(snapshot): every provider observation of a tick, before the
 *   warm worker acts on it (an endpoint without any worker has no model loaded).
 * - onWarmStarted({reason}): once per warm period, at the end of the first
 *   whole tick in which the warm worker keeps workersMin 1 (the endpoint
 *   observed again after the write and the observation recorded), so the
 *   admission that follows meets a settled endpoint. A period lasts until the
 *   warm worker wants 0 or writes 1 anew; a tick that fails reports nothing and
 *   the next whole one does. A refused hold (budget), Off and a drain never
 *   keep workersMin 1 and so never report. A hook that answers null could not
 *   take the report yet (after a deploy the dealer's bank is still being
 *   verified): the period stays unreported and the next whole tick asks again.
 *   Retry (11 November 2026): the hook also gets `attempt` (0 for the
 *   period's first ask, n for its n:th retry). An answer 'later', or a call of
 *   retryWarmStart() while the period lasts (a started preload was refused
 *   before anything was paid or sent), asks again: counted, at most
 *   MOVING_WARM_START_RETRIES in a period and spaced as the constants say. A
 *   retry is asked only at the end of a whole tick that keeps workersMin 1, so
 *   never after the period ended, in Off or during a drain.
 *   Settled endpoint (11 November 2026): the tick that writes workersMin 1
 *   observes the endpoint again at once, before the provider has started the
 *   worker. Production 11 November 00:39Z, 03:55Z and 04:07Z: the preload
 *   reported from that tick was admitted against the still empty endpoint and
 *   its capacity proof before the POST, one to three seconds later, met the
 *   worker in the middle of its start (the workers list and the health
 *   counters disagree for some seconds then) and failed, every time. An ask is
 *   therefore made only when the tick's last observation shows the kept-warm
 *   worker running; otherwise it waits for the next whole tick, uncounted, at
 *   most MOVING_WARM_START_SETTLE_TICKS ticks in a period. After that it is
 *   made as before (a worker that never shows must not cost the period its
 *   preload: the job then starts one itself), and the counted retries follow.
 * Lost replies (11 November 2026). A session whose POST reply was lost
 * (submission_started or submission_uncertain without a job ID) stays open in
 * the journal until it has expired and this endpoint is seen empty. Production
 * 11 November: such a session blocked all speech for 42 minutes, because only
 * an Off tick or a restart ever ran the recovery, and a seated table meanwhile
 * held the worker warm, so the endpoint was never empty. While such a session
 * waits on this endpoint:
 * - the warm worker is suspended (workersMin 0, reason submission_pending):
 *   nothing can be spoken through the lane, a kept-warm worker would only keep
 *   the endpoint from being seen empty, and no warm time is reserved. The hold
 *   in the drift row is untouched, so the worker returns on the first tick
 *   after the release;
 * - once it has expired (created + GPU_RESERVATION_WINDOW_MS) the tick runs
 *   sessions.reconcile() itself, at most once a minute, in Saving and Warm as
 *   an Off tick always did. A failed or refused recovery changes nothing and
 *   never fails the tick.
 * sessionsSeen(): {open, pending} from the last whole session read, for the
 * admission's sub-reason (createMovingDriftRuntime pin).
 */
export function createMovingDriftExecutor({controller,profile,observer,sessions,cancelActive,readOpenSessions,
  holderId,intervalMs=10000,onError=()=>{},now=Date.now,onReadback=()=>{},warm=null,coolStray=null,
  onObserved=null,onWarmStarted=null}={}) {
  if(['claimExecution','observe','status'].some(key=>typeof controller?.[key]!=='function')
    ||typeof observer?.observe!=='function'||typeof sessions?.reconcile!=='function'
    ||typeof cancelActive!=='function'||typeof readOpenSessions!=='function'
    ||typeof profile?.id!=='string'||typeof holderId!=='string'||typeof now!=='function'||typeof onReadback!=='function'
    ||warm!==null&&['apply','observed','afterFailure','bind','close'].some(key=>typeof warm[key]!=='function')
    ||coolStray!==null&&(warm!==null||typeof coolStray!=='function')
    ||onObserved!==null&&typeof onObserved!=='function'||onWarmStarted!==null&&typeof onWarmStarted!=='function'
    ||!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>MOVING_DRIFT_MAX_INTERVAL_MS) throw driftError('drift_invalid_configuration',422);
  let pending=null,timer=null,stopped=false,failedPhase=null,strayCooledAt=-Infinity;
  // warmPeriod: the running warm period has been reported to onWarmStarted. warmRetries: counted retries asked for
  // in this period; warmWait: whole ticks to let pass before the next ask. warmSettle: ticks of this period in which
  // an ask waited for the kept-warm worker to be observed running.
  let warmPeriod=false,warmRetries=0,warmWait=0,warmSettle=0;
  const workerRunning=snapshot=>Array.isArray(snapshot?.workers)&&snapshot.workers.some(worker=>worker?.state==='running');
  // A reported period is asked about again (a preload refused before anything was paid or sent), while retries last.
  const retryWarmStart=()=>{
    if(!warmPeriod||warmRetries>=MOVING_WARM_START_RETRIES) return false;
    warmRetries++;warmPeriod=false;
    warmWait=warmRetries>MOVING_WARM_START_QUICK_RETRIES?MOVING_WARM_START_SLOW_TICKS-1:0;
    return true;
  };
  // Lost replies on this endpoint, from the last whole session read: any (the warm worker is suspended) and when the
  // release of an expired one was last tried.
  let openSeen=0,pendingRelease=false,releaseTriedAt=-Infinity;
  const lostReply=session=>!session?.jobId&&session?.endpointId===profile.endpointId
    &&['submission_started','submission_uncertain'].includes(session.state)&&Number.isSafeInteger(session.createdAt);
  const awaitsRelease=(session,at)=>lostReply(session)
    &&(session.state==='submission_uncertain'||at-session.createdAt>=MOVING_SUBMISSION_PENDING_MS);
  const releaseDue=(session,at)=>lostReply(session)&&at-session.createdAt>=GPU_RESERVATION_WINDOW_MS;
  const hook=(fn,value)=>{if(fn)try {return fn(value);} catch {}};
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
      // Warm is executable only with the warm worker; otherwise it stays refused as before.
      if(!['off','saving',...(warm?['warm']:[])].includes(execution.desired.mode)
        ||execution.desired.mode!=='off'&&execution.desired.profileId!==profile.id) throw driftError('drift_profile_unavailable');
      if(execution.desired.mode==='off'||execution.drainRequired) {
        phase='cancel';
        await cancelActive();
        // Unknown/in-flight submissions remain journal-owned. Recovery never
        // guesses a job ID and never converts a timeout into an unused budget.
        phase='reconcile';
        await sessions.reconcile();
      }
      phase='provider_observation';
      let snapshot=await observer.observe({priority}),coverage={},warmStarted=null;
      hook(onObserved,snapshot);
      if(warm) {
        phase='warm';
        const plan=await warm.apply(execution,snapshot.workersMin,{suspended:pendingRelease});
        if(plan.workersMin!==1||plan.changed) {warmPeriod=false;warmRetries=0;warmWait=0;warmSettle=0;}
        if(plan.workersMin===1&&!warmPeriod) {
          if(warmWait>0) warmWait--;
          else warmStarted=typeof plan.reason==='string'?plan.reason:'auto';
        }
        if(plan.changed) {
          // The write's answer proves nothing: observe the endpoint again.
          phase='provider_observation';
          snapshot=await observer.observe({priority});warm.observed(snapshot.workersMin);
        }
        // The ask waits for a settled endpoint: the kept-warm worker observed running (see the hooks above).
        if(warmStarted!==null&&!workerRunning(snapshot)&&warmSettle<MOVING_WARM_START_SETTLE_TICKS) {warmSettle++;warmStarted=null;}
        if(plan.providerDeadlineMs!==undefined) coverage={providerDeadlineMs:plan.providerDeadlineMs,budgetCoveredUntilMs:plan.budgetCoveredUntilMs};
      } else if(snapshot.workersMin!==0) {
        // Warm is off in this process (cap 0, invalid WARM_*, no journal): a
        // kept-warm worker has no budget or deadline here, so it is cooled.
        phase='warm';
        const at=readClock();
        if(coolStray&&Number.isFinite(at)&&at-strayCooledAt>=60000) {
          strayCooledAt=at;
          await coolStray();
          phase='provider_observation';
          snapshot=await observer.observe({priority});
        }
        if(snapshot.workersMin!==0) {phase='warm';throw driftError('drift_observation_unverified',503);}
      }
      phase='session_read';
      let open=await readOpenSessions();
      if(!Array.isArray(open)||open.length>10000) throw driftError('drift_invalid_observation',422);
      const readAt=readClock();
      if(Number.isFinite(readAt)&&execution.desired.mode!=='off'&&!execution.drainRequired
        &&open.some(session=>releaseDue(session,readAt))&&readAt-releaseTriedAt>=MOVING_EXPIRED_RELEASE_INTERVAL_MS) {
        // An expired lost reply is released by the live engine (see above). The recovery's own proofs decide
        // (age on the journal's clock, a fresh empty health read, the recovery lease); here it is only asked for.
        releaseTriedAt=readAt;
        try {await sessions.reconcile();} catch {}
        phase='session_read';
        open=await readOpenSessions();
        if(!Array.isArray(open)||open.length>10000) throw driftError('drift_invalid_observation',422);
      }
      openSeen=open.length;pendingRelease=Number.isFinite(readAt)&&open.some(session=>awaitsRelease(session,readAt));
      const busyJobs=Math.max(snapshot.busyJobs,open.length);
      phase='controller_observe';
      const status=await controller.observe({revision:execution.revision,operationId:execution.operationId,execution,
        observedProfileIds:[profile.id],observedAtMs:snapshot.observedAtMs,workers:snapshot.workers,
        busyJobs,queuedJobs:snapshot.queuedJobs,...coverage,
        applied:{revision:execution.revision,operationId:execution.operationId,mode:execution.desired.mode,
          profileId:execution.desired.profileId,workersMin:snapshot.workersMin,workersMax:snapshot.workersMax}});
      report(readbackEvent(phase,'success',startedAt));
      if(warmStarted!==null) {
        const answer=hook(onWarmStarted,{reason:warmStarted,attempt:warmRetries});
        // null: nobody could take the report, asked again without counting. 'later': asked again as a counted retry.
        warmPeriod=answer!==null;
        if(answer==='later') retryWarmStart();
      }
      return status;
    })().catch(async error=>{
      const event=readbackEvent(phase,'failure',startedAt);failedPhase=phase;
      // A read refused by our own budget read nothing: earlier evidence simply
      // ages out instead of being invalidated (that would revoke admissions).
      const refused=phase==='provider_observation'&&error?.code==='drift_busy';
      if(execution&&!refused) try {await controller.invalidateExecution(execution);} catch {}
      // A failed tick without a live warm deadline never leaves the worker warm.
      if(warm) try {await warm.afterFailure(error);} catch {}
      report(event);
      throw error;
    }).finally(()=>{pending=null;});
    return pending;
  };
  // Independent deadline: the warm timer re-runs this executor at its deadline.
  warm?.bind(()=>tick({priority:'demand'}));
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
    tick,retryWarmStart,
    sessionsSeen:()=>({open:openSeen,pending:pendingRelease}),
    start(){if(timer||stopped||pending) return;timer=setTimeout(loop,0);timer.unref?.();},
    async close(){stopped=true;clearTimeout(timer);timer=null;await pending?.catch(()=>{});await warm?.close();},
  });
}

/** Server-only factory for one dealer. This does not start a loop or make a provider call.
 * The original Astrid journal remains untouched; only this moving journal has
 * the SQL drift guard. Runtime hashes bind this dealer's configured immutable bank.
 * Sessions on another configured dealer's endpoint are that dealer's paid jobs:
 * they neither keep this dealer busy nor hold its Off drain.
 * foreignEndpointIds (optional): () => the other dealers' endpoints now. Dealers get endpoints from the
 * project document while the engine runs (speech-startup.mjs), so the set is read when it is used; without
 * it the other profiles of `configuration` are used, as before.
 */
export async function createMovingDriftRuntime({pool,scope,configuration,dealerId,endpointId,releaseDigest,bankHash,
  foreignEndpointIds,provider,sessionOptions={},holderId=randomUUID(),journalFactory=createSpeechJournal,
  sessionFactory=createMovingSpeechSession,storeFactory=createPostgresMovingDriftStore,
  observerFactory=createMovingDriftObserver,now=Date.now,env=process.env,warmPolicy=movingSpeechWarmPolicy,
  warmFactory=createMovingDriftWarm}={}) {
  scope=validateStudioScope(scope);
  const profile=movingDriftDealerProfile(configuration,dealerId);
  if(!profile||profile.endpointId!==endpointId||profile.releaseDigest!==releaseDigest||profile.bankHash!==bankHash) {
    throw driftError('drift_invalid_configuration',422);
  }
  const profiles=[profile],warmSettings=movingSpeechWarmSettings(env);
  // The warm capability is added below once the journal exists; make() reads caps when called.
  let caps={connected:true,requireExecutor:true};
  if(foreignEndpointIds!==undefined&&typeof foreignEndpointIds!=='function') throw driftError('drift_invalid_configuration',422);
  const configured=configuration.profiles.filter(other=>other!==profile).map(other=>other.endpointId);
  // This dealer's own endpoint is never foreign, whatever the caller's list says.
  const foreignNow=()=>{
    let ids=configured;
    if(foreignEndpointIds) try {const read=foreignEndpointIds();if(Array.isArray(read)) ids=read;} catch {}
    return ids.filter(id=>typeof id==='string'&&id&&id!==endpointId);
  };
  const make=store=>createMovingDriftController({store,profiles,capabilities:caps});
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
    let admission;
    try {admission=await controller.authorizeAdmission({revision:status.revision,profileId:profile.id});}
    catch(error) {
      // The controller sees one busy count. The executor's last session read says whether it is a session open in
      // the journal (and whether that one is a lost reply waiting for its release) or a job at the provider.
      if(error?.driftReason==='busy_jobs') try {
        const seen=executor.sessionsSeen();
        Object.defineProperty(error,'driftReason',{value:seen.pending?'submission_pending':seen.open>0?'session_open':'provider_busy',configurable:true});
      } catch {}
      throw error;
    }
    signal?.throwIfAborted();
    return Object.freeze(admission);
  };
  const journal=await journalFactory({pool,environmentId:scope.environment,driftControl:{scope,
    onRejection:diagnostic=>console.warn(JSON.stringify({event:'moving_drift_guard_rejected',...diagnostic})),
    guard:({client,...input})=>make(storeFactory({environmentId:scope.environment,dealerId,
      transaction:work=>work(client)})).guardAdmission(input)}});
  // Warm worker (9 Nov 2026): only with the provider write, the journal's warm
  // reservation and an enabled daily warm cap; otherwise Warm stays unavailable.
  const warm=warmSettings.enabled&&typeof provider?.setWorkersMin==='function'&&typeof journal?.reserveMovingWarmTime==='function'
    &&Number.isSafeInteger(sessionOptions.currentDailyBudgetMicroUsd)
    ?warmFactory({provider,journal,dealerId,endpointId,settings:warmSettings,
      currentBudgetMicroUsd:sessionOptions.currentDailyBudgetMicroUsd,now}):null;
  if(warm) caps={...caps,warm:true,independentDeadline:true,warmBudget:movingSpeechWarmQuote(warmSettings)};
  else if(warmSettings.reason==='configuration_invalid') {
    try {console.warn(JSON.stringify({event:'moving_speech_warm',dealerId,mode:'off',reason:'configuration_invalid'}));} catch {}
  }
  // Without the warm worker an endpoint found at workersMin 1 is set to 0 (see the executor).
  const coolStray=!warm&&typeof provider?.setWorkersMin==='function'?async()=>{
    try {
      await provider.setWorkersMin({workersMin:0});
      console.info(JSON.stringify({event:'moving_speech_warm',dealerId,mode:'cold',reason:'warm_disabled',estimatedMicroUsd:0}));
    } catch(error) {
      console.warn(JSON.stringify({event:'moving_speech_warm',dealerId,mode:'unknown',reason:'warm_disabled_failed'}));
      throw error;
    }
  }:null;
  const controller=make(storeFactory({pool,environmentId:scope.environment,dealerId}));
  const sessions=sessionFactory({...sessionOptions,journal,scope,endpointId,provider,foreignEndpointIds:foreignEndpointIds?foreignNow:foreignNow(),
    release:provider.release,workerState:provider.workerState,driftControl:{pin}});
  let cancelActive=async()=>{};
  const intervalMs=movingDriftObservationIntervalMs();
  // Preload (10 Nov 2026): the speech runtime is told through the warm policy when a warm period has begun and when
  // the endpoint is seen without any worker. Only with the warm worker; a policy without these hooks ignores them.
  const preloadHooks=warm?{
    onObserved:snapshot=>{if(Array.isArray(snapshot?.workers)&&snapshot.workers.length===0)warmPolicy.workerDown?.(dealerId);},
    onWarmStarted:({reason,attempt})=>warmPolicy.warmed?.(dealerId,{reason,attempt})}:{};
  const executor=createMovingDriftExecutor({controller,profile,holderId,sessions,intervalMs,warm,coolStray,...preloadHooks,
    observer:observerFactory({profile,provider}),cancelActive:()=>cancelActive(),
    readOpenSessions:async()=>{
      const open=await journal.listMovingSessions({scope});
      const foreign=new Set(foreignNow());
      return Array.isArray(open)?open.filter(session=>!foreign.has(session?.endpointId)):open;
    },
    onReadback:({phase,result,durationClass})=>console.warn(JSON.stringify({event:'moving_drift_readback_timing',phase,result,durationClass})),
    onError:error=>console.warn(JSON.stringify({event:'moving_drift_readback_failed',
      code:/^drift_[a-z_]+$/.test(error?.code??'')?error.code:'drift_observation_unverified'}))});
  // A seated table or a spoken line holds this dealer warm (moving-speech-warm-policy.mjs). A newly started
  // hold runs the executor at once instead of waiting for the next round.
  const hold=async({reason}={})=>{
    const result=await controller.holdWarm({holdMs:warmSettings.holdMs});
    if(result.started) {
      try {console.info(JSON.stringify({event:'moving_speech_warm_hold',dealerId,reason,untilMs:result.untilMs}));} catch {}
      void executor.tick({priority:'demand'}).catch(()=>{});
    }
    return result;
  };
  let unregister=()=>{};
  return Object.freeze({controller,sessions,assertAvailable:()=>pin({endpointId}),
    start(cancel){
      if(typeof cancel!=='function') throw driftError('drift_invalid_configuration',422);cancelActive=cancel;
      if(warm) unregister=warmPolicy.register(dealerId,{hold,holdMs:warmSettings.holdMs,idleMaxMs:warmSettings.idleMaxMs,
        retryPreload:()=>executor.retryWarmStart()});
      executor.start();
    },
    tick:executor.tick,close:async()=>{unregister();await executor.close();},...(warm?{hold}:{})});
}
