import { presentationPublicSource } from '../../presentation/public-modules.mjs';
import { webMediaPath } from '../../studio-registry/web-media-aliases.mjs';
import { gameEntryRedirect, approvedGameQuery, requestedGame, legacyGameStartRedirect, rouletteRoomSearch, rouletteDocumentPath, GAME_START_PATHS, GAME_CONTEXT_KEYS, ROULETTE_DOCUMENT_PATH, ROULETTE_DOCUMENT_PATHS } from '../game-entry.mjs';
import { playerLobbyPath } from '../player-lobby.mjs';
import { parseTableAddressPath } from '../table-address.mjs';
import {adminDocumentHref} from '../admin-workspace-routes.mjs';
import {legacyActivityDocumentHref} from '../control-flow.mjs';
import { requestedOperator } from '../operator-entry.mjs';
import { resolveWorkspaceSurfacePath } from '../workspace-surfaces.mjs';
import {canonicalPlatformPath, PLATFORM_SOCKET_ENDPOINTS, movingWorkerSocketPath} from '../../server-transport/paths.mjs';
export {canonicalPlatformPath, PLATFORM_SOCKET_ENDPOINTS} from '../../server-transport/paths.mjs';
export {exactPlatformOrigin, platformConfiguration} from '../../server-transport/configuration.mjs';

// Admin's technical mount, which is also its public API address (/admin-app/api/<rest>; docs/operations/
// CLOUD-DELIVERY.md, Admins adresser). There is no second public spelling: an alias such as /api/admin/<rest>
// would read like Admin's own internal admin namespace once Next strips the basePath (/api/admin/<action>).
// The mount before 2026-11-07, /studio, is Studio's address; vercel.json still sends Admin's old API address
// /studio/api/<rest> to the mount, and the Studio app redirects Admin's old documents under it.
export const ADMIN_MOUNT = '/admin-app';

// A partner key names no company: ?operator= chooses the company, also on a signed
// partner launch. Binding a key to an operator comes later (after O02/O03). Only an
// invalid slug is omitted; without an operator parameter the search is returned unchanged.
export function launchBackendSearch(url) {
  if (!url.searchParams.has('operator') || typeof requestedOperator(url.searchParams) === 'string') return url.search;
  const params = new URLSearchParams(url.search);
  params.delete('operator');
  const text = params.toString();
  return text ? `?${text}` : '';
}

