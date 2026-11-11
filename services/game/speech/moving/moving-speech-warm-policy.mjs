/**
 * Automatic warm worker for rörligt tal (9 November 2026). A moving dealer is
 * kept warm while its table is in use, so the first answer does not wait for a
 * GPU cold start (about 60 s cold against 5-6 s warm from finished text):
 * - a seated shared table (each open, revalidated room socket's presence
 *   touch, shared-room-service.mjs) holds its room's dealer;
 * - a solo round start with a moving dealer, and every spoken line's start
 *   and end (moving-speech-runtime.mjs), hold that dealer.
 * Each hold lasts the configured hold (CROUPIER_MOVING_SPEECH_WARM_HOLD_MS,
 * default 15 min) from the latest activity: the worker cools 15 min after the
 * last player left or the last line ended. Room presence alone holds a dealer
 * at most CROUPIER_MOVING_SPEECH_WARM_IDLE_MAX_MS (default 1 h) after its last
 * spoken line or solo round (or, without one, after the first presence in
 * this process): a forgotten tab does not keep a GPU warm until the warm cap. Admin's mode decides in the drift
 * row (controller.holdWarm): Off never warms, Saving allows it, Warm is
 * Admin's own timed period. This module only forwards activity, at most once a
 * minute per dealer; the drift executor journals the cost and writes the
 * provider. Hooks never throw and never delay the table.
 *
 * Preload (10 November 2026): workersMin 1 starts the container but not the
 * lip-sync model, which the dealer's first job loads (31-52 s in production).
 * When a dealer's drift executor has had a warm period granted and observed
 * (warmed) it tells the speech runtime, which starts one preload job for that
 * dealer (moving-speech-runtime.mjs preload); an observation without any
 * worker (workerDown) tells it that nothing is loaded any more. Both are only
 * forwarded here, to the one runtime that registered (preloader).
 *
 * Retry (11 November 2026): a preload refused before anything was paid or sent
 * is asked for again in the same warm period. The runtime answers 'later' to
 * warmed (the lane holds another job right now) or reports a started attempt
 * that was refused (preloadRefused); the dealer's drift executor, which knows
 * the period, counts and spaces the retries (lane.retryPreload).
 */
import {MOVING_WARM_IDLE_MAX_DEFAULT_MS} from '../../../../packages/presentation/contracts/moving-drift/moving-drift-warm.mjs';

export const MOVING_SPEECH_WARM_REFRESH_MS = 60000;
/** A room's dealer is read again after this long (a republished table may change it). */
export const MOVING_SPEECH_ROOM_DEALER_TTL_MS = 300000;
const ROOM_LIMIT = 1000;
const DEALER = /^[a-z][a-z0-9-]{0,39}$/;

