import {createHash,randomUUID} from 'node:crypto';
import {driftAgeClass,driftLeaseClass,sanitizeDriftGuardDiagnostic} from '../../moving-drift-diagnostics.mjs';
import {driftError,parseMovingDriftCommand,MOVING_DRIFT_OBSERVATION_MAX_AGE_MS as MAX_AGE} from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';

const fail=(code,status)=>{throw driftError(code,status);};
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const clone=value=>structuredClone(value);
const emptyCost=()=>({estimatedMicroUsd:null,source:null,quotedAtMs:null,shutdownTailMs:null});
/** An automatic warm hold (Saving only) never reaches further than this. */
export const MOVING_DRIFT_AUTO_WARM_MAX_MS=3600000;
const initial=now=>({schemaVersion:1,revision:0,operationId:null,desired:{mode:'off',profileId:null,endsAtMs:null},
  observation:null,updatedAtMs:now,lastCommand:null,cost:emptyCost()});

/**
 * Control-plane only: no provider, env, network, scheduler or budget-journal writes.
 * store.transact serializes one environment-wide row and supplies authoritative DB
 * time. Its callback must commit atomically and must NOT perform external effects.
 * nextAction is a proposal for a future fenced executor, never an execution receipt.
 * An optional executor lease gates the min0/max1 on-demand runtime. Warm mode
 * still requires independent shutdown and a separately reserved idle budget.
 * Warm worker (9 Nov 2026): Saving may carry an automatic warm hold
 * (state.autoWarm, holdWarm) that the executor turns into workersMin 1 until
 * its deadline. It is not a command: revision and operationId stay unchanged,
 * so pinned admissions survive it; any command, Off or drain ends it.
 * capabilities.warmBudget may be a pure synchronous quote (command, now) => grant.
 */