const AUTH = new Set([
  '/api/auth/session', '/api/auth/login', '/api/auth/logout', '/api/auth/player/login', '/api/auth/player/register',
]);
// film-error (11 Nov 2026): a film the player's browser could not play, logged by the engine (shared-room-film-report.mjs).
const SHARED_ROOM_COMMAND = /^\/api\/shared-room\/[a-z0-9_-]{1,128}\/(?:command|chat|film-error)$/;
const SHARED_ROOM_PRESENTATION = /^\/api\/presentation\/shared-room\/[a-z0-9_-]{1,128}\/(?:binding|config|idle-advice)$/;
const ROOM_PRESENTATION_MEDIA = [
  /^\/api\/presentation\/room-idle\/[a-z][a-z0-9-]{0,62}\/[a-z0-9_-]{1,128}\/([1-9][0-9]{0,15})\/[a-z][a-z0-9-]{0,39}$/,
  /^\/api\/presentation\/room-video\/[a-z][a-z0-9-]{0,62}\/[a-z0-9_-]{1,128}\/([1-9][0-9]{0,15})\/[a-z][a-z0-9-]{0,39}\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,
  /^\/api\/presentation\/room-layers\/[a-z][a-z0-9-]{0,62}\/[a-z0-9_-]{1,128}\/([1-9][0-9]{0,15})\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,
];
const roomPresentationMediaPath=path=>ROOM_PRESENTATION_MEDIA.some(pattern=>{const match=pattern.exec(path);return match&&Number.isSafeInteger(Number(match[1]));});
const tableAddressPlatformPath = path => parseTableAddressPath(path) !== null;
const PLAYER = new Set(['/api/operator/appearance','/api/player', '/api/profile', '/api/table', '/api/deposit', '/api/balance', '/api/currency', '/api/history', '/chat']);
// /game?game=roulette sends the player to the engine's /play/roulette document; these are that document, its exact browser assets and API.
const ROULETTE_ROOM = new Set(['/play/roulette','/play/roulette/','/roulette/round-controller.mjs','/roulette/app.mjs','/roulette/style.css','/roulette/scene.mjs','/roulette/media.mjs','/roulette/table-layout.mjs','/roulette/wheel.mjs','/roulette/wheel-motion.mjs','/roulette/assets/roulette-bord.png','/published-scene.mjs','/roulette-idle-contract.mjs','/roulette-start-contract.mjs','/material-catalog.mjs','/background-materials.mjs','/roulette-rules.mjs','/api/roulette/table']);
const PRESENTATION = new Set(['/api/presentation/config', '/api/presentation/select', '/api/presentation/idle-advice', '/api/presentation/legacy-config']);
const LAB_API = /^\/admin-app\/api\/(?:project|videos|dealers|layer-assets|voice|inputs|chat|presentation|social|probe|simulate|zones)(?:\/|$)/;
// Public dealer media follows the dealer identity syntax, never a list of names.
// The engine still serves only cataloged public files and refuses retired routes.
const DEALER_SEGMENT = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*';
const PUBLIC_MEDIA = new RegExp('^/(?:assets|dealer|dealers/' + DEALER_SEGMENT + '|sfx|kevin-cards|review|media/(?:dealers/' + DEALER_SEGMENT + '|game|site)/runtime)(?:/|$)');

// The routing boundary deliberately has no general /api or /bo catch-all.
// Every group retains the backend's own session, role and request validation.
export function backendPlatformPath(value) {
  const path = canonicalPlatformPath(value);
  if (!path) return false;
  return (path.startsWith('/packages/') && Boolean(presentationPublicSource(path))) || AUTH.has(path) || PLAYER.has(path) || PRESENTATION.has(path) || LAB_API.test(path) || ROULETTE_ROOM.has(path)
    || path === '/api/operators'
    // A table address /{bolag}/{spel}/{spelbord}: the engine's lookup answers it with a redirect or 404. This is the
    // only place that admits the form: the engine's ingress (ops/cloud/vercel-ingress.mjs) and platformRoute both ask here.
    || tableAddressPlatformPath(path)
    || path === '/api/studio-game/command'
    || (value === path && SHARED_ROOM_COMMAND.test(path))
    || SHARED_ROOM_PRESENTATION.test(path) || roomPresentationMediaPath(path)
    || /^\/api\/moving-speech\/[a-f0-9]{32}\/rest$/.test(path)
    || /^\/api\/moving-speech\/bank\/[a-f0-9]{64}\/(?:archive|receipt)$/.test(path)
    // Klippassning: Admin's measurement request to the engine's ffmpeg, behind the Studio session.
    || path === '/api/studio-clip-fit'
    // Lobbymedia: Admin's request to derive a dealer's lobby still and loop from the base loop, same session.
    || path === '/api/studio-lobby-media'
    // Prova talet: Admin's trial of a dealer's moving speech (services/game/speech/moving/moving-speech-trial.mjs), same session.
    || path === '/api/moving-speech-trial'
    || /^\/api\/v1\/(?:events|ping|launch|assets|player|table|deposit|balance|currency|history|lobby|demo-credit)(?:\/|$)/.test(path)
    || /^\/api\/operators\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:\/rooms)?$/.test(path)
    || /^\/api\/operators\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*\/rooms\/[a-z][a-z0-9-]{0,63}\/preview(?:\/media\/[1-9][0-9]{0,15}\/[a-z][a-z0-9-]{0,39}\/(?:dealer|table|background)\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})?$/.test(path)
    || /^\/api\/chat\/memory(?:\/|$)/.test(path)
    // A published layer, or the lobby card's small picture of it (card-<version>.webp, drawn by the engine; room-environment.mjs cardImageVersion).
    || /^\/api\/presentation\/layers\/[a-z][a-z0-9-]{0,62}\/[a-f0-9-]{36}(?:\/card-[a-f0-9]{16}\.webp)?$/.test(path)
    || /^\/api\/presentation\/registered-idle\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*\/[a-z][a-z0-9-]{0,63}\/[1-9][0-9]{0,15}\/[a-z][a-z0-9-]{0,39}$/.test(path)
    || /^\/api\/presentation\/registered-video\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*\/[a-z][a-z0-9-]{0,63}\/[1-9][0-9]{0,15}\/[a-z][a-z0-9-]{0,39}\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(path)
    || /^\/api\/presentation\/videos\/[a-zA-Z0-9_-]+$/.test(path)
    || /^\/bo\/(?:gen|thumbs|img)\//.test(path)
    || ['/speech-stream', '/lipsync-worker', '/moving-speech-stream'].includes(path) || movingWorkerSocketPath(path)
    || PUBLIC_MEDIA.test(path);
}

