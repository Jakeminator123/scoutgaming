import { MOVING_BUDGET_MAX_MICRO_USD, movingSpeechCostPolicy, verifyMovingCostPolicy } from './moving-speech-budget.mjs';
import { MOVING_SPEECH_LIMITS } from './moving-speech-limits.mjs';
import { GPU_RESERVATION_WINDOW_MS } from '../../../../packages/presentation/contracts/speech-journal-constants.mjs';
import { MOVING_DRIFT_MAX_PROFILES } from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { createSpeechJournalLease } from '../../../../packages/presentation/server/speech-journal-lease.mjs';
import { createMovingSpeechConnection, verifyMovingWorkerRelease } from './moving-speech-transport.mjs';
import { verifyMovingSpeechBinding } from './moving-speech-binding.mjs';
import { verifyMovingCapacity } from './moving-speech-capacity.mjs';

const terminal = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT']);
const jobPattern = /^[A-Za-z0-9_-]{1,128}$/;
const fail = (code, statusCode = 409) => { throw Object.assign(Error(code), { code, statusCode }); };
// Lost-reply recovery health read; at process start it runs after listen.
export const EXPIRED_HEALTH_MS = 5000;
const positive = (n, max) => Number.isSafeInteger(n) && n > 0 && n <= max;
function bounded(work, signal, ms, code) {
  const deadline = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(ms)]);
  return new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(Error(code), { code, statusCode: 503 }));
    deadline.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => {
      if (deadline.aborted) return abort();
      return work(deadline);
    }).then(resolve, reject).finally(() => deadline.removeEventListener('abort', abort));
    if (deadline.aborted) abort();
  });
}

/** Server-only, one utterance per admitted job. Provider adapter returns
 * submit -> {id}, status -> {status}; it must honor the supplied AbortSignal,
 * never retry a POST; execution stays <=180 seconds, total job TTL <=540 seconds.
 * reserveMicroUsd covers cold start, bank transfer, inference, voice and drain;
 * warmReserveMicroUsd (<= reserveMicroUsd) replaces it when the admission's
 * capacity proof shows the owned worker running. Every released attempt is then
 * settled to its costPolicy estimate (journal.settleMovingSession).
 * budgetId is a stable operator mandate ID, never a per-request/browser value.
 * No policy bootstrap, provider call, timer or acquisition at construction.
 */
