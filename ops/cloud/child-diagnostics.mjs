// Production children keep their stdout discarded except for this allowlist of
// finite moving-speech/drift, shared-table, speech-startup and settle diagnostics. Every
// forwarded field is an enum, a safe application code, a bounded identifier or a bounded count
// or duration (one moving stream timing line per spoken answer, at most 300 per process); text, URLs,
// tickets, player identifiers, provider responses and arbitrary objects never reach the
// parent log. Not forwarded on purpose: the solo chat's per-stage speech timing traces, saved-reply
// successes and per-advice idle records (volume would exhaust the per-process cap). The shared table's
// one timing line per question is forwarded (10 Nov 2026) with its own cap.
import { sanitizeDriftGuardDiagnostic } from '../../services/game/moving-drift-diagnostics.mjs';

const CODE = /^[a-z][a-z0-9_]{0,63}$/, PHASE = /^[a-z][a-z0-9_-]{0,63}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, HEX32 = /^[a-f0-9]{32}$/;
const SOCKET_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DEALER = /^[a-z][a-z0-9-]{0,39}$/;
const READBACK_PHASES = new Set(['claim', 'configuration', 'cancel', 'reconcile', 'provider_observation', 'session_read', 'controller_observe']);
const own = (value, key) => {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
};
const pick = (value, fields) => {
  const output = {};
  for (const [key, accept] of Object.entries(fields)) {
    const candidate = own(value, key);
    if (!accept(candidate)) return null;
    output[key] = candidate;
  }
  return output;
};
const oneOf = set => candidate => set.has(candidate);
const code = candidate => typeof candidate === 'string' && CODE.test(candidate);
const phase = candidate => typeof candidate === 'string' && PHASE.test(candidate);
const nullableId = pattern => candidate => candidate === null || typeof candidate === 'string' && pattern.test(candidate);
const matches = pattern => candidate => typeof candidate === 'string' && pattern.test(candidate);
const REPLY_LIBRARY_FAILURES = new Map([['skipped', 'reply_library_capture_limit'], ['failed', 'reply_library_save_failed']]);
// Room chat ids are prefixed (`chat-<uuid>`); the receipt is kept and the id dropped rather than losing the line.
const receipt = value => pick({ ...value, requestId: matches(UUID)(own(value, 'requestId')) ? own(value, 'requestId') : null },
  { code, phase, streamId: nullableId(HEX32), requestId: nullableId(UUID) });
// A stream or preparation receipt also names the original code behind its allowlisted one (moving-speech-runtime.mjs
// FAILURE_CAUSE: any identifier of our own shape, stale_round_revision and shared_room_chat_* included); a missing or
// unsafe cause becomes null, the line is kept.
const CAUSE = /^[a-z][a-z0-9_]{2,80}$/;
// detail (11 Nov 2026, the preparation receipt): why the lane did not admit, one of the drift controller's fixed
// sub-reasons (moving-drift-controller.mjs admissionRefusal); left out when absent or unsafe.
const DETAIL = /^[a-z][a-z0-9_]{2,40}$/;
const detail = candidate => typeof candidate === 'string' && DETAIL.test(candidate);
const streamReceipt = value => {
  const output = receipt(value), cause = own(value, 'cause');
  return output && { ...output, cause: typeof cause === 'string' && CAUSE.test(cause) ? cause : null, ...optional(value, { detail }) };
};
// One line per moving answer's GPU stream (moving-speech-runtime.mjs createStreamTiming): counts and milliseconds.
const count = candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 1000000;
const millis = candidate => candidate === null || Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 86400000;
const streamTiming = value => pick(value, { streamId: nullableId(HEX32), dealerId: nullableId(DEALER),
  room: candidate => typeof candidate === 'boolean', outcome: oneOf(new Set(['complete', 'interrupted'])),
  chunks: count, frames: count, firstChunkMs: millis, totalMs: millis, maxGapMs: millis, meanGapMs: millis,
  transferChecks: count, transferMaxMs: millis, outputChecks: count, outputMaxMs: millis, currentChecks: count, currentMaxMs: millis });