export function createMovingDriftController({store,profiles,capabilities={}}={}) {
  if(typeof store?.transact!=='function'||!Array.isArray(profiles)||!profiles.length) fail('drift_invalid_configuration',422);
  const catalogue=new Map(profiles.map(profile=>[profile.id,clone(profile)]));
  if(catalogue.size!==profiles.length||new Set(profiles.map(p=>p.endpointId)).size!==profiles.length
    || profiles.some(p=>!/^[a-z][a-z0-9-]{0,31}$/.test(p.id??'')||!id(p.endpointId)
      || typeof p.label!=='string'||!p.label.trim()||p.label.length>80||!hash(p.releaseDigest)||!hash(p.bankHash))) {
    fail('drift_invalid_configuration',422);
  }
  // Persist the exact fleet identity with each observation. Display labels and
  // input order do not change identity; endpoint/release/bank changes do.
  const catalogueFingerprint=createHash('sha256').update(JSON.stringify([...catalogue.values()]
    .map(p=>[p.id,p.endpointId,p.releaseDigest,p.bankHash]).sort((a,b)=>a[0]<b[0]?-1:1))).digest('hex');
  const {warmBudget:warmGrant,...plainCapabilities}=capabilities??{};
  const caps=clone(plainCapabilities);
  if(typeof warmGrant==='function') caps.warmBudget=warmGrant;
  else if(warmGrant!==undefined) caps.warmBudget=clone(warmGrant);
  const connected=caps.connected===true;
  const warmAvailable=connected&&caps.warm===true&&caps.independentDeadline===true;
  const publicCapabilities={connected,allowedModes:connected?['off','saving',...(warmAvailable?['warm']:[])]:['off'],
    reasonCode:!connected?'drift_runtime_unavailable':!warmAvailable?'drift_warm_unavailable':null};
  const executionFresh=(state,now)=>state.execution?.catalogueFingerprint===catalogueFingerprint
    &&integer(state.execution.fence)&&state.execution.fence>0&&id(state.execution.holderId)
    &&integer(state.execution.leaseUntilMs)&&state.execution.leaseUntilMs>now&&integer(state.execution.observedAtMs)
    &&state.execution.observedAtMs<=now&&now-state.execution.observedAtMs<=MAX_AGE
    &&state.observation?.catalogueFingerprint===catalogueFingerprint&&integer(state.observation.observedAtMs)
    &&state.observation.observedAtMs<=now&&now-state.observation.observedAtMs<=MAX_AGE;
  const runtimeConnected=(state,now)=>connected&&(!caps.requireExecutor||executionFresh(state,now));
  function expire(state,now) {
    if(state.desired.mode==='warm'&&now>=state.desired.endsAtMs) {
      state.revision++;state.operationId=randomUUID();state.updatedAtMs=now;
      state.desired={mode:'off',profileId:null,endsAtMs:null};
      // The old expected revision is now stale; a retry cannot restart this period.
      state.lastCommand=null;
    }
    // An automatic hold belongs to one Saving operation and ends at its own deadline.
    if(state.autoWarm&&(now>=state.autoWarm.untilMs||state.autoWarm.operationId!==state.operationId
      ||state.desired.mode!=='saving'||state.drainRequired===true)) delete state.autoWarm;
    return state;
  }
  const transact=work=>store.transact((saved,now)=>{
    if(!integer(now)) fail('drift_invalid_clock',503);
    if(saved&&(saved.schemaVersion!==1||!integer(saved.revision)||!saved.desired)) fail('drift_invalid_state',503);
    const state=expire(saved??initial(now),now);
    return {state,value:work(state,now)};
  });
  function view(state,now) {
    const obs=state.observation, selected=catalogue.get(state.desired.profileId);
    const connected=runtimeConnected(state,now);
    const capabilities=connected?publicCapabilities:{connected:false,allowedModes:['off'],reasonCode:'drift_runtime_unavailable'};
    const fresh=obs&&obs.observedAtMs<=now&&now-obs.observedAtMs<=MAX_AGE;
    const result={schemaVersion:1,revision:state.revision,operationId:state.operationId,serverNowMs:now,
      desired:clone(state.desired),observed:{status:'unknown',atMs:obs?.observedAtMs??null,reasonCode:'drift_observation_missing'},
      profiles:[...catalogue.values()].map(({id,label})=>({id,label})),selectedProfileId:state.desired.profileId,
      actual:{profileId:null,gpu:null,workerId:null},readiness:{modelReady:false,releaseMatches:false,bankMatches:false},
      admission:{allowed:false,reasonCode:'drift_not_admitting'},capabilities:clone(capabilities),cost:clone(state.cost),
      nextAction:{type:'inspect',revision:state.revision,operationId:state.operationId}};
    const action=(type,extra={})=>{result.nextAction={type,revision:state.revision,operationId:state.operationId,...extra};};
    const error=code=>{result.observed.status='error';result.observed.reasonCode=code;return result;};
    const sameCatalogue=obs?.catalogueFingerprint===catalogueFingerprint&&Array.isArray(obs.observedProfileIds)
      &&obs.observedProfileIds.length===catalogue.size&&new Set(obs.observedProfileIds).size===catalogue.size
      &&obs.observedProfileIds.every(profileId=>catalogue.has(profileId));
    if(obs&&!sameCatalogue){result.observed.reasonCode='drift_catalogue_changed';return result;}
    if(!fresh){result.observed.reasonCode=obs?'drift_observation_stale':'drift_observation_missing';return result;}
    const occupied=obs.workers.filter(w=>!['exited','terminated'].includes(w.state));
    if(occupied.length>1) return error('drift_capacity_exceeded');
    if(occupied.some(w=>w.state==='unknown')) return error('drift_worker_unknown');
    const worker=occupied[0];
    if(worker) {
      result.actual={profileId:worker.profileId,gpu:worker.gpu||null,workerId:worker.id};
      const expected=catalogue.get(worker.profileId);
      result.readiness={modelReady:worker.modelReady===true&&worker.state==='running',
        releaseMatches:worker.releaseDigest===expected.releaseDigest,bankMatches:worker.bankHash===expected.bankHash};
      // Provider control-plane observations do not attest a loaded bank/model.
      // Unknown runtime hashes are honest in Saving; a known mismatch is blocking.
      if(worker.releaseDigest!==null&&!result.readiness.releaseMatches
        ||worker.bankHash!==null&&!result.readiness.bankMatches) return error('drift_release_mismatch');
    }
    const configurationMatches=obs.applied?.revision===state.revision&&obs.applied?.operationId===state.operationId
      &&obs.applied?.profileId===state.desired.profileId&&obs.applied?.mode===state.desired.mode
      // Saving takes a job with or without a kept-warm worker; the executor owns
      // that worker's deadline. Warm requires it, Off requires none.
      &&(state.desired.mode==='warm'?[1]:state.desired.mode==='saving'?[0,1]:[0]).includes(obs.applied?.workersMin)
      &&obs.applied?.workersMax===1;
    const busy=obs.busyJobs+obs.queuedJobs>0;
    if(state.desired.mode!=='off' && (!connected || state.desired.mode==='warm'&&!warmAvailable)) {
      if(occupied.length) action(busy?'drain':'stop');
      return error(!connected?'drift_runtime_unavailable':'drift_warm_unavailable');
    }
    const warmCoverage=state.desired.mode==='warm'&&integer(obs.providerDeadlineMs)&&obs.providerDeadlineMs>now
      &&obs.providerDeadlineMs<=state.desired.endsAtMs&&integer(obs.budgetCoveredUntilMs)
      &&obs.budgetCoveredUntilMs>=state.desired.endsAtMs+state.cost.shutdownTailMs;
    if(!configurationMatches || state.desired.mode==='off'||state.drainRequired===true) {
      // An executor that kept Warm cold for lack of journalled budget says so.
      const uncovered=state.desired.mode==='warm'&&!warmCoverage&&obs.applied?.revision===state.revision
        &&obs.applied?.operationId===state.operationId&&obs.applied?.workersMin===0;
      result.observed={status:'stopping',atMs:obs.observedAtMs,reasonCode:uncovered?'drift_warm_coverage_missing':null};
      if(busy) action('drain');
      else if(occupied.length) action('stop');
      else if(!configurationMatches) action('apply',{mode:state.desired.mode,profileId:state.desired.profileId,endsAtMs:state.desired.endsAtMs});
      else {result.observed.status='off';action('none');}
      return result;
    }
    if(worker&&worker.profileId!==selected.id) return error('drift_profile_mismatch');
    result.observed={status:worker?(worker.state==='initializing'?'starting':result.readiness.modelReady?'ready':'loading'):'off',
      atMs:obs.observedAtMs,reasonCode:null};
    action('none');
    if(state.desired.mode==='warm') {
      if(!warmCoverage) {
        result.observed.reasonCode='drift_warm_coverage_missing';
        if(worker) action(busy?'drain':'stop');
        else action('inspect');
        return result;
      }
      // A provider control-plane worker carries no attestation (null hashes):
      // like Saving it may take a job, whose own binding proves the bank. A
      // claimed attestation that is not ready yet still waits.
      if(worker&&!result.readiness.modelReady&&(worker.releaseDigest!==null||worker.bankHash!==null)) {
        action('prepare',{profileId:selected.id});return result;
      }
      if(!worker||!result.readiness.modelReady) action('prepare',{profileId:selected.id});
    }
    if(!connected) return error('drift_runtime_unavailable');
    if(worker?.state==='initializing'||busy) {result.admission.reasonCode='drift_busy';return result;}
    result.admission={allowed:true,reasonCode:null};
    return result;
  }
  // Why admission is closed, for the engine log (11 Nov 2026): drift_not_admitting said nothing, and production showed
  // it for 2.5 minutes after a granted warm hold. One fixed code from this exact state and view, never an id and never
  // part of the public status. busy_jobs is refined by the drift runtime (a session open in the journal, a lost
  // reply waiting for its release, or a job at the provider).
  const OBSERVED_REFUSALS=Object.freeze({drift_observation_missing:'observation_missing',drift_observation_stale:'observation_stale',
    drift_catalogue_changed:'catalogue_changed',drift_capacity_exceeded:'capacity_exceeded',drift_worker_unknown:'worker_unknown',
    drift_release_mismatch:'release_mismatch',drift_runtime_unavailable:'runtime_unavailable',drift_warm_unavailable:'warm_unavailable',
    drift_profile_mismatch:'profile_mismatch',drift_warm_coverage_missing:'warm_coverage_missing'});
  function admissionRefusal(state,status,profileId) {
    if(state.desired.mode==='off') return 'off';
    if(profileId!==state.desired.profileId) return 'profile_changed';
    if(state.drainRequired===true) return 'draining';
    const reason=status.observed.reasonCode;
    if(reason!==null&&Object.hasOwn(OBSERVED_REFUSALS,reason)) return OBSERVED_REFUSALS[reason];
    // The observation does not show this operation applied yet (a command, or workers still stopping).
    if(status.observed.status==='stopping') return 'applying';
    const obs=state.observation;
    if(status.admission.reasonCode==='drift_busy'&&obs) {
      if(obs.busyJobs>0) return 'busy_jobs';
      if(obs.queuedJobs>0) return 'queued_jobs';
      // The endpoint's own worker is starting without any job: the kept-warm worker after workersMin 1 was written.
      return 'worker_starting';
    }
    return 'not_admitting';
  }
  const refused=(error,reason)=>{
    try {Object.defineProperty(error,'driftReason',{value:reason,configurable:true});} catch {}
    return error;
  };
  function warmCost(cmd,now) {
    const duration=cmd.durationSeconds;
    const grant=typeof caps.warmBudget==='function'?caps.warmBudget(cmd,now):caps.warmBudget,endsAtMs=now+duration*1000;
    if(!grant||grant.commandId!==cmd.commandId||grant.expectedRevision!==cmd.expectedRevision||grant.profileId!==cmd.profileId
      ||!id(grant.reservationId)||!integer(grant.limitMicroUsd)||grant.limitMicroUsd<1||!integer(grant.coveredUntilMs)
      ||!integer(grant.rateMicroUsdPerHour)||grant.rateMicroUsdPerHour<1||!integer(grant.quotedAtMs)
      ||!integer(grant.maxQuoteAgeMs)||grant.maxQuoteAgeMs>86400000||!integer(grant.shutdownTailMs)
      ||grant.shutdownTailMs<1||grant.shutdownTailMs>60000||!id(grant.source)
      ||now<grant.quotedAtMs||now-grant.quotedAtMs>grant.maxQuoteAgeMs) fail('drift_warm_budget_unavailable');
    const estimatedMicroUsd=Math.ceil((duration*1000+grant.shutdownTailMs)*grant.rateMicroUsdPerHour/3600000);
    if(!integer(estimatedMicroUsd)||estimatedMicroUsd>grant.limitMicroUsd||endsAtMs+grant.shutdownTailMs>grant.coveredUntilMs) {
      fail('drift_warm_budget_unavailable');
    }
    return {estimatedMicroUsd,source:grant.source,quotedAtMs:grant.quotedAtMs,shutdownTailMs:grant.shutdownTailMs};
  }
  return Object.freeze({
    status:()=>transact(view),
    command:async input=>{
      const cmd=parseMovingDriftCommand(input);
      return transact((state,now)=>{
        if(state.lastCommand?.input?.commandId===cmd.commandId) {
          const previous=state.lastCommand.input;
          // The command is a strict flat scalar DTO; JSONB key order is irrelevant.
          if(Object.keys(cmd).length!==Object.keys(previous).length
            ||Object.keys(cmd).some(key=>!Object.hasOwn(previous,key)||cmd[key]!==previous[key])) fail('drift_command_reused');
          return view(state,now);
        }
        if(cmd.expectedRevision!==state.revision) fail('drift_revision_conflict');
        if(cmd.mode!=='off'&&!catalogue.has(cmd.profileId)) fail('drift_unknown_profile',422);
        if(cmd.mode!=='off'&&!runtimeConnected(state,now)) fail('drift_runtime_unavailable',503);
        if(cmd.mode!=='off'&&caps.requireExecutor&&cmd.profileId!==state.execution.profileId) fail('drift_profile_unavailable');
        if(cmd.mode==='warm'&&!warmAvailable) fail('drift_warm_unavailable');
        const cost=cmd.mode==='warm'?warmCost(cmd,now):emptyCost();
        state.revision++;state.operationId=randomUUID();state.updatedAtMs=now;state.cost=cost;
        state.desired={mode:cmd.mode,profileId:cmd.profileId??null,endsAtMs:cmd.mode==='warm'?now+cmd.durationSeconds*1000:null};
        // Off is sticky until a fresh full drain. A quick Off -> Saving must
        // not hide the revocation from the next executor tick.
        if(caps.requireExecutor&&cmd.mode==='off') state.drainRequired=true;
        state.lastCommand={input:cmd};
        return view(state,now);
      });
    },
    // Internal executor input only. Never expose this method as a browser write.
    observe:async input=>transact((state,now)=>{
      if(caps.requireExecutor) {
        const e=state.execution,t=input?.execution;
        if(!e||e.leaseUntilMs<=now||e.holderId!==t?.holderId||e.fence!==t?.fence
          ||e.catalogueFingerprint!==catalogueFingerprint) fail('drift_executor_stale');
      }
      if(input?.revision!==state.revision||input?.operationId!==state.operationId) fail('drift_revision_conflict');
      if(!integer(input.observedAtMs)||input.observedAtMs>now||now-input.observedAtMs>MAX_AGE
        ||!integer(input.busyJobs)||!integer(input.queuedJobs)||!Array.isArray(input.workers)||input.workers.length>8
        ||!Array.isArray(input.observedProfileIds)||input.observedProfileIds.length!==catalogue.size
        ||new Set(input.observedProfileIds).size!==catalogue.size||input.observedProfileIds.some(id=>!catalogue.has(id))) {
        fail('drift_invalid_observation',422);
      }
      if(state.observation&&input.observedAtMs<state.observation.observedAtMs) fail('drift_stale_observation');
      const workerIds=new Set();
      const workers=input.workers.map(w=>{
        if(!id(w?.id)||workerIds.has(w.id)||!catalogue.has(w.profileId)
          ||!['running','initializing','exited','terminated','unknown'].includes(w.state)
          ||typeof w.gpu!=='string'||w.gpu.length>80
          ||w.releaseDigest!==null&&!hash(w.releaseDigest)||w.bankHash!==null&&!hash(w.bankHash)||typeof w.modelReady!=='boolean'
          ||w.modelReady&&(!hash(w.releaseDigest)||!hash(w.bankHash))) {
          fail('drift_invalid_observation',422);
        }
        workerIds.add(w.id);
        return {id:w.id,profileId:w.profileId,state:w.state,gpu:w.gpu,releaseDigest:w.releaseDigest,bankHash:w.bankHash,modelReady:w.modelReady};
      });
      let applied=null;
      if(input.applied) {
        const a=input.applied;
        // Null is a receipt for the pristine off state only, never an activation fence.
        const initialOff=state.revision===0&&state.operationId===null&&state.desired.mode==='off'
          &&a.revision===0&&a.operationId===null&&a.mode==='off'&&a.profileId===null&&a.workersMin===0&&a.workersMax===1;
        if(!integer(a.revision)||a.revision>state.revision||!id(a.operationId)&&!initialOff
          ||!['off','saving','warm'].includes(a.mode)||!(a.profileId===null&&a.mode==='off'||catalogue.has(a.profileId))
          ||!integer(a.workersMin)||!integer(a.workersMax)) fail('drift_invalid_observation',422);
        applied={revision:a.revision,operationId:a.operationId,mode:a.mode,profileId:a.profileId,workersMin:a.workersMin,workersMax:a.workersMax};
      }
      for(const key of ['providerDeadlineMs','budgetCoveredUntilMs']) {
        if(input[key]!==undefined&&!integer(input[key])) fail('drift_invalid_observation',422);
      }
      state.observation={catalogueFingerprint,observedAtMs:input.observedAtMs,observedProfileIds:[...input.observedProfileIds],workers,busyJobs:input.busyJobs,queuedJobs:input.queuedJobs,applied,
        providerDeadlineMs:input.providerDeadlineMs??null,budgetCoveredUntilMs:input.budgetCoveredUntilMs??null};
      if(caps.requireExecutor) {
        state.execution.observedAtMs=now;
        if(workers.every(w=>['exited','terminated'].includes(w.state))&&input.busyJobs===0&&input.queuedJobs===0) state.drainRequired=false;
      }
      return view(state,now);
    }),
    // All callbacks are SQL-only. A lease never permits provider mutation and
    // an expired owner cannot publish evidence from a delayed read.
    claimExecution:async ({holderId,profileId,leaseMs=60000}={})=>transact((state,now)=>{
      if(!id(holderId)||!catalogue.has(profileId)||!integer(leaseMs)||leaseMs<1000||leaseMs>60000) fail('drift_invalid_configuration',422);
      const previous=state.execution;
      if(previous?.leaseUntilMs>now&&previous.holderId!==holderId) fail('drift_executor_busy');
      const same=previous?.leaseUntilMs>now&&previous.holderId===holderId
        &&previous.catalogueFingerprint===catalogueFingerprint&&previous.profileId===profileId;
      const fence=same?previous.fence:(previous?.fence??0)+1;
      if(!integer(fence)) fail('drift_invalid_state',503);
      state.execution={holderId,profileId,fence,leaseUntilMs:now+leaseMs,catalogueFingerprint,
        observedAtMs:same?previous.observedAtMs:null};
      return {holderId,profileId,fence,revision:state.revision,operationId:state.operationId,
        desired:clone(state.desired),drainRequired:state.drainRequired===true,leaseUntilMs:now+leaseMs,
        autoWarm:state.autoWarm?{untilMs:state.autoWarm.untilMs}:null,serverNowMs:now};
    }),
    // Internal server input only (a seated table or a spoken line). Holds a
    // Saving dealer warm for holdMs from the database clock; never a browser write.
    holdWarm:async({holdMs}={})=>transact((state,now)=>{
      if(!integer(holdMs)||holdMs<1000||holdMs>MOVING_DRIFT_AUTO_WARM_MAX_MS) fail('drift_invalid_configuration',422);
      if(!warmAvailable) return {held:false,started:false,reasonCode:'drift_warm_unavailable'};
      if(state.desired.mode!=='saving'||state.drainRequired===true||!catalogue.has(state.desired.profileId)
        ||!id(state.operationId)) return {held:false,started:false,reasonCode:'drift_auto_warm_not_saving'};
      const started=!state.autoWarm,untilMs=now+holdMs;
      if(started||state.autoWarm.untilMs<untilMs) state.autoWarm={untilMs,operationId:state.operationId};
      return {held:true,started,untilMs:state.autoWarm.untilMs};
    }),
    invalidateExecution:async execution=>transact(state=>{
      if(state.execution?.holderId===execution?.holderId&&state.execution?.fence===execution?.fence
        &&state.revision===execution?.revision&&state.operationId===execution?.operationId) {
        state.execution.observedAtMs=null;state.observation=null;
      }
      return null;
    }),
    guardAdmission:async ({phase,sessionId,endpointId,admission}={})=>transact((state,now)=>{
      const profile=catalogue.get(state.desired.profileId);
      const reject=reason=>{
        const error=driftError('drift_not_admitting');
        // The sub-reason for the engine log: the guard's own reason, and for a closed admission what closes it.
        try {refused(error,reason==='reserve_busy'?admissionRefusal(state,view(state,now),admission?.profileId):reason);} catch {}
        // Pure projection of this exact locked state and DB clock. Never read
        // status again, log under the lock, or attach identities/raw state.
        try {
          const status=view(state,now),execution=state.execution,obs=state.observation,applied=obs?.applied;
          const diagnostic=sanitizeDriftGuardDiagnostic({
            phase:['reserve','current','submit','dispatch'].includes(phase)?phase:'invalid',reason,
            desiredMode:state.desired.mode,drainRequired:state.drainRequired===true,
            observedStatus:status.observed.status,observedReason:status.observed.reasonCode,
            executionAge:driftAgeClass(execution?.observedAtMs,now),observationAge:driftAgeClass(obs?.observedAtMs,now),
            lease:driftLeaseClass(execution?.leaseUntilMs,now),
            revisionMatches:admission?.revision===state.revision,operationMatches:admission?.operationId===state.operationId,
            profileMatches:!!profile&&admission?.profileId===profile.id,
            endpointMatches:!!profile&&admission?.endpointId===profile.endpointId&&endpointId===profile.endpointId,
            catalogueMatches:admission?.catalogueFingerprint===catalogueFingerprint,
            executorFenceMatches:!caps.requireExecutor||admission?.executionFence===execution?.fence,
            appliedRevisionMatches:applied?.revision===state.revision,appliedOperationMatches:applied?.operationId===state.operationId,
            executionIdentityMatches:execution?.catalogueFingerprint===catalogueFingerprint
              &&integer(execution.fence)&&execution.fence>0&&id(execution.holderId),
            observationCatalogueMatches:obs?.catalogueFingerprint===catalogueFingerprint&&Array.isArray(obs.observedProfileIds)
              &&obs.observedProfileIds.length===catalogue.size&&new Set(obs.observedProfileIds).size===catalogue.size
              &&obs.observedProfileIds.every(profileId=>catalogue.has(profileId)),
          });
          if(diagnostic)Object.defineProperty(error,'driftDiagnostic',{value:diagnostic});
        } catch {} // Diagnostics never replace or relax the original rejection.
        throw error;
      };
      // Preserve the original left-to-right guard priority and public error.
      if(!['reserve','current','submit','dispatch'].includes(phase)||!id(sessionId)) reject('invalid_context');
      if(!profile) reject('profile_missing');
      // Warm admits like Saving once the warm capability is configured.
      if(state.desired.mode!=='saving'&&!(state.desired.mode==='warm'&&warmAvailable)) reject('mode_not_saving');
      if(state.drainRequired===true) reject('draining');
      if(!runtimeConnected(state,now)) reject('runtime_unavailable');
      if(admission?.revision!==state.revision) reject('revision_changed');
      if(admission.operationId!==state.operationId) reject('operation_changed');
      if(admission.profileId!==profile.id) reject('profile_changed');
      if(admission.endpointId!==profile.endpointId||endpointId!==profile.endpointId) reject('endpoint_changed');
      if(admission.catalogueFingerprint!==catalogueFingerprint) reject('catalogue_changed');
      if(caps.requireExecutor&&admission.executionFence!==state.execution?.fence) reject('executor_fence_changed');
      const status=view(state,now),applied=state.observation?.applied;
      if(status.observed.status==='unknown') reject('observation_unknown');
      if(status.observed.status==='error') reject('observation_error');
      if(applied?.revision!==state.revision) reject('applied_revision_changed');
      if(applied?.operationId!==state.operationId) reject('applied_operation_changed');
      if(phase==='reserve'&&!status.admission.allowed) reject('reserve_busy');
      return {revision:state.revision,operationId:state.operationId};
    }),
    // Additional admission gate, not a replacement for the existing journal,
    // release/capacity proofs, budget reservation or final beforeCostly recheck.
    authorizeAdmission:async ({revision,profileId}={})=>transact((state,now)=>{
      if(revision!==state.revision) fail('drift_revision_conflict');
      const status=view(state,now);
      if(profileId!==state.desired.profileId||!status.admission.allowed) {
        throw refused(driftError('drift_not_admitting'),admissionRefusal(state,status,profileId));
      }
      return {revision:state.revision,operationId:state.operationId,profileId,
        endpointId:catalogue.get(profileId).endpointId,endsAtMs:state.desired.endsAtMs,
        catalogueFingerprint,executionFence:state.execution?.fence??null};
    })
  });
}