export function createMovingSpeechSession({ journal, scope, origin, endpointId, release, provider,
  budgetId, totalBudgetMicroUsd, initialBudgetMicroUsd = totalBudgetMicroUsd, reserveMicroUsd, warmReserveMicroUsd = reserveMicroUsd,
  costPolicy = movingSpeechCostPolicy({}), currentDailyBudgetMicroUsd, holderId,
  workerState, driftControl, foreignEndpointIds = [], lifetimeMs = MOVING_SPEECH_LIMITS.lifetimeMs,
  startupMs = Math.min(MOVING_SPEECH_LIMITS.startupMs, lifetimeMs), idleMs = 15000,
  cleanupMs = 15000, pollMs = 500, connectionFactory = createMovingSpeechConnection,
  log = event => console.warn(JSON.stringify(event)) } = {}) {
  if (!journal || ['reserveMovingSession', 'assertMovingSession', 'listMovingSessions', 'releaseUnsubmittedMovingSession',
    'releaseUnsentMovingSession', 'releaseExpiredSubmissionMovingSession'].some(name => typeof journal[name] !== 'function')
    || typeof log !== 'function'
    || !provider || ['submit', 'cancel', 'status'].some(name => typeof provider[name] !== 'function')
    || typeof release !== 'function' || typeof workerState !== 'function'
    || driftControl !== undefined && (!driftControl || typeof driftControl.pin !== 'function')
    || typeof foreignEndpointIds !== 'function' && (!Array.isArray(foreignEndpointIds) || foreignEndpointIds.length > MOVING_DRIFT_MAX_PROFILES
      || foreignEndpointIds.some(id => typeof id !== 'string' || !id || id === endpointId))
    || !positive(totalBudgetMicroUsd, MOVING_BUDGET_MAX_MICRO_USD) || !positive(reserveMicroUsd, Math.min(totalBudgetMicroUsd,5000000))
    || !positive(initialBudgetMicroUsd, totalBudgetMicroUsd) || !positive(warmReserveMicroUsd, reserveMicroUsd)
    || !positive(currentDailyBudgetMicroUsd, 80000000) || !positive(lifetimeMs, MOVING_SPEECH_LIMITS.lifetimeMs)
    || !positive(startupMs, Math.min(MOVING_SPEECH_LIMITS.startupMs, lifetimeMs))
    || !positive(idleMs, 15000) || !positive(cleanupMs, 30000) || !positive(pollMs, 1000)) fail('invalid_generated_speech_moving_configuration', 422);
  let settlement;
  try { settlement = verifyMovingCostPolicy({ gpuRateMicroUsdPerSecond: costPolicy?.gpuRateMicroUsdPerSecond, minChargeMicroUsd: costPolicy?.minChargeMicroUsd }); }
  catch { fail('invalid_generated_speech_moving_configuration', 422); }
  // One engine-log line when a submission ends without a job and the session becomes uncertain (11 Nov 2026).
  // Production 11 Nov 00:39Z: such a session blocked all speech for 42 minutes and the log could not say what the
  // provider had answered, or whether the POST had been sent at all. stage 'post': the POST itself, with the answer's
  // class (response) and, for an HTTP answer, its status code. stage 'before_post': a check after the submission mark
  // failed, nothing was sent (code names it) and the journal could not release the session as never sent (see
  // reportUnsent), so it is kept as uncertain. Never a body, a header, a URL or a job id.
  const OWN_CODE = /^[a-z][a-z0-9_]{2,80}$/;
  // A submission that was marked but never sent, and released as such (moving_speech_submission_unsent): the code of
  // the check that failed and, when it was the capacity proof before the POST, the counters it was built from (health:
  // running, initializing, throttled; the receipt: started workers listed as running (pods) or still starting, and
  // workersMin). Counters only, never an id.
  const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 1000;
  function reportUnsent({ error, streamId, seen }) {
    try {
      let code;
      try { code = error?.code ?? error?.message; } catch {}
      log({ event: 'moving_speech_submission_unsent', streamId, ...(typeof code === 'string' && OWN_CODE.test(code) ? { code } : {}),
        ...Object.fromEntries(Object.entries(seen ?? {}).filter(([, value]) => count(value))) });
    } catch {}
  }
  function reportUncertain({ error, posted, cancelled, ms, streamId }) {
    try {
      let status, code, name;
      try { status = error?.httpStatus; code = error?.code ?? error?.message; name = error?.name; } catch {}
      const http = Number.isInteger(status) && status >= 100 && status <= 599;
      const response = !posted ? 'not_sent'
        : http ? (status >= 500 ? 'http_5xx' : status >= 400 ? 'http_4xx' : 'http_other')
        : cancelled ? 'cancelled'
        : code === 'generated_speech_moving_submission_unknown' || ['AbortError', 'TimeoutError'].includes(name) ? 'timeout'
        : ['moving_runpod_submission_uncertain', 'moving_runpod_response_invalid'].includes(code) ? 'invalid_reply'
        : 'network';
      log({ event: 'moving_speech_submission_uncertain', streamId, stage: posted ? 'post' : 'before_post', response,
        ...(posted && http ? { status } : {}), ...(typeof code === 'string' && OWN_CODE.test(code) ? { code } : {}),
        ...(Number.isSafeInteger(ms) ? { ms } : {}) });
    } catch {}
  }
  const ownership = createSpeechJournalLease({ journal, resource: 'stream-session', holderId });
  // Another configured dealer's endpoint belongs to that dealer's own recovery.
  // Any other endpoint (retired, unknown) still stays unresolved here. A function is read at each recovery:
  // dealers get endpoints from the project document while the engine runs (speech-startup.mjs).
  const foreignNow = typeof foreignEndpointIds === 'function'
    ? () => { try { const ids = foreignEndpointIds(); return new Set(Array.isArray(ids) ? ids.filter(id => id !== endpointId) : []); } catch { return new Set(); } }
    : (fixed => () => fixed)(new Set(foreignEndpointIds));
  let active = null, deferred = null;
  // Settlement after a release (PR F): the reservation follows the estimated
  // cost. Optional journal operation; a failure (for example an app role without
  // UPDATE on the two budget tables) keeps the full reservation and never changes
  // the release. The log carries amounts, basis and outcome, no session or player id.
  const providerMs = value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? Math.round(value) : undefined;
  async function settle(sessionId, observed) {
    if (typeof journal.settleMovingSession !== 'function') return null;
    try {
      // RunPod's executionTime and delayTime (queue and cold start), both ms, when
      // the provider adapter forwards them; the delay counts only beside an execution time.
      const executionMs = providerMs(observed?.executionTime), delayMs = executionMs === undefined ? undefined : providerMs(observed?.delayTime);
      const result = await journal.settleMovingSession({ sessionId, policy: settlement,
        ...(executionMs === undefined ? {} : { executionMs }), ...(delayMs === undefined ? {} : { delayMs }) });
      try { log({ event: 'moving_speech_budget_settled', budgetId: result.budgetId, beforeMicroUsd: result.beforeMicroUsd,
        afterMicroUsd: result.afterMicroUsd, dayBeforeMicroUsd: result.dayBeforeMicroUsd, dayAfterMicroUsd: result.dayAfterMicroUsd,
        estimateMicroUsd: result.estimateMicroUsd, basis: result.basis, reason: `${result.terminalStatus}/${result.terminalReason}`,
        changed: result.changed, bindingKept: result.bindingKept }); } catch {}
      return result;
    } catch (error) {
      try { log({ event: 'moving_speech_budget_settle_failed', code: typeof error?.code === 'string' ? error.code.slice(0, 100) : 'unknown' }); } catch {}
      return null;
    }
  }
  // A recovery lease (TTL GPU_RESERVATION_WINDOW_MS) never outlives its use: a
  // transient journal error is retried, a persistent one is logged. Never throws.
  async function dropLease() {
    for (let attempt = 1; ; attempt++) {
      try { await ownership.release(); return true; }
      catch { if (attempt >= 3) { try { log({ event: 'moving_speech_recovery_lease_unverified' }); } catch {} return false; } }
      await pause(pollMs);
    }
  }
  // Shared by both no-job releases (#1193 reserved, 8 November lost reply). The
  // lease release has its own step: a committed journal release is recovered
  // even if the lease release fails, and a failed one never keeps the lease.
  async function releaseWithoutJob(sessionId, work) {
    let result;
    try { result = await work(await ownership.get({ recover: true })); }
    catch { await dropLease(); return { kept: { sessionId, reason: 'recovery_unverified' } }; }
    await dropLease();
    await settle(sessionId);
    return { result };
  }
  // A lost POST reply (submission_started/uncertain, no job ID) may have created
  // a job, so it stays unresolved until no job can still exist: the POST starts
  // at most at created + GPU_RESERVATION_WINDOW_MS - idle - jobTtlMs -
  // providerIdleMs (assertSubmissionWindow), and RunPod drops a job jobTtlMs
  // after acceptance whether queued or running. Past created +
  // GPU_RESERVATION_WINDOW_MS (the journal re-checks on its own clock), a fresh
  // health read of this endpoint must show the same drain as confirmWorkerDrained
  // (workers=0, busy=0, available=0) and no job in progress or queue: a started
  // worker may still bill for the lost job. The raw snapshot goes to the journal
  // as evidence. Health is the adapter's serverless /health read, not a
  // management call, bounded by EXPIRED_HEALTH_MS. Any doubt keeps the session.
  const expiredAge = saved => Number.isSafeInteger(saved.createdAt) && Date.now() >= saved.createdAt + GPU_RESERVATION_WINDOW_MS;
  async function releaseExpiredSubmission(saved) {
    const { state } = saved, kept = { sessionId: saved.sessionId, reason: 'submission_unresolved' };
    if (!expiredAge(saved)) return kept;
    let health;
    try { health = await bounded(s => workerState({ signal: s }), undefined, Math.min(cleanupMs, EXPIRED_HEALTH_MS), 'generated_speech_moving_drain_unknown'); }
    catch { return kept; }
    const jobs = health?.raw?.jobs;
    if (health?.workers !== 0 || health.busy !== 0 || health.available !== 0 || jobs?.inProgress !== 0 || jobs?.inQueue !== 0) return kept;
    const proof = { ...health, workerId: saved.workerId };
    const { kept: unverified, result } = await releaseWithoutJob(saved.sessionId,
      lease => journal.releaseExpiredSubmissionMovingSession({ sessionId: saved.sessionId, endpointId, lease, proof }));
    if (unverified) return unverified;
    try { log({ event: 'moving_speech_submission_expired_released', state, evidence: result?.evidence ?? null }); } catch {}
    return null;
  }

  return Object.freeze({
    // Explicit recovery only. Never submits/replays a paid request, refunds a
    // reservation, guesses a job ID or touches an Astrid/foreign-scope session.
    // deferExpiredRelease (process start): the lost-reply health read runs in
    // the background, so it never delays server.listen. The session stays
    // unresolved ('submission_release_deferred') and admission busy until the
    // returned `deferred` promise settles; a later reconcile waits for it.
    async reconcile({ deferExpiredRelease = false } = {}) {
      if (deferred) await deferred;
      if (active) fail('generated_speech_session_busy', 429);
      const operation = {}; active = operation;
      const recovered = [], unresolved = [], later = [];
      let handedOff = false;
      try {
        const foreign = foreignNow();
        for (const saved of await journal.listMovingSessions({ scope })) {
          if (saved.endpointId !== endpointId && foreign.has(saved.endpointId)) continue;
          if (!saved.jobId && saved.state === 'reserved' && saved.endpointId === endpointId) {
            // Never submitted. The recovery lease proves its owner is gone.
            // Review fix (#1193): a failed release never keeps the recovery-only lease, or the next admit renews it
            // and is refused generated_speech_recovery_only. The journal still refuses while the session is open.
            const { kept } = await releaseWithoutJob(saved.sessionId,
              lease => journal.releaseUnsubmittedMovingSession({ sessionId: saved.sessionId, lease }));
            if (kept) unresolved.push(kept); else recovered.push(saved.sessionId);
            continue;
          }
          if (!saved.jobId && ['submission_started', 'submission_uncertain'].includes(saved.state) && saved.endpointId === endpointId) {
            if (deferExpiredRelease && expiredAge(saved)) {
              later.push(saved); unresolved.push({ sessionId: saved.sessionId, reason: 'submission_release_deferred' }); continue;
            }
            const kept = await releaseExpiredSubmission(saved);
            if (kept) unresolved.push(kept); else recovered.push(saved.sessionId);
            continue;
          }
          if (!saved.jobId || saved.endpointId !== endpointId) {
            unresolved.push({ sessionId: saved.sessionId, reason: !saved.jobId ? 'submission_unresolved' : 'endpoint_changed' }); continue;
          }
          const lease = await ownership.get({ recover: true });
          let status;
          try {
            status = (await bounded(s => provider.status({ jobId: saved.jobId, signal: s }), undefined, cleanupMs, 'generated_speech_moving_status_unknown'))?.status;
            if (!terminal.has(status)) {
              await journal.requestCancel({ sessionId: saved.sessionId, jobId: saved.jobId, lease });
              await bounded(s => provider.cancel({ jobId: saved.jobId, signal: s }), undefined, cleanupMs, 'generated_speech_moving_cancel_unknown');
              status = (await bounded(s => provider.status({ jobId: saved.jobId, signal: s }), undefined, cleanupMs, 'generated_speech_moving_status_unknown'))?.status;
            }
            if (!terminal.has(status)) { unresolved.push({ sessionId: saved.sessionId, reason: 'provider_not_terminal' }); continue; }
            const empty = await bounded(s => workerState({ signal: s }), undefined, cleanupMs, 'generated_speech_moving_drain_unknown');
            if (empty?.workers !== 0 || empty.busy !== 0 || empty.available !== 0) { unresolved.push({ sessionId: saved.sessionId, reason: 'worker_not_drained' }); continue; }
            await journal.recordProviderStatus({ sessionId: saved.sessionId, jobId: saved.jobId, lease, status });
            await journal.confirmWorkerDrained({ sessionId: saved.sessionId, lease, proof: { workerId: saved.workerId, ...empty } });
            await ownership.release(); recovered.push(saved.sessionId);
            await settle(saved.sessionId);
          } catch { unresolved.push({ sessionId: saved.sessionId, reason: 'recovery_unverified' }); }
        }
        if (!later.length) return { recovered, unresolved };
        handedOff = true;
        const background = (async () => {
          const result = { recovered: [], unresolved: [] };
          try {
            for (const saved of later) {
              let kept;
              try { kept = await releaseExpiredSubmission(saved); } catch { kept = { sessionId: saved.sessionId, reason: 'recovery_unverified' }; }
              if (kept) { result.unresolved.push(kept); try { log({ event: 'moving_speech_submission_expired_kept', reason: kept.reason }); } catch {} }
              else result.recovered.push(saved.sessionId);
            }
            return result;
          } finally { if (active === operation) active = null; deferred = null; }
        })();
        deferred = background;
        return { recovered, unresolved, deferred: background };
      } finally { if (!handedOff && active === operation) active = null; }
    },
    async admit({ ownerHash, userId, requestId, fingerprint, binding: sourceBinding, mediaReferences,
      projectRevision, beforeCostly, signal, bankDownload, driftAdmission: preparedAdmission } = {}) {
      if (active) fail('generated_speech_session_busy', 429);
      if (typeof beforeCostly !== 'function' || typeof userId !== 'string' || !userId || userId.length > 128
        || (signal !== undefined && !(signal instanceof AbortSignal))
        || driftControl&&preparedAdmission===null) fail('invalid_generated_speech_moving_admission', 422);
      const binding = verifyMovingSpeechBinding({ ...sourceBinding, schemaVersion: 1,
        sessionId: randomBytes(16).toString('hex'), attemptId: randomUUID(), nonce: randomBytes(32).toString('hex') });
      const operation = {}; active = operation;
      let session, connection, submission, acceptedJob, observedJob, finalized, readiness, admittedCapacity, driftAdmission, reserved;
      const life = new AbortController();
      const requestSignal = AbortSignal.any([life.signal, ...(signal ? [signal] : [])]);
      const admittedAtMs = Date.now(), expiresAtMs = admittedAtMs + lifetimeMs;
      // Even a lost submit reply plus the provider TTL must fit the original
      // reservation's UTC coverage. A delayed caller cannot buy a later window.
      const assertSubmissionWindow = () => {
        if (Date.now() + idleMs + MOVING_SPEECH_LIMITS.jobTtlMs + MOVING_SPEECH_LIMITS.providerIdleMs > admittedAtMs + GPU_RESERVATION_WINDOW_MS)
          fail('generated_speech_moving_submission_expired');
      };
      const timer = setTimeout(() => life.abort(), lifetimeMs); timer.unref?.();
      const currentLease = () => ownership.get();
      // Per-phase durations for the runtime's moving_speech_start line (10 Nov 2026): ms only, never ids or values.
      const timings = {}, since = at => Math.max(0, Math.round(performance.now() - at));
      const timed = async (name, work) => { const at = performance.now(); try { return await work(); } finally { timings[name] = since(at); } };
      // The endpoint's health, stamped when it was read: the proof's observedAtMs is that time, as when it was read last.
      const readHealth = signal => Promise.resolve().then(() => workerState({signal})).then(state => ({state, at:Date.now()}));
      function capacityOf(receipt, {state, at}) {
        if (!receipt.capacity) return {state}; // Legacy callers must still prove zero workers.
        const proof={schemaVersion:1,observedAtMs:at,release:receipt,health:state?.raw};
        const verified=verifyMovingCapacity(proof,{endpointId});
        return {state,proof,verified};
      }
      async function guard(phase, guardSignal) {
        await beforeCostly({ phase, signal: guardSignal });
        if (guardSignal.aborted) fail('generated_speech_cancelled');
        const saved = await journal.assertMovingSession({ scope, sessionId: binding.sessionId,
          binding, endpointId, driftAdmission, lease: await currentLease(), ...(acceptedJob ? { jobId: acceptedJob } : {}) });
        return saved;
      }
      // What remains once the journal has released this session as never sent: its settlement, then its lease.
      // Review fix (#1193): the stream-session lease (TTL GPU_RESERVATION_WINDOW_MS) would refuse every other holder
      // generated_speech_lease_busy. A transient journal error is retried; one that persists is reported (false).
      // Once: the finalizer and a submit that failed before its POST (releaseUnsent) may both get here.
      let unsentClosed;
      const closeUnsent = () => unsentClosed ??= (async () => { await settle(binding.sessionId); return dropLease(); })();
      // A marked submission whose POST this process never started (submit): the journal releases it as never
      // submitted, under the lease it was marked with. True once it has (settlement and lease follow); false when the
      // journal did not take it, and the session then stays a marked submission. The release is idempotent, so an
      // answer lost on the way (journal unavailable) is asked for again: a transient error must not cost the lane
      // twelve minutes. Any refusal is final.
      async function releaseUnsent(lease) {
        for (let attempt = 1; ; attempt++) {
          try { await journal.releaseUnsentMovingSession({ sessionId: binding.sessionId, lease }); break; }
          catch (error) {
            let code;
            try { code = error?.code; } catch {}
            if (code !== 'generated_speech_journal_unavailable' || attempt >= 3) return false;
          }
          await pause(pollMs);
        }
        await closeUnsent();
        return true;
      }
      // The failure of a never-sent submission under its own code. Only the wait's own ending carries the POST's
      // label (bounded): the request was cancelled, or the checks before the POST ran out of time.
      const unsentFailure = error => {
        let code;
        try { code = error?.code; } catch {}
        if (code !== 'generated_speech_moving_submission_unknown') return error;
        const own = requestSignal.aborted ? 'generated_speech_cancelled' : 'generated_speech_moving_admission_timeout';
        return Object.assign(Error(own), { code: own, statusCode: requestSignal.aborted ? 409 : 503 });
      };
      async function finalize({ reason, workerConnected = false, cancelSent = false } = {}) {
        if (finalized) return finalized;
        finalized = (async () => {
          clearTimeout(timer); life.abort();
          // A callback/token is already closed by the transport. No terminal
          // inference from timeout, lease expiry, connection EOF or cancel ACK.
          if (!session || !acceptedJob) {
            if (observedJob) {
              try { await bounded(s => provider.cancel({ jobId: observedJob, signal: s }), undefined, cleanupMs, 'generated_speech_moving_cancel_unknown'); }
              catch { /* A lost attach COMMIT still keeps all durable ownership. */ }
            }
            if (!session && ownership.current()) {
              try { await ownership.release(); } catch { /* Lost reserve COMMIT may own an open session. */ }
            }
            // Still 'reserved' in the journal proves no POST; the journal refuses
            // submission_started, which may have reached the provider. (A submit that failed before its POST has
            // released the session itself, releaseUnsent in submit; this release then answers as its own.)
            // Review of #1306: once that release is in (unsentClosed), its outcome is this one. Asking the journal
            // again would need currentLease(), and with the lease already dropped that acquires a new one: the
            // journal refuses its fence (stale fence) and nobody releases it, so every other holder would be refused
            // generated_speech_lease_busy for GPU_RESERVATION_WINDOW_MS. Checked in the same synchronous step as the
            // lease read below, and again after a refusal (the release may have landed meanwhile).
            const unsentResult = async () => await unsentClosed
              ? { released: true, reason: 'not_submitted' } : { released: false, reason: 'lease_release_unverified' };
            if (session && !observedJob) {
              if (unsentClosed) return unsentResult();
              try {
                await journal.releaseUnsubmittedMovingSession({ sessionId: binding.sessionId, lease: await currentLease() });
              } catch { return unsentClosed ? unsentResult() : { released: false, reason: 'submission_unresolved' }; }
              closeUnsent();
              return unsentResult();
            }
            return { released: false, reason: session ? 'submission_unresolved' : 'not_reserved' };
          }
          const began = Date.now(), lease = await currentLease();
          const readStatus = until => bounded(s => provider.status({ jobId: acceptedJob, signal: s }), undefined,
            Math.max(1, until - Date.now()), 'generated_speech_moving_status_unknown');
          async function releaseTerminal(observed) {
            const { status } = observed;
            await journal.recordProviderStatus({ sessionId: binding.sessionId, lease, jobId: acceptedJob, status });
            // One callback, now permanently closed, plus terminal provider
            // status proves this job cannot deliver more frames or PCM.
            await journal.confirmWorkerDrained({ sessionId: binding.sessionId, lease,
              proof: { workerId: session.workerId, workers: 0, busy: 0, available: 0 } });
            await journal.completeRequest({ key: session.key, lease });
            await ownership.release();
            // RunPod's executionTime plus delayTime (ms) when the provider adapter
            // forwards them; otherwise the journal's own bounded span is the estimate.
            await settle(binding.sessionId, observed);
            return { released: true, status };
          }
          async function observe(until) {
            while (Date.now() < until) {
              let observed;
              try { observed = await readStatus(until); }
              catch { return { released: false, reason: 'provider_status_unknown' }; }
              if (terminal.has(observed?.status)) return releaseTerminal(observed);
              if (!['IN_QUEUE', 'IN_PROGRESS'].includes(observed?.status)) return { released: false, reason: 'provider_status_unknown' };
              await pause(Math.min(pollMs, Math.max(1, until - Date.now())));
            }
            return { released: false, reason: 'provider_not_terminal' };
          }
          if (reason === 'complete') return observe(Date.now() + cleanupMs);
          await journal.requestCancel({ sessionId: binding.sessionId, lease, jobId: acceptedJob });
          // 10 Nov 2026: a provider cancel restarts the worker's container, so the next answer downloaded the bank
          // again (342 MB for Maud) before it reloaded the model. A worker that ends its own job keeps the container
          // and the bank on disk; it still closes its engine on an interrupted answer (session.py stop()), so the
          // model reload (~30 s) remains until the worker keeps the engine. A worker that already reads our channel ends its own job on
          // avbryt or on the closed channel, so it first gets selfCancelGraceMs (at most half of cleanupMs) to
          // reach a terminal status. Only that status proves the end, never the worker's own reply. The grace is
          // counted off the observation below, so cleanup never takes longer than before. A worker that has not
          // answered yet (bank download, model start) cannot stop by itself: it is cancelled at once, as before.
          let selfEnded = null, graceMs = null;
          if (workerConnected === true) {
            const graceStart = Date.now(), graceUntil = graceStart
              + Math.min(MOVING_SPEECH_LIMITS.selfCancelGraceMs, Math.floor(cleanupMs / 2));
            while (Date.now() < graceUntil) {
              let observed;
              try { observed = await readStatus(graceUntil); } catch { break; }
              if (terminal.has(observed?.status)) { selfEnded = observed; break; }
              if (!['IN_QUEUE', 'IN_PROGRESS'].includes(observed?.status)) break;
              await pause(Math.min(pollMs, Math.max(1, graceUntil - Date.now())));
            }
            graceMs = Date.now() - graceStart;
          }
          // One engine-log line per interrupted answer with a job: cancel 'worker' means no provider cancel was sent.
          // The result names it too (cancel): the runtime's preload (moving-speech-runtime.mjs) counts the model as
          // loaded only after a job that ended without a provider cancel, which restarts the container.
          const end = result => {
            const cancel = selfEnded ? 'worker' : 'provider';
            try { log({ event: 'moving_speech_session_end', streamId: binding.sessionId,
              reason: ['cancelled', 'disconnected'].includes(reason) ? reason : 'other', avbryt: cancelSent === true,
              cancel, graceMs, status: result.status ?? null,
              outcome: result.released ? 'released' : result.reason, ms: Date.now() - began }); } catch {}
            return { ...result, cancel };
          };
          try {
            if (selfEnded) return end(await releaseTerminal(selfEnded));
            try { await bounded(s => provider.cancel({ jobId: acceptedJob, signal: s }), undefined, cleanupMs, 'generated_speech_moving_cancel_unknown'); }
            catch { /* Status, not cancel acknowledgement, proves terminal. */ }
            return end(await observe(Date.now() + cleanupMs - (graceMs ?? 0)));
          } catch (error) { end({ released: false, reason: 'journal_error' }); throw error; }
        })().finally(() => { if (active === operation) active = null; });
        return finalized;
      }
      try {
        await timed('admitCheckMs', () => bounded(s => beforeCostly({ phase: 'admit', signal: s }), requestSignal, idleMs, 'generated_speech_moving_admission_timeout'));
        // Pin once, before any provider or lease work. Never refresh a prepared
        // attempt into a newer command after an Off/profile/revision change.
        if(driftControl){
          const admission=preparedAdmission===undefined
            ?await bounded(s=>driftControl.pin({endpointId,signal:s}),requestSignal,idleMs,'generated_speech_moving_admission_timeout')
            :preparedAdmission;
          if(!admission||typeof admission!=='object'||Array.isArray(admission))fail('invalid_generated_speech_moving_admission',422);
          driftAdmission=Object.isFrozen(admission)?admission:Object.freeze(structuredClone(admission));
        }
        // Acquire the shared journal fence before observing provider capacity.
        // Different server processes cannot reserve this endpoint concurrently.
        const lease=await timed('leaseMs', currentLease);
        // Latency (10 Nov 2026): the release receipt and the endpoint's health are read side by side, after the fence
        // (as the drift observer reads them); the same checks follow in the same order, the receipt's failure first.
        const capacityAt = performance.now();
        const [receiptRead, healthRead] = await Promise.allSettled([
          bounded(s => release({ signal: s }), requestSignal, idleMs, 'generated_speech_moving_release_timeout'),
          bounded(s => readHealth(s), requestSignal, idleMs, 'generated_speech_moving_drain_unknown')]);
        if (receiptRead.status === 'rejected') throw receiptRead.reason;
        const receipt = receiptRead.value;
        if (verifyMovingWorkerRelease(receipt).endpointId !== endpointId) fail('generated_speech_moving_endpoint_mismatch');
        if (healthRead.status === 'rejected') throw healthRead.reason;
        const capacity = capacityOf(receipt, healthRead.value);
        timings.capacityMs = since(capacityAt);
        admittedCapacity=capacity.verified;
        // A running owned worker (warm capacity proof) skips the cold start, so the
        // attempt reserves the smaller warm amount; anything else reserves cold.
        reserved = admittedCapacity?.mode === 'warm' && warmReserveMicroUsd < reserveMicroUsd
          ? { microUsd: warmReserveMicroUsd, reason: 'warm' } : { microUsd: reserveMicroUsd, reason: 'cold' };
        session = await timed('reserveMs', () => journal.reserveMovingSession({ scope, ownerHash, requestId, fingerprint, binding, mediaReferences,
          projectRevision, budgetId, totalBudgetMicroUsd, initialBudgetMicroUsd, sessionId: binding.sessionId, endpointId,
          lease, driftAdmission, reserveMicroUsd: reserved.microUsd, currentBudgetMicroUsd: currentDailyBudgetMicroUsd, workerState: capacity.state,
          ...(capacity.proof ? {movingCapacity:capacity.proof}:{}) }));
        connection = await connectionFactory({ origin, release: receipt, attestationBinding: binding,
          signal: requestSignal, lifetimeMs, startupMs, idleMs, finalize, chunkAcknowledgements: true,
          authorize: async ({ phase, signal: authSignal }) => {
            await guard(phase, authSignal);
            if (phase !== 'prepare' && !acceptedJob) fail('generated_speech_moving_job_not_accepted');
            return { userId, sessionId: binding.sessionId, endpointId, jobId: acceptedJob,
              // A shared receipt is reused here only if it already lists the started worker.
              ...(phase === 'send' ? { release: await release({ signal: authSignal, requireWorkers: true }) } : {}) };
          } });
      } catch (error) {
        await finalize({ reason: 'admission_failed' });
        throw error;
      }
      const api = {
        sessionId: binding.sessionId, attemptId: binding.attemptId, binding,
        // Admission observed one running worker (capacity proof). Only then may an answer start paid TTS before ready
        // (the runtime also does once its own worker has attested); a cold or legacy admission waits for ready, so a
        // cold start never pays for voice.
        warm: admittedCapacity?.mode === 'warm',
        // The admission's reservation choice, for the runtime's timing line.
        reserveMicroUsd: reserved.microUsd, reserveReason: reserved.reason,
        // Per-phase durations so far (admission, and submit once it ran), for the runtime's start line.
        timings: () => ({ ...timings }),
        callbackUrl: connection.callbackUrl, handleUpgrade: connection.handleUpgrade, closed: connection.closed,
        // runtime.current calls this during voice/output freshness checks. Do
        // not call beforeCostly here: that callback itself reenters runtime.
        async assertCurrent({submissionPhase=false}={}) {
          if(typeof submissionPhase!=='boolean')fail('invalid_generated_speech_journal_input',422);
          requestSignal.throwIfAborted();
          const lease=await currentLease();
          requestSignal.throwIfAborted();
          const saved=await journal.assertMovingSession({scope,sessionId:binding.sessionId,endpointId,lease,binding,
            driftAdmission,submissionPhase,...(acceptedJob?{jobId:acceptedJob}:{})});
          requestSignal.throwIfAborted();return saved;
        },
        submit() {
          if (submission) return submission;
          submission = (async () => {
            // marked (review of #1301): the journal's submission mark is in. A failure from here may follow a POST
            // without being the uncertain code (a lost attach COMMIT after an accepted job, a failed uncertain mark),
            // so it says so (submissionMarked, never enumerable) and the runtime never retries such a preload.
            // Cleared again only when the journal has released the session as never sent (see the failure path).
            let marked = false;
            try {
              assertSubmissionWindow();
              await timed('submitGuardMs', () => bounded(s => guard('submit', s), requestSignal, idleMs, 'generated_speech_moving_admission_timeout'));
              const download = typeof bankDownload === 'function'
                ? await bounded(s => bankDownload({ binding, callbackUrl: connection.callbackUrl, signal: s,
                  sessionSignal: requestSignal, ttlMs: Math.max(1, expiresAtMs - Date.now()) }), requestSignal, idleMs, 'generated_speech_moving_bank_timeout') : bankDownload;
              assertSubmissionWindow();
              const markAt = performance.now();
              const lease = await currentLease();
              await journal.markRequestSubmissionStarted({ key: session.key, lease });
              await journal.markSubmissionStarted({ sessionId: binding.sessionId, endpointId, lease, driftAdmission });
              marked = true;
              timings.submitMarkMs = since(markAt);
              // Exactly one POST. A lost reply/COMMIT remains spent and pinned.
              // posted: set in the same synchronous step that starts the POST, so the failure path below knows
              // whether the failure came before it (nothing was sent) or from it. unsent: that path has taken the
              // failure as "never sent"; the POST can then never start (checked in the same synchronous step).
              // seen: the counters of the capacity proof while it is being verified, for the log line.
              let result, postAt, posted = false, unsent = false, seen = null;
              try {
                result = await bounded(async s => {
                  if (admittedCapacity) {
                    // A fresh health read beside a fresh receipt (10 Nov 2026, latency: side by side, as at admission).
                    // The receipt is always read anew here (maxAgeMs 0), never the admission's and never a shared one
                    // (review of 7 Nov, 46b568385, kept by the review of #1269): an endpoint version or image that
                    // changed after the admission stops the POST. Reading it beside health costs no extra time.
                    const capacityAt = performance.now();
                    const [receipt, health] = await Promise.all([release({signal:s,maxAgeMs:0}), readHealth(s)]);
                    try {
                      const counted = health.state?.raw?.workers, pods = receipt?.capacity?.activePods;
                      seen = { running: counted?.running, initializing: counted?.initializing, throttled: counted?.throttled,
                        ...(Array.isArray(pods) ? { pods: pods.filter(pod => pod?.starting !== true).length,
                          starting: pods.filter(pod => pod?.starting === true).length } : {}),
                        workersMin: receipt?.capacity?.workersMin };
                    } catch {}
                    const fresh=capacityOf(receipt, health);
                    timings.submitCapacityMs = since(capacityAt);
                    if (!fresh.verified || fresh.verified.image !== admittedCapacity.image
                      || fresh.verified.endpointVersion !== admittedCapacity.endpointVersion) fail('generated_speech_moving_capacity_changed');
                    seen = null;
                  }
                  // Recheck both legacy and capacity-proof paths after all slow
                  // preparation. The dispatch guard permits submission_started
                  // only here, under the same durable admission and lease.
                  const checkAt = performance.now();
                  await beforeCostly({phase:'submit',signal:s});
                  s.throwIfAborted();
                  const dispatchLease=await currentLease();
                  await journal.assertMovingSession({scope,sessionId:binding.sessionId,endpointId,lease:dispatchLease,
                    binding,driftAdmission,submissionPhase:true});
                  // No awaited operation may separate the final SQL guard from
                  // starting the provider POST. Lost replies stay spent/pinned.
                  s.throwIfAborted();assertSubmissionWindow();
                  if (unsent) fail('generated_speech_cancelled');
                  timings.submitCheckMs = since(checkAt); postAt = performance.now();
                  posted = true;
                  return provider.submit({ input: { schemaVersion: 1,
                  callbackUrl: connection.callbackUrl, ttlSeconds: MOVING_SPEECH_LIMITS.executionMs / 1000, binding,
                  ...(download ? { bankDownload: download } : {}) }, signal: s }); }, requestSignal, idleMs,
                'generated_speech_moving_submission_unknown');
                timings.runpodPostMs = since(postAt);
                // An answer without a usable job id: reported as such below, then the same uncertain submission as before.
                if (!jobPattern.test(result?.id ?? '')) fail('moving_runpod_submission_uncertain', 503);
              } catch (error) {
                // Marked, but never sent (11 Nov 2026). posted is false, so this process never started the POST, and
                // from here it never will (unsent, and a deadline that ended the wait has already aborted the
                // signal the work checks in its last synchronous step). Production 11 Nov 03:55Z and 04:07Z: the
                // capacity proof above failed while the kept-warm worker started, and the session was kept as a
                // lost reply: twelve minutes without speech for a POST that was never made. The checks stay where
                // they are (the last SQL guard must still be the step before the POST, and moving the capacity
                // proof before the mark would leave every other check here with the same fault); instead the
                // journal takes this process's own statement and releases the session as never submitted
                // (releaseUnsentMovingSession: only under the live paid lease the session was reserved under). The
                // failure then keeps its own code and is not submissionMarked: nothing is left marked. If the
                // journal does not take the release, the session stays what the journal says it is, a marked
                // submission, and is handled as an uncertain one, exactly as before. A process that dies between
                // the mark and the POST never gets here, and its session stays a lost reply for the recovery.
                if (!posted) {
                  unsent = true;
                  if (await releaseUnsent(lease)) {
                    marked = false;
                    const failure = unsentFailure(error);
                    reportUnsent({ error: failure, streamId: binding.sessionId, seen });
                    throw failure;
                  }
                }
                reportUncertain({ error, posted, cancelled: requestSignal.aborted, ms: posted ? since(postAt) : undefined, streamId: binding.sessionId });
                await journal.markSubmissionUncertain({ sessionId: binding.sessionId, lease });
                await journal.failRequest({ key: session.key, lease, safeCode: 'generated_speech_moving_submission_unknown' });
                fail('generated_speech_moving_submission_unknown', 503);
              }
              observedJob = result.id;
              await timed('attachMs', () => journal.attachJob({ sessionId: binding.sessionId, lease, jobId: result.id }));
              acceptedJob = result.id;
              if (requestSignal.aborted) {
                // Cancellation can win while the attach COMMIT is pending.
                // Its earlier finalizer cannot see this late known job ID.
                try { await bounded(s => provider.cancel({ jobId: acceptedJob, signal: s }), undefined, cleanupMs, 'generated_speech_moving_cancel_unknown'); } catch { /* Retain ownership. */ }
                fail('generated_speech_cancelled');
              }
              return Object.freeze({ jobId: acceptedJob, sessionId: binding.sessionId });
            } catch (error) {
              if (marked) try { Object.defineProperty(error, 'submissionMarked', { value: true, configurable: true }); } catch {}
              await connection.cancel(); throw error;
            }
          })();
          return submission;
        },
        ready() {
          if (!readiness) readiness = (async () => {
            await api.submit();
            const monitor = new AbortController();
            const signal = AbortSignal.any([requestSignal, monitor.signal]);
            const ended = new Promise((_, reject) => {
              void (async () => {
                while (!signal.aborted) {
                  // A handler can return a terminal diagnostic before opening
                  // its callback. Observe status only; never retry a paid POST
                  // or expose provider output. Fast callbacks need no read.
                  await pause(pollMs, undefined, { signal });
                  let status;
                  try {
                    status = (await bounded(s => provider.status({ jobId: acceptedJob, signal: s }),
                      signal, idleMs, 'generated_speech_moving_status_unknown'))?.status;
                  } catch (error) {
                    if (signal.aborted) return;
                    // Unknown observations keep the original callback deadlines
                    // and durable reservation; they cannot prove readiness.
                    continue;
                  }
                  if (terminal.has(status)) fail('moving_worker_closed', 503);
                }
              })().catch(error => {
                // Abort belongs to the callback: preserve its original timeout,
                // attestation or cancellation error. Never resolve as ready.
                if (!signal.aborted) reject(error);
              });
            });
            try { return await Promise.race([connection.ready(), ended]); }
            catch (error) { await connection.cancel(); throw error; }
            finally { monitor.abort(); }
          })();
          return readiness;
        },
        async dispatch(input, options) {
          try { await api.ready(); return await connection.dispatch(input, options); }
          catch (error) { input?.cancel?.(); await connection.cancel(); throw error; }
        },
        cancel: connection.cancel,
      };
      return Object.freeze(api);
    },
  });
}
