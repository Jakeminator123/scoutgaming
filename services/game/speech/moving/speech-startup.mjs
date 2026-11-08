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
async function bankPreflight(work, timeoutMs, timer) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs<1 || timeoutMs>BANK_PREFLIGHT_MS) throw new RangeError('invalid_bank_preflight_budget');
  const controller=new AbortController();
  let stop;
  const deadline=new Promise((_,reject)=>{
    stop=timer(()=>{
      const error=new SpeechUnavailable('bank_preflight_timeout');
      controller.abort(error); reject(error);
    },timeoutMs);
  });
  // Only bank validation runs in this race. Its late completion cannot create
  // a lane, reconcile a job, or install a listener after the deadline wins.
  try { return await Promise.race([Promise.resolve().then(()=>work(controller.signal)),deadline]); }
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

// Every bank in parallel. The first failure aborts its siblings (a rejected
// bank still disables all moving speech, as before); results keep record order.
function preflightBanks({records, configuration, env, loadBank, verifyFile}, signal) {
  const siblings=new AbortController(), shared=AbortSignal.any([signal,siblings.signal]);
  return Promise.all(Object.entries(records).map(async ([dealerId,record])=>{
    try {
      shared.throwIfAborted();
      const bank=await artifact(()=>loadBank(record,{signal:shared}));
      shared.throwIfAborted();
      const profile=movingDriftDealerProfile(configuration,dealerId);
      if (bank.sourceSet.dealerId!==dealerId || !profile || profile.bankHash!==bank.archive.sha256
        || profile.releaseDigest!==env.CROUPIER_MOVING_SPEECH_RELEASE_SHA256) unavailable();
      await artifact(()=>verifyFile(bank.receipt,{signal:shared}));
      shared.throwIfAborted();
      return {dealerId,bank,profile};
    } catch (error) { siblings.abort(error); throw error; }
  }));
}

/** Background archive verification, one independent attempt per dealer. A
 * dealer is ready only after its archive hashed; a failure keeps only that
 * dealer off. The blob reader's disk cache (keyed by the archive pathname,
 * which names its sha256) lets a restart re-hash locally instead of
 * downloading. Never throws: the listener is already admitted, so unexpected
 * errors are reported and keep the dealer off instead of stopping the game. */
function verifyArchives({banks, verifyFile, timer, timeoutMs, onBank}) {
  const ready=new Set(), closing=new AbortController();
  const settled=Promise.all(banks.map(async ({dealerId,bank})=>{
    const controller=new AbortController();
    const stop=timer(()=>controller.abort(new SpeechUnavailable('bank_verification_timeout')),timeoutMs);
    const abort=()=>controller.abort(closing.signal.reason);
    closing.signal.addEventListener('abort',abort,{once:true});
    // A read that ignores its signal cannot hold shutdown or mark the dealer late.
    const aborted=new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true}));
    let status;
    try {
      await Promise.race([Promise.resolve().then(()=>artifact(()=>verifyFile(bank.archive,{signal:controller.signal}))),aborted]);
      controller.signal.throwIfAborted();
      ready.add(dealerId); status={dealerId,state:'ready'};
    } catch (error) {
      const cause=controller.signal.aborted ? controller.signal.reason : error;
      status={dealerId,state:'unavailable',reason:closing.signal.aborted ? 'closed'
        : cause instanceof SpeechUnavailable ? cause.reason : 'bank_verification_error'};
    } finally { stop(); closing.signal.removeEventListener('abort',abort); }
    if (status.reason!=='closed') try { onBank(status); } catch { /* A log sink never changes speech state. */ }
    return status;
  }));
  return {ready:dealerId=>ready.has(dealerId), settled, close:()=>{ closing.abort(); return settled; }};
}

/** Validate every bank manifest and receipt before creating any lane; each
 * archive is verified in the background and gates only its own dealer
 * (lane.ready). Lane factories may check SQL readiness: those errors must
 * remain fatal. Acquired resources are registered before reconciliation, and
 * closed on every subsequent failure. */
export async function startMovingSpeech({env, loadBank, verifyFile, createLane, createService, onRecovery = () => {},
  onBank = () => {}, bankTimeoutMs = BANK_PREFLIGHT_MS, archiveTimeoutMs = BANK_ARCHIVE_VERIFY_MS, timer = realTimer}) {
  // Public game identity is mandatory, not an optional speech failure.
  exactPlatformOrigin(env.PUBLIC_URL, 'PUBLIC_URL');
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
    const verified=await bankPreflight(signal=>preflightBanks({records,configuration,env,loadBank,verifyFile},signal),bankTimeoutMs,timer);
    // Archive reads overlap journal readiness; close() stops them on every exit.
    const archives=verifyArchives({banks:verified,verifyFile,timer,timeoutMs:archiveTimeoutMs,onBank});
    const lanes=[];
    let service;
    const close=async()=>{
      const results=await Promise.allSettled([()=>archives.close(), ()=>service?.close(), ...lanes.map(lane=>()=>lane.driftRuntime.close())]
        .map(work=>Promise.resolve().then(work)));
      const failures=results.filter(result=>result.status==='rejected');
      if (failures.length) throw new AggregateError(failures.map(result=>result.reason), 'speech_startup_cleanup_failed');
    };
    try {
      for (const lane of verified) {
        const driftRuntime=await createLane({...lane,configuration,workerOrigin});
        lanes.push({...lane,driftRuntime,ready:()=>archives.ready(lane.dealerId)});
      }
      // Readiness of all journals precedes recovery and executor/provider work.
      for (const {dealerId,driftRuntime} of lanes) {
        const recovery=await driftRuntime.sessions.reconcile();
        if (recovery.unresolved.length) onRecovery({dealerId,unresolved:recovery.unresolved.length});
      }
      service=await createService(lanes);
      for (const {dealerId,driftRuntime} of lanes) driftRuntime.start(()=>service.cancelDealer(dealerId));
      return {service,lanes,close,status:'ready',banks:archives.settled};
    } catch (error) {
      try { await close(); } catch (cleanup) { throw new AggregateError([error,cleanup], 'speech_startup_failed'); }
      throw error;
    }
  } catch (error) {
    if (!(error instanceof SpeechUnavailable)) throw error;
    return {service:null,lanes:[],status:'unavailable',reason:error.reason};
  }
}
