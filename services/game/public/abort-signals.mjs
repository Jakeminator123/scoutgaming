// AbortSignal.any is not available in older Safari. Keep the first reason and
// release every source listener when either the owner or its timeout aborts.
export function combineAbortSignals(signals) {
  const controller = new AbortController(), listeners = new Map();
  const abort = source => {
    for (const [signal, listener] of listeners) signal.removeEventListener('abort', listener);
    listeners.clear();
    if (!controller.signal.aborted) controller.abort(source.reason);
  };
  for (const signal of new Set(signals.filter(Boolean))) {
    if (signal.aborted) { abort(signal); break; }
    const listener = () => abort(signal);
    listeners.set(signal, listener);
    signal.addEventListener('abort', listener, {once:true});
  }
  return controller.signal;
}

// Safari without AbortSignal.timeout still bounds the complete request, including
// its response body. Owners may abort on completion; a returned Response alone
// does not finish the request. Unconsumed responses remain bounded by the deadline.
export function combineTimedAbortSignals(signals, milliseconds) {
  if (typeof AbortSignal.timeout === 'function') {
    return combineAbortSignals([...signals, AbortSignal.timeout(milliseconds)]);
  }
  const deadline = new AbortController();
  const signal = combineAbortSignals([...signals, deadline.signal]);
  if (!signal.aborted) {
    const timer = setTimeout(() => deadline.abort(new DOMException('The operation timed out.', 'TimeoutError')), milliseconds);
    timer?.unref?.();
    signal.addEventListener('abort', () => clearTimeout(timer), {once:true});
  }
  return signal;
}