const duration = candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 86400000;
const flag = candidate => typeof candidate === 'boolean';
// Listed optional fields only, each copied when it passes; an absent or unsafe one is left out and the line is kept.
function optional(value, fields) {
  const output = {};
  for (const [key, accept] of Object.entries(fields)) {
    const candidate = own(value, key);
    if (candidate !== undefined && accept(candidate)) output[key] = candidate;
  }
  return output;
}
// The table's chat timing line (shared-room-chat.mjs, one per admitted question, 10 Nov 2026): step durations in ms,
// booleans and closed labels. Never text, ids or the asker. requestedModel only from the Director's closed list
// (packages/director/product-speech.mjs PRODUCT_SPEECH_MODELS plus the relay's gateway-default); error only as one of
// the route's public codes (shared-room-chat.mjs rejection).
const CHAT_TIMING_MS = ['memberMs', 'contextMs', 'memoryMs', 'speechSelectMs', 'modelMs', 'answerCheckMs', 'reactionWaitMs',
  'speechMs', 'prewarmMs', 'workerReadyMs', 'ttsFirstByteMs', 'firstFrameMs'];
// roundChanged (10 Nov 2026): the answer went out although the round or betting window moved before its text.
const CHAT_TIMING_FLAGS = ['warmHit', 'reserveWarm', 'ttsStartedBeforeReady', 'escalated', 'roundChanged'];
// poolWaitingMax (10 Nov 2026): the most queries waiting for a connection of the engine's pool during the answer.
const CHAT_TIMING_COUNTS = ['poolWaitingMax'];
// The admission phases of moving_speech_start, as moving-speech-runtime.mjs MOVING_SPEECH_START_PHASES (not imported:
// that module loads ws; a test keeps the two lists equal).
export const MOVING_SPEECH_START_PHASES = Object.freeze(['drainMs', 'guardMs', 'voiceMs', 'publicationMs', 'sourceMs',
  'admitMs', 'submitMs', 'admissionMs', 'admitCheckMs', 'leaseMs', 'capacityMs', 'reserveMs', 'submitGuardMs',
  'submitMarkMs', 'submitCapacityMs', 'submitCheckMs', 'runpodPostMs', 'attachMs']);
export const CHAT_TIMING_MODELS = Object.freeze(['gateway-default', 'gpt-5.4-mini', 'gpt-6-luna', 'gpt-5.6-terra']);
const CHAT_ERRORS = new Set(['shared_room_invalid_request', 'shared_room_method_not_allowed', 'shared_room_invalid_origin',
  'shared_room_json_required', 'shared_room_body_too_large', 'shared_room_chat_not_member', 'stale_round_revision',
  'shared_room_chat_member_changed', 'shared_room_chat_busy', 'shared_room_chat_too_soon', 'shared_room_chat_dealer_unavailable',
  'openclaw_not_configured', 'product_speech_relay_not_configured', 'shared_room_chat_cancelled', 'shared_room_chat_memory_changed',
  'shared_room_authentication_required', 'shared_room_forbidden', 'shared_room_chat_unavailable']);
const PROVIDER_ERROR = /^(?:openclaw|product_speech|stale_openclaw|invalid_openclaw|disallowed_openclaw)_[a-z0-9_]{1,48}$/;
const chatTiming = value => {
  if (!duration(own(value, 'totalMs'))) return null;
  return { totalMs: own(value, 'totalMs'), ...optional(value, {
    ...Object.fromEntries(CHAT_TIMING_MS.map(key => [key, duration])), ...Object.fromEntries(CHAT_TIMING_FLAGS.map(key => [key, flag])),
    ...Object.fromEntries(CHAT_TIMING_COUNTS.map(key => [key, count])),
    // speechReason, speechDetail (11 Nov 2026): why a spoken answer became text only, and why the lane did not admit.
    speechReason: candidate => typeof candidate === 'string' && CAUSE.test(candidate), speechDetail: detail,
    speech: oneOf(new Set(['stream', 'text-only', 'none'])), reaction: oneOf(new Set(['with-answer', 'after-answer', 'none', 'not-requested'])),
    routeStage: oneOf(new Set(['start', 'complete', 'escalate', 'error', 'relay', 'relay-legacy'])), requestedModel: oneOf(new Set(CHAT_TIMING_MODELS)),
    error: candidate => CHAT_ERRORS.has(candidate) || typeof candidate === 'string' && PROVIDER_ERROR.test(candidate) }) };
};
// Warm worker lines (moving-drift-warm.mjs, moving-drift-executor.mjs, moving-speech-runtime.mjs): dealer, closed modes
// and reasons, a deadline (epoch ms), an estimate in micro-USD; never the endpoint id.
// submission_pending (11 Nov 2026): a lost POST reply waits for its release on the endpoint, so no worker is kept warm.
const WARM_REASONS = new Set(['admin', 'auto', 'drain', 'deadline', 'off', 'idle', 'budget', 'submission_pending', 'shutdown', 'shutdown_failed',
  'fail_safe_deadline', 'fail_safe_tick_failed', 'fail_safe_failed', 'warm_disabled', 'warm_disabled_failed', 'configuration_invalid']);
