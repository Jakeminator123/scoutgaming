// Lobbymedia (capability v47): a dealer's lobby still and silent lobby loop, derived by the engine from the
// dealer's base loop (Grundloop) and saved as `portrait` materials in the library. The registered dealer binds
// them (dealers[].lobby) with the base loop they came from, so Admin can tell a current picture from a stale one.
// Lobby artwork only: it never selects a clip, grants a room or reaches the game.
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/, SHA256 = /^[a-f0-9]{64}$/;
export const LOBBY_MEDIA_ROLE = 'portrait';
export const LOBBY_STILL_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
export const LOBBY_LOOP_TYPES = Object.freeze(['video/mp4', 'video/webm']);
// The derived files: a square around the dealer's head and shoulders, the still cut out with transparency and the
// loop over the lobby's white sheet (the lobby keys white, client/lobby/components/dealer-key-filter.tsx), silent
// and short.
export const LOBBY_MEDIA_PLANE = Object.freeze({ still: 720, loop: 540, loopMaxMs: 4000 });
const fail = message => { throw Object.assign(new Error(message), { code: 'studio_invalid_lobby_media', statusCode: 422 }); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));

/** {still, loop, source: {id, sha256}}: the still and loop are material ids (the loop may be null), the source is the base loop. */
export function validateDealerLobbyMedia(value) {
  if (!plain(value) || Object.keys(value).sort().join(',') !== 'loop,source,still') fail('lobbymedia ska ha still, loop och source');
  if (typeof value.still !== 'string' || !UUID.test(value.still)) fail('lobbymedia.still ska vara ett material-id');
  if (value.loop !== null && (typeof value.loop !== 'string' || !UUID.test(value.loop) || value.loop === value.still)) fail('lobbymedia.loop ska vara ett material-id eller null');
  if (!plain(value.source) || Object.keys(value.source).sort().join(',') !== 'id,sha256'
    || typeof value.source.id !== 'string' || !UUID.test(value.source.id) || typeof value.source.sha256 !== 'string' || !SHA256.test(value.source.sha256)) fail('lobbymedia.source ska peka på grundloopen (id och sha256)');
  return { still: value.still, loop: value.loop, source: { id: value.source.id, sha256: value.source.sha256 } };
}
export function lobbyMediaAssetIds(lobby) {
  return lobby ? [lobby.still, ...(lobby.loop ? [lobby.loop] : [])] : [];
}
/** The still is a `portrait` image and the loop a `portrait` video in `assets`; returns {still, loop} records. */
export function dealerLobbyAssets(lobby, assets) {
  const still = assets.find(asset => asset?.id === lobby.still), loop = lobby.loop ? assets.find(asset => asset?.id === lobby.loop) : null;
  if (still?.role !== LOBBY_MEDIA_ROLE || !LOBBY_STILL_TYPES.includes(still.contentType)) fail('lobbymedia.still ska vara en lobbybild i materialbiblioteket');
  if (lobby.loop && (loop?.role !== LOBBY_MEDIA_ROLE || !LOBBY_LOOP_TYPES.includes(loop.contentType) || loop.video?.hasAudio !== false)) fail('lobbymedia.loop ska vara en tyst lobbyloop i materialbiblioteket');
  return { still, loop };
}
/**
 * How a dealer's lobbymedia relates to the base loop the lobby would otherwise show: 'missing' (none saved),
 * 'current' (derived from this base loop) or 'stale' (the base loop has changed since). Without a base loop there is
 * nothing to derive from: 'unavailable'.
 */
export function lobbyMediaStatus(lobby, baseIdle) {
  if (!baseIdle?.sha256) return 'unavailable';
  if (!lobby) return 'missing';
  return lobby.source.sha256 === baseIdle.sha256 ? 'current' : 'stale';
}
