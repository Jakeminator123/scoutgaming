import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { createRequire } from 'node:module';
import { createRegisteredMovingSpeech, assertMovingSpeechSource } from './moving-speech-bank.mjs';
import { createMovingBankDownloads } from './moving-speech-bank-artifacts.mjs';
import { MOVING_SPEECH_LIMITS } from './moving-speech-limits.mjs';
import { createStreamCheckPacer } from './moving-speech-stream-checks.mjs';
import { MOVING_SPEECH_MAX_PCM_BYTES, movingSpeechPcmFrameCount } from './moving-speech-timing.mjs';
import {createMovingDealReservations,movingDealTransitions,prepareMovingDealPlan,presentationFingerprint,preparedOpeningTakeKey} from './moving-speech-deal-plan.mjs';
import {prepareMovingIdleSource,prepareMovingIdlePlan} from './moving-speech-idle-plan.mjs';
import {SPEECH_PREPARATION_FAILURE_CODES} from '../../../../packages/presentation/contracts/chat-response.mjs';
import { createMovingSpeechRoomRelay } from './moving-speech-room-relay.mjs';
import { createDealerPlaybackCondition } from './dealer-playback-condition.mjs';
import { movingSpeechWarmPolicy, noteMovingSpeechActivity } from './moving-speech-warm-policy.mjs';
const {WebSocketServer,WebSocket}=createRequire(new URL('../../package.json',import.meta.url))('ws');

const digest = value => createHash('sha256').update(value).digest('hex');
/** The admission's phase fields on the moving_speech_start line (10 Nov 2026), in ms; ops/cloud/child-diagnostics.mjs
 * forwards exactly these. Runtime (admitRecord): drainMs (waiting for this dealer's ending attempts), guardMs (asker
 * check and drift admission), voiceMs (profile, voice and its source clip), publicationMs, sourceMs (registry),
 * admitMs and submitMs (the session's two calls), admissionMs (all of admitRecord). Session (moving-speech-session.mjs):
 * admitCheckMs, leaseMs, capacityMs (receipt and health), reserveMs (journal reservation), submitGuardMs, submitMarkMs
 * (lease and the two submission marks), submitCapacityMs, submitCheckMs (last check and SQL guard), runpodPostMs, attachMs. */
export const MOVING_SPEECH_START_PHASES = Object.freeze(['drainMs', 'guardMs', 'voiceMs', 'publicationMs', 'sourceMs',
  'admitMs', 'submitMs', 'admissionMs', 'admitCheckMs', 'leaseMs', 'capacityMs', 'reserveMs', 'submitGuardMs',
  'submitMarkMs', 'submitCapacityMs', 'submitCheckMs', 'runpodPostMs', 'attachMs']);
// Lanes added while running (bank registry) up to this many dealers; the env start keeps its own limit of 8.
export const MOVING_SPEECH_MAX_LANES = 32;
const validLane = lane => typeof lane?.sessions?.admit === 'function'
  && (lane.admissionCheck === undefined || typeof lane.admissionCheck === 'function')
  && (lane.ready === undefined || typeof lane.ready === 'function');
const fail = code => {throw Object.assign(Error(code),{code,statusCode:503});};
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const STREAM_FAILURE_CODES = new Set([
  'moving_speech_cancelled', 'moving_speech_not_authorized', 'moving_speech_transport_consumed',
  'invalid_moving_speech_transport', 'moving_speech_client_backpressure', 'moving_speech_client_closed',
  'moving_speech_invalid_credit', 'moving_speech_credit_timeout', 'moving_speech_consumer_timeout',
  'moving_speech_playback_timeout', 'moving_speech_context_changed', 'moving_deal_changed', 'moving_speech_no_listeners',
  'moving_speech_check_timeout',
  // Rumstalets bevis (moving-speech-evidence.mjs): bordets publicering bytt, dealern pensionerad eller bankklippet arkiverat.
  'moving_speech_publication_changed',
  'generated_speech_profile_changed', 'generated_speech_reference_changed', 'generated_speech_moving_reference_unavailable',
  'generated_speech_cancelled', 'generated_speech_moving_release_timeout', 'generated_speech_moving_endpoint_mismatch',
  'generated_speech_moving_job_not_accepted',
  'moving_worker_release_changed', 'moving_worker_release_unverified', 'moving_worker_release_mismatch',
  'moving_worker_binding_requires_owned_release', 'moving_worker_attestation_mismatch', 'moving_worker_incompatible',
  'moving_worker_plan_padding_mismatch', 'moving_worker_wrong_reply', 'moving_worker_reported_error',
  'moving_worker_empty_result', 'moving_worker_incomplete_result', 'moving_worker_invalid_chunk',
  'moving_worker_wrong_frame', 'moving_worker_expected_binary', 'moving_worker_expected_metadata', 'moving_worker_invalid_json',
  'moving_worker_lifetime_exceeded', 'moving_worker_closed', 'moving_worker_socket_error', 'moving_worker_disconnected',
  'moving_worker_metadata_too_large', 'moving_worker_backpressure', 'moving_worker_concurrent_read',
  'moving_worker_startup_timeout', 'moving_worker_read_timeout', 'moving_worker_not_connected',
  'moving_worker_send_failed', 'moving_worker_write_timeout',
]);
const STREAM_PHASES = new Set(['current', 'ready', 'audio', 'dispatch', 'credit', 'chunk-current', 'chunk-send', 'done', 'played', 'client-message']);

const PREPARATION_FAILURE_CODES = new Set([...SPEECH_PREPARATION_FAILURE_CODES,...STREAM_FAILURE_CODES,'moving_idle_source_mismatch']);
const PREPARATION_PHASES = new Set(['guard','profile-voice','publication','deal-plan','source','admission','submit','worker-ready','current','voice','plan']);

// The original code behind a receipt's allowlisted (often generic) code, when it is an identifier of our own shape:
// moving_*, generated_speech_*, drift_* and (10 Nov 2026) the room chat's stale_round_revision, shared_room_chat_* and
// the like. Read from error.code first, else error.message; nothing else of the error is ever read.
const FAILURE_CAUSE = /^[a-z][a-z0-9_]{2,80}$/;
// Each error property is read once: a getter cannot give the code and the cause different values.
function failureCodes(error, codes) {
  let code = 'moving_speech_unavailable', cause = null;
  try {
    const candidate = error?.code;
    if (typeof candidate === 'string' && FAILURE_CAUSE.test(candidate)) cause = candidate;
    if (codes.has(candidate)) code = candidate;
    else {
      const message = error?.message;
      if (cause === null && typeof message === 'string' && FAILURE_CAUSE.test(message)) cause = message;
      if (codes.has(message)) code = message;
      else if (error?.name === 'AbortError') code = 'moving_speech_cancelled';
    }
  } catch {}
  return {code, cause};
}
// Why the lane did not admit (11 Nov 2026): the drift controller's fixed sub-reason behind drift_not_admitting
// (moving-drift-controller.mjs admissionRefusal, error.driftReason: worker_starting, session_open, off, ...). One of
// our own short identifiers or null; never an id, and only for the engine log.
const FAILURE_DETAIL = /^[a-z][a-z0-9_]{2,40}$/;
export function movingSpeechFailureDetail(error) {
  try {
    const detail = error?.driftReason;
    return typeof detail === 'string' && FAILURE_DETAIL.test(detail) ? detail : null;
  } catch { return null; }
}

/** Server-only receipts. Never copy exception details or arbitrary correlation fields. cause (10 Nov 2026, the
 * preparation receipt too): the original code when it matches FAILURE_CAUSE, else null; it goes to the engine log
 * only, never to a browser. detail (11 Nov 2026, the preparation receipt only, and only when there is one): why the
 * lane did not admit (movingSpeechFailureDetail). */
export function movingSpeechFailureReceipt({error, phase, streamId, requestId}) {
  const {code, cause} = failureCodes(error, STREAM_FAILURE_CODES);
  return {event:'moving_speech_stream_interrupted', code, cause,
    phase:STREAM_PHASES.has(phase) ? phase : 'unknown',
    streamId:typeof streamId === 'string' && streamId.length === 32 && /^[a-f0-9]{32}$/.test(streamId) ? streamId : null,
    requestId:typeof requestId === 'string' && ID.test(requestId) && requestId.trim() === requestId ? requestId : null};
}
export function movingSpeechPreparationFailureReceipt({error, phase, streamId, requestId}) {
  const {code, cause} = failureCodes(error, PREPARATION_FAILURE_CODES), detail = movingSpeechFailureDetail(error);
  return {event:'moving_speech_preparation_failed',code,cause,...(detail ? {detail} : {}),
    phase:PREPARATION_PHASES.has(phase) ? phase : 'unknown',
    streamId:typeof streamId === 'string' && streamId.length === 32 && /^[a-f0-9]{32}$/.test(streamId) ? streamId : null,
    requestId:typeof requestId === 'string' && ID.test(requestId) && requestId.trim() === requestId ? requestId : null};
}
// One line per answer when its GPU stream ends, complete or interrupted (10 Nov 2026): chunks and frames received,
// ms from dispatch to the first chunk and in total, the longest and mean gap between received chunks, and per check
// phase (transport transfer/output, runtime current) how many checks finished and the longest. Counts and ms only;
// never text, tickets, keys or addresses. A sink failure never changes the answer.
const TIMED_CHECKS = ['transfer', 'output', 'current'];
function createStreamTiming(record, sink) {
  const startedAt = performance.now(), checks = new Map(TIMED_CHECKS.map(phase => [phase, {count:0, maxMs:0}]));
  const ms = value => Math.max(0, Math.round(value));
  let chunks = 0, frames = 0, firstChunkMs = null, lastAt = null, maxGap = 0, gaps = 0, ended = false;
  return Object.freeze({
    chunk(count) {
      const at = performance.now();
      if (lastAt === null) firstChunkMs = ms(at - startedAt);
      else {maxGap = Math.max(maxGap, at - lastAt); gaps += at - lastAt;}
      lastAt = at; chunks++; frames += Number.isSafeInteger(count) && count > 0 ? count : 0;
    },
    check(phase, durationMs) {
      const entry = checks.get(phase);
      if (!entry || !Number.isFinite(durationMs)) return;
      entry.count++; entry.maxMs = Math.max(entry.maxMs, ms(durationMs));
    },
    end(outcome) {
      if (ended) return;
      ended = true;
      try {
        const phases = Object.fromEntries(TIMED_CHECKS.flatMap(phase => {
          const {count, maxMs} = checks.get(phase);
          return [[phase + 'Checks', count], [phase + 'MaxMs', count ? maxMs : null]];
        }));
        const receipt = {event:'moving_speech_stream_timing',
          streamId:typeof record.id === 'string' && /^[a-f0-9]{32}$/.test(record.id) ? record.id : null,
          dealerId:typeof record.dealerId === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(record.dealerId) ? record.dealerId : null,
          room:record.room === true, outcome, chunks, frames, firstChunkMs, totalMs:ms(performance.now() - startedAt),
          maxGapMs:chunks > 1 ? ms(maxGap) : null, meanGapMs:chunks > 1 ? ms(gaps / (chunks - 1)) : null, ...phases};
        Promise.resolve(sink(receipt)).catch(() => {});
      } catch {}
    },
  });
}
const same = (a,b) => typeof a === 'string' && typeof b === 'string'
  && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const publicPlan = plan => JSON.parse(JSON.stringify(plan));