// A bare game start is a lobby entry, not a global dealer choice. Explicit
// selectors (even malformed ones) keep their existing validation/auth path.
export function gameLobbyDestination(url, config) {
  if (!config?.canonicalGame || !GAME_START_PATHS.includes(url.pathname)) return null;
  const context = [...GAME_CONTEXT_KEYS, 'performance','motion'];
  if (context.some(key => url.searchParams.has(key))) return null;
  const operator = requestedOperator(url.searchParams);
  if (operator === null) return null; // Preserve the existing invalid/duplicate selector handling.
  return playerLobbyPath(url.searchParams, url.hash);
}

const isMutation = request => Boolean(request) && (!['GET','HEAD'].includes(request.method) || request.body || request.headers.has('next-action'));

export function platformRoute(url, config, request) {
  const retiredDocument = /^\/(?:admin-app\/)?control(?:\/|$)/.test(url.pathname);
  const legacyAuth = /^\/(?:admin-app\/)?(?:control\/)?(?:login|set-password)\/?$/.test(url.pathname);
  if((config.nativeStudio||retiredDocument)&&(!request||['GET','HEAD'].includes(request.method)&&!request.body&&!request.headers.has('next-action'))){
    const documentHref=url.pathname+url.search+url.hash;
    const destination=/^\/(?:admin-app\/)?control\/activity$/.test(url.pathname) ? legacyActivityDocumentHref(documentHref) : adminDocumentHref(documentHref);
    if(destination!==documentHref)return {kind:'redirect',destination:config.publicOrigin+destination};
  }
  // Next encodes the literal catch-all folder in the remaining Partner chunk.
  // Allow only their hashed JS assets; encoded document/API paths stay rejected.
  // Nya Admins sidor med dynamiska adresser (/admin/...) får samma undantag: bara hashade JS-filer under just den mappen.
  if (/^\/admin-app\/_next\/static\/chunks\/app\/(?:partner\/%5B%5B\.\.\.path%5D%5D|admin(?:\/[a-z-]+|\/%5B(?:\.\.\.)?[a-z]+%5D)+)\/page-[0-9a-f]+\.js$/i.test(url.pathname)) {
    return { kind: 'studio', destination: `${config.labUiOrigin}${url.pathname}${url.search}` };
  }
  const path = canonicalPlatformPath(url.pathname);
  if (!path) return { kind: 'reject' };
  const webMedia = webMediaPath(path);
  if (webMedia) return {kind:'web-media', destination:config.backendOrigin + webMedia};
  if ((path === '/api/shared-room' || path.startsWith('/api/shared-room/'))
    && (!SHARED_ROOM_COMMAND.test(path) || url.search || url.hash)) return { kind: 'reject' };
  // Studio validates returnTo/tokens before redirecting historical auth entries.
  if (legacyAuth) {
    if (request && (!['GET','HEAD'].includes(request.method) || request.body || request.headers.has('next-action'))) return {kind:'reject'};
    const mounted = path.startsWith('/admin-app/') ? path : '/admin-app'+path;
    return {kind:'studio',destination:config.labUiOrigin+mounted+url.search};
  }
  if (retiredDocument) return {kind:'reject'};
  if(config.unifiedUi && ['/administration','/administration/'].includes(path) && (!request || ['GET','HEAD'].includes(request.method) && !request.body && !request.headers.has('next-action'))){
    return {kind:'redirect',destination:config.publicOrigin+adminDocumentHref('/control/administration'+url.search+url.hash)};
  }
  if (['/play', '/play/'].includes(path)) {
    if (isMutation(request)) return {kind:'reject'};
    return {kind:'redirect',destination:config.publicOrigin+playerLobbyPath(url.searchParams,url.hash)};
  }
  // /play/blackjack, /blackjack and /roulette are permanent redirects for one release.
  const legacyStart = legacyGameStartRedirect(url);
  if (legacyStart) {
    if (isMutation(request)) return {kind:'reject'};
    return {kind:'redirect',status:308,destination:config.publicOrigin+legacyStart};
  }
  // The roulette document keeps the engine's address with exactly the room
  // selectors in the browser URL; without a room it is a lobby entry via /game.
  if (ROULETTE_DOCUMENT_PATHS.includes(path)) {
    if (isMutation(request)) return {kind:'reject'};
    const search = rouletteRoomSearch(url.searchParams,{origin:url.origin});
    if (!search) return {kind:'redirect',status:308,destination:`${config.publicOrigin}/game?game=roulette`};
    if (path !== ROULETTE_DOCUMENT_PATH || url.search !== search) return {kind:'redirect',destination:config.publicOrigin+ROULETTE_DOCUMENT_PATH+search};
    return {kind:'backend',destination:config.backendOrigin+ROULETTE_DOCUMENT_PATH+search};
  }
  if (GAME_START_PATHS.includes(path)) {
    if (isMutation(request) || requestedGame(url.searchParams) === null) return {kind:'reject'};
    const lobby = gameLobbyDestination(url, config);
    if (lobby) return {kind:'redirect',destination:config.publicOrigin+lobby};
    // Preserve the existing signed launch handler and game-session audience.
    if (url.searchParams.has('launch')) return {kind:'backend',destination:`${config.backendOrigin}${path}${launchBackendSearch(url)}`};
    // A roulette room opens the engine's document address; blackjack is proxied by the frontend route with its session check.
    if (requestedGame(url.searchParams) === 'roulette') return {kind:'redirect',destination:config.publicOrigin+rouletteDocumentPath(url.searchParams,{origin:url.origin})};
    return {kind:'frontend'};
  }
  if (path === '/play/profil' || path === '/play/profil/' || path === '/play/historik' || path === '/play/historik/') {
    return {kind: 'frontend'};
  }
  const gameRedirect=config.canonicalGame?gameEntryRedirect(url):null;
  if (gameRedirect) return {kind:'redirect',destination:config.publicOrigin+gameRedirect};
  // Internal Node endpoints are reachable through these two exact rewrites.
  // A direct browser/API request must not create an alternative public route.
  if (Object.values(PLATFORM_SOCKET_ENDPOINTS).includes(path)) return {kind: 'reject'};
  if (Object.hasOwn(PLATFORM_SOCKET_ENDPOINTS, path)) return {kind: 'socket', destination: `${config.publicOrigin}${PLATFORM_SOCKET_ENDPOINTS[path]}${url.search}`};
  if (path === '/' && url.searchParams.has('launch')) {
    return { kind: 'backend', destination: `${config.backendOrigin}${path}${launchBackendSearch(url)}` };
  }
  if (path === '/' && ['dealer', 'presentation', 'performance'].some(key => url.searchParams.has(key))) return {kind: 'redirect', destination: `${config.publicOrigin}/game${url.search}`};
  const workspace = config.nativeStudio && resolveWorkspaceSurfacePath(path);
  if(workspace?.canonicalPath && workspace.publicPath!==workspace.canonicalPath){
    return {kind:'redirect',destination:`${config.publicOrigin}${workspace.canonicalPath}${url.search}`};
  }
  if (path === '/admin' || path.startsWith('/admin/') || path === '/lobby' || path.startsWith('/lobby/')) {
    return { kind: 'studio', destination: `${config.labUiOrigin}/admin-app${path}${url.search}` };
  }
  if (workspace && (path === '/partner' || path.startsWith('/partner/'))) {
    return { kind: 'studio', destination: `${config.labUiOrigin}${workspace.studioPath}${url.search}` };
  }
  if (config.nativeStudio && (path === '/admin-app/api/project'
    || /^\/admin-app\/api\/(?:videos|dealers|layer-assets|replies)(?:\/|$)/.test(path))) {
    return { kind: 'studio', destination: `${config.labUiOrigin}${path}${url.search}` };
  }
  if (backendPlatformPath(path)) {
    // Ett spelbords adress /{bolag}/{spel}/{spelbord} (packages/navigation/table-address.mjs) släpps in av
    // backendPlatformPath, samma kontroll som motorns ingress. Motorns uppslag (services/game/operators/table-address-api.mjs)
    // svarar med en omdirigering till dagens start eller 404; en skrivning nekas här. Bolaget nekar varje toppadress.
    const tableAddress = tableAddressPlatformPath(path);
    if (tableAddress && isMutation(request)) return { kind: 'reject' };
    return { kind: 'backend', ...(tableAddress ? { tableAddress: true } : {}), destination: `${config.backendOrigin}${path}${url.search}` };
  }
  if (path === '/admin-app' || path.startsWith('/admin-app/')) return { kind: 'studio', destination: `${config.labUiOrigin}${path}${url.search}` };
  return { kind: 'frontend' };
}