export function createMovingSpeechWarmPolicy({now = Date.now} = {}) {
  // engaged: per dealer, the last spoken line or solo round (or the first room presence).
  const lanes = new Map(), rooms = new Map(), sent = new Map(), engaged = new Map();
  let supports = null, preload = null;
  function activity(dealerId, reason) {
    const lane = typeof dealerId === 'string' ? lanes.get(dealerId) : undefined;
    // A dealer whose bank is not verified yet (or was rejected) is not warmed.
    if (!lane || supports && supports(dealerId) !== true) return false;
    const at = now(), last = sent.get(dealerId);
    if (reason !== 'room') engaged.set(dealerId, at);
    else if (!engaged.has(dealerId)) engaged.set(dealerId, at);
    else if (at - engaged.get(dealerId) >= (lane.idleMaxMs ?? MOVING_WARM_IDLE_MAX_DEFAULT_MS)) return false;
    if (last !== undefined && at >= last && at - last < Math.min(MOVING_SPEECH_WARM_REFRESH_MS, Math.floor(lane.holdMs / 4))) return false;
    sent.set(dealerId, at);
    // A refused or failed hold is retried on the next activity after the same interval, never in a loop.
    Promise.resolve().then(() => lane.hold({reason})).catch(() => {});
    return true;
  }
  function presence(roomId, resolveDealer) {
    if (!lanes.size || typeof roomId !== 'string' || !roomId || typeof resolveDealer !== 'function') return;
    const at = now(), entry = rooms.get(roomId);
    if (entry?.dealerId) activity(entry.dealerId, 'room');
    if (entry && (entry.pending || at >= entry.at && at - entry.at < MOVING_SPEECH_ROOM_DEALER_TTL_MS)) return;
    if (!entry && rooms.size >= ROOM_LIMIT) rooms.delete(rooms.keys().next().value);
    const next = {at:entry?.at ?? at, dealerId:entry?.dealerId ?? null, pending:true};
    rooms.set(roomId, next);
    Promise.resolve().then(resolveDealer).then(dealerId => {
      const known = typeof dealerId === 'string' && DEALER.test(dealerId) ? dealerId : null;
      if (rooms.get(roomId) === next) rooms.set(roomId, {at:now(), dealerId:known, pending:false});
      if (known && known !== next.dealerId) activity(known, 'room');
    }, () => {
      // An unreadable room is asked again after a minute, keeping the dealer it had.
      if (rooms.get(roomId) === next) rooms.set(roomId, {at:now() - MOVING_SPEECH_ROOM_DEALER_TTL_MS + MOVING_SPEECH_WARM_REFRESH_MS,
        dealerId:next.dealerId, pending:false});
    });
  }
  return Object.freeze({
    activity, presence,
    /** One drift runtime per dealer: {hold({reason}) => Promise, holdMs, idleMaxMs?, retryPreload?() => boolean}.
     * Returns its unregister. */
    register(dealerId, lane) {
      if (typeof dealerId !== 'string' || typeof lane?.hold !== 'function' || !Number.isSafeInteger(lane.holdMs) || lane.holdMs < 1
        || lane.idleMaxMs !== undefined && (!Number.isSafeInteger(lane.idleMaxMs) || lane.idleMaxMs < 1)
        || lane.retryPreload !== undefined && typeof lane.retryPreload !== 'function') {
        throw Object.assign(Error('moving_speech_warm_configuration'), {code:'moving_speech_warm_configuration'});
      }
      lanes.set(dealerId, lane); sent.delete(dealerId); engaged.delete(dealerId);
      return () => { if (lanes.get(dealerId) === lane) { lanes.delete(dealerId); sent.delete(dealerId); engaged.delete(dealerId); } };
    },
    /** The speech runtime's readiness: only a dealer it supports is warmed. Returns its release. */
    gate(predicate) {
      if (typeof predicate !== 'function') return () => {};
      supports = predicate;
      return () => { if (supports === predicate) supports = null; };
    },
    /** The speech runtime's preload: {start(dealerId, {reason, attempt}) -> true | false | 'later' | null, down(dealerId)}.
     * Returns its release. */
    preloader(handler) {
      if (typeof handler?.start !== 'function' || typeof handler.down !== 'function') return () => {};
      preload = handler;
      return () => { if (preload === handler) preload = null; };
    },
    /** A dealer's warm period has begun (granted, written and observed), or its preload is asked for again: reason
     * 'auto' (a hold) or 'admin', attempt 0 for the period's first ask and n for its n:th retry.
     * true: a preload was started; false: none is needed or possible in this period; 'later': the lane holds another
     * job right now, ask again (a counted retry); null: nobody could take the report yet (no speech runtime
     * registered, or the dealer's bank is not verified), so the executor asks again without counting. */
    warmed(dealerId, {reason, attempt} = {}) {
      if (typeof dealerId !== 'string' || !DEALER.test(dealerId)) return false;
      if (!preload) return null;
      try {
        const started = preload.start(dealerId, {reason, attempt});
        return started === null ? null : started === 'later' ? 'later' : started === true;
      } catch { return false; }
    },
    /** A started preload was refused before anything was paid or sent: the dealer's drift executor asks again while
     * the period lasts and its retries are not used up. Answers whether a retry was armed. Never throws. */
    preloadRefused(dealerId) {
      try { return lanes.get(dealerId)?.retryPreload?.() === true; } catch { return false; }
    },
    /** The dealer's endpoint was observed without any worker: whatever a job had loaded is gone. */
    workerDown(dealerId) {
      if (!preload || typeof dealerId !== 'string') return;
      try { preload.down(dealerId); } catch { /* A hook never fails the drift executor. */ }
    },
  });
}

/** The process's one policy: drift runtimes register here and the hooks below report to it. */
export const movingSpeechWarmPolicy = createMovingSpeechWarmPolicy();

/** Hook: an open room socket's presence (shared-room-service.mjs touch). resolveDealer() reads the room's dealer. */
export function noteMovingSpeechPresence(roomId, resolveDealer) {
  try { movingSpeechWarmPolicy.presence(roomId, resolveDealer); } catch { /* A hook never fails the table. */ }
}
/** Hook: a solo round start or a spoken line (moving-speech-runtime.mjs). */
export function noteMovingSpeechActivity(dealerId, reason) {
  try { movingSpeechWarmPolicy.activity(dealerId, reason); } catch { /* A hook never fails speech. */ }
}