const epoch = candidate => candidate === null || Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 8640000000000000;
const microUsd = candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 100000000;

// The opening line said over the deal (shared-room-opening-line.mjs, PR E), one line per step of a round's line:
// requested (the round's first bet), text, ready, used (the start carries it), dropped (reason: our own code, for
// example opening_line_late or a speech port code) and unheard. sinceMs counts from the request, so the race against
// the betting window (20 s) is readable. Never the room, the round, the text or a player.
// detail (11 Nov 2026, dropped): why the lane did not admit the line (the drift controller's sub-reason), or which part
// of the plan changed (opening_line_plan_changed: start_reveals, round, takes, takes_unfilmed, reservation, renders, no_seats).
// buffered (11 Nov 2026): the rendered line's tickets went to sockets that buffer it before the start; sockets counts them.
const openingLine = value => optional(value, { dealerId: matches(DEALER), sinceMs: duration, renders: count, ver: count, sockets: count,
  reason: candidate => typeof candidate === 'string' && CAUSE.test(candidate), detail });

// A room socket's end and a slow refresh read (shared-room-channel.mjs, 11 Nov 2026). The socket nonce of the identity line
// above is the only id; the close code, the channel's own reason and cause, and milliseconds. Never a room or a player.
const SOCKET_CLOSE_CAUSES = new Set(['read_timeout', 'read_failed', 'read_behind', 'inconsistent', 'invalid_state', 'unauthorized',
  'expired', 'backpressure', 'send_failed', 'socket_error', 'read_only', 'restart', 'capacity', 'internal', 'closed']);
// The close reasons the channel sends, and the two a peer's close may carry (the browser's own and the public proxy's
// default, as transport_closed): the browser chooses a peer's text, so any other reason is left out.
const SOCKET_CLOSE_REASONS = new Set(['shared_room_closed', 'shared_room_unauthorized', 'shared_room_capacity', 'shared_room_read_only',
  'shared_room_unavailable', 'shared_room_backpressure', 'shared_room_restart', 'transport_closed']);
const READ_OUTCOMES = new Set(['sent', 'retry', 'closed', 'reread', 'behind', 'inconsistent']);
// retry_wait: a close while the channel waited to read a failed pair again (shared_room_socket_closed readingStep).
const READ_STEPS = new Set(['check', 'read', 'project', 'recheck', 'retry_wait']);
const closeCode = candidate => candidate === null || Number.isInteger(candidate) && candidate >= 1000 && candidate <= 4999;
const socketNonce = matches(SOCKET_UUID);
const socketClosed = value => {
  const output = pick(value, { by: oneOf(new Set(['engine', 'peer'])), code: closeCode, ageMs: duration });
  return output && { ...output, ...optional(value, { socketNonce, reason: oneOf(SOCKET_CLOSE_REASONS), cause: oneOf(SOCKET_CLOSE_CAUSES),
    lastReadMs: millis, frames: count, readingMs: duration, readingStep: oneOf(READ_STEPS) }) };
};
const readTiming = value => {
  const output = pick(value, { outcome: oneOf(READ_OUTCOMES), totalMs: duration });
  return output && { ...output, ...optional(value, { socketNonce, cause: oneOf(SOCKET_CLOSE_CAUSES), retry: flag, pending: oneOf(READ_STEPS),
    timeoutMs: duration, checkMs: duration, snapshotMs: duration, presentationMs: duration, recheckMs: duration, poolWaitingMax: count }) };
};
// A table command's time to authorize and to commit (shared-room-service.mjs onCommandTiming): its op and milliseconds only.
const commandTiming = value => {
  const output = pick(value, { op: matches(/^[a-z][A-Za-z]{0,23}$/), authorizeMs: duration, transactionMs: duration });
  return output && { ...output, ...optional(value, { replay: flag }) };
};
// A film the shared table's player could not play (shared-room-film-report.mjs): our own code, the clip's UUID, the step's
// kind and a coarse device class. Never the room, the player, a user agent or a URL.
const FILM_FAILURE_CODES = new Set(['local_film_no_presented_frame', 'local_film_incomplete', 'local_film_stalled',
  'local_film_download_stalled', 'local_film_unavailable', 'local_film_failed']);
