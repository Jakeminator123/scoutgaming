// Freshness checks while a moving answer streams (10 Nov 2026). The checks still run, but they no longer set the
// stream's pace: per phase the first check is awaited; afterwards at most one check runs at a time, in the
// background, and the next starts no sooner than intervalMs after the previous one ended. A background check that
// fails, or (with timeoutMs) has not ended in time, is offered to onFailure at once; the caller stops the stream
// there and returns true, or returns false when the stream is already ending (the failure is then only a
// consequence). An accepted failure is the stream's failure: tick and settle throw it. onCheck(phase, ms) receives
// each finished check's duration.
// Latency (10 Nov 2026): a phase's first check is not awaited when a check of the same content passed within intervalMs:
// this pacer's own last passed check (the transport's transfer stands in for its first output), or passedAt from the
// caller (the transport's check stands in for the runtime's first current). It counts from when that check started,
// so its reads are at most intervalMs old; the next check of the phase then runs in the background as usual. With
// intervalMs 0 every first check is awaited, as before.
export function createStreamCheckPacer({ intervalMs, timeoutMs, onFailure = () => true, onCheck } = {}) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 0 || intervalMs > 60000
    || (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000))
    || typeof onFailure !== 'function' || (onCheck !== undefined && typeof onCheck !== 'function')) throw Error('invalid_moving_speech_stream_checks');
  const awaited = new Set();
  let running = null, endedAt = -Infinity, passedAt = -Infinity, failure = null;
  async function measured(phase, run) {
    const startedAt = performance.now();
    let passed = false;
    try { await run(phase); passed = true; }
    finally {
      endedAt = performance.now();
      if (passed) passedAt = Math.max(passedAt, startedAt);
      try { onCheck?.(phase, Math.max(0, Math.round(endedAt - startedAt))); } catch { /* Timing never changes a check. */ }
    }
  }
  // A check that hangs must not silently turn the checks off while frames keep flowing.
  function bounded(work) {
    if (timeoutMs === undefined) return work;
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(Error('moving_speech_check_timeout'), { code: 'moving_speech_check_timeout' })), timeoutMs);
      timer.unref?.();
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }
  async function settle() {
    await running;
    if (failure) throw failure;
  }
  return Object.freeze({
    // last: the stream's final chunk. It waits for a running check and starts none, so no check outlives the stream.
    // passedAt: performance.now() at the start of a caller's check of the same content that passed (see above).
    async tick(phase, run, { last = false, passedAt: shared } = {}) {
      if (failure) throw failure;
      if (!awaited.has(phase)) {
        await settle(); awaited.add(phase);
        const recent = Math.max(passedAt, Number.isFinite(shared) ? shared : -Infinity);
        if (performance.now() - recent < intervalMs) { endedAt = Math.max(endedAt, recent); return; }
        await measured(phase, run); return;
      }
      if (last) return settle();
      if (running || performance.now() - endedAt < intervalMs) return;
      running = (async () => {
        try { await bounded(measured(phase, run)); }
        catch (error) {
          let accepted = true;
          try { accepted = onFailure(error) !== false; } catch { /* An unknown outcome still fails closed. */ }
          if (accepted) failure ??= error;
        } finally { running = null; }
      })();
    },
    settle,
    get failure() { return failure; },
    // performance.now() at the start of the last check that passed, or -Infinity.
    get passedAt() { return passedAt; },
  });
}
