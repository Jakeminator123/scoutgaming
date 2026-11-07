// Vercel's proxy-to-route hop can remove If-None-Match even when proxy forwards
// it. Carry it separately so the authorized media reader can evaluate it
// before Range. This is a cache validator, never an authorization signal.
export const LOBBY_CONDITIONAL_HEADER = 'x-croupier-lobby-if-none-match';
const UUID = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
// Lobby media, and Admin's private media of one saved record (admin-media-response.mjs). The same hop serves both.
const CONDITIONAL_MEDIA = new RegExp('^/(?:admin-app/)?(?:(?:admin|lobby)/_assets/lobby/(?:images|videos)/'
  + `|api/layer-assets/${UUID}(?:/preview)?$`
  + `|api/forge/[^/]+/studio/(?:materials/${UUID}|${UUID}/(?:image|background|table|chair)(?:/preview)?)$)`);

/** @param {Request} request @param {Headers} headers */
export function forwardLobbyConditional(request, headers) {
  // Never trust a client-supplied copy, including on unrelated routes.
  headers.delete(LOBBY_CONDITIONAL_HEADER);
  if (!['GET', 'HEAD'].includes(request.method) || !CONDITIONAL_MEDIA.test(new URL(request.url).pathname)) return;
  const validator = request.headers.get('if-none-match');
  if (validator !== null) headers.set(LOBBY_CONDITIONAL_HEADER, validator);
}

// Call only for a validated media path and, on Admin, after authorization.
/** @param {Request} request */
export function restoreLobbyConditional(request) {
  const validator = request.headers.get(LOBBY_CONDITIONAL_HEADER);
  if (validator === null) return request;
  const headers = new Headers(request.headers);
  headers.delete(LOBBY_CONDITIONAL_HEADER);
  if (!headers.has('if-none-match')) headers.set('if-none-match', validator);
  return new Request(request, {headers});
}