const filmFailed = value => {
  const output = pick(value, { code: oneOf(FILM_FAILURE_CODES), device: oneOf(new Set(['phone', 'tablet', 'desktop', 'unknown'])),
    os: oneOf(new Set(['ios', 'android', 'other'])) });
  return output && { ...output, ...optional(value, { kind: matches(/^[a-z][a-z-]{0,23}$/), clipId: matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    status: candidate => Number.isInteger(candidate) && candidate >= 100 && candidate <= 599, hidden: flag, shown: flag }) };
};

export const CHILD_DIAGNOSTIC_EVENTS = Object.freeze({
  shared_room_socket_identity: value => pick(value, {
    processId: candidate => typeof candidate === 'string' && SOCKET_UUID.test(candidate),
    socketNonce: candidate => typeof candidate === 'string' && SOCKET_UUID.test(candidate),
    at: candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 8640000000000000,
  }),
  shared_room_socket_closed: socketClosed,
  shared_room_read_timing: readTiming,
  shared_room_command_timing: commandTiming,
  shared_room_film_failed: filmFailed,
  speech_startup_unavailable: value => pick(value, {state:oneOf(new Set(['unavailable'])),
    reason:oneOf(new Set(['configuration_invalid','configuration_or_bank_invalid','bank_preflight_timeout']))}),
  moving_drift_guard_rejected: value => { const { event: _event, ...rest } = value; return sanitizeDriftGuardDiagnostic(rest); },
  moving_drift_readback_timing: value => pick(value, { phase: oneOf(READBACK_PHASES), result: oneOf(new Set(['success', 'failure'])),
    durationClass: oneOf(new Set(['fast', 'slow', 'overdue', 'invalid'])) }),
  moving_drift_readback_failed: value => pick(value, { code }),
  moving_speech_preparation_failed: streamReceipt,
  moving_speech_stream_interrupted: streamReceipt,
  moving_speech_stream_timing: streamTiming,
  shared_room_chat_timing: chatTiming,
  // One line per spoken answer at its first mouth frame (moving-speech-runtime.mjs firstFrame). 10 Nov 2026: plus its
  // admission's phases in ms (MOVING_SPEECH_START_PHASES), each an integer 0-86,400,000 or left out.
  moving_speech_start: value => {
    const output = pick(value, { dealerId: matches(DEALER), room: flag, workerState: oneOf(new Set(['warm', 'ready', 'cold'])),
      warmHit: flag, textToFirstFrameMs: millis });
    return output && { ...output, ...optional(value, Object.fromEntries(MOVING_SPEECH_START_PHASES.map(key => [key, duration]))) };
  },
  moving_speech_warm: value => {
    const output = pick(value, { dealerId: matches(DEALER), mode: oneOf(new Set(['warm', 'cold', 'refused', 'unknown', 'off'])), reason: oneOf(WARM_REASONS) });
    return output && { ...output, ...optional(value, { untilMs: epoch, estimatedMicroUsd: microUsd, code }) };
  },
  moving_speech_warm_hold: value => pick(value, { dealerId: matches(DEALER), reason: oneOf(new Set(['speech', 'solo', 'room'])), untilMs: epoch }),
  // The model's preload when a warm period begins (moving-speech-runtime.mjs preload, 10 Nov 2026), one line per step:
  // started, ready (the worker called: the model is loaded), adopted (a question took the job over), skipped and
  // failed. ms counts from the preload's start; reason and code are our own identifiers (the warm period's reason, why
  // it was skipped, the failed phase and its code). Never an id, a room, a player or a text.
  // 11 Nov 2026: kept (a question's or an opening line's job handed to the dealer because its worker had not called
  // yet; reason opening_dropped or question_gone), attempt (which retry of the warm period, absent for the first
  // try) and detail (why the lane did not admit).
  moving_speech_preload: value => {
    const output = pick(value, { dealerId: matches(DEALER), mode: oneOf(new Set(['started', 'ready', 'adopted', 'kept', 'skipped', 'failed'])) });
    return output && { ...output, ...optional(value, { ms: duration, reason: code, code, detail,
      attempt: candidate => Number.isSafeInteger(candidate) && candidate >= 1 && candidate <= 1000 }) };
  },
  // A submission that ended without a job (moving-speech-session.mjs reportUncertain, 11 Nov 2026): whether the POST
  // was sent at all (stage), the class of the provider's answer and, for an HTTP answer, its status code. Never a
  // body, a header or a job id.
  moving_speech_submission_uncertain: value => {
    const output = pick(value, { streamId: matches(HEX32), stage: oneOf(new Set(['before_post', 'post'])),
      response: oneOf(new Set(['not_sent', 'http_4xx', 'http_5xx', 'http_other', 'cancelled', 'timeout', 'invalid_reply', 'network'])) });
    return output && { ...output, ...optional(value, { status: candidate => Number.isInteger(candidate) && candidate >= 100 && candidate <= 599,
      code: candidate => typeof candidate === 'string' && CAUSE.test(candidate), ms: duration }) };
  },
  // A submission that was marked but never sent, and released as such at once (moving-speech-session.mjs
  // reportUnsent, 11 Nov 2026): the code of the check that failed before the POST and, when it was the capacity
  // proof, its counters (health: running, initializing, throttled; listed started workers: pods running, starting;
  // the endpoint's workersMin). Nothing is blocked after this line; the uncertain line above is a different outcome.
  moving_speech_submission_unsent: value => {
    const output = pick(value, { streamId: matches(HEX32) }), small = candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 1000;
    return output && { ...output, ...optional(value, { code: candidate => typeof candidate === 'string' && CAUSE.test(candidate),
      running: small, initializing: small, throttled: small, pods: small, starting: small, workersMin: small }) };
  },
  // The recovery of a lost POST reply (moving-speech-session.mjs): released once it had expired and the endpoint was
  // empty, kept (with the recovery's own reason), or its recovery lease could not be dropped. The health snapshot the
  // release was proved with stays in the engine's own log.
  moving_speech_submission_expired_released: value => pick(value, { state: oneOf(new Set(['submission_started', 'submission_uncertain'])) }),
  moving_speech_submission_expired_kept: value => pick(value, { reason: code }),
  moving_speech_recovery_lease_unverified: () => ({}),
  opening_line_requested: openingLine, opening_line_text: openingLine, opening_line_ready: openingLine, opening_line_buffered: openingLine,
  opening_line_used: openingLine, opening_line_dropped: openingLine, opening_line_unheard: openingLine,
  moving_speech_recovery: value => pick(value, { dealerId: candidate => typeof candidate === 'string' && DEALER.test(candidate),
    unresolved: candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 100000 }),
  moving_speech_cleanup_requires_recovery: () => ({}),
  // Background bank archive verification after readiness (speech-startup.mjs): the dealer turns on, or stays off.
  moving_speech_bank: value => own(value, 'state') === 'ready'
    ? pick(value, { dealerId: matches(DEALER), state: oneOf(new Set(['ready'])) })
    : pick(value, { dealerId: matches(DEALER), state: oneOf(new Set(['unavailable'])),
      reason: oneOf(new Set(['configuration_or_bank_invalid', 'bank_verification_timeout', 'bank_verification_error'])) }),
  // One line per interrupted moving answer with a job (moving-speech-session.mjs finalize, 10 Nov 2026): cancel
  // 'worker' = the worker ended its own job within the grace, no provider cancel (no container restart); 'provider' =
  // the provider cancel ran (graceMs null: no grace, the worker had not answered on the channel yet).
  moving_speech_session_end: value => pick(value, { streamId: matches(HEX32),
    reason: oneOf(new Set(['cancelled', 'disconnected', 'other'])), avbryt: candidate => typeof candidate === 'boolean',
    cancel: oneOf(new Set(['worker', 'provider'])), graceMs: millis,
    status: candidate => candidate === null || ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(candidate),
    outcome: oneOf(new Set(['released', 'provider_status_unknown', 'provider_not_terminal', 'journal_error'])),
    ms: candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 86400000 }),
  // The shared table could not start; operators follow this line (ENVIRONMENT-VARIABLES.md#delade-blackjackrum--avgränsad-inkoppling).
  shared_room_runtime_unavailable: () => ({}),
  generated_speech_still_disabled: () => ({}),
  // Only the two failure states; a successful save is not logged.
  speech_reply_library: value => {
    const state = own(value, 'state'), failure = own(value, 'code');
    return REPLY_LIBRARY_FAILURES.has(state) && REPLY_LIBRARY_FAILURES.get(state) === failure ? { state, code: failure } : null;
  },
  // A post-commit cleanup failed after an accepted Studio command; the player is never named.
  // The action is required; an unexpected optional field is omitted so the failure still reaches the log.
  studio_game_command_settle_failed: value => {
    const action = own(value, 'action');
    if (!matches(/^[a-z]{1,32}\/[a-z]{1,32}$/)(action)) return null;
    const output = { action };
    for (const [key, accept] of Object.entries({ hook: candidate => matches(/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)?:[a-z0-9_-]+$/)(candidate) && candidate.length <= 64, code,
      statusCode: candidate => Number.isInteger(candidate) && candidate >= 100 && candidate <= 599,
      step: oneOf(new Set(['speech', 'chat', 'probe'])) })) {
      const candidate = own(value, key);
      if (accept(candidate)) output[key] = candidate;
    }
    return output;
  },
});

