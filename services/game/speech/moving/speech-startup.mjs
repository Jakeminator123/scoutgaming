import {StudioError} from '../../../../packages/shared/studio-error.mjs';
import {exactPlatformOrigin} from '../../../../packages/navigation/server/platform-routing.mjs';
import {movingDriftConfiguration, movingDriftDealerProfile, MOVING_DRIFT_DEALER_ID} from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';

// One budget for the cheap part of the optional bank set (manifest + receipt,
// each at most 128 KiB), leaving 25 s of the existing 30 s child readiness
// window for mandatory game startup. Never extend that window.
export const BANK_PREFLIGHT_MS = 5000;
// The archive (12-14 MB) is downloaded and hashed after readiness, per dealer.
// Its dealer stays unsupported until then; a hung read only keeps that dealer off.
export const BANK_ARCHIVE_VERIFY_MS = 120000;
const realTimer = (callback, ms) => { const timer=setTimeout(callback,ms); timer.unref?.(); return () => clearTimeout(timer); };
class SpeechUnavailable extends Error {
  constructor(reason='configuration_or_bank_invalid') { super(reason); this.reason=reason; }
}
// Settles with the work, or rejects with the signal's reason once it aborts. A
// result that arrives after the abort is dropped (and its rejection handled).
function untilAborted(promise, signal) {
  return new Promise((resolve,reject)=>{
    const onAbort=()=>reject(signal.reason);
    if (signal.aborted) onAbort(); else signal.addEventListener('abort',onAbort,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',onAbort));
  });
}
/** One deadline for work(signal): the timer aborts it with SpeechUnavailable(reason),
 * an optional extra signal (shutdown) aborts it with its own reason. The first abort
 * wins and is what the caller sees; work that ignores its signal cannot hold the caller. */
async function withDeadline(work, ms, timer, extraSignal, reason) {
  const controller=new AbortController();
  const stop=timer(()=>controller.abort(new SpeechUnavailable(reason)),ms);
  const signal=extraSignal ? AbortSignal.any([controller.signal,extraSignal]) : controller.signal;
  try { return await untilAborted(Promise.resolve().then(()=>work(signal)),signal); }
  finally { stop(); }
}
const unavailable = () => { throw new SpeechUnavailable(); };
const bankCodes = new Set(['moving_bank_artifacts_invalid','moving_bank_invalid_sources',
  'moving_bank_invalid_source','moving_bank_invalid_rest','moving_bank_sources_changed']);

// No provider, journal or listener exists during this stage. Only artifact/data
// errors are optional; programming, filesystem and database failures propagate.
async function artifact(work) {
  try { return await work(); }
  catch (error) {
    if (error instanceof StudioError || error instanceof SyntaxError
      || ['AbortError','TimeoutError'].includes(error?.name) || bankCodes.has(error?.message)) unavailable();
    throw error;
  }
}

// Every bank in parallel; results keep record order. An expected bank rejection
// never aborts its siblings, so it cannot turn a sibling's fatal error into a
// degrade. An unexpected (fatal) error aborts them, and after every bank settled
// a fatal error wins over SpeechUnavailable, the first in record order.
async function preflightBanks({records, configuration, env, loadBank, verifyFile}, signal) {
  const fatal=new AbortController(), shared=AbortSignal.any([signal,fatal.signal]), fatalErrors=[];
  const outcomes=await Promise.allSettled(Object.entries(records).map(([dealerId,record],index)=>untilAborted((async ()=>{
    try {
      const bank=await artifact(()=>loadBank(record,{signal:shared}));
      shared.throwIfAborted();
      const profile=movingDriftDealerProfile(configuration,dealerId);
      if (bank.sourceSet.dealerId!==dealerId || !profile || profile.bankHash!==bank.archive.sha256
        || profile.releaseDigest!==env.CROUPIER_MOVING_SPEECH_RELEASE_SHA256) unavailable();
      await artifact(()=>verifyFile(bank.receipt,{signal:shared}));
      shared.throwIfAborted();
      return {dealerId,bank,profile};
    } catch (error) {
      // Kept here: this bank's own race already rejects with the sibling abort below.
      if (!(error instanceof SpeechUnavailable)) { fatalErrors[index]=error; fatal.abort(new SpeechUnavailable('bank_preflight_sibling_failed')); }
      throw error;
    }
  })(),shared)));
  const failure=fatalErrors.find(Boolean) ?? outcomes.find(outcome=>outcome.status==='rejected')?.reason;
  if (failure) throw failure;
  return outcomes.map(outcome=>outcome.value);
}

/** Background archive verification, one independent attempt per dealer, started
 * only by startVerification() once the game listens. A dealer is ready only
 * after its archive hashed; an expected bank failure (SpeechUnavailable) keeps
 * only that dealer off. The blob reader's disk cache (keyed by the archive
 * pathname, which names its sha256) lets a restart re-hash locally instead of
 * downloading. Never throws: the listener is already admitted, so an unexpected
 * (filesystem or programming) error cannot stop startup any more; it is reported
 * as bank_verification_error and turns moving speech off for EVERY dealer of
 * this process until restart, instead of trusting the remaining verifications. */
function verifyArchives({banks, verifyFile, timer, timeoutMs, onBank}) {
  const ready=new Set(), closing=new AbortController();
  const report=(status,error)=>{ try { onBank(status,error); } catch { /* A log sink never changes speech state. */ } };
  const settled=Promise.all(banks.map(async ({dealerId,bank})=>{
    let status;
    try {
      await withDeadline(signal=>artifact(()=>verifyFile(bank.archive,{signal})),timeoutMs,timer,closing.signal,'bank_verification_timeout');
      closing.signal.throwIfAborted();
      ready.add(dealerId); status={dealerId,state:'ready'};
    } catch (error) {
      if (error instanceof SpeechUnavailable) status={dealerId,state:'unavailable',reason:error.reason};
      else {
        status={dealerId,state:'unavailable',reason:'bank_verification_error'};
        if (!closing.signal.aborted) {
          // Already-verified dealers go off too, and say so.
          const verified=[...ready]; ready.clear();
          closing.abort(new SpeechUnavailable('bank_verification_error'));
          report(status,error);
          for (const id of verified) report({dealerId:id,state:'unavailable',reason:'bank_verification_error'});
          return status;
        }
      }
    }
    if (status.reason!=='closed') report(status);
    return status;
  }));
  return {ready:dealerId=>ready.has(dealerId), settled,
    close:()=>{ closing.abort(new SpeechUnavailable('closed')); return settled; }};
}

/** Validate every bank manifest and receipt before creating any lane; each
 * archive is verified in the background once the caller runs startVerification()
 * after the game listens, and gates only its own dealer (lane.ready). Lane factories may check SQL readiness: those errors must
 * remain fatal. Acquired resources are registered before reconciliation, and
 * closed on every subsequent failure. */
export async function startMovingSpeech({env, loadBank, verifyFile, createLane, createService, onRecovery = () => {},
  onBank = () => {}, bankTimeoutMs = BANK_PREFLIGHT_MS, archiveTimeoutMs = BANK_ARCHIVE_VERIFY_MS, timer = realTimer}) {
  // Public game identity is mandatory, not an optional speech failure.
  exactPlatformOrigin(env.PUBLIC_URL, 'PUBLIC_URL');
  if (!Number.isSafeInteger(bankTimeoutMs) || bankTimeoutMs<1 || bankTimeoutMs>BANK_PREFLIGHT_MS) throw new RangeError('invalid_bank_preflight_budget');
  if (!Number.isSafeInteger(archiveTimeoutMs) || archiveTimeoutMs<1) throw new RangeError('invalid_bank_archive_budget');
  let configuration, records, workerOrigin;
  try {
    try {
      workerOrigin=exactPlatformOrigin(env.CROUPIER_MOVING_SPEECH_WORKER_ORIGIN, 'CROUPIER_MOVING_SPEECH_WORKER_ORIGIN');
      configuration=movingDriftConfiguration(env);
      records=JSON.parse(env.CROUPIER_MOVING_SPEECH_BANK_RECORDS ?? 'null');
      if (!configuration || !records || typeof records!=='object' || Array.isArray(records)
        || Object.keys(records).length<1 || Object.keys(records).length>8
        || Object.keys(records).some(id=>!MOVING_DRIFT_DEALER_ID.test(id))) unavailable();
      if (configuration.profiles.length!==Object.keys(records).length) unavailable();
    } catch { unavailable(); }
    // Only bank validation runs in this race. Its late completion cannot create
    // a lane, reconcile a job, or install a listener after the deadline wins.
    const verified=await withDeadline(signal=>preflightBanks({records,configuration,env,loadBank,verifyFile},signal),
      bankTimeoutMs,timer,undefined,'bank_preflight_timeout');
    const lanes=[];
    let service, archives=null, closed=false;
    // No archive byte is read inside the readiness window: the server calls this
    // once it listens. Only a started service can report a dealer 'ready'.
    const startVerification=()=>{
      archives??=closed ? {ready:()=>false,close:()=>archives.settled,
        settled:Promise.resolve(verified.map(({dealerId})=>({dealerId,state:'unavailable',reason:'closed'})))}
        : verifyArchives({banks:verified,verifyFile,timer,timeoutMs:archiveTimeoutMs,onBank});
      return archives.settled;
    };
    const close=async()=>{
      closed=true;
      const results=await Promise.allSettled([()=>archives?.close(), ()=>service?.close(), ...lanes.map(lane=>()=>lane.driftRuntime.close())]
        .map(work=>Promise.resolve().then(work)));
      const failures=results.filter(result=>result.status==='rejected');
      if (failures.length) throw new AggregateError(failures.map(result=>result.reason), 'speech_startup_cleanup_failed');
    };
    try {
      for (const lane of verified) {
        const driftRuntime=await createLane({...lane,configuration,workerOrigin});
        lanes.push({...lane,driftRuntime,ready:()=>archives?.ready(lane.dealerId)===true});
      }
      // Readiness of all journals precedes recovery and executor/provider work.
      for (const {dealerId,driftRuntime} of lanes) {
        // The lost-reply health read is deferred past listen (moving-speech-session.mjs).
        const recovery=await driftRuntime.sessions.reconcile({deferExpiredRelease:true});
        if (recovery.unresolved.length) onRecovery({dealerId,unresolved:recovery.unresolved.length});
      }
      service=await createService(lanes);
      for (const {dealerId,driftRuntime} of lanes) driftRuntime.start(()=>service.cancelDealer(dealerId));
      return {service,lanes,close,status:'ready',startVerification};
    } catch (error) {
      try { await close(); } catch (cleanup) { throw new AggregateError([error,cleanup], 'speech_startup_failed'); }
      throw error;
    }
  } catch (error) {
    if (!(error instanceof SpeechUnavailable)) throw error;
    return {service:null,lanes:[],status:'unavailable',reason:error.reason};
  }
}
