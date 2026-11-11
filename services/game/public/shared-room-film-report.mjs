// Filmfel till motorns logg (11 Nov 2026): at Maud's table a phone said "Filmen kunde inte spelas" and the engine's log
// said nothing. A film step the shared table could not play is posted once to /api/shared-room/<room>/film-error
// (services/game/shared-room/shared-room-film-report.mjs): our own code, the clip's UUID, the step's kind, whether the
// tab was hidden and a coarse device class. The user agent never leaves the browser: only phone/tablet/desktop and
// ios/android/other are derived from it here. At most `limit` reports a minute, one per code and clip; never awaited,
// never retried, and a failed report changes nothing on the page.
const CODES = new Set(['local_film_no_presented_frame', 'local_film_incomplete', 'local_film_stalled', 'local_film_download_stalled',
  'local_film_unavailable']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, KIND = /^[a-z][a-z-]{0,23}$/;

/** The coarse device class only: a touch screen whose short side is under 600 px is a phone. */
export function filmDeviceClass(env = globalThis) {
  let coarse = false, side = 0, agent = '', touches = 0;
  try { coarse = env.matchMedia?.('(pointer: coarse)')?.matches === true; } catch {}
  try { side = Math.min(Number(env.screen?.width) || 0, Number(env.screen?.height) || 0); } catch {}
  try { agent = String(env.navigator?.userAgent ?? ''); touches = Number(env.navigator?.maxTouchPoints) || 0; } catch {}
  // iPadOS reports a Mac user agent; a Mac with a touch screen is an iPad.
  const os = /iPhone|iPad|iPod/.test(agent) || /Macintosh/.test(agent) && touches > 1 ? 'ios' : /Android/.test(agent) ? 'android' : 'other';
  const device = !(side > 0) ? 'unknown' : coarse ? side < 600 ? 'phone' : 'tablet' : 'desktop';
  return { device, os };
}

export function createFilmFailureReport({ roomId, fetch = globalThis.fetch?.bind(globalThis), env = globalThis, now = Date.now, limit = 6, windowMs = 60000 } = {}) {
  if (typeof roomId !== 'string' || !/^[a-z0-9_-]{1,128}$/.test(roomId) || typeof fetch !== 'function') return () => false;
  const url = `/api/shared-room/${roomId}/film-error`, seen = new Set();
  let windowStart = -Infinity, sent = 0;
  return failure => {
    try {
      const at = now();
      if (at - windowStart >= windowMs || at < windowStart) { windowStart = at; sent = 0; seen.clear(); }
      const code = CODES.has(failure?.code) ? failure.code : 'local_film_failed';
      const clipId = typeof failure?.mediaId === 'string' && UUID.test(failure.mediaId) ? failure.mediaId : null;
      const key = code + ' ' + (clipId ?? '');
      if (sent >= limit || seen.has(key)) return false;
      seen.add(key); sent++;
      let hidden;
      try { hidden = env.document?.visibilityState === 'hidden'; } catch {}
      const body = { code, ...filmDeviceClass(env), ...(typeof failure?.kind === 'string' && KIND.test(failure.kind) ? { kind: failure.kind } : {}),
        ...(clipId ? { clipId } : {}), ...(Number.isInteger(failure?.status) && failure.status >= 100 && failure.status <= 599 ? { status: failure.status } : {}),
        ...(typeof hidden === 'boolean' ? { hidden } : {}), ...(typeof failure?.shown === 'boolean' ? { shown: failure.shown } : {}) };
      Promise.resolve(fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', keepalive: true,
        ...(typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(5000) } : {}) }))
        .then(response => response?.body?.cancel?.(), () => {}).catch(() => {});
      return true;
    } catch { return false; }
  };
}
