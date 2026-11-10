// Production children keep their stdout discarded except for this allowlist of
// finite moving-speech/drift, shared-table, speech-startup and settle diagnostics. Every
// forwarded field is an enum, a safe application code, a bounded identifier or a bounded count
// or duration (one moving stream timing line per spoken answer, at most 300 per process); text, URLs,
// tickets, player identifiers, provider responses and arbitrary objects never reach the
// parent log. Not forwarded on purpose: chat speech timing traces, saved-reply successes
// and per-advice idle records (volume would exhaust the per-process cap).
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
const streamReceipt = value => {
  const output = receipt(value), cause = own(value, 'cause');
  return output && { ...output, cause: typeof cause === 'string' && CAUSE.test(cause) ? cause : null };
};
// One line per moving answer's GPU stream (moving-speech-runtime.mjs createStreamTiming): counts and milliseconds.
const count = candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 1000000;
const millis = candidate => candidate === null || Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 86400000;
const streamTiming = value => pick(value, { streamId: nullableId(HEX32), dealerId: nullableId(DEALER),
  room: candidate => typeof candidate === 'boolean', outcome: oneOf(new Set(['complete', 'interrupted'])),
  chunks: count, frames: count, firstChunkMs: millis, totalMs: millis, maxGapMs: millis, meanGapMs: millis,
  transferChecks: count, transferMaxMs: millis, outputChecks: count, outputMaxMs: millis, currentChecks: count, currentMaxMs: millis });

export const CHILD_DIAGNOSTIC_EVENTS = Object.freeze({
  shared_room_socket_identity: value => pick(value, {
    processId: candidate => typeof candidate === 'string' && SOCKET_UUID.test(candidate),
    socketNonce: candidate => typeof candidate === 'string' && SOCKET_UUID.test(candidate),
    at: candidate => Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 8640000000000000,
  }),
  speech_startup_unavailable: value => pick(value, {state:oneOf(new Set(['unavailable'])),
    reason:oneOf(new Set(['configuration_invalid','configuration_or_bank_invalid','bank_preflight_timeout']))}),
  moving_drift_guard_rejected: value => { const { event: _event, ...rest } = value; return sanitizeDriftGuardDiagnostic(rest); },
  moving_drift_readback_timing: value => pick(value, { phase: oneOf(READBACK_PHASES), result: oneOf(new Set(['success', 'failure'])),
    durationClass: oneOf(new Set(['fast', 'slow', 'overdue', 'invalid'])) }),
  moving_drift_readback_failed: value => pick(value, { code }),
  moving_speech_preparation_failed: streamReceipt,
  moving_speech_stream_interrupted: streamReceipt,
  moving_speech_stream_timing: streamTiming,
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
// could otherwise spend the whole cap on it and crowd out the recovery and cleanup lines that follow.
export const CHILD_DIAGNOSTIC_EVENT_LIMITS = Object.freeze({ moving_speech_stream_timing: 300, moving_speech_session_end: 300 });

// Bounded per process lifetime so a looping child cannot flood the platform log.
export function createChildDiagnosticForwarder({ emit = value => console.warn(value), limit = 2000, eventLimits = CHILD_DIAGNOSTIC_EVENT_LIMITS } = {}) {
  let forwarded = 0;
  const perEvent = new Map();
  return line => {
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
