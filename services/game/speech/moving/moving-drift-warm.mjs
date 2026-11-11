import {driftError} from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {movingSpeechWarmCost} from '../../../../packages/presentation/contracts/moving-drift/moving-drift-warm.mjs';

const integer=value=>Number.isSafeInteger(value)&&value>=0;
const realTimer=(callback,ms)=>{const timer=setTimeout(callback,ms);timer.unref?.();return ()=>clearTimeout(timer);};
/** A failed tick may force workersMin 0 at most this often (one PATCH a minute). */
export const MOVING_WARM_FAIL_SAFE_INTERVAL_MS=60000;
/** At most this many chunks are reserved in one tick (a 2 h warm period is 9). */
const MAX_CHUNKS_PER_TICK=12;

/**
 * Warm worker for one dealer endpoint (9 November 2026), driven by the drift
 * executor. Its only provider effect is workersMin 0|1 (provider.setWorkersMin).
 * - The wanted minimum comes from the locked drift row: Admin's Warm until its
 *   endsAtMs, or Saving with an automatic hold until autoWarm.untilMs. Off,
 *   drain, an expired deadline or anything else wants 0.
 * - Kept-warm time is journalled before it is kept: aligned chunks (with the
 *   shutdown tail) in the shared daily cap and the warm cap. A refused chunk
 *   ends warm at the covered time; Admin's Warm needs its whole period covered.
 * - Independent deadline: a server timer in this process re-runs the executor
 *   at the deadline; if that run fails, workersMin 0 is set directly, without
 *   the database, the browser or Admin. A failed tick without a live deadline
 *   (also the very first tick after a restart) does the same, so a worker is
 *   never left warm by a crash, an outage or a lost row. close() sets 0 too.
 */
