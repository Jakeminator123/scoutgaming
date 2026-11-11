// Filmfel från spelklienten (11 Nov 2026): at Maud's table a phone said "Filmen kunde inte spelas" and the engine's log said
// nothing. POST /api/shared-room/<room>/film-error carries one failure the player's browser saw
// (public/shared-room-film-report.mjs); the engine logs it as shared_room_film_failed: our own code, the clip's UUID, the
// step's kind and a coarse device class (phone/tablet/desktop, ios/android/other). Bounded before anything is read: POST,
// the exact browser origin, JSON of at most maxBodyBytes, at most perMinute reports a minute per process. Then one read
// of the player's session (a report needs a signed-in player) and at most perSession reports a minute per session. The
// room is only the route: neither it nor the player, the session, a user agent or a URL reaches the log.
const route = /^\/api\/shared-room\/([a-z0-9_-]{1,128})\/film-error$/;
export const FILM_FAILURE_CODES = Object.freeze(['local_film_no_presented_frame', 'local_film_incomplete', 'local_film_stalled',
  'local_film_download_stalled', 'local_film_unavailable', 'local_film_failed']);
const codes = new Set(FILM_FAILURE_CODES), devices = new Set(['phone', 'tablet', 'desktop', 'unknown']), systems = new Set(['ios', 'android', 'other']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, KIND = /^[a-z][a-z-]{0,23}$/;
const optional = { kind: value => typeof value === 'string' && KIND.test(value), clipId: value => typeof value === 'string' && UUID.test(value),
  status: value => Number.isInteger(value) && value >= 100 && value <= 599, hidden: value => typeof value === 'boolean', shown: value => typeof value === 'boolean' };
const respond = (status, error = null, headers = {}) => new Response(error ? JSON.stringify({ error }) : null, { status, headers: {
  ...(error ? { 'Content-Type': 'application/json' } : {}), 'Cache-Control': 'private, no-store', 'CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff', ...headers } });
const exactOrigin = value => {
  let url; try { url = new URL(value); } catch { throw new TypeError('Explicit canonical shared room origin required'); }
  if (typeof value !== 'string' || !['http:', 'https:'].includes(url.protocol) || url.origin !== value) throw new TypeError('Explicit canonical shared room origin required');
  return url.origin;
};
/** The one failure a report may carry, or null: every field known and valid, nothing else. */
export function readFilmFailure(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return null;
  if (Object.keys(value).some(key => !['code', 'device', 'os', ...Object.keys(optional)].includes(key))) return null;
  if (!codes.has(value.code) || !devices.has(value.device) || !systems.has(value.os)) return null;
  const output = { code: value.code, device: value.device, os: value.os };
  for (const [key, accept] of Object.entries(optional)) {
    if (value[key] === undefined) continue;
    if (!accept(value[key])) return null;
    output[key] = value[key];
  }
  return output;
}
async function readBody(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks = []; let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > limit) throw Object.assign(Error('shared_room_body_too_large'), { tooLarge: true });
      chunks.push(next.value);
    }
  } finally { try { await reader.cancel(); } catch {} }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

export function createSharedRoomFilmReport({ auth, origin, engineOrigin = origin, log, now = Date.now, perMinute = 60, perSession = 6, maxBodyBytes = 512 } = {}) {
  origin = exactOrigin(origin); engineOrigin = exactOrigin(engineOrigin);
  if (typeof auth?.binding !== 'function' || typeof log !== 'function' || typeof now !== 'function'
    || ![perMinute, perSession, maxBodyBytes].every(value => Number.isSafeInteger(value) && value >= 1 && value <= 4096)) {
    throw new TypeError('Explicit film report session, log and bounds required');
  }
  const origins = new Set([origin, engineOrigin]), sessions = new Map();
  let windowStart = -Infinity, admitted = 0;
  // One fixed minute for the process and its sessions: the sessions map never holds more than perMinute entries.
  const minute = () => { const at = now(); if (at - windowStart >= 60000 || at < windowStart) { windowStart = at; admitted = 0; sessions.clear(); } };
  return async function handle(request) {
    let url;
    try { url = new URL(request.url); } catch { return respond(400, 'shared_room_invalid_request'); }
    if (!route.test(url.pathname) || request.url !== url.origin + url.pathname) return respond(400, 'shared_room_invalid_request');
    if (request.method !== 'POST') return respond(405, 'shared_room_method_not_allowed', { Allow: 'POST' });
    if (!origins.has(url.origin) || request.headers.get('host') !== url.host || request.headers.get('origin') !== origin
      || ['authorization', 'upgrade', 'sec-websocket-protocol', 'x-worker-id'].some(name => request.headers.has(name))) return respond(403, 'shared_room_invalid_origin');
    if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(request.headers.get('content-type') ?? '')
      || ![null, 'identity'].includes(request.headers.get('content-encoding'))) return respond(415, 'shared_room_json_required');
    const length = request.headers.get('content-length');
    if (length !== null && (!/^\d{1,6}$/.test(length) || Number(length) > maxBodyBytes)) return respond(413, 'shared_room_body_too_large');
    minute();
    if (++admitted > perMinute) return respond(429, 'shared_room_too_many_reports');
    let failure;
    try { failure = readFilmFailure(JSON.parse(await readBody(request, maxBodyBytes))); }
    catch (error) { return respond(error?.tooLarge ? 413 : 400, error?.tooLarge ? 'shared_room_body_too_large' : 'shared_room_invalid_request'); }
    if (!failure) return respond(400, 'shared_room_invalid_request');
    let binding;
    try { binding = await auth.binding({ headers: { cookie: request.headers.get('cookie') ?? undefined } }); }
    catch { return respond(503, 'shared_room_report_unavailable'); }
    if (typeof binding?.sessionId !== 'string') return respond(401, 'shared_room_authentication_required');
    minute();
    const count = (sessions.get(binding.sessionId) ?? 0) + 1; sessions.set(binding.sessionId, count);
    if (count > perSession) return respond(429, 'shared_room_too_many_reports');
    try { log(Object.freeze({ event: 'shared_room_film_failed', ...failure })); } catch { /* A broken log never fails the player's page. */ }
    return respond(204);
  };
}