const TRANSPORT_MS = 45000;
// A background chunk check gets as long as the transport gives one chunk's consumer (session idleMs).
const CHUNK_CHECK_MS = 15000;
// A prewarmed job (admitted and submitted while the model answers) waits at most this long for its text.
// The Director's text budget is 20 s; the worker's start wait after bind is 60 s (session.py START_WAIT_SECONDS).
const PREWARM_ADOPT_MS = 45000;
// A new question first lets this dealer's cancelled attempts finish their journal cleanup (session cleanupMs 15 s),
// so the one-attempt-per-dealer rule (generated_speech_session_busy) does not refuse the next prewarm.
const DRAIN_WAIT_MS = 20000;
// Spent prewarm markers (8 Nov 2026 review): only expired markers are evicted. A live marker that went missing made
// the question reuse its spent journal key and the answer silently became text-only. No size cap: each marker lives
// PREWARM_ADOPT_MS and every prewarm is one admitted, journalled GPU attempt, so the map stays small.
// The fallback attempt's journal key: always a valid ID (at most 115 characters), deterministic per request id.
// requestId + ':p' was refused for a 127-128 character request id and the fallback silently reused the spent key.
const movingFallbackRequestId = requestId => requestId.slice(0, 80) + ':p:' + digest(requestId).slice(0, 32);
// PR E: the opening line's later render (its seats changed) is a new attempt under its own key, never the first one's.
const movingRenderRequestId = (requestId, n) => requestId.slice(0, 80) + ':r' + n + ':' + digest(requestId).slice(0, 24);
const idlePlaybackMs = record => Math.ceil(record.sequence.frames.length * 1000 / 24) + 5000;
// A room answer whose descriptor is out (state pumping) belongs to the table: no check runs the asker's freshness
// (record.beforeCostly) any more. The asker's own ticket keeps its check (broadcast issue in finishRecord).
const tableOwned = record => record.room === true && record.state === 'pumping';
// PR E: the shared table's opening line (shared-room-opening-line.mjs) belongs to the room, not to a player: one owner
// per room for the journal key and cancellation. Budget, admission and journal are the dealer's, as for every answer.
const openingOwner = roomId => 'room-opening:' + roomId;
// B (10 Nov 2026): a preload (see preload below) belongs to the dealer until a question takes it over; no player's
// cancellation (cancelOwner, cancelPlayer) ever names this owner.
const preloadOwner = dealerId => 'preload:' + dealerId;
// The engine log's moving_speech_preload line (mode started, ready, adopted, kept, skipped or failed): the dealer, ms
// and our own identifiers; never an id or a room. ops/cloud/child-diagnostics.mjs forwards exactly these fields.
// attempt (11 Nov 2026): which retry of the warm period this is (absent for the first try); detail: why the lane did
// not admit (movingSpeechFailureDetail).
const PRELOAD_DEALER = /^[a-z][a-z0-9-]{0,39}$/, PRELOAD_CODE = /^[a-z][a-z0-9_]{2,63}$/;
// A (11 Nov 2026): a preload refused before anything was paid or sent is asked for again during its warm period (the
// drift executor counts and spaces the retries, moving-drift-executor.mjs). Only these phases: the guard and the
// admission end before the one POST, and a submit that failed before the journal's submission mark never started it
// (moving-speech-session.mjs submit: every failure of the POST itself is generated_speech_moving_submission_unknown,
// and every failure that leaves the mark in the journal is submissionMarked; a check that failed after the mark but
// before the POST is released there as never sent and arrives under its own code, unmarked, so it is asked for again
// like any other refusal). An uncertain submission is never retried blindly, an exhausted budget
// would only be refused again, and a cancelled preload was stopped by the dealer itself (drift Off, shutdown).
const PRELOAD_RETRY_PHASES = new Set(['guard', 'admission', 'submit']);
const PRELOAD_NO_RETRY = new Set(['generated_speech_moving_submission_unknown', 'generated_speech_total_budget_exhausted',
  'generated_speech_daily_budget_exhausted', 'moving_speech_cancelled', 'generated_speech_cancelled']);
// Review of #1301: a submit that failed after the journal's submission mark may have sent its job whatever its code (a
// lost attach COMMIT after an accepted POST carries the journal's own code); the session marks such a failure.
const submissionMarked = error => {
  try { return Object.getOwnPropertyDescriptor(error, 'submissionMarked')?.value === true; } catch { return false; }
};
// The relay's bound on one broadcast's playback (moving-speech-room-relay.mjs).
const RELAY_PLAYBACK_MS = 47000;
// Settles as the promise does, or rejects with the signal's reason once it aborts (the promise itself keeps running).
const orAborted = (promise, signal) => !signal ? promise : new Promise((resolve, rejectWait) => {
  const abort = () => rejectWait(signal.reason ?? Object.assign(Error('moving_speech_cancelled'), {code:'moving_speech_cancelled'}));
  signal.addEventListener('abort', abort, {once:true});
  promise.then(resolve, rejectWait).finally(() => signal.removeEventListener('abort', abort));
  if (signal.aborted) abort();
});

/** Opt-in moving path, one lane per dealer with a verified bank: its own
 * sessions (endpoint), drift admission and bank capabilities. A dealer without
 * a lane is unsupported. The existing chat/Director still selects exact text.
 * All authorities and paid work stay here; the browser gets one spent ticket.
 * Idle speech follows the publication's own baseline with exact source frames.
 * readEvidence(context, mediaId, bank, {signal}) reads the publication for that bank. A room answer brings its
 * own reader through forContext (evidence); its result may name the clips with its own publicVideo.
 * readBankEvidence(bank, {signal}), optional: the bank's own registry rows and the project revision without any
 * table's publication ({projectRevision, mediaReferences}, moving-speech-evidence.mjs movingBankEvidence). Only a
 * preload uses it (it has no table); without it no preload is started. onPreload: its engine-log line. */