// Preserve the validator across Vercel's external rewrite, which can consume
// If-None-Match before Render receives it. This never carries authorization.
export const ROULETTE_CONDITIONAL_HEADER = 'x-croupier-roulette-if-none-match';
const rouletteArtwork = '/roulette/assets/roulette-bord.png';
export function forwardRouletteConditional(request, headers) {
  headers.delete(ROULETTE_CONDITIONAL_HEADER);
  if (!['GET','HEAD'].includes(request.method) || new URL(request.url).pathname !== rouletteArtwork) return;
  const validator = request.headers.get('if-none-match');
  if (validator !== null) headers.set(ROULETTE_CONDITIONAL_HEADER, validator);
}

// Call only after the ingress secret/origin/host checks have succeeded.
export function restoreRouletteConditional(request, headers) {
  const validator = headers[ROULETTE_CONDITIONAL_HEADER];
  delete headers[ROULETTE_CONDITIONAL_HEADER];
  if (['GET','HEAD'].includes(request.method) && request.url.split('?')[0] === rouletteArtwork
    && headers['if-none-match'] === undefined && typeof validator === 'string') headers['if-none-match'] = validator;
}

export function platformBackendHeaders(headers, config) {
  const result = new Headers(headers);
  for (const name of [...result.keys()]) if (name.startsWith('x-croupier-') || name === 'forwarded') result.delete(name);
  result.set('x-croupier-vercel-secret', config.secret);
  result.set('x-croupier-public-origin', config.publicOrigin);
  result.set('x-forwarded-host', new URL(config.publicOrigin).host);
  result.set('x-forwarded-proto', 'https');
  return result;
}