export function createMovingDriftWarm({provider,journal,dealerId,endpointId,settings,currentBudgetMicroUsd,
  now=Date.now,timer=realTimer,log=event=>console.info(JSON.stringify(event))}={}) {
  if(typeof provider?.setWorkersMin!=='function'||typeof journal?.reserveMovingWarmTime!=='function'
    ||typeof dealerId!=='string'||typeof endpointId!=='string'||settings?.enabled!==true
    ||!integer(settings.chunkMs)||settings.chunkMs<60000||!integer(settings.shutdownTailMs)||settings.shutdownTailMs>60000
    ||!integer(currentBudgetMicroUsd)||currentBudgetMicroUsd<1||typeof now!=='function'||typeof timer!=='function'
    ||typeof log!=='function') throw driftError('drift_invalid_configuration',422);
  const chunkCost=movingSpeechWarmCost(settings,settings.chunkMs);
  // knownMin: the endpoint's last observed or confirmed workersMin; null until
  // the first one and while a write is unconfirmed (a timed-out PATCH may have landed).
  let knownMin=null,cancelDeadline=null,deadlineAtLocalMs=null,onDeadline=null,lastFailSafeAt=-Infinity,lastRefusal=null;
  let lastWriteFailedAt=-Infinity;
  const covered=new Set();let refused=null;
  // The endpoint id is configuration, not log content: the dealer names the lane.
  const report=event=>{try {log(Object.freeze({event:'moving_speech_warm',dealerId,...event}));} catch {}};

  function wanted(execution,suspended) {
    const at=execution.serverNowMs,desired=execution.desired;
    if(execution.drainRequired) return {workersMin:0,reason:'drain'};
    // A lost POST reply waits for its release on this endpoint (the executor): nothing can be spoken through the
    // lane, and the release needs the endpoint seen empty. No worker is kept and no warm time reserved until then.
    if(suspended&&desired.mode!=='off') return {workersMin:0,reason:'submission_pending'};
    if(desired.mode==='warm') return desired.endsAtMs>at?{workersMin:1,untilMs:desired.endsAtMs,reason:'admin'}:{workersMin:0,reason:'deadline'};
    if(desired.mode==='saving'&&integer(execution.autoWarm?.untilMs)&&execution.autoWarm.untilMs>at) {
      return {workersMin:1,untilMs:execution.autoWarm.untilMs,reason:'auto'};
    }
    return {workersMin:0,reason:desired.mode==='off'?'off':'idle'};
  }
  // Reserves every chunk overlapping [fromMs, untilMs); returns the contiguous covered end.
  async function cover(fromMs,untilMs) {
    const chunk=settings.chunkMs;let end=Math.floor(fromMs/chunk)*chunk,error=null;
    for(const start of covered) if(start+chunk<=fromMs) covered.delete(start);
    for(let count=0;end<untilMs&&count<MAX_CHUNKS_PER_TICK;count++,end+=chunk) {
      if(covered.has(end)) continue;
      // A refused chunk is asked again after a minute, not on every 10 s tick.
      if(refused?.start===end&&now()-refused.at<MOVING_WARM_FAIL_SAFE_INTERVAL_MS) {error=refused.error;break;}
      try {
        await journal.reserveMovingWarmTime({endpointId,chunkStartMs:end,chunkMs:chunk,reserveMicroUsd:chunkCost,
          currentBudgetMicroUsd,warmBudgetMicroUsd:settings.dailyBudgetMicroUsd});
      } catch(failure) {error=failure;refused={start:end,at:now(),error:failure};break;}
      covered.add(end);
    }
    return {coveredUntilMs:end,code:typeof error?.code==='string'&&/^[a-z_]{1,100}$/.test(error.code)?error.code:error?'warm_budget_unavailable':null};
  }
  function arm(deadlineMs,serverNowMs) {
    cancelDeadline?.();cancelDeadline=null;deadlineAtLocalMs=null;
    if(deadlineMs===null) return;
    // The deadline is database time; the timer runs on this process's clock.
    const delay=Math.max(0,deadlineMs-serverNowMs)+250;
    deadlineAtLocalMs=now()+delay;
    cancelDeadline=timer(()=>{cancelDeadline=null;void Promise.resolve().then(()=>onDeadline?.())
      .catch(()=>failSafe('deadline'));},delay);
  }
  // After a failed write the next one waits a minute (a write is a GET plus a
  // PATCH outside our read ceiling): no request, refused as busy.
  const writeBackoff=()=>now()-lastWriteFailedAt<MOVING_WARM_FAIL_SAFE_INTERVAL_MS;
  async function write(workersMin) {
    if(writeBackoff()) throw driftError('drift_busy',503);
    knownMin=null;
    try {await provider.setWorkersMin({workersMin});}
    catch(error) {lastWriteFailedAt=now();throw error;}
    knownMin=workersMin;
  }
  async function failSafe(reason) {
    // Acts unless the endpoint is known to be cold (also after an unconfirmed write).
    if(knownMin===0||writeBackoff()) return false;
    const at=now();
    if(at-lastFailSafeAt<MOVING_WARM_FAIL_SAFE_INTERVAL_MS) return false;
    lastFailSafeAt=at;
    try {await write(0);report({mode:'cold',reason:'fail_safe_'+reason,estimatedMicroUsd:0});return true;}
    catch {report({mode:'unknown',reason:'fail_safe_failed'});return false;}
  }
  return Object.freeze({
    /** The executor's deadline run (a tick); bound once by the executor. */
    bind(run){onDeadline=run;},
    /** The workersMin the executor read from the provider in this tick. */
    observed(workersMin){if(workersMin===0||workersMin===1) knownMin=workersMin;},
    /** One executor tick: decide, journal, write when the endpoint differs. The
     * returned coverage goes into the controller observation; reason is the
     * decision's own ('auto', 'admin', 'idle', ...), for the executor's
     * onWarmStarted. suspended (11 Nov 2026): a lost POST reply waits for its
     * release on this endpoint, so no worker is kept warm in this tick. */
    async apply(execution,observedMin,{suspended=false}={}) {
      if(!integer(execution?.serverNowMs)||!execution.desired) throw driftError('drift_invalid_state',503);
      if(observedMin===0||observedMin===1) knownMin=observedMin;
      const at=execution.serverNowMs;
      let want=wanted(execution,suspended===true),providerDeadlineMs=null,budgetCoveredUntilMs=null,estimatedMicroUsd=0;
      if(want.workersMin===1) {
        const {coveredUntilMs,code}=await cover(at,want.untilMs+settings.shutdownTailMs);
        const deadline=Math.min(want.untilMs,coveredUntilMs-settings.shutdownTailMs);
        // Admin's Warm is all or nothing; an automatic hold runs to the covered time.
        if(want.reason==='admin'&&coveredUntilMs<want.untilMs+settings.shutdownTailMs||deadline<=at) {
          if(lastRefusal!==code) report({mode:'refused',reason:'budget',code:code??'warm_budget_unavailable',untilMs:want.untilMs});
          lastRefusal=code;want={workersMin:0,reason:'budget'};
        } else {
          lastRefusal=null;providerDeadlineMs=deadline;budgetCoveredUntilMs=coveredUntilMs;
          estimatedMicroUsd=movingSpeechWarmCost(settings,deadline-at+settings.shutdownTailMs);
        }
      }
      arm(providerDeadlineMs,at);
      let changed=false;
      if(observedMin!==want.workersMin) {
        await write(want.workersMin);changed=true;
        report({mode:want.workersMin===1?'warm':'cold',reason:want.reason,untilMs:providerDeadlineMs,estimatedMicroUsd});
      }
      return Object.freeze({changed,workersMin:want.workersMin,reason:want.reason,
        ...(providerDeadlineMs!==null?{providerDeadlineMs,budgetCoveredUntilMs}:{})});
    },
    /** After a failed tick: without a live deadline, never leave the worker warm. */
    afterFailure(error) {
      if(error?.code==='drift_executor_busy') return Promise.resolve(false); // Another process holds the lease.
      if(deadlineAtLocalMs!==null&&now()<deadlineAtLocalMs) return Promise.resolve(false);
      return failSafe('tick_failed');
    },
    async close() {
      cancelDeadline?.();cancelDeadline=null;deadlineAtLocalMs=null;onDeadline=null;
      // A stopped process cannot keep a deadline; the next process re-warms if still wanted.
      if(knownMin!==0) {
        lastWriteFailedAt=-Infinity; // Shutdown always tries once.
        try {await write(0);report({mode:'cold',reason:'shutdown',estimatedMicroUsd:0});}
        catch {report({mode:'unknown',reason:'shutdown_failed'});}
      }
    },
  });
}
