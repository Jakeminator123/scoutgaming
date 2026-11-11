import {StudioError} from '../../../../packages/shared/studio-error.mjs';
import {exactPlatformOrigin} from '../../../../packages/navigation/server/platform-routing.mjs';
import {movingDriftConfiguration, movingDriftConfigurationWithBank, movingDriftDealerProfile, MOVING_DRIFT_DEALER_ID, MOVING_DRIFT_MAX_PROFILES} from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {movingBankRecord} from '../../../../packages/presentation/server/moving-speech-bank-record.mjs';
import {movingSpeechProfiles} from '../../../../packages/presentation/server/moving-speech-endpoints.mjs';
import {createMovingSpeechRegistry, MOVING_SPEECH_REGISTRY_INTERVAL_MS} from './moving-speech-registry.mjs';

// One budget for the cheap part of the optional bank set (manifest + receipt,
// each at most 128 KiB), leaving 25 s of the existing 30 s child readiness
// window for mandatory game startup. Never extend that window.
export const BANK_PREFLIGHT_MS = 5000;
// The archive (12-14 MB) is downloaded and hashed after readiness, per dealer.
// Its dealer stays unsupported until then; a hung read only keeps that dealer off.
export const BANK_ARCHIVE_VERIFY_MS = 120000;
// The same total as moving-speech-runtime.mjs MOVING_SPEECH_MAX_LANES (not imported: that module loads ws).
const MAX_LANES = 32;
const SHA = /^[a-f0-9]{64}$/;
const realTimer = (callback, ms) => { const timer=setTimeout(callback,ms); timer.unref?.(); return () => clearTimeout(timer); };
// transient: null for a real rejection (manifest, hash, prefix, profile, sources), or the reason a
// passing failure (deadline, abort, storage or network read) is logged with; the bank registry retries
// a transient failure and keeps a real rejection off until the document field changes.
class SpeechUnavailable extends Error {
  constructor(reason='configuration_or_bank_invalid', transient=null) { super(reason); this.reason=reason; this.transient=transient; }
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
  const stop=timer(()=>controller.abort(new SpeechUnavailable(reason,reason)),ms);
  const signal=extraSignal ? AbortSignal.any([controller.signal,extraSignal]) : controller.signal;
  try { return await untilAborted(Promise.resolve().then(()=>work(signal)),signal); }
  finally { stop(); }
}
const unavailable = () => { throw new SpeechUnavailable(); };
const bankCodes = new Set(['moving_bank_artifacts_invalid','moving_bank_invalid_sources',
  'moving_bank_invalid_source','moving_bank_invalid_rest','moving_bank_sources_changed']);

// A read that may succeed next time: aborted or timed out, or the private store answered 5xx/408
// (unreachable, interrupted). 404 (missing) and 409 (hash or metadata changed) are the bank's own fault.
const passingRead = error => ['AbortError','TimeoutError'].includes(error?.name)
  || error instanceof StudioError && (error.statusCode===408 || error.statusCode>=500);

// No provider, journal or listener exists during this stage. Only artifact/data
// errors are optional; programming, filesystem and database failures propagate.
// The reason stays configuration_or_bank_invalid for both kinds (the start and its log lines are unchanged).
async function artifact(work) {
  try { return await work(); }
  catch (error) {
    if (passingRead(error)) throw new SpeechUnavailable(undefined,'bank_read_failed');
    if (error instanceof StudioError || error instanceof SyntaxError || bankCodes.has(error?.message)) unavailable();
    throw error;
  }
}

// One bank: its manifest (dealer, archive and receipt in the dealer's own folder), its drift profile
// (bank hash and this release) and its receipt bytes. Shared by the start and the bank registry.
async function preflightBank({dealerId, record, configuration, env, loadBank, verifyFile}, signal) {
  const bank=await artifact(()=>loadBank(record,{signal}));
  signal.throwIfAborted();
  const profile=movingDriftDealerProfile(configuration,dealerId);
  if (bank.sourceSet.dealerId!==dealerId || !profile || profile.bankHash!==bank.archive.sha256
    || profile.releaseDigest!==env.CROUPIER_MOVING_SPEECH_RELEASE_SHA256) unavailable();
  await artifact(()=>verifyFile(bank.receipt,{signal}));
  signal.throwIfAborted();
  return {dealerId,bank,profile};
}