function safeChildDiagnostic(line) {
  if (typeof line !== 'string' || line.length > 4096 || !line.startsWith('{')) return null;
  let value;
  try { value = JSON.parse(line); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const event = own(value, 'event');
  const accept = typeof event === 'string' && Object.hasOwn(CHILD_DIAGNOSTIC_EVENTS, event) ? CHILD_DIAGNOSTIC_EVENTS[event] : null;
  if (!accept) return null;
  let output;
  try { output = accept(value); } catch { return null; }
  return output ? { event, line: JSON.stringify({ event, source: 'game', ...output }) } : null;
}
export const safeChildDiagnosticLine = line => safeChildDiagnostic(line)?.line ?? null;

// Own caps inside the shared one (review of #1262): the timing line comes once per spoken answer, so a busy process
// could otherwise spend the whole cap on it and crowd out the recovery and cleanup lines that follow. The same holds
// for the table's chat timing line and the per-answer start line (10 Nov 2026), and the warm worker's lines.
export const CHILD_DIAGNOSTIC_EVENT_LIMITS = Object.freeze({ moving_speech_stream_timing: 300, moving_speech_session_end: 300,
  shared_room_chat_timing: 300, moving_speech_start: 300, moving_speech_warm: 300, moving_speech_warm_hold: 300,
  moving_speech_preload: 300, moving_speech_submission_uncertain: 100, moving_speech_submission_unsent: 100,
  moving_speech_submission_expired_released: 100,
  moving_speech_submission_expired_kept: 100, moving_speech_recovery_lease_unverified: 100,
  opening_line_requested: 200, opening_line_text: 200, opening_line_ready: 200, opening_line_buffered: 200, opening_line_used: 200,
  opening_line_dropped: 200, opening_line_unheard: 200,
  // Every room socket ends (the proxy's lifetime alone ends one per player about every ten minutes): its own cap.
  shared_room_socket_closed: 600, shared_room_read_timing: 300, shared_room_command_timing: 300, shared_room_film_failed: 200 });
/** The caps count per hour (10 Nov 2026): the lines are the follow-up of every spoken answer, so a process that has
 * run for days must still log them. A looping child is still bounded: at most `limit` lines an hour. */
export const CHILD_DIAGNOSTIC_WINDOW_MS = 3600000;

// Bounded per hour so a looping child cannot flood the platform log.
export function createChildDiagnosticForwarder({ emit = value => console.warn(value), limit = 2000, eventLimits = CHILD_DIAGNOSTIC_EVENT_LIMITS,
  windowMs = CHILD_DIAGNOSTIC_WINDOW_MS, now = Date.now } = {}) {
  let forwarded = 0, windowStart = now();
  const perEvent = new Map();
  return line => {
    const at = now();
    if (at - windowStart >= windowMs || at < windowStart) { windowStart = at; forwarded = 0; perEvent.clear(); }
    if (forwarded >= limit) return;
    const safe = safeChildDiagnostic(line);
    if (!safe) return;
    if (Object.hasOwn(eventLimits, safe.event)) {
      const count = perEvent.get(safe.event) ?? 0;
      if (count >= eventLimits[safe.event]) return;
      perEvent.set(safe.event, count + 1);
    }
    forwarded++;
    try { emit(safe.line); } catch { /* Diagnostics never change the child lifecycle. */ }
  };
}

// The game logs events with console.info (stdout) or console.warn (stderr); the same allowlist
// filter is applied to both streams and shares one per-process cap.
export function withChildDiagnostics(specifications, options) {
  const forward = createChildDiagnosticForwarder(options);
  return { ...specifications, web: { ...specifications.web, onStdoutLine: forward, onStderrLine: forward } };
}
