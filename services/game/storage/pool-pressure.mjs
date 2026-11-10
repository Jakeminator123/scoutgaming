// The engine's one PostgreSQL pool (postgres-store.mjs, max 8) serves the table, the Studio reads, the speech journal
// and every speech check, and one check runs several reads side by side (10 Nov 2026). open() starts one window (one
// answer); its close() returns the most queries that were waiting for a connection while the window was open, so
// queueing shows on the answer's timing line. A count only: no query, text or client is read.
//
// pg's Pool queues a request synchronously in connect() and hands an idle client over on the next tick, so the count
// is sampled once that tick has passed (setImmediate): what is still queued then is waiting for a client to be released.
// A pool without a numeric waitingCount (a test or QA pool) gives null and is left untouched.
export function createPoolPressure(pool, { defer = setImmediate } = {}) {
  if (!pool || typeof pool.connect !== 'function' || !Number.isSafeInteger(pool.waitingCount) || typeof defer !== 'function') {
    return Object.freeze({ open: () => () => null });
  }
  const windows = new Set();
  let queued = false;
  const sample = () => {
    queued = false;
    let waiting;
    try { waiting = pool.waitingCount; } catch { return; }
    if (!Number.isSafeInteger(waiting) || waiting < 0) return;
    for (const entry of windows) if (waiting > entry.max) entry.max = waiting;
  };
  const connect = pool.connect;
  // pool.query() takes its client through this.connect() as well, so every request passes here.
  pool.connect = function connectSampled(...args) {
    const result = connect.apply(this, args);
    if (windows.size && !queued) { queued = true; try { defer(sample); } catch { queued = false; } }
    return result;
  };
  return Object.freeze({
    open() {
      const entry = { max: 0 };
      windows.add(entry);
      let closed = false;
      return () => { if (!closed) { closed = true; windows.delete(entry); } return entry.max; };
    },
  });
}