export function createMovingSpeechRuntime({server, origin, workerOrigin = origin, ticketSecret, lanes, releaseSha256,
  dealerRuntime, resolveOwner, readEvidence, readBankEvidence, readRegistry, readRest, bankRead,
  bankOptions, readPresentation, publicVideo, now = Date.now, connectionMs = 15000,
  streamCheckIntervalMs = MOVING_SPEECH_LIMITS.streamCheckIntervalMs,
  onStreamFailure = receipt => console.warn(JSON.stringify(receipt)),
  onStreamTiming = receipt => console.info(JSON.stringify(receipt)),
  onPreparationFailure = receipt => console.warn(JSON.stringify(receipt)),
  onPreload = event => console.info(JSON.stringify(event)),
  onCleanupError = () => console.warn(JSON.stringify({event:'moving_speech_cleanup_requires_recovery'}))} = {}) {
  if (!server || typeof ticketSecret !== 'string' || ticketSecret.length < 32
    || !/^[a-f0-9]{64}$/.test(releaseSha256 ?? '') || !Array.isArray(lanes) || lanes.length > 8
    || lanes.some(lane => !validLane(lane))
    || !Number.isSafeInteger(streamCheckIntervalMs) || streamCheckIntervalMs < 0 || streamCheckIntervalMs > 60000
    || typeof onStreamTiming !== 'function' || typeof onPreload !== 'function'
    || readBankEvidence !== undefined && typeof readBankEvidence !== 'function'
    || typeof dealerRuntime?.prepareMoving !== 'function' || [resolveOwner,readEvidence,readRegistry,readRest].some(fn=>typeof fn !== 'function')) fail('moving_speech_configuration');
  // Each bank is validated by its downloads; its source set names the dealer.
  // ready(): false until the lane's bank archive is verified (speech-startup); that dealer is unsupported until then.
  const laneOf = ({bank,sessions,admissionCheck,ready = () => true}) => {
    const downloads = createMovingBankDownloads({origin:workerOrigin,bank,read:bankRead,options:bankOptions,now});
    return Object.freeze({bank,sessions,admissionCheck,ready,downloads});
  };
  const dealers = new Map(lanes.map(lane => [lane.bank.sourceSet.dealerId,laneOf(lane)]));
  if (dealers.size !== lanes.length) fail('moving_speech_configuration');
  // A replaced or removed lane (bank registry, speech-startup.mjs): attempts that already hold it (record.lane)
  // finish on it, and its bank capabilities are served until they can no longer be valid.
  const retired = new Set();
  function retire(lane) {
    retired.add(lane);
    const timer=setTimeout(()=>{retired.delete(lane);lane.downloads.close();},MOVING_SPEECH_LIMITS.lifetimeMs);timer.unref?.();
  }
  // warm: dealerId -> one prewarmed attempt (A, 7 Nov 2026). Its record is in pending until a prepare adopts or discards it.
  const records = new Map(), pending = new Set(), warm = new Map();
  // B (10 Nov 2026), see preload below. preloads: dealerId -> the one preload in flight. loaded: dealerId -> true
  // while a job of this dealer has ended with its worker attested (the model loaded) and without a provider cancel
  // since the worker was last seen down; a provider cancel, an unverified release, a new bank or an observation
  // without any worker (the drift executor, through the warm policy) clears it.
  // awaited: dealers whose preload waits for their bank's verification (logged once per wait).
  const preloads = new Map(), loaded = new Map(), awaited = new Set();
  const reportPreload = (mode, dealerId, fields = {}) => {
    try {
      const event = {event:'moving_speech_preload', dealerId:typeof dealerId === 'string' && PRELOAD_DEALER.test(dealerId) ? dealerId : null, mode};
      if (Number.isFinite(fields.ms)) event.ms = Math.max(0, Math.round(fields.ms));
      for (const key of ['reason', 'code', 'detail']) if (typeof fields[key] === 'string' && PRELOAD_CODE.test(fields[key])) event[key] = fields[key];
      if (Number.isSafeInteger(fields.attempt) && fields.attempt > 0 && fields.attempt <= 1000) event.attempt = fields.attempt;
      Promise.resolve(onPreload(event)).catch(() => {});
    } catch {}
  };
  // What one ended attempt says about the dealer's worker. Never submitted: nothing. Otherwise the model is known to be
  // loaded only when the worker had attested and the job ended by itself (complete, or the worker's own end within
  // the grace, moving-speech-session.mjs finalize); a provider cancel restarts the container.
  function noteWorker(record, result) {
    if (!record.session || !record.readying || result?.reason === 'not_submitted') return;
    if (record.workerReady === true && result?.released === true && result.cancel !== 'provider') loaded.set(record.dealerId, true);
    else loaded.delete(record.dealerId);
  }
  // PR E: descriptor -> the opening line's take key and cue, for the opening port's answer.
  const opened = new WeakMap();
  // A prewarm that reached the journal and then stopped unused: its question's fallback is a new attempt (own key).
  const spent = new Map(), spentKey = record => JSON.stringify([record.dealerId, digest(record.owner), record.requestId]);
  // Never evicts a live marker. Insertion order is expiry order (a re-marked key moves to the end), so the sweep
  // stops at the first live marker instead of scanning the whole map.
  function markSpent(record) {
    for(const [key,until] of spent){if(until>now())break;spent.delete(key);}
    const key=spentKey(record);spent.delete(key);spent.set(key,now()+PREWARM_ADOPT_MS);
  }
  // Timing marks for the chat's timing line: durations only, never text or ids. A caller's sink never fails speech.
  const since = record => Math.max(0, Math.round(performance.now() - record.startedAt));
  const mark = (record, stage, ms) => { try { if (!record.discarded && typeof record.onTiming === 'function') record.onTiming(stage, ms); } catch {} };
  // Warm worker (9 Nov 2026): one line per spoken answer, from the finished text to its first mouth frame.
  // workerState: warm = admission saw a running worker (kept warm or still idle), ready = this answer's own worker had
  // attested before the text, cold = it waited for a cold start. Durations, dealer and kind only; never text or ids.
  // 10 Nov 2026: plus the admission's phases (MOVING_SPEECH_START_PHASES, ms each; a phase that did not run is absent):
  // the runtime's own (drain, guard, voice, publication, source, admit, submit, admission in total) and the session's
  // (admitCheck, lease, capacity, reserve, submitGuard, submitMark, submitCapacity, submitCheck, runpodPost, attach).
  const firstFrame = record => {
    if (record.firstFrame) return;
    record.firstFrame = true; mark(record, 'first_frame_ms', since(record));
    try {
      let sessionPhases = {};
      try { sessionPhases = record.session?.timings?.() ?? {}; } catch {}
      const phases = {...sessionPhases, ...record.phases};
      console.info(JSON.stringify({event:'moving_speech_start', dealerId:record.dealerId, room:record.room === true,
        workerState:record.workerStateAtText ?? 'cold', warmHit:record.adopted === true,
        textToFirstFrameMs:Number.isFinite(record.textAt) ? Math.max(0, Math.round(performance.now() - record.textAt)) : null,
        ...Object.fromEntries(MOVING_SPEECH_START_PHASES.filter(key => Number.isSafeInteger(phases[key]) && phases[key] >= 0).map(key => [key, phases[key]]))}));
    } catch {}
  };
  // PR 4: a room answer is one GPU session with one buffer that every listener at the table reads (room relay).
  const relay = createMovingSpeechRoomRelay({ticketSecret,resolveOwner,now,ticketMs:connectionMs,lifetimeMs:connectionMs+TRANSPORT_MS});
  const deals=createMovingDealReservations({now});
  const wss = new WebSocketServer({noServer:true,maxPayload:2048,perMessageDeflate:false,
    handleProtocols: protocols=>protocols.has('moving-v1') ? 'moving-v1' : false});
  let closing = false;
  const sign = body => createHmac('sha256',ticketSecret).update(body).digest('base64url');
  const reject = socket => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  function releaseProducer(record) {
    return record.released ??= (async()=>{
      record.download?.revoke(); record.pcm?.fill(0); record.input?.cancel();
      return await record.session?.cancel();
    })();
  }
  async function cancel(record) {
    if (record.cancelled) return record.cancelled;
    // Publish the promise before abort/close callbacks can re-enter cleanup.
    // An uncertain provider/journal result retains its durable reservation for
    // reconciliation, but must never crash the product server on disconnect.
    record.cancelled = Promise.resolve().then(async()=>{
      record.controller.abort(); clearTimeout(record.timer); clearTimeout(record.warmTimer);
      if (warm.get(record.dealerId)?.record === record) warm.delete(record.dealerId);
      if (!record.delivered) record.ws?.terminate();
      if (!record.delivered) record.broadcast?.fail();
      if(record.prewarm&&!record.adopted)record.reservation?.release();else record.reservation?.finish();
      const result=await releaseProducer(record);
      noteWorker(record,result);
      return result;
    }).catch(()=>{
      try {onCleanupError();} catch {}
      if(record.session)loaded.delete(record.dealerId);
      return {cancelled:false,recoveryRequired:true};
    }).finally(()=>{records.delete(record.id);pending.delete(record);
      record.preloadEntry?.remove();
      // A line's end holds its dealer warm for another hold period (moving-speech-warm-policy.mjs). An opening line
      // (PR E) only once it was played: a line nobody heard never extends the hold. A preload is no line at all.
      if(record.admitting&&!record.preload&&(!record.opening||record.heard))noteMovingSpeechActivity(record.dealerId,'speech');
      if(record.prewarm&&!record.adopted&&record.admitting)markSpent(record);
      if(!record.prewarm||record.adopted)mark(record,'speech_end_ms',since(record));});
    return record.cancelled;
  }
  // asker:false (room pump only): the answer belongs to the table, not to the asker, so the asker's own chat freshness
  // is not checked per chunk. Session, voice profile and publication evidence (the dealer's freshness) still are.
  // 10 Nov 2026: a room answer whose descriptor is out (pumping) is the table's for every check, so the session's
  // transport checks (admit beforeCostly) and the voice's assertFresh (admitRecord) skip the asker as well. Before,
  // voice.assertFresh ran the asker's check inside asker:false, and a seat released or a new round cut the table off.
  // Latency (10 Nov 2026): the checks below are independent reads (the asker, the journal, the voice profile and its
  // source, the deal, the publication). They used to run one after another, 0.8-1.3 s per check in production, and
  // an answer passes about ten of them before its first frame. They now run side by side; every one must pass, and the
  // first failure in this order is the check's error, as before. A failed check may let the reads after it finish.
  async function current(record,{checkSession=true,submissionPhase=false,asker=true}={}) {
    record.signal.throwIfAborted();
    const {bank} = record.lane, step = work => Promise.resolve().then(work);
    const results = await Promise.allSettled([
      step(()=>asker&&!tableOwned(record)?record.beforeCostly():undefined),
      step(()=>checkSession&&!record.produced?record.session?.assertCurrent?.({submissionPhase}):undefined),
      step(()=>record.voice.assertFresh()),
      step(async()=>{
        if(record.deal&&record.openingPlan){
          // PR E: the room's opening line holds while the table still deals the plan it was rendered for.
          record.openingPlan.reservation.assertCurrent();
        }else if(record.deal){
          record.reservation.assertCurrent();
          const receipt=await readPresentation(record.playerId);
          if(!receipt||presentationFingerprint(receipt)!==record.deal.fingerprint)fail('moving_deal_changed');
        }
      }),
      step(()=>evidenceFor(record,bank)),
    ]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const evidence = results[4].value;
    if (evidence.projectRevision !== record.evidence.projectRevision
      || JSON.stringify(evidence.mediaReferences) !== JSON.stringify(record.evidence.mediaReferences)) fail('moving_speech_context_changed');
    if(record.idle&&prepareMovingIdleSource({frozenContext:evidence.frozenContext,sourceSet:bank.sourceSet,
      publicVideo:evidence.publicVideo??(id=>publicVideo(evidence.frozenContext,id))}).fingerprint!==record.idle.fingerprint)fail('moving_speech_context_changed');
    record.signal.throwIfAborted();
    // A newer committed deal may replace the reservation during either read.
    // Keep this final check synchronous after every awaited freshness check.
    if(record.deal)(record.openingPlan?.reservation??record.reservation).assertCurrent();
    return evidence;
  }
  async function owner(record,req) {
    if (!same(await resolveOwner(req,record.playerId),record.owner)) fail('moving_speech_owner_changed');
    try {await current(record);} catch(error) {await cancel(record);throw error;}
  }
  function send(ws,value,binary=false) {
    return new Promise((resolve,rejectSend)=>{
      if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount + Buffer.byteLength(value) > 4*1024*1024) return rejectSend(Error('moving_speech_client_backpressure'));
      ws.send(value,{binary},error=>error ? rejectSend(Error('moving_speech_client_closed')) : resolve());
    });
  }
  function readyMessage(record) {
    const {bank} = record.lane;
    const {videoId,sha256,fps,frameCount,width,height,bytes} = bank.sourceSet.clips.find(c=>c.videoId===bank.sourceSet.rest.videoId);
    return JSON.stringify({t:'ready',protocol:1,id:record.id,attemptId:record.binding.attemptId,nonce:record.binding.nonce,
      plan:publicPlan(record.input.plan),rest:{videoId,sha256,fps,frameCount,width,height,bytes,sourceFrame:bank.sourceSet.rest.frame,url:`/api/moving-speech/${record.id}/rest`},
      ...(record.sequence?{sequence:record.sequence}:{}),
      audio:{format:'s16le',sampleRate:24000,channels:1,byteLength:record.pcm.length}});
  }
  // Resolves after ms or once the record is aborted.
  const pause=(record,ms)=>new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);record.signal.removeEventListener('abort',done);resolve();};
    const timer=setTimeout(done,ms);record.signal.addEventListener('abort',done,{once:true});
    if(record.signal.aborted)done();
  });
  // Someone can hear the room answer. An opening line (PR E) is rendered before the start that hands out its tickets:
  // until the first listener has a ticket it needs none (its plan reservation and timer bound it), afterwards as any
  // room answer. strict: only a real listener or ticket counts (the wait before the end).
  // Förbuffring (11 Nov 2026): tickets handed out before the start (forRoomOpening buffer) only let a browser buffer the
  // line. Until the start has handed out its own (openingStarted) such a ticket or its listener decides nothing here:
  // the line renders to its end, waits for the start and is ended by the same reasons as before.
  const heard=(record,strict=false)=>{
    if(record.opening&&!record.openingStarted)return !strict;
    if(record.broadcast.listened()){record.heard=true;return true;}
    return !strict&&Boolean(record.opening)&&!record.heard;
  };
  // Per-chunk freshness (10 Nov 2026): the first chunk waits for current(); later chunks run it in the background,
  // at most one at a time and the next no sooner than streamCheckIntervalMs after the previous one, so the checks
  // no longer set the stream's pace (2-4 s per 12 frames). A failed check is reported at once (phase chunk-current,
  // its own code) and ends the answer: the record's abort cancels the worker (avbryt) and the stream's own catch
  // tells the browser. The final chunk waits for a running check, so none outlives the producer's journal lease.
  // An abort is never this check's own finding: the answer or its session is already ending for another reason.
  // A check still running after CHUNK_CHECK_MS fails as moving_speech_check_timeout.
  const chunkChecks=(record,timing,report)=>createStreamCheckPacer({intervalMs:streamCheckIntervalMs,timeoutMs:CHUNK_CHECK_MS,
    onCheck:timing.check,onFailure:error=>{
      if(record.signal.aborted||error?.name==='AbortError')return false;
      report(error,'chunk-current');record.controller.abort();return true;
    }});
  const lastChunk=(record,meta)=>meta.fran+meta.rutor.length>=record.input.plan.timeline.length;
  // The deal or opening plan an answer was rendered for, in memory and synchronous: still checked on every chunk.
  const dealHeld=record=>{if(record.deal)(record.openingPlan?.reservation??record.reservation).assertCurrent();};
  // Dispatch with the per-chunk freshness above (fresh() in onChunk) and one timing line when the stream ends.
  // signal: the transport's own (its third onChunk argument). A transport that ended while this chunk waited for the
  // browser's credit or its check sends no more chunks (review of #1262). checkedAt (10 Nov 2026, latency): when the
  // transport's last passed check started. That check is the session's guard: beforeCostly (current without the
  // session read, asker skipped for a pumping room answer as here) plus the journal's assertMovingSession, so it holds
  // everything current(record,freshness) reads. Within streamCheckIntervalMs it stands in for the first chunk's
  // current (0.8 s in production); dealHeld still runs on every chunk and later checks run in the background.
  // finishing (review of #1268): once the last chunk has gone out, the transport waits for the worker's done and runs
  // the session's finalize inside dispatch (the provider's terminal status, up to cleanupMs). The session answers every
  // admission busy until then, while the record is neither cancelled nor released. record.finishing settles when
  // dispatch has returned: a new question's prewarm is not refused beside such an answer but waits for it (drained).
  async function streamed(record,report,freshness,onChunk) {
    const timing=createStreamTiming(record,onStreamTiming),checks=chunkChecks(record,timing,report);
    let complete=false,dispatched;
    const ended=new Promise(resolve=>{dispatched=resolve;});
    try {
      await record.session.dispatch(record.input,{onCheck:timing.check,onChunk:async (meta,bytes,{signal,checkedAt}={})=>{
        timing.chunk(meta.rutor.length);
        const last=lastChunk(record,meta);
        await onChunk(meta,bytes,async()=>{
          signal?.throwIfAborted();
          await checks.tick('current',()=>current(record,freshness),{last,passedAt:checkedAt});
          signal?.throwIfAborted();
        });
        if(last)record.finishing??=ended;
      }}).finally(dispatched);
      await checks.settle(); complete=true;
    } finally {timing.end(complete?'complete':'interrupted');}
  }
  // Room answer: the worker streams into the relay at once, never waiting for a listener's credit. Every chunk
  // passes the dealer's freshness (session, voice, publication) through the checks above, however many listeners
  // read it; no check here runs the asker's (tableOwned), so the asker leaving the table, a released seat or a new
  // round does not end it for the others. Nobody listening and no ticket left to redeem stops the GPU at the next chunk.
  async function pump(record) {
    const broadcast=record.broadcast;let phase='dispatch',reported=false;
    const report=(error,failurePhase=phase)=>{
      if(reported)return;
      reported=true;
      try {Promise.resolve(onStreamFailure(movingSpeechFailureReceipt({error,phase:failurePhase,streamId:record.id,requestId:record.requestId}))).catch(()=>{});} catch {}
    };
    try {
      await streamed(record,report,{asker:false},async (meta,bytes,fresh)=>{
        phase='chunk-current'; if(!heard(record))fail('moving_speech_no_listeners'); dealHeld(record); await fresh();
        phase='chunk-send'; if(!broadcast.push([[JSON.stringify(meta),false],[bytes,true]],meta.rutor.length))fail('moving_speech_cancelled');
        firstFrame(record);
        phase='dispatch';
      });
      // The completed producer has released its journal lease. Playback keeps
      // voice/publication freshness and cancellation, never that spent lease.
      record.produced=true; await releaseProducer(record);
      await current(record,{asker:false});
      phase='done';
      // PR E: an opening line usually finishes rendering during the betting window, before anyone has a ticket. It
      // stays buffered (not done, so the relay does not settle it) until the committed start hands out tickets, while
      // its plan holds; a changed plan, a dropped line or the record's own timer ends it.
      while(record.opening&&!record.heard&&!heard(record,true)){
        await pause(record,500);
        await current(record,{asker:false});
      }
      broadcast.push([[JSON.stringify({t:'done',id:record.input.plan.start.id,frames:record.input.plan.timeline.length}),false]]);
      broadcast.end(); phase='played';
      while(broadcast.state!=='closed'){
        await pause(record,500);
        if(broadcast.state==='closed')break;
        await current(record,{asker:false});
      }
      record.delivered=true;
    } catch(error) {report(error);} finally {await cancel(record);}
  }
  async function stream(record,ws) {
    record.ws = ws; clearTimeout(record.timer);
    let credit = 0, sent = 0, wake = null, done = false, played=false, sentDone=false;
    let phase = 'current', reported = false;
    const report = (error, failurePhase = phase) => {
      if (reported) return;
      reported = true;
      try {
        const receipt = movingSpeechFailureReceipt({error,phase:failurePhase,streamId:record.id,requestId:record.requestId});
        Promise.resolve(onStreamFailure(receipt)).catch(()=>{});
      } catch {}
    };
    const stop = () => {wake?.(); if (!done) void cancel(record);};
    ws.on('close',stop); ws.on('error',stop);
    ws.on('message',(data,binary)=>{
      try {
        if (binary) fail('moving_speech_invalid_credit');
        const value = JSON.parse(data.toString('utf8'));
        if((record.deal||record.idle)&&value.t==='played'&&value.id===record.input.plan.start.id&&sentDone
          &&Object.keys(value).sort().join(',')==='id,t'){played=true;done=true;wake?.();return;}
        if (value.t === 'abort' && value.id === record.id && Object.keys(value).sort().join(',') === 'id,t') {void cancel(record); return;}
        if (Object.keys(value).sort().join(',') !== 'frames,id,t' || value.t !== 'credit'
          || value.id !== record.input.plan.start.id || !Number.isSafeInteger(value.frames)
          || value.frames < 1 || value.frames > 48 || credit + value.frames > 48
          || sent + credit + value.frames > record.input.plan.timeline.length + 48) fail('moving_speech_invalid_credit');
        credit += value.frames; wake?.();
      } catch (error) {report(error,'client-message');void cancel(record);}
    });
    const waitCredit = async frames => {
      while (credit < frames) {
        record.signal.throwIfAborted();
        await new Promise((resolve,rejectWait)=>{
          const timeout = setTimeout(()=>finish(Error('moving_speech_credit_timeout')),12000);
          const abort = () => finish(Error('moving_speech_cancelled'));
          const finish = error => {clearTimeout(timeout);record.signal.removeEventListener('abort',abort);wake=null;error ? rejectWait(error):resolve();};
          wake = () => finish(); record.signal.addEventListener('abort',abort,{once:true});
          if (record.signal.aborted) abort();
        });
      }
      credit -= frames; sent += frames;
    };
    try {
      await current(record);
      phase = 'ready';
      await send(ws,readyMessage(record));
      phase = 'audio';
      await send(ws,JSON.stringify({t:'pcm',id:record.id,byteLength:record.pcm.length}));
      await send(ws,record.pcm,true);
      phase = 'dispatch';
      // A background check runs while the next chunk waits for the browser's credit.
      await streamed(record,report,{},async (meta,bytes,fresh)=>{
        phase = 'credit'; await waitCredit(meta.rutor.length);
        phase = 'chunk-current'; dealHeld(record); await fresh();
        phase = 'chunk-send';
        await send(ws,JSON.stringify(meta)); await send(ws,bytes,true);
        firstFrame(record);
        phase = 'dispatch';
      });
      if(record.idle)record.produced=true;
      phase = 'done';
      await send(ws,JSON.stringify({t:'done',id:record.input.plan.start.id,frames:record.input.plan.timeline.length}));
      sentDone=true;
      if(record.deal||record.idle){
        phase = 'played';
        const budget=record.idle?TRANSPORT_MS+idlePlaybackMs(record):45000,deadline=now()+budget;
        // A stalled freshness read cannot defeat the absolute playback bound.
        if(record.idle){record.timer=setTimeout(()=>{report(Error('moving_speech_playback_timeout'),'played');void cancel(record);},budget);record.timer.unref?.();}
        while(!played){
          if(now()>deadline)fail('moving_speech_playback_timeout');
          await new Promise(resolve=>{const timer=setTimeout(resolve,500);wake=()=>{clearTimeout(timer);resolve();};});
          wake=null;await current(record);
        }
      }
      done = true; record.delivered=true; ws.close(1000,'Complete');
      const drain=setTimeout(()=>ws.terminate(),2000);drain.unref?.();ws.once('close',()=>clearTimeout(drain));
    } catch (error) {
      report(error);
      if (ws.readyState === WebSocket.OPEN) await send(ws,JSON.stringify({t:'error',code:'moving_speech_unavailable'})).catch(()=>{});
    }
    finally {await cancel(record);}
  }
  async function upgrade(req,socket,head) {
    let path; try {path=new URL(req.url,origin).pathname;} catch {return;}
    if (path.startsWith('/lipsync-moving/')) {
      for (const record of records.values()) if (record.session?.handleUpgrade(req,socket,head)) return;
      reject(socket); return;
    }
    if (path !== '/moving-speech-stream') return;
    let claimed;
    try {
      if (req.headers.origin !== origin || new URL(req.url,origin).search) fail('moving_speech_origin');
      const protocols=String(req.headers['sec-websocket-protocol']??'').split(',').map(v=>v.trim());
      if (protocols.length !== 2 || !protocols.includes('moving-v1')) fail('moving_speech_ticket');
      const ticket=protocols.find(v=>v.startsWith('ticket.'))?.slice(7);
      if (!ticket || ticket.length > 4096) fail('moving_speech_ticket');
      const [body,signature,extra]=ticket.split('.');
      if (extra || !same(signature,sign(body))) fail('moving_speech_ticket');
      const claim=JSON.parse(Buffer.from(body,'base64url').toString());
      if (Object.hasOwn(claim,'r')) {
        // A room listener's own ticket: owner, socket and freshness are the relay's checks; a failure spends only this ticket.
        const listener=await relay.redeem(ticket,req);
        if (socket.destroyed) return;
        wss.handleUpgrade(req,socket,head,ws=>{void relay.attach(listener,ws);});
        return;
      }
      const record=records.get(claim.sessionId);
      if (!record || record.used || record.state !== 'prepared' || record.expiresAt <= now()
        || !same(ticket,record.descriptor.ticket)) fail('moving_speech_ticket');
      record.used=true;claimed=record;
      await owner(record,req);
      if (socket.destroyed) {await cancel(record); return;}
      wss.handleUpgrade(req,socket,head,ws=>{void stream(record,ws);});
    } catch {if (claimed) await cancel(claimed);if (!socket.destroyed) reject(socket);}
  }
  server.on('upgrade',upgrade);
  const active = () => [...new Set([...pending,...records.values()])];
  function validate(input,needsText) {
    if (closing || !input) fail('moving_speech_input');
    if (!api.supports(input.dealerId)) fail('moving_speech_dealer_unavailable');
    // Solo and shared-room contexts both name the published dealer; evidence is read with that
    // context, so it must be this dealer's. A room context has no presentationVersion:
    // speech follows its published idle baseline without a deal reservation.
    if (!input.context || typeof input.context !== 'object' || input.context.dealerId !== input.dealerId) fail('moving_speech_input');
    if (!ID.test(input.requestId ?? '') || !input.owner || typeof input.beforeCostly !== 'function') fail('moving_speech_input');
    if (needsText && (typeof input.text !== 'string' || !input.text
      || input.text !== input.text.trim() || input.text.length > 500 || /[\u0000-\u001f\u007f-\u009f]/.test(input.text))) fail('moving_speech_input');
  }
  // A room answer follows the asker's request signal only while it is prepared; once the descriptor is out it
  // belongs to everyone at the table, and the asker's HTTP request ending must not cut the others off.
  // B2 (11 Nov 2026): the request ending is the question's own end, not the dealer's: a submitted job whose worker has
  // not called yet is left to load the model (keepLoading) instead of being aborted, and so cancelled at the provider.
  function follow(record,signal) {
    if(!signal)return;
    const abort=()=>{if(!keepLoading(record))record.controller.abort(signal.reason);};
    signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
    if(record.room)record.unfollows.push(()=>signal.removeEventListener('abort',abort));
  }
  function createRecord(input) {
    const controller=new AbortController();
    const signal=input.room?controller.signal:AbortSignal.any([controller.signal,...(input.signal ? [input.signal]:[])]);
    // handover: aborted when the question leaves its job to the dealer (keepLoading); a prepare waiting for the worker
    // then ends for the question while the job goes on.
    const record={...input,lane:dealers.get(input.dealerId),controller,signal,state:'preparing',startedAt:performance.now(),unfollows:[],
      inputSignal:input.signal,handover:new AbortController()};
    if(input.room)follow(record,input.signal);
    pending.add(record);
    return record;
  }
  const unfollow=record=>{for(const remove of record.unfollows.splice(0))remove();};
  // A room answer's own publication reader (forContext evidence) or the generic one; both get the answer's signal.
  const evidenceFor=(record,bank)=>typeof record.readPublication==='function'
    ?record.readPublication(bank.sourceSet.rest.videoId,bank,{signal:record.signal})
    :readEvidence(record.context,bank.sourceSet.rest.videoId,bank,{signal:record.signal});
  // A new question's attempt waits (bounded) until this dealer's cancelled attempts have released the lane. 10 Nov
  // 2026: also an answer still playing whose producer is being released (its session's finalize reads the provider's
  // terminal status, up to cleanupMs): until then the session refuses every admission as busy, and a prewarm made
  // then was silently lost, so the question admitted only after its text. A released producer that has finished
  // resolves at once.
  // Review of #1268: an answer whose last chunk went out (finishing, see streamed) counts too; its session's finalize
  // runs inside dispatch, so until it ends the session refuses the next admission as busy.
  async function drained(record) {
    const draining=active().filter(other=>other!==record&&other.dealerId===record.dealerId&&(other.cancelled||other.released||other.finishing))
      .map(other=>other.cancelled??other.released??other.finishing);
    if(!draining.length)return;
    let timer,abort;
    await new Promise(resolve=>{
      timer=setTimeout(resolve,DRAIN_WAIT_MS);timer.unref?.();abort=resolve;
      record.signal.addEventListener('abort',abort,{once:true});
      if(record.signal.aborted)resolve();
      Promise.allSettled(draining).then(resolve);
    }).finally(()=>{clearTimeout(timer);record.signal.removeEventListener('abort',abort);});
    record.signal.throwIfAborted();
  }
  // PR E: the opening line's plan over the deal the table will deal (the predicted receipt, the room's frozen context
  // and this bank's source set), bound to its take key in the room's reservation before any voice. cue (Emil's timing,
  // openingSpeechCue) says where the mouth map starts; its silenceMs goes before the voice, so speech frame k is plan
  // frame k. A bank without the takes fails here (moving_deal_source_mismatch) and the table plays goodluck.
  // A (10 Nov 2026): the planning itself, for one bank and one publication's evidence, without any reservation or
  // record: the deal over the receipt, its take key and the cue. The one place the opening is planned: planOpening
  // (the render) and the opening port's free check before any paid work (forRoomOpening plannable) both call it, so
  // a change to how the opening is planned is made here only.
  // Planned with the dealer's shoe transitions from the frozen context, as the table plans its opening
  // (shared-room-presentation-selection.mjs, filmedDealSelection shoeTransitions): the reach for the shoe and the base
  // takes, so the line's take key is the table's. The bank must hold those clips (talbank-sources.mjs); a bank built
  // before it did fails the free check with moving_deal_source_mismatch, before any paid work.
  function openingDealPlan({bank,evidence,receipt,cueFor}) {
    const frozenContext=evidence?.frozenContext;
    const video=evidence?.publicVideo??(typeof publicVideo==='function'?id=>publicVideo(frozenContext,id):null);
    if(typeof video!=='function'||typeof cueFor!=='function')fail('moving_deal_unavailable');
    const deal=prepareMovingDealPlan({receipt,version:receipt?.version,frozenContext,sourceSet:bank.sourceSet,publicVideo:video,
      transitions:movingDealTransitions(frozenContext,bank.sourceSet.dealerId)});
    const takeKey=preparedOpeningTakeKey(deal),cue=cueFor(deal);
    if(!/^[a-f0-9]{64}$/.test(takeKey??'')||!Number.isSafeInteger(cue?.frame)||cue.frame<0||cue.frame>=deal.frames.length
      ||!Number.isSafeInteger(cue.silenceMs)||cue.silenceMs<0)fail('moving_deal_unavailable');
    return {deal,takeKey,cue};
  }
  // Plan failures carry their code (moving_deal_source_mismatch, ...) to the line's trace.
  const dealCoded=error=>{
    if(typeof error?.code!=='string'&&/^moving_deal_[a-z_]{1,48}$/.test(error?.message??''))error.code=error.message;
    return error;
  };
  function planOpening(record) {
    const {bank}=record.lane,{receipt,cueFor,reservation}=record.openingPlan;
    if(typeof cueFor!=='function'||typeof reservation?.bind!=='function'||typeof reservation.assertCurrent!=='function')fail('moving_deal_unavailable');
    const {deal,takeKey,cue}=openingDealPlan({bank,evidence:record.evidence,receipt,cueFor});
    reservation.bind(takeKey);reservation.assertCurrent();
    record.deal=deal;record.openingTake=Object.freeze({takeKey,cue});
    record.sequence={version:deal.version,steps:deal.steps,sources:deal.sources,
      frames:deal.frames.map(row=>({take:'clip-'+row.videoId,frame:row.frame,
        sourceSha256:bank.sourceSet.clips.find(c=>c.videoId===row.videoId).sha256}))};
  }
  // What the answer speaks over, from its own publication evidence: the opening line's plan, a solo deal (its window
  // reserved) or the published idle baseline. A prewarmed opening line learns its plan with the text (finishRecord);
  // a preload (B) has no table and so no source until a question takes it over (takePreload), which then runs this.
  async function bindSource(record,at) {
    const {bank}=record.lane;
    if(record.openingPlan){at('deal-plan');planOpening(record);}
    else if(record.opening||record.preload){/* Its plan or source follows with the text. */}
    else if(record.presentationVersion!==undefined){
      at('deal-plan');
      if(typeof readPresentation!=='function'||typeof publicVideo!=='function')fail('moving_deal_unavailable');
      record.reservation=deals.claim(record.playerId,record.dealerId,record.presentationVersion,
        {ownerHash:digest(record.owner),context:record.context,sessionRevision:record.sessionRevision});
      record.deal=prepareMovingDealPlan({receipt:await readPresentation(record.playerId),version:record.presentationVersion,
        frozenContext:record.evidence.frozenContext,sourceSet:bank.sourceSet,
        publicVideo:id=>publicVideo(record.evidence.frozenContext,id)});
      record.sequence={version:record.deal.version,steps:record.deal.steps,sources:record.deal.sources,
        frames:record.deal.frames.map(row=>({take:'clip-'+row.videoId,frame:row.frame,
          sourceSha256:bank.sourceSet.clips.find(c=>c.videoId===row.videoId).sha256}))};
    }else record.idle=prepareMovingIdleSource({frozenContext:record.evidence.frozenContext,sourceSet:bank.sourceSet,
      publicVideo:record.evidence.publicVideo??(typeof publicVideo==='function'?id=>publicVideo(record.evidence.frozenContext,id):undefined)});
  }
  // Everything before the text: drift admission, profile/voice verification, publication evidence, deal or idle
  // source, registry, RunPod admission (cost reservation) and the one submit. Worker readiness starts at once and is
  // awaited only by finish. The admission fingerprint carries no text; the exact text is bound into the plan
  // (binding.textSha256, hence the start message id) and the descriptor when finish runs.
  async function admitRecord(record,at) {
    const {bank,sessions}=record.lane,signal=record.signal,admitStarted=performance.now();
    // Per-phase durations for the start line (moving_speech_start, 10 Nov 2026): ms only, never ids or values.
    const phases=record.phases={};
    const timed=async(name,work)=>{const started=performance.now();try{return await work();}finally{phases[name]=Math.max(0,Math.round(performance.now()-started));}};
    at('guard');
    // A question (or its prewarm) holds this dealer warm (moving-speech-warm-policy.mjs). An opening line (PR E) does
    // so only when it is played (forRoomOpening issue), never while it is merely rendered for the start. A preload
    // (B) never does: it follows a hold, and counting it as a line would let a forgotten tab hold the GPU for ever.
    if(!record.opening&&!record.preload)noteMovingSpeechActivity(record.dealerId,'speech');
    await timed('drainMs',()=>drained(record));
    // Latency (10 Nov 2026): the voice, the publication and the registry's rest clip are independent reads (about 3 s
    // as a series in production, so a prewarm reached the journal only after the text). They run side by side; the
    // first failure in this order is reported with its own phase, as before. The deal or idle source follows the
    // publication, and nothing is reserved (deal window, journal, budget) before all three passed.
    // 10 Nov 2026 (prewarm): the asker's check and the drift admission (guard) run beside them too, and a guard
    // failure is still the first one reported (phase guard). Publication and registry are reads. The voice stays gated:
    // its first check (the dealer runtime's check before the profile) is the guard itself, the same asker check run
    // at the same moment, and every later one waits for the guard before its own, so no step of the voice (its
    // provider's voice check included) runs before the drift admission passed; Off still stops it before the voice.
    // beforeCostly stays dynamic: an adopted prewarm checks the prepare's freshness from then on. The voice's
    // assertFresh calls it on every current(); once the answer is the table's (pumping) it only checks the abort.
    const expected=bank.sourceSet.clips.find(c=>c.videoId===bank.sourceSet.rest.videoId);
    const guard=timed('guardMs',async()=>{
      await record.beforeCostly(); signal.throwIfAborted();
      const admission=await record.lane.admissionCheck?.();
      signal.throwIfAborted(); return admission;
    });
    guard.catch(()=>{});
    let guardStandsIn=true;
    const voiceCheck=async(...args)=>{
      if(guardStandsIn){guardStandsIn=false;await guard;return;}
      await guard;
      return tableOwned(record)?record.signal.throwIfAborted():record.beforeCostly(...args);
    };
    const prepared=await Promise.allSettled([
      guard,
      timed('voiceMs',()=>dealerRuntime.prepareMoving({dealerId:record.dealerId,requestId:record.requestId,owner:record.owner,playerId:record.playerId,
        context:record.context,signal,sourceSet:bank.sourceSet,beforeCostly:voiceCheck})),
      timed('publicationMs',()=>evidenceFor(record,bank)),
      timed('sourceMs',async()=>{assertMovingSpeechSource((await readRegistry()).videos.find(v=>v.id===expected.videoId),record.dealerId,expected);}),
    ]);
    for(const [index,step] of ['guard','profile-voice','publication','source'].entries())
      if(prepared[index].status==='rejected'){at(step);throw prepared[index].reason;}
    record.driftAdmission=prepared[0].value;record.voice=prepared[1].value;record.evidence=prepared[2].value;
    at('profile-voice');
    signal.throwIfAborted();
    await bindSource(record,at);
    at('admission');record.admitting=true;
    record.session=await timed('admitMs',()=>sessions.admit({ownerHash:digest(record.owner),userId:digest(record.owner),requestId:record.journalRequestId??record.requestId,
      fingerprint:digest(JSON.stringify([record.dealerId,record.context,record.voice.profileRevision,bank.archive.sha256,record.deal?.fingerprint??record.idle?.fingerprint??null])),
      binding:{releaseSha256,dealerId:record.dealerId,workerAvatar:bank.sourceSet.workerAvatar,profileRevision:record.voice.profileRevision,
        sourceSetSha256:bank.sourceSet.sourceSetSha256,avatarSha256:bank.archive.sha256,bankReceiptSha256:bank.receipt.sha256},
      mediaReferences:record.evidence.mediaReferences,projectRevision:record.evidence.projectRevision,
      driftAdmission:record.driftAdmission,
      // Session guards already check SQL after product freshness, including
      // submission_started at the final dispatch. Avoid recursively applying
      // the ordinary reserved/running check inside that callback. A pumping room
      // answer's transport checks skip the asker (current, tableOwned).
      beforeCostly:()=>current(record,{checkSession:false}),signal,
      bankDownload:async({sessionSignal,ttlMs})=>{record.download=record.lane.downloads.issue({
        signal:AbortSignal.any([signal,sessionSignal]),ttlMs,authorize:()=>current(record,{submissionPhase:true})});return record.download.descriptor;}}));
    record.id=record.session.sessionId;record.binding=record.session.binding; records.set(record.id,record);
    // The admission's reservation (PR F): amount and whether a warm worker let it reserve less.
    mark(record,'reserve_micro_usd',record.session.reserveMicroUsd??0);mark(record,'reserve_warm',record.session.reserveReason==='warm'?1:0);
    at('submit'); await timed('submitMs',()=>record.session.submit());
    phases.admissionMs=Math.max(0,Math.round(performance.now()-admitStarted));
    // Cold start and attestation overlap the model and the voice. ready() is memoized: finish awaits the same promise.
    record.readying=Promise.resolve().then(()=>record.session.ready()).then(value=>{record.workerReady=true;mark(record,'worker_ready_ms',since(record));return value;});
    // workerFailed: the worker will never call (its start failed or its session ended); such a job is not kept (keepLoading).
    record.readying.catch(()=>{record.workerFailed=true;});
  }
  // The text-dependent half. Voice starts as soon as the text exists and the job is submitted, in parallel with
  // worker-ready (B, 7 Nov 2026): a cold start no longer delays TTS. Starting after submit keeps a TTS failure from
  // aborting a submit in flight (which would lock the budget as uncertain). The PCM hash is computed over the whole
  // stream as it arrives; the plan (frame count, start message, binding.audioSha256) is fixed by the final PCM length,
  // and prepareMovingSpeechPcmInput verifies the hash again over the complete PCM. The pinned worker needs the
  // start message (karta, id with planSha256) before its first PCM chunk, so PCM is sent after the TTS has ended.
  async function finishRecord(record,at) {
    const {bank}=record.lane,signal=record.signal,input=record;
    // B2: this question's own handover signal. Once it aborts, the job is the dealer's (keepLoading) and nothing here
    // goes on for the question: its wait for the worker ends, and voice made or being made for it is dropped.
    const left=record.handover.signal;let voiceFailure=null;
    // An adopted opening prewarm learns its plan with the text, before any voice is paid for.
    if(record.openingPlan&&!record.deal){at('deal-plan');planOpening(record);}
    const registered=createRegisteredMovingSpeech({readRegistry,verifyBank:async()=>{
      // Ready has already compared this exact receipt with the worker that
      // verified the private archive, source set and loaded geometry.
      await record.session.ready();
      return {dealerId:input.dealerId,workerAvatar:bank.sourceSet.workerAvatar,
        sourceSetSha256:bank.sourceSet.sourceSetSha256,avatarSha256:bank.archive.sha256};
    }});
    const collect=async(options)=>{
      const chunks=[],hash=createHash('sha256');let size=0;
      const text=input.text,speech=AbortSignal.any([signal,left]);
      for await (const chunk of record.voice.source({text,signal:speech,beforeCostly:async()=>{speech.throwIfAborted();return current(record,options);}})) {
        if(!size)mark(record,'tts_first_byte_ms',since(record));
        size+=chunk.byteLength;if(size>MOVING_SPEECH_MAX_PCM_BYTES)fail('moving_speech_audio_limit');
        const copy=Buffer.from(chunk);hash.update(copy);chunks.push(copy);
      }
      const pcm=Buffer.concat(chunks);chunks.forEach(chunk=>chunk.fill(0));return {pcm,sha256:hash.digest('hex')};
    };
    // A voice that fails ends the question. Its job is kept loading when the worker has not called yet (keepLoading),
    // else aborted as before. A voice stopped because the question already left is no failure of its own.
    const voice=()=>{const work=collect().catch(error=>{
      if(!left.aborted){voiceFailure=error;if(!keepLoading(record))record.controller.abort();}
      throw error;});work.catch(()=>{});return work;};
    // A cold admission never pays for voice: TTS starts at once only when admission saw a running worker
    // (capacity proof, session.warm) or this job's worker has already attested and been bound (the prewarm made it
    // ready while the model answered). Otherwise it waits for ready, as before. ttsStartedBeforeReady books the risk.
    const early=record.session.warm===true||record.workerReady===true;
    record.textAt=performance.now();
    record.workerStateAtText=record.session.warm===true?'warm':record.workerReady===true?'ready':'cold';
    mark(record,'tts_started_before_ready',early&&!record.workerReady?1:0);
    let speaking=early?voice():null;
    // 10 Nov 2026 (latency): a voice already running (warm) ran current() before its paid request (beforeCostly), so it
    // gets no separate check after ready (0.8 s); a cold voice starts only after one, as before. The check after the
    // plan stays: the last one before the descriptor and the ready/PCM messages reach a browser. The transport's first
    // transfer check still precedes the worker's first PCM message.
    try {
      at('worker-ready'); await orAborted(record.session.ready(),left);
      // From here the worker has called: the job is never handed to the dealer any more (keepLoading), so nothing
      // below runs on a record that was turned into a preload.
      left.throwIfAborted(); record.workerReady=true;
      if(!speaking){at('current'); await current(record);}
    } catch(error) {
      if(left.aborted)void speaking?.then(voiced=>{voiced.pcm.fill(0);},()=>{});
      if(voiceFailure){at('voice');throw voiceFailure;}throw error;
    }
    at('voice');
    let voiced=await (speaking??=voice());
    if(record.openingTake?.cue.silenceMs){
      // PR E: the cue's silence before the voice (24 kHz s16le mono), so the voice lands on its plan frame.
      const pcm=Buffer.concat([Buffer.alloc(record.openingTake.cue.silenceMs*24*2),voiced.pcm]);voiced.pcm.fill(0);
      voiced={pcm,sha256:digest(pcm)};
    }
    record.pcm=voiced.pcm;
    const frameCount=movingSpeechPcmFrameCount(record.pcm.length);
    if(record.idle)record.sequence=prepareMovingIdlePlan(record.idle,frameCount);
    const frames=Array.from({length:frameCount},(_,k)=>record.idle
      ?{videoId:record.idle.source.videoId,frame:record.sequence.frames[k].frame}
      :record.deal?.frames[k]??({...bank.sourceSet.rest,still:true}));
    at('plan');
    record.input=await registered.prepare({sourceSet:bank.sourceSet,avatarSha256:bank.archive.sha256,frozenContext:record.evidence.frozenContext,
      binding:{sessionId:record.id,talkId:input.requestId,revision:1,profileRevision:record.voice.profileRevision,textSha256:digest(input.text),audioSha256:voiced.sha256},
      frames,audio:{pcm:record.pcm,format:'s16le',sampleRate:24000,channels:1},signal});
    at('current'); await current(record);
    // An opening line plays as long as its voice or its deal, whichever is longer (the relay's bound at most).
    const playbackMs=record.openingTake?Math.min(RELAY_PLAYBACK_MS,Math.ceil(Math.max(record.input.plan.timeline.length,record.sequence.frames.length)*1000/24)+5000)
      :input.room?idlePlaybackMs(record):0;
    if(input.room){
      // An opening line has no asker and no persona reply to acknowledge: every socket at the table gets its ticket at the start.
      const onPlayed=record.opening?null:createDealerPlaybackCondition({context:record.context,playbackScope:record.playbackScope,
        project:record.evidence.frozenContext.project,exactText:record.text,eventId:record.id,issuedAt:now(),now,
        onPlayed:record.onPlayed,assertCurrent:()=>current(record,{asker:false})});
      // PR E: the opening line is bound to its plan: once the table no longer deals it, no packet or ticket leaves the relay.
      const plan=record.openingTake?{planKey:digest(JSON.stringify([record.opening.roomId,record.opening.roundKey,record.openingTake.takeKey])),
        planCurrent:()=>{record.openingPlan.reservation.assertCurrent();return true;}}:{};
      record.broadcast=relay.open({id:record.id,attemptId:record.binding.attemptId,nonce:record.binding.nonce,planId:record.input.plan.start.id,
        frames:record.input.plan.timeline.length,playbackMs,owner:input.owner,playerId:input.playerId,dealerId:input.dealerId,data:record.evidence,onPlayed,...plan});
      record.broadcast.push([[readyMessage(record),false]]);
      record.broadcast.push([[JSON.stringify({t:'pcm',id:record.id,byteLength:record.pcm.length}),false],[record.pcm,true]]);
      if(record.opening)record.expiresAt=now()+connectionMs;
      else {
        // The asker is the first listener; the chat route issues one more ticket per room socket.
        const askerCheck=record.beforeCostly;
        const issued=record.broadcast.issue({owner:input.owner,playerId:input.playerId,check:()=>askerCheck()});
        record.expiresAt=issued.expiresAt;record.ticket=issued.ticket;
      }
    } else record.expiresAt=now()+connectionMs;
    const body=Buffer.from(JSON.stringify({sessionId:record.id,exp:record.expiresAt,attemptId:record.binding.attemptId,nonce:record.binding.nonce})).toString('base64url');
    record.descriptor=Object.freeze({schemaVersion:1,kind:'moving-speech-stream',id:record.id,requestId:input.requestId,dealerId:input.dealerId,
      exactText:input.text,textSha256:digest(input.text),reviewStatus:'pending',url:'/moving-speech-stream',
      // An opening line's descriptor carries no ticket of its own: each socket gets one from issue at the start.
      ticket:record.opening?null:record.ticket??body+'.'+sign(body),expiresAt:record.expiresAt,
      profileRevision:record.voice.profileRevision,avatarSha256:bank.archive.sha256,attemptId:record.binding.attemptId,nonce:record.binding.nonce,compositing:record.voice.compositing??null,
      ...(record.sequence?{...(record.deal?{presentationVersion:record.deal.version}:{sequenceKind:'idle'}),
        sequenceSha256:digest(JSON.stringify(record.sequence))}:{})});
    if(record.openingTake)opened.set(record.descriptor,record.openingTake);
    if(input.room){
      // Independent of pump's awaited freshness reads and the relay socket.
      record.timer=setTimeout(()=>void cancel(record),connectionMs+TRANSPORT_MS+playbackMs);record.timer.unref?.();
      record.state='pumping';void pump(record);return record.descriptor;
    }
    record.state='prepared';record.timer=setTimeout(()=>void cancel(record),connectionMs);record.timer.unref?.();
    return record.descriptor;
  }
  const reportPreparation=(error,phase,record,extra={})=>{
    // Observability must neither delay cleanup nor replace the first failure.
    try {
      const receipt={...movingSpeechPreparationFailureReceipt({error,phase,streamId:record?.id,requestId:record?.requestId}),...extra};
      Promise.resolve(onPreparationFailure(receipt)).catch(()=>{});
    } catch {}
  };
  // The entry of one preload in flight (preloads). state: starting -> ready (the worker has called). waiting: questions
  // waiting to take it over; taken: one of them holds it. gone settles when the entry leaves the map: taken over for
  // good, or its record released. ready (set by the caller) resolves true once the worker has called, false when the
  // preload failed.
  function preloadEntry(record) {
    const dealerId=record.dealerId;let settle;
    const entry={record,state:'starting',waiting:0,taken:false,ending:false,startedAt:performance.now(),
      gone:new Promise(resolve=>{settle=resolve;}),
      remove(){if(preloads.get(dealerId)===entry)preloads.delete(dealerId);settle();}};
    record.preloadEntry=entry;preloads.set(dealerId,entry);
    return entry;
  }
  // B2 (11 Nov 2026): a question's job whose worker has not called yet is not cancelled at the provider when the
  // question goes away (a late opening line, an asker who left, an unused prewarm, a failed voice). Production
  // 11 Nov: every late opening line at a cold table was cancelled 20 s into the model's 40-50 s, the provider cancel
  // restarted the container, and the next round was as cold: the table never got warm. The job is now handed to the
  // dealer as a preload is: it waits for the worker's call (the model is then loaded) and ends in order
  // (settlePreload: avbryt, the worker ends its own job, the model stays), and a question that arrives meanwhile
  // takes it over (takePreload). Nothing new is paid or reserved: it is the same job under the same reservation, bound
  // by the same session (its startup wait and lifetime, moving-speech-limits.mjs), exactly as a preload is.
  // Only for a room record (its signal is its own controller's; a solo answer's follows its request and is aborted
  // with it), only once the job is submitted and before the worker has called (a worker that reads our channel ends
  // its own job on avbryt anyway), never beside another preload, and never when the dealer itself stops: drift Off,
  // shutdown, a removed or replaced lane and every failed check of the job still cancel it as before. The record
  // leaves the question entirely: owner, request id, plan, text and freshness are the preload's from here, so no
  // player's cancellation and no drop of the line names it again.
  // Returns true when the record was kept; the caller then does not cancel it.
  function keepLoading(record) {
    const dealerId=record.dealerId;
    if(closing||record.room!==true||record.preload||record.cancelled||record.signal.aborted||!record.session||!record.readying
      ||record.workerReady===true||record.workerFailed===true||dealers.get(dealerId)!==record.lane||preloads.has(dealerId)
      ||typeof readBankEvidence!=='function')return false;
    const reason=record.opening?'opening_dropped':'question_gone',left=record.handover;
    clearTimeout(record.warmTimer);clearTimeout(record.timer);
    if(warm.get(dealerId)?.record===record)warm.delete(dealerId);
    // The question's journal key is this job's: should the question still come and find no job to take over, it
    // admits under its own derived key (as after a discarded prewarm).
    markSpent(record);
    if(!record.prewarm||record.adopted)mark(record,'speech_end_ms',since(record));
    unfollow(record);
    const owner=preloadOwner(dealerId);
    Object.assign(record,{owner,playerId:owner,requestId:'preload-'+randomBytes(12).toString('hex'),preload:true,prewarm:false,adopted:false,
      opening:undefined,openingPlan:undefined,openingTake:undefined,deal:undefined,idle:undefined,sequence:undefined,text:undefined,
      playbackScope:undefined,onPlayed:undefined,onTiming:undefined,inputSignal:undefined,journalRequestId:undefined,
      // The dealer's own freshness from here: the bank's rows and the project revision, as a preload reads them. The
      // admission's evidence stays the baseline (the same two fields of the same bank).
      beforeCostly:async()=>{record.signal.throwIfAborted();},
      readPublication:(_mediaId,bank,options)=>readBankEvidence(bank,options),handover:new AbortController()});
    const entry=preloadEntry(record);
    reportPreload('kept',dealerId,{ms:0,reason});
    entry.ready=(async()=>{
      try {
        await orAborted(record.readying,record.signal);
        record.signal.throwIfAborted();
      } catch(error) {
        const {code,cause}=failureCodes(error,PREPARATION_FAILURE_CODES);
        reportPreload('failed',dealerId,{ms:performance.now()-entry.startedAt,reason:'worker_ready',code:cause??code});
        await cancel(record);return false;
      }
      entry.state='ready';
      reportPreload('ready',dealerId,{ms:performance.now()-entry.startedAt});
      return true;
    })();
    void entry.ready.then(()=>settlePreload(entry));
    // Last: the question's own wait for the worker (finishRecord) ends here.
    left.abort(Object.assign(Error('moving_speech_cancelled'),{code:'moving_speech_cancelled'}));
    return true;
  }
  // A question's own end. A record that is (or just became) the dealer's preload is left alone: a stale reference to
  // it never cancels the dealer's job.
  const release=record=>record.preload||keepLoading(record)?Promise.resolve(null):cancel(record);
  const discard=record=>{
    if(record.preload||keepLoading(record))return Promise.resolve(null);
    record.discarded=true;unfollow(record);return cancel(record);
  };
  // The same question, owner and room/deal context as the prewarm; anything else is never adopted.
  const sameRequest=(record,input)=>record.owner===input.owner&&record.requestId===input.requestId&&record.playerId===input.playerId
    &&record.presentationVersion===input.presentationVersion&&record.sessionRevision===input.sessionRevision
    &&Boolean(record.room)===Boolean(input.room)&&JSON.stringify(record.context)===JSON.stringify(input.context)
    &&JSON.stringify(record.opening??null)===JSON.stringify(input.opening??null);
  // B (10 Nov 2026): the preload's orderly end. Only once its worker has called (state ready): the session's
  // finalize then waits for the worker to end its own job (selfCancelGraceMs) before any provider cancel, so the
  // container and the loaded model stay. The worker is told: the transport sends a bound worker an avbryt without an
  // id and closes with a close frame (11 Nov 2026; the first production preload ended in a provider cancel because
  // the connection was only destroyed). Never while a question waits for it or holds it.
  function settlePreload(entry) {
    const record=entry.record;
    if(entry.state!=='ready'||entry.taken||entry.ending||entry.waiting>0||record.cancelled)return;
    entry.ending=true;
    void cancel(record).then(result=>{
      if(result?.released===true&&result.cancel!=='provider')return;
      reportPreload('failed',record.dealerId,{ms:performance.now()-entry.startedAt,reason:'end',
        code:result?.cancel==='provider'?'provider_cancel':typeof result?.reason==='string'?result.reason:'release_unverified'});
    });
  }
  // A question (or an opening line) whose text exists while a preload runs for its dealer. It is never refused as
  // busy by the preload and never cancels it: it waits for the worker's call, then the preload's job is its own (one
  // admission, one reservation, the journal key of the preload); a cancellation from then on reaches a worker that
  // reads our channel, as for any interrupted answer. Before the call the job is nobody's to cancel but the dealer's
  // (drift Off, shutdown). Resolves the record, or null once the preload is gone (ended, failed, taken by another
  // question, or its bank evidence is not this question's): the question then admits as any other.
  async function takePreload(entry,input,at) {
    const record=entry.record,signal=input.signal instanceof AbortSignal?input.signal:undefined,arrived=performance.now();
    let held=false,committed=false,left=false;
    // This question no longer waits for (or holds) the preload: a ready preload nobody else wants then ends.
    const leave=()=>{
      if(left)return;
      left=true;entry.waiting--;
      if(!committed){if(held){entry.taken=false;held=false;}settlePreload(entry);}
    };
    entry.waiting++;
    try {
      at('worker-ready');
      const ready=await orAborted(Promise.race([entry.ready,entry.gone.then(()=>false)]),signal);
      if(!ready||entry.taken||entry.ending||record.cancelled||record.signal.aborted){leave();await orAborted(entry.gone,signal);return null;}
      entry.taken=true;held=true;
      // The question's own publication, read as its admission would have: the bank rows and the project revision
      // must be the ones the preload reserved with.
      at('publication');
      const evidence=await orAborted(evidenceFor({context:input.context,readPublication:input.readPublication,
        signal:signal?AbortSignal.any([record.signal,signal]):record.signal},record.lane.bank),signal);
      if(record.cancelled||record.signal.aborted||evidence.projectRevision!==record.evidence.projectRevision
        ||JSON.stringify(evidence.mediaReferences)!==JSON.stringify(record.evidence.mediaReferences)){
        leave();await orAborted(entry.gone,signal);return null;
      }
      for(const key of ['requestId','owner','playerId','context','presentationVersion','sessionRevision','room','playbackScope',
        'onPlayed','readPublication','opening','openingPlan','journalRequestId','text','beforeCostly','onTiming'])record[key]=input[key];
      Object.assign(record,{preload:false,preloadEntry:null,adopted:true,evidence,inputSignal:input.signal,startedAt:arrived,phases:{}});
      committed=true;
      follow(record,input.signal);
      if(!record.opening)noteMovingSpeechActivity(record.dealerId,'speech');
      entry.remove();
      reportPreload('adopted',record.dealerId,{ms:performance.now()-entry.startedAt});
      mark(record,'reserve_micro_usd',record.session.reserveMicroUsd??0);mark(record,'reserve_warm',record.session.reserveReason==='warm'?1:0);
      return record;
    } finally {leave();}
  }
  const api = {
    supports: dealerId => typeof dealerId === 'string' && dealers.get(dealerId)?.ready() === true,
    // A moving dealer whose bank is still verifying or was rejected: no speech at all (text only), never still-image speech.
    withholds: dealerId => typeof dealerId === 'string' && dealers.has(dealerId) && dealers.get(dealerId).ready() !== true,
    observeCommitted(observation) {
      deals.committed(observation);
      // A solo round start with a moving dealer holds that dealer warm (moving-speech-warm-policy.mjs).
      if(observation?.command?.op==='start')noteMovingSpeechActivity(observation.command.dealer,'solo');
      // Invalidate active output even when the worker is stalled between chunks.
      for(const record of new Set([...pending,...records.values()])){
        if(record.playerId!==observation.playerId||!record.reservation)continue;
        try {record.reservation.assertCurrent();} catch {void cancel(record);}
      }
    },
    normalPresentation: (playerId,version)=>deals.normal(playerId,version),
    // {room:true}: a shared-room answer (no presentationVersion), served to every listener through the relay.
    // evidence: the room answer's own publication reader (moving-speech-evidence.mjs createRoomSpeechEvidence).
    forContext: (context,presentationVersion,sessionRevision,{room=false,playbackScope,onPlayed,evidence}={}) => {
      const bound=input=>({...input,context,presentationVersion,sessionRevision,...(room&&presentationVersion===undefined?{room:true,playbackScope,onPlayed,
        ...(typeof evidence==='function'?{readPublication:evidence}:{})}:{})});
      return {prepare:input=>api.prepare(bound(input)),prewarm:input=>api.prewarm(bound(input)),
        discardPrewarm:input=>api.discardPrewarm(input),...(room?{issue:api.issue}:{})};
    },
    // PR E: the shared table's opening line (shared-room-opening-line.mjs speech port). A room answer without an asker,
    // rendered over the opening the table will deal: prewarm({roomId, roundKey, requestId, dealerId, context, operatorId})
    // admits and submits while the text is asked for; prepare({..., text, receipt, cueFor, reservation, signal}) plans the
    // deal (prepareMovingDealPlan), binds the reservation to its take key, puts cue.silenceMs before the voice and opens
    // the relay bound to that plan. It resolves {descriptor, takeKey, cue}; issue hands each socket its own ticket at the
    // start, buffer one before it to a socket that asked to buffer the line; discard stops the line (one render by its descriptor, else everything of that request). Admission, budget
    // and journal are the same as for every answer. evidence({presentationContext, operatorId}): the room's publication
    // reader (moving-speech-evidence.mjs createRoomSpeechEvidence), one per line. plannable (10 Nov 2026) is asked first
    // and is free: the same planning as prepare, and nothing else.
    forRoomOpening:({evidence}={})=>{
      // requestId -> renders: a second render of the same line (the seats changed) gets its own journal key.
      const renders=new Map();
      const bound=input=>{
        if(!ID.test(input?.roomId??'')||typeof input.roundKey!=='string'||!input.roundKey)fail('moving_speech_input');
        const signal=input.signal instanceof AbortSignal?input.signal:undefined;
        const reader=typeof evidence==='function'?evidence({presentationContext:input.context,operatorId:input.operatorId}):undefined;
        return {requestId:input.requestId,dealerId:input.dealerId,context:input.context,owner:openingOwner(input.roomId),playerId:openingOwner(input.roomId),
          room:true,opening:Object.freeze({roomId:input.roomId,roundKey:input.roundKey}),signal,beforeCostly:async()=>{signal?.throwIfAborted();},
          ...(typeof reader==='function'?{readPublication:reader}:{})};
      };
      return Object.freeze({
        // A (10 Nov 2026): can this dealer's published material carry a line over this opening at all? Asked before
        // the prewarm and the text. It reads the room's publication and this dealer's bank as an admission does and
        // runs the render's own planning (openingDealPlan), and nothing else: no drift admission, no voice, no
        // journal, no budget, no provider and no reservation of the round. Resolves {takeKey, cue}; rejects with the
        // plan's code (moving_deal_exact_video_missing, moving_deal_source_mismatch, ...) or the read's own error.
        async plannable(input) {
          const value=bound(input);
          if(closing||!api.supports(value.dealerId))fail('moving_speech_dealer_unavailable');
          if(!value.context||typeof value.context!=='object'||value.context.dealerId!==value.dealerId)fail('moving_speech_input');
          value.signal?.throwIfAborted();
          const {bank}=dealers.get(value.dealerId);
          const evidence=await evidenceFor(value,bank);
          value.signal?.throwIfAborted();
          try {
            const {takeKey,cue}=openingDealPlan({bank,evidence,receipt:input.receipt,cueFor:input.cueFor});
            return Object.freeze({takeKey,cue});
          } catch(error) {throw dealCoded(error);}
        },
        prewarm:input=>{try{return api.prewarm(bound(input));}catch{return Promise.resolve(false);}},
        async prepare(input) {
          const value=bound(input),n=(renders.get(value.requestId)??0)+1;
          renders.delete(value.requestId);renders.set(value.requestId,n);
          if(renders.size>256)renders.delete(renders.keys().next().value);
          const descriptor=await api.prepare({...value,text:input.text,...(n>1?{journalRequestId:movingRenderRequestId(value.requestId,n)}:{}),
            openingPlan:Object.freeze({receipt:input.receipt,cueFor:input.cueFor,reservation:input.reservation})}).catch(error=>{
            throw dealCoded(error);
          });
          const taken=opened.get(descriptor);
          if(!taken)fail('moving_deal_unavailable');
          return Object.freeze({descriptor,takeKey:taken.takeKey,cue:taken.cue});
        },
        // The line plays: its first ticket holds the dealer warm, as a question does. From the start's first ticket on
        // the line needs someone to hear it, as any room answer (heard, openingStarted).
        issue(descriptor,recipient) {
          const started=records.get(descriptor?.id);
          if(started?.opening)started.openingStarted=true;
          // A session that already listens (it buffered the line) gets a spare ticket: its start frame is the same,
          // but the line still ends when its listeners have played it (moving-speech-room-relay.mjs).
          const issued=api.issue(descriptor,recipient,{spare:true}),record=issued?records.get(descriptor.id):null;
          if(record&&!record.playNoted){record.playNoted=true;noteMovingSpeechActivity(record.dealerId,'speech');}
          return issued;
        },
        // Förbuffring: one socket's ticket for the rendered line before any start carries it. The browser redeems it
        // at once and buffers the line from the relay; the start plays it from its first frame. It is no play: the
        // dealer's warm hold, the line's need for a listener (heard) and its lifetime are untouched.
        buffer(descriptor,recipient) {
          const record=records.get(descriptor?.id);
          return record?.opening&&!record.openingStarted?api.issue(descriptor,recipient):null;
        },
        discard({roomId,requestId,descriptor}={}) {
          if(!ID.test(roomId??''))return Promise.resolve(false);
          const owner=openingOwner(roomId);
          const targets=typeof descriptor?.id==='string'?[records.get(descriptor.id)].filter(record=>record?.owner===owner)
            :active().filter(record=>record.owner===owner&&record.requestId===requestId);
          return Promise.all(targets.map(discard)).then(()=>targets.length>0);
        },
      });
    },
    // One more listener for a room answer: the same descriptor with that recipient's own single-use ticket, or null
    // once the answer's buffer is gone (that listener keeps the text).
    issue(descriptor,recipient,{spare=false}={}) {
      const broadcast=relay.get(descriptor?.id);
      if (!broadcast||descriptor.attemptId!==broadcast.attemptId||descriptor.nonce!==broadcast.nonce) return null;
      const issued=broadcast.issue(recipient,{spare});
      return issued&&Object.freeze({...descriptor,...issued});
    },
    // A (7 Nov 2026): called when the question arrives, in parallel with the model. Admits and submits the GPU job
    // without text so the cold start and warm-up overlap the model's 5-20 s. Resolves true once the job is submitted,
    // false otherwise; never rejects. At most one prewarmed job per dealer: another owner's prewarm is never
    // replaced, and the session's own busy rule still refuses a second GPU next to a running answer. The reservation
    // (one attempt) is booked at admission exactly as for prepare; an unused prewarm is cancelled (abort to the
    // worker, journal finalize) by discardPrewarm, the owner's cancellation, the request signal or PREWARM_ADOPT_MS.
    prewarm(input) {
      try {validate(input,false);} catch {return Promise.resolve(false);}
      const existing=warm.get(input.dealerId);
      if(existing&&existing.record.owner!==input.owner)return Promise.resolve(false);
      if(existing){warm.delete(input.dealerId);void discard(existing.record);}
      // 5/6: no GPU job beside an answer that still holds this dealer's worker (or is being admitted); the
      // session's busy rule would refuse it anyway, and the question then makes its one attempt with the text.
      // An answer whose last chunk went out (finishing) no longer holds it: the prewarm waits for its finalize (drained).
      // The same beside a preload (B): no second job; this question's prepare waits for the preload and takes it over.
      if(active().some(other=>other.dealerId===input.dealerId&&!other.cancelled&&!other.finishing&&(!other.session||!other.released)))return Promise.resolve(false);
      const record=createRecord(input),entry={record};let phase='guard';record.prewarm=true;
      warm.set(input.dealerId,entry);
      // Unused for too long, or its question was cancelled (request ended, owner superseded): stop the job.
      const expire=()=>{if(warm.get(record.dealerId)===entry){warm.delete(record.dealerId);void discard(record);}};
      record.warmTimer=setTimeout(expire,PREWARM_ADOPT_MS);record.warmTimer.unref?.();
      record.signal.addEventListener('abort',expire,{once:true});
      entry.admitted=(async()=>{
        try {
          await admitRecord(record,value=>{phase=value;});
          mark(record,'prewarm_ms',since(record));
          record.readying.catch(expire); // A worker that never becomes ready is released before the text arrives.
          return true;
        } catch(error) {
          // Before the admission, or busy beside another answer, the prepare's own single attempt reports it.
          if(!record.discarded&&!record.signal.aborted&&record.admitting&&error?.code!=='generated_speech_session_busy')
            reportPreparation(error,phase,record,{prewarm:true});
          await cancel(record);return false;
        }
      })();
      return entry.admitted;
    },
    // The chat ended without speech (silence, empty or refused answer, stale round): stop the unused prewarm.
    discardPrewarm({dealerId,owner,requestId}={}) {
      const entry=warm.get(dealerId);
      if(!entry||entry.record.owner!==owner||entry.record.requestId!==requestId)return Promise.resolve(false);
      warm.delete(dealerId);
      return discard(entry.record).then(()=>true);
    },
    // B (10 Nov 2026): the model is loaded when the warm hold begins, not at the first question. Production showed
    // the first answer after a rest at 50-120 s although the worker was kept warm: workersMin 1 starts the container,
    // but the lip-sync model is loaded by the dealer's first job (enginePrepareMs 31-52 s) and no operation of the
    // worker loads it without one. Called once per warm period (the drift executor, through the warm policy, when a
    // hold has been granted and observed): one job on a question's prewarm path (drift admission, voice profile,
    // journal reservation, the one submit, the wait for the worker's call) without text and without voice. The
    // worker calls only once its engine is prepared, so its call is the model loaded; the job then ends in order
    // (settlePreload) and the worker keeps the model. Nothing cancels it before the call except the dealer's own
    // stop (drift Off, a removed lane, shutdown). A question that arrives meanwhile takes it over (takePreload).
    // Skipped without a retry when a job of this dealer has already loaded the model since the worker was last seen
    // down, and when the runtime cannot read the bank's evidence without a table. Budget: one reservation at
    // admission, settled when the job is released, exactly as a question's prewarm; a question that takes it over
    // makes no admission of its own.
    // A (11 Nov 2026): a preload that is refused before anything was paid or sent is asked for again in the same warm
    // period. Production 10-11 Nov: four of five preloads were refused within a second (three as drift_not_admitting:
    // the kept-warm worker was still starting, or a session was waiting for recovery) and the period then went
    // without. The drift executor owns the retries (moving-drift-executor.mjs: the next whole ticks, at most
    // MOVING_WARM_START_RETRIES in a period, never after the period ended or the dealer stopped) and says which one
    // this is (attempt). This side only says when one is due: 'later' for a lane that holds another job of the dealer
    // right now (a question, an opening line or a job kept loading: its own job may load the model, and the next ask
    // then answers loaded), and through the warm policy's preloadRefused when the started attempt failed in a phase
    // that ends before the one POST (PRELOAD_RETRY_PHASES, never an uncertain submission, an exhausted budget or the
    // dealer's own stop). A retry logs one line: started only once its job is submitted, else its failure.
    // Returns true when a preload was started, false when this period gets none, 'later' when the executor should ask
    // again (counted), and null when the dealer's bank is not verified yet (after a deploy the archive is verified in
    // the background): the executor then asks again on its next tick while the period lasts (not counted), and the
    // wait is logged once.
    preload(dealerId,{reason,attempt}={}) {
      const again=Number.isSafeInteger(attempt)&&attempt>0?attempt:0;
      const skip=(why,answer=false)=>{reportPreload('skipped',dealerId,{ms:0,reason:why,attempt:again});return answer;};
      if(closing||typeof dealerId!=='string')return skip('unsupported');
      if(!api.supports(dealerId)){
        if(!api.withholds(dealerId))return skip('unsupported');
        if(!awaited.has(dealerId)){awaited.add(dealerId);reportPreload('skipped',dealerId,{ms:0,reason:'bank_not_ready'});}
        return null;
      }
      awaited.delete(dealerId);
      if(typeof readBankEvidence!=='function')return skip('unconfigured');
      if(loaded.get(dealerId)===true)return skip('loaded');
      if(preloads.has(dealerId))return skip('running','later');
      if(active().some(other=>other.dealerId===dealerId&&!other.cancelled))return skip('busy','later');
      const owner=preloadOwner(dealerId);let phase='guard';
      const record=createRecord({dealerId,owner,playerId:owner,requestId:'preload-'+randomBytes(12).toString('hex'),
        context:Object.freeze({dealerId}),room:true,preload:true,beforeCostly:async()=>{record.signal.throwIfAborted();},
        readPublication:(_mediaId,bank,options)=>readBankEvidence(bank,options)});
      const entry=preloadEntry(record),started=()=>reportPreload('started',dealerId,{ms:performance.now()-entry.startedAt,
        reason:typeof reason==='string'?reason:undefined,attempt:again});
      if(!again)started();
      entry.ready=(async()=>{
        try {
          await admitRecord(record,value=>{phase=value;});
          if(again)started();
          // The dealer's own stop (drift Off, shutdown) ends the wait at once, whatever the session's ready does.
          phase='worker-ready';await orAborted(record.readying,record.signal);
          record.signal.throwIfAborted();
        } catch(error) {
          const {code,cause}=failureCodes(error,PREPARATION_FAILURE_CODES),why=cause??code,stopped=closing||record.signal.aborted;
          reportPreload('failed',dealerId,{ms:performance.now()-entry.startedAt,reason:phase.replace(/-/g,'_'),code:why,
            detail:movingSpeechFailureDetail(error)??undefined,attempt:again});
          await cancel(record);
          if(!stopped&&PRELOAD_RETRY_PHASES.has(phase)&&!PRELOAD_NO_RETRY.has(why)&&!submissionMarked(error))movingSpeechWarmPolicy.preloadRefused(dealerId);
          return false;
        }
        entry.state='ready';
        reportPreload('ready',dealerId,{ms:performance.now()-entry.startedAt});
        return true;
      })();
      // Questions already waiting are counted (entry.waiting), so they take it before this looks; none: it ends.
      void entry.ready.then(()=>settlePreload(entry));
      return true;
    },
    async prepare(input) {
      // Take this owner's prewarm first, so even an invalid prepare leaves no prewarmed job running.
      let entry=input&&warm.get(input.dealerId);
      if(entry&&entry.record.owner===input.owner){warm.delete(input.dealerId);clearTimeout(entry.record.warmTimer);}
      else entry=null;
      try {validate(input,true);} catch(error) {if(entry)await discard(entry.record);throw error;}
      if(entry&&!sameRequest(entry.record,input)){await discard(entry.record);entry=null;}
      let record=null,phase='guard',fallbackKey=null;const at=value=>{phase=value;};
      try {
        if(entry){
          // A prewarm that never got its job submitted is gone; this question then admits as before.
          // (A prewarm handed to the dealer meanwhile, keepLoading, is taken over below as any preload.)
          if(await entry.admitted&&!entry.record.cancelled&&!entry.record.signal.aborted&&!entry.record.preload){
            record=entry.record;pending.add(record);record.adopted=true;
            record.text=input.text;record.beforeCostly=input.beforeCostly;
            if(input.openingPlan)record.openingPlan=input.openingPlan;
            if(typeof input.onTiming==='function')record.onTiming=input.onTiming;
            if(input.signal&&input.signal!==record.inputSignal)follow(record,input.signal);
          } else await discard(entry.record);
        }
        // B: a preload in flight for this dealer is waited for and taken over (takePreload), never met as busy. The
        // loop ends when no preload is left; nothing is awaited between its last check and createRecord below.
        for(let loading;!record&&(loading=preloads.get(input.dealerId));){
          record=await takePreload(loading,input,at);
          if(record){pending.add(record);await bindSource(record,at);}
        }
        // The wait may have outlived the service (shutdown): no new attempt is admitted then.
        if(!record&&closing)fail('moving_speech_cancelled');
        // This question's prewarm reached the journal with its request id and stopped unused: the fallback is a new
        // attempt (its own reservation, budget permitting) under a derived key; plan and descriptor keep the request id.
        const key=spentKey(input);
        if(!record&&(spent.get(key)??0)>now())fallbackKey=movingFallbackRequestId(input.requestId);
        spent.delete(key);
        mark(record??input,'warm_hit',record?1:0);
        if(!record){record=createRecord(input);if(fallbackKey)record.journalRequestId=fallbackKey;await admitRecord(record,at);}
        return await finishRecord(record,at);
      } catch(error) {
        reportPreparation(error,phase,{id:record?.id,requestId:input.requestId});
        // A record handed to the dealer while this question waited (keepLoading) is no longer this question's to cancel.
        // A question that fails by itself before the worker has called (its plan no longer holds, its voice failed)
        // leaves its job to the dealer in the same way; a failed job or a stopped dealer is cancelled as before.
        if(record)await release(record);
        throw error;
      }
      finally {if(record){pending.delete(record);if(!record.preload)unfollow(record);}}
    },
    async handleHttp(req,res) {
      const path=new URL(req.url,origin).pathname;
      if (!path.startsWith('/api/moving-speech/')) return false;
      let response;
      try {
        const request=new Request(origin+req.url,{method:req.method,headers:req.headers});
        // A capability no bank issued gets the ordinary denial of the first bank. No lane yet (every bank in the
        // project document, none verified so far): no bank capability exists, only the rest path below.
        const issuers=[...dealers.values(),...retired],issuer=issuers.find(lane=>lane.downloads.owns(request))??issuers[0];
        response=issuer?await issuer.downloads.response(request):null;
        if (!response) {
          const match=/^\/api\/moving-speech\/([a-f0-9]{32})\/rest$/.exec(path);
          if (!match || !['GET','HEAD'].includes(req.method) || new URL(req.url,origin).search) fail('moving_speech_rest_unavailable');
          if (relay.get(match[1])) response=await readRest(await relay.authorizeRest(match[1],req),request);
          else {
            const record=records.get(match[1]);
            if (!record) fail('moving_speech_rest_unavailable');
            await owner(record,req);
            response=await readRest(record.evidence,request);
          }
        }
      } catch {response=new Response(null,{status:403,headers:{'Cache-Control':'private, no-store'}});}
      res.writeHead(response.status,Object.fromEntries(response.headers));
      if (!response.body) res.end(); else {const stream=Readable.fromWeb(response.body);res.once('close',()=>stream.destroy());stream.once('error',()=>res.destroy());stream.pipe(res);}
      return true;
    },
    cancelActive: ()=>{relay.close();return Promise.all(active().map(cancel));},
    // A dealer's drift Off drains only that dealer's endpoint and attempts.
    cancelDealer: dealerId=>{relay.cancel(b=>b.dealerId===dealerId);return Promise.all(active().filter(r=>r.dealerId===dealerId).map(cancel));},
    // A player's own end (a new question, a closed tab, a logout): the answer stops; a submitted job whose worker has
    // not called yet is kept loading for the dealer (B2, keepLoading).
    cancelOwner: value=>{relay.cancel(b=>b.owner===value);return Promise.all(active().filter(r=>r.owner===value).map(release));},
    cancelPlayer: value=>{relay.cancel(b=>b.playerId===value);return Promise.all(active().filter(r=>r.playerId===value).map(release));},
    // Bank registry (speech-startup.mjs): a verified lane goes live without a restart. A dealer's earlier lane is
    // replaced: new questions use the new bank at once, attempts that already started finish on the old one.
    addLane(lane) {
      if (closing || !validLane(lane)) fail('moving_speech_configuration');
      const next=laneOf(lane),dealerId=next.bank.sourceSet.dealerId,previous=dealers.get(dealerId);
      if (!previous && dealers.size >= MOVING_SPEECH_MAX_LANES) {next.downloads.close();fail('moving_speech_configuration');}
      dealers.set(dealerId,next);
      // Another bank is another engine in the worker: nothing loaded counts for it.
      loaded.delete(dealerId);
      if (previous) retire(previous);
    },
    // The dealer is off (rejected, conflicting or withdrawn bank): its attempts are cancelled.
    removeLane(dealerId) {
      const previous=typeof dealerId==='string'?dealers.get(dealerId):undefined;
      if (!previous) return Promise.resolve([]);
      dealers.delete(dealerId); retire(previous); loaded.delete(dealerId);
      return api.cancelDealer(dealerId);
    },
    async close() {closing=true;releaseWarmGate();releasePreloader();server.off('upgrade',upgrade);relay.close();for(const lane of [...dealers.values(),...retired])lane.downloads.close();await Promise.all(active().map(cancel));wss.close();},
  };
  // Only a dealer this runtime supports (bank verified) is kept warm.
  const releaseWarmGate=movingSpeechWarmPolicy.gate(dealerId=>api.supports(dealerId));
  // B: a granted warm hold asks for the dealer's preload; an observation without any worker forgets a loaded model.
  const releasePreloader=movingSpeechWarmPolicy.preloader({start:(dealerId,info)=>api.preload(dealerId,info),
    down:dealerId=>{loaded.delete(dealerId);}});
  return Object.freeze(api);
}