// Every bank in parallel; results keep record order. An expected bank rejection
// never aborts its siblings, so it cannot turn a sibling's fatal error into a
// degrade. An unexpected (fatal) error aborts them, and after every bank settled
// a fatal error wins over SpeechUnavailable, the first in record order.
async function preflightBanks({records, configuration, env, loadBank, verifyFile}, signal) {
  const fatal=new AbortController(), shared=AbortSignal.any([signal,fatal.signal]), fatalErrors=[];
  const outcomes=await Promise.allSettled(Object.entries(records).map(([dealerId,record],index)=>untilAborted((async ()=>{
    try {
      return await preflightBank({dealerId,record,configuration,env,loadBank,verifyFile},shared);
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
 * closed on every subsequent failure.
 * Bank registry (PR C2, optional): with readProject({signal}) -> {revision, value} | null (and optionally
 * readProjectRevision({signal})), startVerification() also starts reading the project document's
 * dealers[].movingSpeech every registryIntervalMs; see moving-speech-registry.mjs. A drift profile without an
 * env bank (no 64-hex bankHash) is that dealer's endpoint slot for a document bank. Without readProject
 * only the env banks get lanes, as before.
 * Endpoints in the document (11 Nov 2026): a dealer's drift profile comes from its row in the same project
 * (dealers[].movingEndpoint) before the env profile, decided on every registry read by movingSpeechProfiles
 * (packages/presentation/server/moving-speech-endpoints.mjs). A row profile carries this engine's own release,
 * so a new worker release changes no row; the env list may then be empty. createLane also receives
 * foreignEndpointIds(): the other dealers' endpoints as of the latest read, not as of the lane's creation. */
export async function startMovingSpeech({env, loadBank, verifyFile, createLane, createService, onRecovery = () => {},
  onBank = () => {}, bankTimeoutMs = BANK_PREFLIGHT_MS, archiveTimeoutMs = BANK_ARCHIVE_VERIFY_MS, timer = realTimer,
  readProject, readProjectRevision, registryIntervalMs = MOVING_SPEECH_REGISTRY_INTERVAL_MS}) {
  // Public game identity is mandatory, not an optional speech failure.
  exactPlatformOrigin(env.PUBLIC_URL, 'PUBLIC_URL');
  if (!Number.isSafeInteger(bankTimeoutMs) || bankTimeoutMs<1 || bankTimeoutMs>BANK_PREFLIGHT_MS) throw new RangeError('invalid_bank_preflight_budget');
  if (!Number.isSafeInteger(archiveTimeoutMs) || archiveTimeoutMs<1) throw new RangeError('invalid_bank_archive_budget');
  if (readProject!==undefined && typeof readProject!=='function' || readProjectRevision!==undefined && typeof readProjectRevision!=='function'
    || readProjectRevision!==undefined && readProject===undefined) throw new TypeError('invalid_moving_speech_registry');
  let configuration, records, workerOrigin;
  try {
    try {
      workerOrigin=exactPlatformOrigin(env.CROUPIER_MOVING_SPEECH_WORKER_ORIGIN, 'CROUPIER_MOVING_SPEECH_WORKER_ORIGIN');
      configuration=movingDriftConfiguration(env);
      records=JSON.parse(env.CROUPIER_MOVING_SPEECH_BANK_RECORDS ?? 'null');
      // Release 1 of the transition (docs/media/RORLIGT-TAL-FELSOKNING.md#talbanken-i-projektet): no env bank at all ({}) when the registry
      // reads the document and no profile names an env bank (64-hex bankHash): every profile, if any, is then a
      // document bank's endpoint slot, and further slots come from the document itself (dealers[].movingEndpoint).
      const documentOnly=readProject!==undefined && Boolean(configuration) && !configuration.profiles.some(profile=>SHA.test(profile.bankHash??''));
      if (!configuration || !records || typeof records!=='object' || Array.isArray(records)
        || Object.keys(records).length<(documentOnly?0:1) || Object.keys(records).length>MOVING_DRIFT_MAX_PROFILES
        || Object.keys(records).some(id=>!MOVING_DRIFT_DEALER_ID.test(id))) unavailable();
      // The same prefix rule as a document bank: the manifest lies in its own dealer's moving-bank folder.
      records=Object.fromEntries(Object.entries(records).map(([dealerId,record])=>[dealerId,movingBankRecord(dealerId,record)]));
      // Every env bank has its profile (preflight). A profile without an env bank is a document bank's endpoint
      // slot and names no bank hash of its own (ops/cloud/config.mjs allows the same); without the registry it
      // simply has no lane. A profile that names a hash still needs its env bank, as before.
      if (configuration.profiles.some(profile=>!Object.hasOwn(records,profile.dealerId)&&SHA.test(profile.bankHash??''))) unavailable();
    } catch { unavailable(); }
    // Only bank validation runs in this race. Its late completion cannot create
    // a lane, reconcile a job, or install a listener after the deadline wins.
    const verified=await withDeadline(signal=>preflightBanks({records,configuration,env,loadBank,verifyFile},signal),
      bankTimeoutMs,timer,undefined,'bank_preflight_timeout');
    const lanes=[], documentLanes=new Map(), laned=new Set(verified.map(({dealerId})=>dealerId));
    const closing=new AbortController();
    let service, archives=null, closed=false, registry=null;
    // Every dealer's effective profile as of the latest registry read (env profiles until the first one).
    let effectiveProfiles=configuration.profiles;
    const foreignEndpointIds=dealerId=>()=>effectiveProfiles.filter(profile=>profile.dealerId!==dealerId).map(profile=>profile.endpointId);
    // With the registry, an env bank also waits for the first document read and is off while it conflicts.
    const envAllowed=dealerId=>readProject===undefined || registry?.envAllowed(dealerId)===true;
    // No archive byte is read inside the readiness window: the server calls this
    // once it listens. Only a started service can report a dealer 'ready'.
    const startVerification=()=>{
      archives??=closed ? {ready:()=>false,close:()=>archives.settled,
        settled:Promise.resolve(verified.map(({dealerId})=>({dealerId,state:'unavailable',reason:'closed'})))}
        : verifyArchives({banks:verified,verifyFile,timer,timeoutMs:archiveTimeoutMs,onBank});
      if (!closed) registry?.start();
      return archives.settled;
    };
    const close=async()=>{
      closed=true;
      closing.abort(new SpeechUnavailable('closed'));
      const stopped=await Promise.allSettled([Promise.resolve().then(()=>registry?.close())]);
      const results=[...stopped,...await Promise.allSettled([()=>archives?.close(), ()=>service?.close(),
        ...[...lanes,...documentLanes.values()].map(lane=>()=>lane.driftRuntime.close())]
        .map(work=>Promise.resolve().then(work)))];
      const failures=results.filter(result=>result.status==='rejected');
      if (failures.length) throw new AggregateError(failures.map(result=>result.reason), 'speech_startup_cleanup_failed');
    };
    // A document bank: the same checks as the start (5 s for manifest, profile and receipt), then its archive;
    // only then a lane, so the dealer is ready as soon as it is added. A changed bank replaces the dealer's
    // earlier lane: new questions use the new bank, attempts already under way finish on the old one.
    const activate=async(dealerId,entry,{configuration:resolved=configuration}={})=>{
      if (closed) throw new SpeechUnavailable('closed');
      if (!documentLanes.has(dealerId) && lanes.length+documentLanes.size>=MAX_LANES) throw new SpeechUnavailable('moving_speech_lane_limit');
      // resolved: the effective profiles of this registry read (the dealer's row before its env profile).
      const effective=movingDriftConfigurationWithBank(resolved,dealerId,entry.bankHash);
      if (!effective) unavailable();
      const {bank,profile}=await withDeadline(signal=>preflightBank({dealerId,record:entry.record,configuration:effective,env,loadBank,verifyFile},signal),
        bankTimeoutMs,timer,closing.signal,'bank_preflight_timeout');
      if (bank.sourceSet.sourceSetSha256!==entry.sourceSetSha256) unavailable();
      await withDeadline(signal=>artifact(()=>verifyFile(bank.archive,{signal})),archiveTimeoutMs,timer,closing.signal,'bank_verification_timeout');
      if (closed) throw new SpeechUnavailable('closed');
      const driftRuntime=await createLane({dealerId,bank,profile,configuration:effective,workerOrigin,foreignEndpointIds:foreignEndpointIds(dealerId)});
      try {
        // Recovery only for a dealer this process never ran: a live lane's own sessions own its journal rows.
        if (!laned.has(dealerId)) {
          const recovery=await driftRuntime.sessions.reconcile({deferExpiredRelease:true});
          if (recovery.unresolved.length) onRecovery({dealerId,unresolved:recovery.unresolved.length});
        }
        if (closed) throw new SpeechUnavailable('closed');
        service.addLane({bank,sessions:driftRuntime.sessions,admissionCheck:driftRuntime.assertAvailable});
      } catch (error) { await driftRuntime.close(); throw error; }
      laned.add(dealerId);
      const previous=documentLanes.get(dealerId);
      documentLanes.set(dealerId,{dealerId,bank,profile,driftRuntime});
      // One drift loop per dealer: the old lane's loop stops before the new one starts.
      if (previous) await previous.driftRuntime.close();
      driftRuntime.start(()=>service.cancelDealer(dealerId));
    };
    const deactivate=async dealerId=>{
      const lane=documentLanes.get(dealerId);
      if (!lane) return;
      documentLanes.delete(dealerId);
      try { await service.removeLane(dealerId); } finally { await lane.driftRuntime.close(); }
    };
    try {
      for (const lane of verified) {
        const driftRuntime=await createLane({...lane,configuration,workerOrigin,foreignEndpointIds:foreignEndpointIds(lane.dealerId)});
        lanes.push({...lane,driftRuntime,ready:()=>archives?.ready(lane.dealerId)===true&&envAllowed(lane.dealerId)});
      }
      // Readiness of all journals precedes recovery and executor/provider work.
      for (const {dealerId,driftRuntime} of lanes) {
        // The lost-reply health read is deferred past listen (moving-speech-session.mjs).
        const recovery=await driftRuntime.sessions.reconcile({deferExpiredRelease:true});
        if (recovery.unresolved.length) onRecovery({dealerId,unresolved:recovery.unresolved.length});
      }
      service=await createService(lanes);
      if (readProject!==undefined) {
        if (typeof service?.addLane!=='function' || typeof service.removeLane!=='function') throw new TypeError('moving_speech_registry_requires_lanes');
        const bounded=read=>withDeadline(signal=>read({signal}),bankTimeoutMs,timer,closing.signal,'registry_read_timeout');
        registry=createMovingSpeechRegistry({envBanks:new Map(verified.map(({dealerId,bank})=>[dealerId,bank.archive.sha256])),
          envEndpoints:new Map(verified.map(({dealerId,profile})=>[dealerId,profile.endpointId])),
          resolveProfiles:project=>{
            const resolved=movingSpeechProfiles({configuration,project,releaseDigest:env.CROUPIER_MOVING_SPEECH_RELEASE_SHA256});
            effectiveProfiles=resolved.configuration.profiles;
            return resolved;
          },
          readProject:()=>bounded(readProject),readRevision:readProjectRevision&&(()=>bounded(readProjectRevision)),
          activate,deactivate,cancelDealer:dealerId=>service.cancelDealer(dealerId),
          isRejection:error=>error instanceof SpeechUnavailable,
          transientReason:error=>error instanceof SpeechUnavailable ? error.transient : null,report:onBank,timer,intervalMs:registryIntervalMs});
      }
      for (const {dealerId,driftRuntime} of lanes) driftRuntime.start(()=>service.cancelDealer(dealerId));
      return {service,lanes,close,status:'ready',startVerification,registryStatus:()=>registry?.status()??null};
    } catch (error) {
      try { await close(); } catch (cleanup) { throw new AggregateError([error,cleanup], 'speech_startup_failed'); }
      throw error;
    }
  } catch (error) {
    if (!(error instanceof SpeechUnavailable)) throw error;
    return {service:null,lanes:[],status:'unavailable',reason:error.reason};
  }
}
