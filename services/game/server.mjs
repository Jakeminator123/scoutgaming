#!/usr/bin/env node
import { startMovingSpeech } from './speech/moving/speech-startup.mjs';
import { webMediaAliasResponse } from './storage/web-media.mjs';
import { movingTrialBudget } from './speech/moving/moving-speech-budget.mjs';
import { handleSharedRoomHttp } from './shared-room/shared-room-http.mjs';
import { withSharedRoomEntry } from './shared-room/shared-room-entry.mjs';
import { consumeSharedRoomQaContext } from './shared-room/shared-room-qa-context.mjs';
import { sharedRoomOrigins } from './shared-room/shared-room-origins.mjs';
import {OPERATOR_NOT_FOUND_HTML} from '../../packages/navigation/operator-entry.mjs';
import { partnerLaunchOperator, partnerRefusalHtml, partnerRoomRefusal } from './access/partner-operator.mjs';
import {currentAdministratorAccount} from './access/administrator-session.mjs';
import { createPreviewPlayer } from './access/preview-session.mjs';
import { isAdministratorRole } from '../../packages/studio-access/server/account-credentials.mjs';
// Static server with Range-request support (the engine range-fetches clip
// bytes in production; locally it serves whole files and ranges alike).
// Listens on 0.0.0.0 so phones on the LAN can open the demo.
import { playerAuth, playerPostOriginOk } from './storage/async-player-auth.mjs';
import { playerPageAsset } from './player/player-page-assets.mjs';
import { craigIdentity } from '../../packages/studio-access/server/craig-identity.mjs';
import { installBoAuthEpoch } from '../../packages/studio-access/server/bo-auth-epoch.mjs';
import { readPlayerResults } from './storage/async-player-results.mjs';
import { createPlayerChatMemory } from './storage/async-player-chat-memory.mjs';
import { createPlayerProbeStore } from './storage/async-player-probe-store.mjs';
import { readChatDisplayName } from './player/player-profile.mjs';
import { installPartnerApi } from './storage/async-partner-api.mjs';
import { createPostgresStore } from './storage/postgres-store.mjs';
import { depositAmount } from './storage/deposit-amount.mjs';
import { createPostgresNativeTableCommand } from './games/blackjack/native/postgres-native-table.mjs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { command as shoeCommand, newGame, gameView } from './games/blackjack/native/shoe-game.mjs';
import { createPlayerHistoryHandler } from './player/player-history.mjs';
import { openClawChat } from './chat/openclaw-chat.mjs';
import { completeChatWithSpeech, selectChatSpeechStream, STILL_IMAGE_SPEECH_PAUSED } from './speech/generated/generated-speech-chat.mjs';
import { dealerChatPersona } from '../../packages/presentation/contracts/dealer-chat-persona.mjs';
import { createChatResponseStream } from './chat/chat-response-stream.mjs';
import { createGeneratedSpeechStreamService, generatedSpeechStreamConfiguration, stillSpeechProvidersPresent } from './speech/generated/generated-speech-stream.mjs';
import { createDealerSpeechRuntime } from './speech/dealer-speech-runtime.mjs';
import { createDealerSpeechReferenceService } from './speech/dealer-speech-reference.mjs';
import { createStudioRevisionCaches } from './storage/studio-revision-cache.mjs';
import { CHAT_STAGES } from '../../packages/presentation/contracts/chat-response.mjs';
import {createRegisteredChatContext,createPublishedChatResolver,cancelPlayerChats} from './chat/registered-chat-context.mjs';
import { createNativeObservationPublisher } from './presentation/native-observation-publisher.mjs';
import { publicRoutePaths, isRetiredGenerationRoute, isRetiredLocalDealerRoute } from './http/retired-public-routes.mjs';
import { installGracefulShutdown } from './graceful-shutdown.mjs';
const persistenceFailure = error => Boolean(error?.severity)
  || /^[0-9A-Z]{5}$/.test(error?.code || '')
  || ['ECONNRESET','ECONNREFUSED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','EPIPE'].includes(error?.code)
  || /(?:connection (?:terminated|timeout)|timeout exceeded when trying to connect)/i.test(error?.message || '');
const publicFailure = (error, statusCode = 400) => persistenceFailure(error)
  ? { error: 'Service temporarily unavailable', statusCode: 503 }
  : { error: String(error?.message || error), statusCode };
import { readFileSync as readSync } from 'node:fs';
import { statSync, createReadStream, existsSync, realpathSync } from 'node:fs';
import { join, normalize, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, scryptSync, randomBytes, timingSafeEqual, createHmac, createHash } from 'node:crypto';
import { compositionRuntimeResponse } from './presentation/composition-runtime.mjs';
import { presentationCapabilitiesResponse } from './presentation/presentation-capabilities.mjs';
import { presentationPublicSource } from '../../packages/presentation/public-modules.mjs';
import { createPostgresRouletteCommand } from './games/roulette/storage.mjs';
import { rouletteDocument } from './games/roulette/http.mjs';

// Only the separate local QA launcher can register this in-process capability.
// Ordinary startup still uses the unchanged TLS/Neon configuration path.
const sharedRoomQa = consumeSharedRoomQaContext();
const root = realpathSync(join(fileURLToPath(new URL('.', import.meta.url)), 'public'));
const mediaRepository = resolve(root, '../../..');
// Neon is the one Studio registry and private Blob the one media store on every
// deployment; no variable selects them (docs/operations/ENVIRONMENT-VARIABLES.md, fixed values).
// The local media layout is therefore never served.
const cloudRuntime = process.env.CROUPIER_CLOUD_RUNTIME === '1';
// One product path: PostgreSQL only; no variable selects a backend.
// The retired SQLite directory must not linger in an environment.
if (process.env.CROUPIER_DATA_DIR !== undefined) throw Error('croupier_data_dir_retired');
const sharedRoomFlag = process.env.CROUPIER_SHARED_TABLE_ENABLED;
if (sharedRoomFlag !== undefined && !['0','1'].includes(sharedRoomFlag)) throw Error('shared_room_flag_invalid');
const sharedRoomsEnabled = sharedRoomFlag === '1';
// The one public game origin (launch links, sessions, request URLs): the local QA launcher's
// own origin, else PUBLIC_URL, else CROUPIER_PUBLIC_ORIGIN; a blank value counts as unset.
// It must be an exact origin (scheme, host, port; no credentials, path, query or fragment).
// The cloud pins PUBLIC_URL to CROUPIER_PUBLIC_ORIGIN over HTTPS (ops/cloud/config.mjs);
// plain http is accepted only on loopback, for local QA and test fixtures.
const gameOrigin = (() => {
  const name = sharedRoomQa?.publicOrigin ? 'the shared-room QA origin'
    : ['PUBLIC_URL', 'CROUPIER_PUBLIC_ORIGIN'].find(key => process.env[key]?.trim());
  if (!name) throw Error('public_origin_required: set PUBLIC_URL or CROUPIER_PUBLIC_ORIGIN');
  const value = sharedRoomQa?.publicOrigin || process.env[name];
  let url = null;
  try { url = new URL(value); } catch { /* reported below without echoing the value */ }
  if (!url || url.origin !== value || !(url.protocol === 'https:'
    || url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw Error(`public_origin_invalid: ${name} must be an exact https origin (http only on loopback); PUBLIC_URL wins over CROUPIER_PUBLIC_ORIGIN`);
  }
  return url.origin;
})();
// Admin's Studio requests carry CROUPIER_PUBLIC_ORIGIN; locally PUBLIC_URL may differ from it.
const studioOrigin = process.env.CROUPIER_PUBLIC_ORIGIN?.trim() ? process.env.CROUPIER_PUBLIC_ORIGIN : gameOrigin;
let sharedRoomService = null;
let sharedRoomCommand = null;
let sharedRoomChat = null;
// A film the player's browser could not play, to the engine's log (shared-room-film-report.mjs, 11 Nov 2026).
let sharedRoomFilmError = null;
// createPostgresStore validates the game/zones URLs; the owned QA launcher supplies its own pool.
const storage = sharedRoomQa?.storage ?? createPostgresStore({ connectionString: process.env.CROUPIER_GAME_DATABASE_URL,
  zonesConnectionString: process.env.CROUPIER_ZONES_DATABASE_URL });
await storage.db.assertInstalled();
// The table's chat timing line names the most queries waiting for one of the pool's connections (10 Nov 2026).
const storagePoolPressure = (await import('./storage/pool-pressure.mjs')).createPoolPressure(storage.pool);
const { decorateGameEntryHtml } = await import('./public/game-entry-contract.mjs');
const { gameEntryRedirect, playerLoginDestination, publicGamePath } = await import('../../packages/navigation/game-entry.mjs');
const { launchGameStart } = await import('./http/game-start.mjs');
const { gameLaneSelection } = await import('../../packages/presentation/contracts/game-selection.mjs');
const { createRenderStudioPolicy } = await import('./storage/studio-runtime.mjs');
const { createStudioGameCommandApi } = await import('./studio/studio-game-commands.mjs');
const { createStudioNativeAuth } = await import('../../packages/studio-access/studio-native-auth.mjs');
const { createStudioLabSessionCheck } = await import('./access/studio-lab-session.mjs');
const { createStudioMediaRuntime } = await import('./storage/studio-media-runtime.mjs');
const studioPolicyRuntime = sharedRoomQa?.studioPolicyRuntime ?? await createRenderStudioPolicy({ storage });
const studioMediaRuntime = sharedRoomQa?.studioMediaRuntime ?? (studioPolicyRuntime ? createStudioMediaRuntime({ ...studioPolicyRuntime, repositoryRoot: mediaRepository }) : null);
const speechReplyLibrary = studioPolicyRuntime
  ? (await import('../../packages/presentation/server/speech-reply-library.mjs')).createSpeechReplyLibrary({mediaStore:await import('./storage/blob-media.mjs'),env:process.env,...studioPolicyRuntime.scope,
    repository:(await import('../../packages/presentation/server/speech-reply-repository.mjs')).createSpeechReplyRepository({sql:storage.pool,scope:studioPolicyRuntime.scope})}) : null;
// Rörligt tal (10 Nov 2026, latency): the speech checks' project and video registry, rebuilt only when a row version
// changed (storage/studio-revision-cache.mjs); the versions are read on every check, so freshness is unchanged.
const studioRevisionCaches = studioPolicyRuntime ? createStudioRevisionCaches({
  query: (text, values) => storage.pool.query(text, values), scope: studioPolicyRuntime.scope }) : null;
const speechProject = studioRevisionCaches?.project(() => studioPolicyRuntime.policy.projectStore().load());
const speechVideoRegistry = studioRevisionCaches && studioMediaRuntime ? studioRevisionCaches.registry(() => studioMediaRuntime.videoRegistry()) : null;
const dealerSpeechRuntime = studioPolicyRuntime ? createDealerSpeechRuntime({
  readProject: speechProject,
  readVideoRegistry:speechVideoRegistry ?? studioMediaRuntime.videoRegistry,
  referenceService: createDealerSpeechReferenceService({readVideoRegistry:studioMediaRuntime.videoRegistry,readVideoResponse:studioMediaRuntime.videoResponse}),
}) : null;
// Operator packages share the Studio pool and scope; a read failure keeps today's entry.
const { createGameEntrySelector } = studioPolicyRuntime ? await import('../../packages/presentation/server/game-entry-selector.mjs') : {};
const selectGameEntry = studioPolicyRuntime ? createGameEntrySelector({ policy: studioPolicyRuntime.policy,
  packages: (await import('./storage/operator-package-reader.mjs')).createOperatorPackageReader({ sql: storage.pool, scope: studioPolicyRuntime.scope, ttlMs:0 }) }) : null;
const operatorAppearanceApi = selectGameEntry ? (await import('./operators/operator-appearance-api.mjs')).createOperatorAppearanceApi({selectGameEntry}) : null;
const frozenDealerContext = studioPolicyRuntime ? await (async () => {
  const { createFrozenDealerPresentationContext, createFrozenDealerContextReader } = await import('../../packages/presentation/server/frozen-dealer-presentation.mjs');
  return createFrozenDealerPresentationContext({
    readCurrentContext: createFrozenDealerContextReader({ pool: storage.pool, scope: studioPolicyRuntime.scope }),
    readPresentation: (await import('../../packages/presentation/server/presentation-package.mjs')).readPackagePresentation,
    privateMedia: sharedRoomQa?.privateMedia ?? ((record, request) => (import('./storage/blob-media.mjs')).then(({getPrivateMedia})=>getPrivateMedia(record,request,{repositoryRoot:mediaRepository,
      trustedProxyOrigin:process.env.CROUPIER_CLOUD_RUNTIME==='1'&&process.env.CROUPIER_VERCEL_FRONTEND_ORIGIN&&
        new URL(request.url).origin===process.env.PUBLIC_URL&&[new URL(process.env.PUBLIC_URL).host,new URL(process.env.CROUPIER_VERCEL_FRONTEND_ORIGIN).host].includes(request.headers.get('host'))
        ?process.env.CROUPIER_VERCEL_FRONTEND_ORIGIN:null}))),
  });
})() : null;
const publishedLayerAssets = studioPolicyRuntime ? (await import('./storage/published-layer-assets.mjs')).createPublishedLayerAssets({
  readCurrentContext:(await import('../../packages/presentation/server/frozen-dealer-presentation.mjs')).createFrozenDealerContextReader({pool:storage.pool,scope:studioPolicyRuntime.scope}),
  privateMedia:sharedRoomQa?.privateMedia ?? (await import('./storage/blob-media.mjs')).getPrivateMedia,
  // Called per request, after publicOperatorRooms below exists: the anonymous lobby catalogue is the public allowlist.
  publicLayers:slug=>publicOperatorRooms.publicLayers(slug),
}) : null;

const authorizeChatDealer = createRegisteredChatContext({
  resolvePublishedContext:studioPolicyRuntime ? createPublishedChatResolver({
    readCurrentContext:(await import('../../packages/presentation/server/frozen-dealer-presentation.mjs')).createFrozenDealerContextReader({pool:storage.pool,scope:studioPolicyRuntime.scope}),
    readPresentation:(await import('../../packages/presentation/server/presentation-package.mjs')).readPackagePresentation,
  }) : null,
});
const speechJournal = studioPolicyRuntime ? await (await import('./speech/postgres-speech-journal.mjs')).createSpeechJournal({
  pool: storage.pool, environmentId: studioPolicyRuntime.scope.environment }) : null;
const { handlePlayerSurface } = await import('./player/player-surface.mjs');
const { createPublicOperatorDirectory } = await import('./operators/public-operators.mjs');
const publicOperatorStore = studioPolicyRuntime ? await (await import('../../packages/operators/server/operator-store.mjs')).createOperatorStore({
  sql: storage.pool, scope: studioPolicyRuntime.scope,
}) : null;
// Nyckel→bolag (docs/games/partner-api.md#company-binding): a partner key's company exists and is active in this scope.
const partnerOperatorById = publicOperatorStore ? id => publicOperatorStore.getOperatorById(id) : null;
const partnerOperatorBySlug = publicOperatorStore ? slug => publicOperatorStore.getOperatorBySlug(slug) : null;
const partnerRefused = (req, res, code) => {
  const html = partnerRefusalHtml(code);
  res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(html), 'Cache-Control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : html);
};
const publicOperatorRooms = (await import('./operators/public-operator-rooms.mjs')).createPublicOperatorRooms({
  store: publicOperatorStore, policy: studioPolicyRuntime?.policy ?? null,
});
const publicOperators = createPublicOperatorDirectory({ store: publicOperatorStore, readRooms: publicOperatorRooms.read });
// Spelbordets adress /{bolag}/{spel}/{spelbord}: en omdirigering till dagens start (operators/table-address-api.mjs).
const tableAddressApi = (await import('./operators/table-address-api.mjs')).createTableAddressApi({ store: publicOperatorStore });
const publicOperatorPreview = studioPolicyRuntime ? (await import('./operators/public-operator-preview.mjs')).createPublicOperatorPreview({
  readCurrentContext: (await import('../../packages/presentation/server/frozen-dealer-presentation.mjs')).createFrozenDealerContextReader({pool:storage.pool,scope:studioPolicyRuntime.scope}),
  privateMedia: sharedRoomQa?.privateMedia ?? ((record,request)=>(import('./storage/blob-media.mjs')).then(({getPrivateMedia})=>getPrivateMedia(record,request,{repositoryRoot:mediaRepository,
    trustedProxyOrigin:process.env.CROUPIER_CLOUD_RUNTIME==='1'&&process.env.CROUPIER_VERCEL_FRONTEND_ORIGIN&&
      new URL(request.url).origin===process.env.PUBLIC_URL&&[new URL(process.env.PUBLIC_URL).host,new URL(process.env.CROUPIER_VERCEL_FRONTEND_ORIGIN).host].includes(request.headers.get('host'))
      ?process.env.CROUPIER_VERCEL_FRONTEND_ORIGIN:null}))),
}) : null;
const rouletteRoomAccess = studioPolicyRuntime ? (await import('./games/roulette/access.mjs')).createRouletteRoomAccess({
  readCurrentContext:(await import('../../packages/presentation/server/frozen-dealer-presentation.mjs')).createFrozenDealerContextReader({pool:storage.pool,scope:studioPolicyRuntime.scope}),
}) : null;

// ---------- player database (demo money only) ----------
const db = storage.db;
const playerChatMemory = (await createPlayerChatMemory(db, {studioScope:studioPolicyRuntime?.scope}));
let presentationApi;
let sharedIdleAdvice;
const activePlayerChats = new Map();
let speechStreamService = null;
let speechStartupDisabled = process.env.CROUPIER_SPEECH_STARTUP_DISABLED === '1';
const speechStartupStatus = {state:speechStartupDisabled ? 'unavailable' : process.env.CROUPIER_GENERATED_SPEECH === '1' ? 'configured' : 'disabled',
  ...(speechStartupDisabled ? {reason:'configuration_invalid'} : {})};
// Streamed still-image speech is paused (Jakob 2026-11-05; see generated-speech-chat.mjs)
// and optional: it needs Cartesia, and in the cloud runtime also the RunPod pair; there Cartesia
// alone serves own Cartesia voices and is not a configured still path (ops/cloud/config.mjs).
let stillSpeechDisabled = STILL_IMAGE_SPEECH_PAUSED || speechStartupDisabled || process.env.CROUPIER_GENERATED_SPEECH_STREAMING === '1'
  && !stillSpeechProvidersPresent(process.env);
let movingSpeechService = null;
// Set by a ready moving-speech startup; run once the server listens (archive hashing stays out of the readiness window).
let startMovingBankVerification = null;
// Rörligt tal vid delat bord: ({presentationContext, operatorId}) -> one answer's room evidence reader, set with the moving runtime.
let movingRoomEvidence = null;
const probeStore = (await createPlayerProbeStore(db, playerChatMemory));
let activeProbeRuntime;
async function loadProbeRuntime() {
  if(!activeProbeRuntime){
    const [{createProbeRuntime},{readSettings}]=await Promise.all([
      import('./storage/async-probe-runtime.mjs'),import('./chat/director-settings.mjs')]);
    const projectStore = studioPolicyRuntime?.policy.projectStore() ?? null;
    if (!projectStore) throw Object.assign(new Error('studio_read_storage_unavailable'), { statusCode: 503 });
    activeProbeRuntime ??= await createProbeRuntime({store:probeStore,memory:playerChatMemory,
      projectStore,
      settingsProvider:readSettings});
  }
  return activeProbeRuntime;
}
const probeRuntime={
  async cancel(scope,reason){if(activeProbeRuntime)return activeProbeRuntime.cancel(scope,reason);return (await probeStore.activity(scope));},
  async forget(scope,factId){if(activeProbeRuntime)return activeProbeRuntime.forget(scope,factId);return probeStore.forget(scope,factId);},
  ...Object.fromEntries(['config','inspect','presence','run','test','receipt','rememberMessage','completedRound'].map(method=>[method,async (...args)=>{
    // Capture before lazy imports / policy I/O so Forget also wins that race.
    if(['rememberMessage','completedRound'].includes(method))args.push((await probeStore.generation(args[0])));
    return loadProbeRuntime().then(runtime=>runtime[method](...args));
  }])),
};
const RATES = { USD: 1, EUR: 0.92, SEK: 10.6 }; // fixed demo rates per USD
const logTx = (pid, type, amount, currency, meta = '') =>
  db.prepare('INSERT INTO transactions (player_id, type, amount, currency, meta, at) VALUES (?,?,?,?,?,?)')
    .run(pid, type, amount, currency, meta, new Date().toISOString());
const getPlayer = id => db.prepare('SELECT id, name, currency, balance, status FROM players WHERE id = ?').get(id);

const apiPlayer = async ({ id, name }) => db.transaction(async () => {
  const existing = id ? await getPlayer(id) : null;
  if (existing) return existing;
  const player = { id: randomUUID(), name: (typeof name === 'string' && name.trim().slice(0, 40)) || 'Player', currency: 'USD', balance: 1000 };
  await db.prepare('INSERT INTO players (id, name, currency, balance, created_at) VALUES (?,?,?,?,?)')
    .run(player.id, player.name, player.currency, player.balance, new Date().toISOString());
  await logTx(player.id, 'open', player.balance, player.currency, 'starting demo balance');
  return player;
});
async function postgresWallet(id, work) {
  return db.transaction(async () => {
    const player = await db.prepare('SELECT id, name, currency, balance, status FROM players WHERE id=? FOR UPDATE').get(id);
    if (!player) return { error: 'no such player' };
    if (player.status !== 'active') return { error: 'Player account is inactive' };
    return work(player);
  });
}
const apiDeposit = async ({ id, amount }) => postgresWallet(id, async player => {
  const value = depositAmount(Number(amount), { min:1, max:100_000_000 });
  if (value === null) return { error: 'amount must be 1-100000000 in whole cents' };
  const balance = Math.round((player.balance + value) * 100) / 100;
  await db.prepare('UPDATE players SET balance=? WHERE id=?').run(balance, id);
  await logTx(id, 'deposit', value, player.currency, 'demo test card');
  return { balance, currency: player.currency };
});
const apiBalance = async () => ({ error: 'Table balances are server-managed' });
const apiCurrency = async ({ id, currency }) => postgresWallet(id, async player => {
  if (!RATES[currency]) return { error: 'currency must be USD, EUR or SEK' };
  const saved = await db.prepare('SELECT state FROM blackjack_tables WHERE player_id=?').get(id);
  if (saved) { const game = JSON.parse(saved.state); if (game.round && !game.paid) return { error: 'Finish the current round before changing currency' }; }
  const balance = Math.round((player.balance / RATES[player.currency]) * RATES[currency] * 100) / 100;
  await db.prepare('UPDATE players SET balance=?,currency=? WHERE id=?').run(balance, currency, id);
  await logTx(id, 'fx', balance, currency, `converted from ${player.currency}`);
  return { balance, currency };
});
const playerHistory = createPlayerHistoryHandler({
  db, getPlayer, readPlayerResults,
  readGame: async playerId => {
    const saved = await db.prepare('SELECT state FROM blackjack_tables WHERE player_id=?').get(playerId);
    return saved ? JSON.parse(saved.state) : newGame();
  },
});
const API = { '/api/player': apiPlayer, '/api/deposit': apiDeposit, '/api/balance': apiBalance, '/api/currency': apiCurrency, '/api/history': ({ id }) => playerHistory(id) };

// Server-owned demo table; one PostgreSQL transaction commits wallet and shoe together.
// Post-commit observers are isolated so moving-speech failures cannot withhold partner rounds.
const nativeOptions = { db, getPlayer, logTx, ...createNativeObservationPublisher({ partner,
  movingSpeech: () => movingSpeechService }) };
API['/api/table'] = createPostgresNativeTableCommand({ ...nativeOptions, pool: storage.gamePool });
const rouletteCommand = createPostgresRouletteCommand({ pool:storage.gamePool });
API['/api/roulette/table'] = async ({id,playerId,context,...request}) => {
  if (request.op === 'spin' && playerId !== id) throw Object.assign(Error('session_changed'),{statusCode:401});
  if (request.op === 'spin' && typeof request.currency !== 'string') throw Object.assign(Error('currency_changed'),{statusCode:400});
  if (!rouletteRoomAccess && (cloudRuntime || context && Object.keys(context).length)) throw Object.assign(Error('roulette_room_unavailable'),{statusCode:503});
  const access = rouletteRoomAccess ? await rouletteRoomAccess(context) : undefined;
  return rouletteCommand({id,...request},access);
};

// ---------- partner API v1 (operators / aggregators) ----------
let partnerApi = null;
function partner() { return partnerApi ??= installPartnerApi({ db, boDb, shoeCommand, newGame, getPlayer, logTx, jwtSign, publicUrl: gameOrigin, publicGamePath: publicGamePath(),
  operatorById: partnerOperatorById }); }

// ---------- native Studio identity and retained BO handoff/session ----------
// ---------- BO auth: JWT + craig (the auth DB) ----------
// Backoffice users live in CRAIG - the croupier_auth schema, separate from
// the players schema. Auth is a stateless HS256 JWT in an HttpOnly
// cookie, checked against a monotonic CRAIG auth epoch after every role or
// password change. Current logins survive server restarts.
const boDb = storage.boDb;
const { createPlayerAdministration, createPlayerPasswordCommand } = await import('../../packages/storage/server/player-administration.mjs');
const playerAdministration = createPlayerAdministration({ db, boDb });
const ROLE_RANK = { admin: 3, superadmin: 3 };
const boAuthEpoch = (await installBoAuthEpoch(boDb));
async function boSecret() {
  const row = (await boDb.prepare("SELECT v FROM meta WHERE k='jwt_secret'").get());
  if (row) return Buffer.from(row.v, 'hex');
  const sec = randomBytes(32);
  await boDb.prepare("INSERT INTO meta (k, v) VALUES ('jwt_secret', ?) ON CONFLICT(k) DO NOTHING").run(sec.toString('hex'));
  return Buffer.from((await boDb.prepare("SELECT v FROM meta WHERE k='jwt_secret'").get()).v, 'hex');
}
const BO_SECRET = (await boSecret());
const b64u = b => Buffer.from(b).toString('base64url');
function jwtSign(payload) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64u(JSON.stringify(payload));
  const sig = createHmac('sha256', BO_SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}
function jwtVerify(tok) {
  const parts = (tok ?? '').split('.');
  if (parts.length !== 3) return null;
  const sig = createHmac('sha256', BO_SECRET).update(`${parts[0]}.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], 'base64url');
  if (sig.length !== given.length || !timingSafeEqual(sig, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (!p.exp || p.exp < Date.now() / 1000) return null;
    return p;
  } catch { return null; }
}
async function boCreateUser(username, pw, role = 'admin') {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pw, salt, 64).toString('hex');
  (await boDb.prepare('INSERT INTO users (username, salt, hash, role, created_at) VALUES (?,?,?,?,?)')
    .run(username, salt, hash, role, new Date().toISOString()));
}
// Local fixtures provision their own identities; startup never creates or promotes them.
if (cloudRuntime && !(await boDb.prepare('SELECT COUNT(*) n FROM users').get()).n) {
  const username = process.env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER;
  const password = process.env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD;
  if (typeof username !== 'string' || !/^[a-z][a-z0-9._-]{2,63}$/.test(username)
    || username === 'kevin' || typeof password !== 'string'
    || password.length < 16 || password.length > 256 || /[\u0000-\u001f\u007f-\u009f]/u.test(password)) {
    throw new Error('Cloud operator bootstrap credentials are required for an empty CRAIG database.');
  }
  (await boCreateUser(username, password, 'superadmin'));
}
if (cloudRuntime) delete process.env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD;
async function administratorGameSession(req,account) {
  const current=await scoutIdentity.find(account.name);
  const role=(await boDb.prepare('SELECT role FROM users WHERE id=?').get(account.id))?.role;
  if(!current || current.id!==account.id || current.stamp!==account.stamp || !isAdministratorRole(role)) throw Error('Administrator identity changed');
  const tok=jwtSign({sub:account.name,role,aud:'backoffice',source_stamp:account.stamp,
    auth_epoch:await boAuthEpoch(account.id),exp:Math.floor(Date.now()/1000)+7*86400});
  const secure=req.socket.encrypted || process.env.NODE_ENV==='production' ? '; Secure' : '';
  return `bo_jwt=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secure}`;
}
// The shared-origin logout has the same BO/Lab epoch boundary as native Studio
// logout. Clearing browser cookies alone cannot cancel in-flight requests.
async function backofficeGameLogout(req) {
  const revoke=async()=>{
    const boCookies=(req.headers.cookie??'').split(';').filter(value=>value.trim().startsWith('bo_jwt='));
    if(boCookies.length>1)throw Error('Ambiguous backoffice session');
    const account=await currentAdministratorAccount(req,{identity:scoutIdentity,boSession:boSessionOk,roles:['reader','staff','admin','superadmin']});
    if(!account)return;
    await boDb.prepare('INSERT INTO bo_auth_epochs (user_id,epoch) VALUES (?,1) ON CONFLICT(user_id) DO UPDATE SET epoch=bo_auth_epochs.epoch+1').run(account.id);
  };
  // PostgreSQL's existing transaction lock is shared with native Studio and
  // BO session issuance, including across the Vercel and Render processes.
  await boDb.transaction(revoke);
}
async function boSessionOk(req) {
  const c = req.headers.cookie ?? '';
  const m = /(?:^|;\s*)bo_jwt=([A-Za-z0-9_.-]+)/.exec(c);
  const claims = m ? jwtVerify(m[1]) : null;
  // Partner launch tokens use the same signer. Only a current, role-bearing
  // CRAIG login may authorize the remaining backoffice routes and the Lab handoff.
  if (!claims || claims.aud !== 'backoffice' || claims.partner ||
      typeof claims.sub !== 'string' || !Object.hasOwn(ROLE_RANK, claims.role) ||
      typeof claims.source_stamp !== 'string' || !Number.isSafeInteger(claims.auth_epoch)) return null;
  const account = (await scoutIdentity.find(claims.sub));
  if (!account || account.stamp !== claims.source_stamp ||
      (await boDb.prepare('SELECT role FROM users WHERE id = ?').get(account.id))?.role !== claims.role ||
      claims.auth_epoch !== (await boAuthEpoch(account.id))) return null;
  return { ...claims, sub: account.name };
}

// Old backoffice returnTo values passed through unchanged; Admin's login (studioLoginReturnTo) maps them.
const LEGACY_STUDIO_RETURNS = new Set(['/studio', '/studio/administration', '/control', '/control/administration']);
const LEGACY_STUDIO_TOKEN = /^[A-Za-z0-9_-]{32,128}$/;
function legacyBackofficeRedirect(req, pathname) {
  let destination = null;
  if (pathname === '/bo' || pathname === '/bo/' || pathname === '/bo/index.html') {
    destination = '/admin';
  } else if (pathname === '/bo/login.html') {
    const returnTo = new URL(req.url, 'http://local').searchParams.get('returnTo');
    destination = '/admin/login';
    if (returnTo && LEGACY_STUDIO_RETURNS.has(returnTo)) {
      destination += `?returnTo=${encodeURIComponent(returnTo)}`;
    }
  } else if (pathname === '/bo/set-password.html') {
    const token = new URL(req.url, 'http://local').searchParams.get('t');
    destination = '/admin/set-password';
    if (token && LEGACY_STUDIO_TOKEN.test(token)) destination += `?t=${encodeURIComponent(token)}`;
  }
  if (!destination) return false;
  if (!['GET', 'HEAD'].includes(req.method)) {
    return { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } };
  }
  return { status: 308, headers: { Location: destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } };
}
const port = sharedRoomQa?.port ?? Number(process.env.PORT ?? 4173);
// 0.0.0.0 locally so phones on the LAN can open the demo; behind a reverse
// proxy set HOST=127.0.0.1 so the port is not exposed publicly.
const host = sharedRoomQa?.host ?? process.env.HOST ?? '0.0.0.0';
// Source files change constantly while this is being built; Chrome happily
// serves a cached app.mjs for a reload, so a change looks like it did nothing.
// Media (clips, audio, art) is content-addressed enough to keep caching.
const LIVE = new Set(['.html', '.mjs', '.js', '.css', '.json']);
const noStore = file => LIVE.has(extname(file))
  ? { 'Cache-Control': 'no-store, must-revalidate', Pragma: 'no-cache', Expires: '0' }
  : {};

const MIME = {
  '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.md': 'text/markdown; charset=utf-8',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.webp': 'image/webp', '.h264': 'application/octet-stream', '.mp3': 'audio/mpeg',
  '.webm': 'video/webm', '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
};

// Dealer chat now runs exclusively through the deployed OpenClaw gateway.
// Product chat has one active decision owner: OpenClaw. It receives only this
// freshly projected public state and a closed speech/media allowlist.
const CHAT_REVISION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
// Faktaminne: a dealer with a registered chat persona gets its own fact memory
// (per player and dealer); every other dealer gets the generic chat. No dealer id
// is special-cased.
const personaChat = dealerId => dealerChatPersona(dealerId) !== null;

function chatSpeechPolicy() {
  return { recordedLines: [], generatedText: true, silence: true, mediaFamilies: [] };
}

async function authoritativeChatStatus(playerId, session, request, { allowCurrentRound = false } = {}) {
  const saved = (await db.prepare('SELECT state FROM blackjack_tables WHERE player_id=?').get(playerId));
  const game = saved ? JSON.parse(saved.state) : newGame();
  const view = gameView(game); // a read never shuffles a shoe it would not save
  if (request.roundRevision !== String(view.version) && !(allowCurrentRound && request.roundRevision === undefined)) {
    const error = new Error('stale_round_revision'); error.statusCode = 409; throw error;
  }
  const receipt = (await db.prepare('SELECT version,payload FROM native_presentations WHERE player_id=?').get(playerId));
  let publishedEvents = [];
  if (receipt?.version === view.version) {
    try { publishedEvents = JSON.parse(receipt.payload); } catch { /* Invalid stored observations are never forwarded. */ }
  }
  const occupiedBoxes = [...new Set((view.round?.hands ?? []).map(hand => hand.box))].filter(Number.isInteger);
  const player = (await getPlayer(playerId));
  return {
    dealerId: request.dealerId, sessionRevision: request.sessionRevision, roundRevision: String(view.version),
    displayName: session?.displayName ?? player?.name ?? 'spelaren',
    ...(process.env.CROUPIER_STREAM_LANE === 'lissabon-stream-lane'
      ? { playResults: (await readPlayerResults(db, playerId, game, player.currency, { shared: false })) } : {}),
    round: view.round, occupiedBoxes, publishedEvents, policy: chatSpeechPolicy(request.dealerId),
  };
}

const scoutIdentity=(await craigIdentity(boDb));
const playerAccounts = process.env.CROUPIER_PLAYER_ACCOUNTS === '1';
// gameOrigin is derived and validated at the top of startup.
const frontendOrigin=sharedRoomQa?.publicOrigin??(cloudRuntime ? process.env.CROUPIER_VERCEL_FRONTEND_ORIGIN??'' : '');
// Single-origin ingress has no separate frontend origin; shared rooms then accept the canonical public origin.
const roomOrigins=sharedRoomOrigins({qaOrigin:sharedRoomQa?.publicOrigin,frontendOrigin});
// Registration budgets count per client network. In the cloud only the gateway reaches this
// process (loopback), after signed Vercel ingress; Vercel's own client address header crosses it.
const playerClientAddress=cloudRuntime ? req => req.headers['x-vercel-forwarded-for'] : req => req.socket?.remoteAddress;
// Admin and the game share the one public origin, so player logout also revokes the
// administrator session (async-player-auth.mjs, /api/auth/logout).
const auth=(await playerAuth(db,apiPlayer,scoutIdentity,{playerAccounts,gameOrigin,frontendOrigin,administratorSession:administratorGameSession,backofficeLogout:backofficeGameLogout,
  clientAddress:playerClientAddress,
  // The key's company reads as null until migration 012 adds the column (docs/games/partner-api.md#company-binding).
  partnerAuthority: async partnerKeyId => boDb.prepare("SELECT id,secret,revoked_at,wallet_url,to_jsonb(k)->>'operator_id' AS operator_id FROM api_keys k WHERE id=?").get(partnerKeyId)}));
const guestPreview = process.env.DEMO_GUEST_ACCESS === '1';
const playerSession = async req => (await auth.session(req));
const previewPlayer = createPreviewPlayer({ db, createPlayer: apiPlayer, getPlayer });
async function chatSessionOwner(req, playerId) {
  const playerToken = (req.headers.cookie ?? '').match(/(?:^|;\s*)player_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (playerToken && (await auth.session(req))?.playerId === playerId) return `player-${createHash('sha256').update(playerToken).digest('hex')}`;
  const previewToken = (req.headers.cookie ?? '').match(/(?:^|;\s*)preview_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (guestPreview && previewToken) {
    const digest = createHash('sha256').update(previewToken).digest('hex');
    const session = (await db.prepare('SELECT player_id FROM preview_sessions WHERE digest=? AND expires>?').get(digest, Date.now()));
    if (session?.player_id === playerId) return `preview-${digest}`;
  }
  throw Object.assign(new Error('stale_chat_session'), { statusCode: 401 });
}
// Every step runs even when another fails; the first failure is rethrown with
// its step and player. Chunks of 4 bound the pooled work per batch.
const cancelPlayerRuntime=async (playerIds,reason)=>{
  let first;
  const cancelOne=async playerId=>{
    for(const [step,run] of [['speech',()=>speechStreamService?.cancelPlayer(playerId)],
      ['chat',()=>cancelPlayerChats(activePlayerChats,playerId,reason)]]){
      try{await run();}catch(error){first??=Object.assign(new Error(error?.message),{statusCode:error?.statusCode,step,subject:playerId});}
    }
  };
  const ids=[playerIds].flat();
  for(let index=0;index<ids.length;index+=4)await Promise.allSettled(ids.slice(index,index+4).map(cancelOne));
  if(first)throw first;
};
const studioGameCommand = studioPolicyRuntime ? createStudioGameCommandApi({
  // The isolated K04 QA start forbids the ingress secret variable; a random
  // per-process secret keeps the Studio command surface unusable there.
  scope: studioPolicyRuntime.scope, secret: sharedRoomQa ? randomBytes(32).toString('hex') : process.env.CROUPIER_VERCEL_INGRESS_SECRET,
  publicOrigin: process.env.CROUPIER_PUBLIC_ORIGIN,
  authorize: createStudioNativeAuth({ boDb, scope: studioPolicyRuntime.scope }), boDb,
  execute: async ({ action, body, actor, afterCommit }) => {
    // Runtime cancellation follows the committed account change and cannot undo it.
    if (action === 'players/password' && !createPlayerPasswordCommand) throw Object.assign(new Error('Player administration unavailable'), { statusCode: 503 });
    if (action === 'players/password') return createPlayerPasswordCommand({ administration: playerAdministration,
      cancelRuntime: async playerId => { afterCommit(() => cancelPlayerRuntime(playerId, 'player_password_changed'), 'players/password:cancel'); } })({ body, actor });
    if (action === 'players/status') {
      const changed = await playerAdministration.setStatus({ ...body, actor: actor.user });
      if (changed.changed || changed.status !== 'active') afterCommit(() => cancelPlayerRuntime(changed.id, 'player_account_changed'), 'players/status:cancel');
      return { ok: true, ...changed };
    }
    const method = { 'apikeys/revoke': 'revoke', 'apikeys/rotate': 'rotate', 'apikeys/launch': 'mintLaunch', 'apikeys/credit': 'credit' }[action];
    if (!method || typeof body?.id !== 'string') throw Object.assign(new Error('Invalid Studio game command'), { statusCode: 400 });
    const result = await (await partner()).keys[method](body.id, body);
    if (action === 'apikeys/revoke' || action === 'apikeys/rotate') {
      const prefix = `partner:${body.id}`;
      const sessions = await db.prepare('SELECT DISTINCT player_id FROM player_sessions WHERE source_stamp=? OR source_stamp LIKE ?').all(prefix,`${prefix}:%`);
      await db.prepare('DELETE FROM player_sessions WHERE source_stamp=? OR source_stamp LIKE ?').run(prefix,`${prefix}:%`);
      // One hook for the whole batch: a partner may exceed the per-command hook cap.
      if (sessions.length) afterCommit(() => cancelPlayerRuntime(sessions.map(row => row.player_id), 'partner_key_changed'), 'apikeys:cancel');
    }
    return { ok: true, ...result };
  },
}) : null;
// The isolated K04 QA start has no Lab origin; its Lab session check stays off.
const studioLabSession = studioPolicyRuntime && !sharedRoomQa ? createStudioLabSessionCheck({
  authorize: createStudioNativeAuth({boDb,scope:studioPolicyRuntime.scope}),
  publicOrigin:process.env.CROUPIER_PUBLIC_ORIGIN,labOrigin:process.env.LAB_PUBLIC_URL,
}) : null;
// Klippassning: Admin asks the engine (ffmpeg in this image) to measure one clip against its dealer's base loop.
// The isolated QA start has no private Blob store, so the measurer is absent there and the route answers 503.
const studioClipFit = studioPolicyRuntime && !sharedRoomQa ? await (async () => {
  const { createStudioClipFit } = await import('./studio/studio-clip-fit.mjs');
  const { createClipFitMeasurer } = await import('../../packages/presentation/server/clip-fit-measurement.mjs');
  const { withVerifiedPrivateMediaFile } = await import('./storage/blob-media.mjs');
  return createStudioClipFit({ authorize:createStudioNativeAuth({boDb,scope:studioPolicyRuntime.scope}), scope:studioPolicyRuntime.scope,
    repository:studioPolicyRuntime.repository, measurer:createClipFitMeasurer({privateMediaFile:withVerifiedPrivateMediaFile}),
    origin:studioOrigin });
})() : null;
// Lobbymedia: Admin asks the engine to derive a dealer's lobby still and silent loop from the base loop (ffmpeg here).
// Same session, same absence on the isolated QA start as the clip fit above.
const studioLobbyMedia = studioPolicyRuntime && !sharedRoomQa ? await (async () => {
  const { createStudioLobbyMedia } = await import('./studio/studio-lobby-media.mjs');
  const { createLobbyMediaDeriver } = await import('../../packages/presentation/server/lobby-media-derivation.mjs');
  const { withVerifiedPrivateMediaFile } = await import('./storage/blob-media.mjs');
  return createStudioLobbyMedia({ authorize:createStudioNativeAuth({boDb,scope:studioPolicyRuntime.scope}), scope:studioPolicyRuntime.scope,
    repository:studioPolicyRuntime.repository, deriver:createLobbyMediaDeriver({privateMediaFile:withVerifiedPrivateMediaFile}),
    origin:studioOrigin });
})() : null;
// Prova talet: Admin runs one answer through the moving-speech chain (moving-speech-trial.mjs). Same session as above.
const movingSpeechTrial = studioPolicyRuntime && !sharedRoomQa ? await (async () => {
  const { createMovingSpeechTrial, createSpeechTrialRooms } = await import('./speech/moving/moving-speech-trial.mjs');
  const { createFrozenDealerContextReader } = await import('../../packages/presentation/server/frozen-dealer-presentation.mjs');
  return createMovingSpeechTrial({ authorize:createStudioNativeAuth({boDb,scope:studioPolicyRuntime.scope}), scope:studioPolicyRuntime.scope,
    origin:studioOrigin, movingSpeech:()=>movingSpeechService, resolveRoom:createSpeechTrialRooms({ scope:studioPolicyRuntime.scope,
      readCurrentContext:createFrozenDealerContextReader({pool:storage.pool,scope:studioPolicyRuntime.scope}), authorizeDealer:authorizeChatDealer }) });
})() : null;
// A trial's stream belongs to the administrator's session; every other stream to the player's.
const movingSpeechOwner = (req, playerId) => movingSpeechTrial?.owns(playerId) ? movingSpeechTrial.resolveOwner(req, playerId) : chatSessionOwner(req, playerId);
const server = createServer(async (req, res) => {
  try {
  if (movingSpeechService && await movingSpeechService.handleHttp(req,res)) return;
  if (await handleSharedRoomHttp(req,res,{command:sharedRoomCommand,chat:sharedRoomChat,filmError:sharedRoomFilmError,engineOrigin:sharedRoomQa?.publicOrigin ?? studioOrigin})) return;
  const pathname=new URL(req.url,'http://local').pathname;
  if (sharedRoomsEnabled && pathname === '/__cloud/shared-room-health') {
    const health = sharedRoomService?.health() ?? { ready:false };
    res.writeHead(health.ready ? 200 : 503, { 'Content-Type':'application/json', 'Cache-Control':'private, no-store' });
    res.end(JSON.stringify({...health,speech:{...speechStartupStatus}})); return;
  }
  if (pathname==='/api/studio-clip-fit'||pathname==='/api/studio-lobby-media'||pathname==='/api/moving-speech-trial') {
    const route=pathname==='/api/studio-clip-fit'?studioClipFit:pathname==='/api/studio-lobby-media'?studioLobbyMedia:movingSpeechTrial;
    if(!route){res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'private, no-store'});res.end(JSON.stringify({error:pathname==='/api/studio-clip-fit'?'studio_clip_fit_unavailable':pathname==='/api/studio-lobby-media'?'studio_lobby_media_unavailable':'speech_trial_unavailable'}));return;}
    // A closed Admin tab ends the decoders and frees the one-at-a-time lock instead of working for nobody.
    const gone=new AbortController();res.on('close',()=>{if(!res.writableFinished)gone.abort();});
    const request=new Request(studioOrigin+req.url,{method:req.method,headers:req.headers,signal:gone.signal,
      ...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});
    const response=await route.handle(request);
    if(gone.signal.aborted)return;
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if(response.body&&req.method!=='HEAD')Readable.fromWeb(response.body).on('error',()=>res.destroy()).pipe(res);else res.end();
    return;
  }
  if (pathname === '/api/presentation/capabilities' && req.headers['x-presentation-capability-version'] === '9') {
    const ready = (await storage.gamePool.query("SELECT to_regclass('croupier_game.roulette_tables') AS ready")).rows[0]?.ready;
    if (!ready) { res.writeHead(503,{'Cache-Control':'no-store'}); res.end(); return; }
  }
  // The API decides the form itself and answers null (asking nothing) for any other path. A plain
  // {url, method}, not a Request: TRACE, TRACK and CONNECT must reach its 405, not a Request error.
  // Before the first Request below, which every path passes. Every route after it lives under a reserved
  // first segment (RESERVED_TOP_LEVEL), so no address shadows one.
  { const tableAddress = await tableAddressApi({ url: new URL(req.url, gameOrigin).href, method: req.method });
    if (tableAddress) { res.writeHead(tableAddress.status, Object.fromEntries(tableAddress.headers));
      res.end(req.method === 'HEAD' ? undefined : await tableAddress.text()); return; } }
  const capability= presentationCapabilitiesResponse(new Request('http://local'+req.url,{method:req.method,headers:req.headers??{}}));
  if(capability){res.writeHead(capability.status,Object.fromEntries(capability.headers));res.end(req.method==='HEAD'?undefined:await capability.text());return;}
  const compositionModule=await compositionRuntimeResponse(new Request('http://local'+req.url,{method:req.method}));
  if(compositionModule){res.writeHead(compositionModule.status,Object.fromEntries(compositionModule.headers));res.end(req.method==='HEAD'?undefined:Buffer.from(await compositionModule.arrayBuffer()));return;}
  if (pathname === '/api/studio-game/command') {
    if (!studioGameCommand) { res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end('{"error":"studio_game_command_unavailable"}'); return; }
    const request = new Request(`${process.env.CROUPIER_PUBLIC_ORIGIN}${req.url}`, { method: req.method, headers: req.headers,
      ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) });
    const result = await studioGameCommand(request);
    res.writeHead(result.status, Object.fromEntries(result.headers)); res.end(await result.text()); return;
  }
  if (pathname.startsWith('/api/bo/')) {
    const retiredWrite = req.method === 'POST';
    res.writeHead(retiredWrite ? 410 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : retiredWrite ? '{"error":"legacy_administration_retired"}' : '{"error":"not found"}'); return;
  }
  if (pathname === '/api/auth/access') {
    // Render's process supervisor waits on this route (ops/cloud/process-group.mjs).
    // The BO-to-game handoff behind it is retired; it only reports a player session.
    const status = !['GET', 'HEAD'].includes(req.method) ? 405 : (await auth.user(req)) ? 200 : 401;
    res.writeHead(status, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...(status === 405 ? { Allow: 'GET, HEAD' } : {}) });
    res.end(); return;
  }
  if (studioLabSession && pathname === '/api/auth/lab/check') {
    const checked = await studioLabSession(req);
    res.writeHead(checked.status,Object.fromEntries(checked.headers));res.end();return;
  }
  { const u=new URL(req.url,gameOrigin); const launch=u.searchParams.get('launch');
    if(['/', '/game', '/game/', '/blackjack','/blackjack/'].includes(pathname) && launch){ const claims=jwtVerify(launch);
      if(!claims?.sub||!claims.partner||!(await getPlayer(claims.sub))){res.writeHead(403,{'Content-Type':'text/plain'});res.end('Launch token invalid or expired');return;}
      u.searchParams.delete('launch');
      // Nyckel→bolag: after the verified signature and before any session, a key's company must be the
      // address's company (the bridge only forwards ?operator=). Another company gets the refusal page.
      let operator;
      try { operator = await partnerLaunchOperator(claims,u.searchParams,{operatorById:partnerOperatorById}); }
      catch (error) { if (error?.statusCode !== 403) throw error; partnerRefused(req,res,error.code); return; }
      // A partner launch is a blackjack start and lands on the one public game start.
      const destination = launchGameStart(u.searchParams,{origin:u.origin,operator});
      if(!destination){res.writeHead(400,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('This launch opens blackjack only');return;}
      let sessionCookie;
      try { sessionCookie = await auth.fromPartner(req,claims); }
      catch (error) {
        if (error?.code === 'partner_operator_mismatch') { partnerRefused(req,res,error.code); return; }
        res.writeHead(403, {'Content-Type':'text/plain','Cache-Control':'no-store'}); res.end('Launch token invalid or expired'); return;
      }
      res.writeHead(303,{Location:destination,'Set-Cookie':sessionCookie});res.end();return; } }
  try {
    const loggingOut=pathname==='/api/auth/logout'?(await auth.session(req)):null;
    if(await auth.handle(req,res)){
      if(loggingOut && res.statusCode===200){cancelPlayerChats(activePlayerChats,loggingOut.playerId,'player_logged_out');speechStreamService?.cancelPlayer(loggingOut.playerId);}
      return;
    }
  } catch { if(!res.headersSent){res.writeHead(400);res.end('Invalid request');}return; }
  if(pathname==='/login.html'){res.writeHead(303,{Location:'/'});res.end();return;}
  const legacyBoRedirect = legacyBackofficeRedirect(req, pathname);
  if (legacyBoRedirect) {
    res.writeHead(legacyBoRedirect.status, legacyBoRedirect.headers);
    res.end(); return;
  }
  if(pathname==='/api/v1/events'&&req.method==='GET'){ (await (await partner()).handleEvents(req,res,new URL(req.url,'http://local'))); return; }
  if(pathname.startsWith('/api/v1/')){ if(req.method!=='POST'){res.writeHead(405,{'Content-Type':'application/json'});res.end('{"error":"POST only"}');return;} await (await partner()).handle(req,res,pathname); return; }
  const backoffice=pathname==='/bo'||pathname.startsWith('/bo/');
  if (pathname === '/api/operators' || pathname.startsWith('/api/operators/')) {
    if (pathname.includes('/preview')) {
      if(!publicOperatorPreview){res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'private, no-store'});res.end('{"error":"operator_preview_unavailable"}');return;}
      const preview=await publicOperatorPreview.handle(new Request(gameOrigin+req.url,{method:req.method,headers:req.headers}));
      if(preview){res.writeHead(preview.status,Object.fromEntries(preview.headers));if(!preview.body){res.end();return;}
        const stream=Readable.fromWeb(preview.body);res.once('close',()=>stream.destroy());stream.once('error',()=>res.destroy());stream.pipe(res);return;}
    }
    if (await publicOperatorRooms.handle(req, res, pathname)) return;
    if (await handlePlayerSurface(req, res, pathname, {operators: publicOperators})) return;
  }
  let authenticated=(await playerSession(req))?.playerId ?? null;
  const playerEntry=['/blackjack','/blackjack/','/roulette','/roulette/','/play/roulette','/play/roulette/'].includes(pathname);
  if (['/roulette','/roulette/','/play/roulette','/play/roulette/','/roulette/round-controller.mjs','/roulette/app.mjs','/roulette/style.css','/roulette/scene.mjs','/roulette/media.mjs','/roulette/table-layout.mjs','/roulette/assets/roulette-bord.png','/roulette-rules.mjs'].includes(pathname)
      && await rouletteDocument(req,res,{authenticated,guestPreview,resolveRoom:rouletteRoomAccess,mediaOrigin:gameOrigin,
        publicMediaResponse:(path,request,options)=>{if(!studioMediaRuntime)throw Error('Media reader unavailable.');return studioMediaRuntime.publicMediaResponse(path,request,options);}})) return;
  if (pathname === '/api/profile') {
    if (await handlePlayerSurface(req, res, pathname, {
      db, playerId: authenticated, guest: false,
      originOk: playerPostOriginOk(req, {gameOrigin, frontendOrigin}),
    })) return;
  }
  if (['/blackjack','/blackjack/'].includes(pathname) && !authenticated && ['GET','HEAD'].includes(req.method)) {
    res.writeHead(303,{Location:playerLoginDestination(new URL(req.url,gameOrigin)), 'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
    res.end(); return;
  }
  // A published spelbord's lobby pictures are public game objects: without a player session only a layer
  // the anonymous room catalogue publishes is served. Every other layer, method and /api/ path keeps the gate below.
  if(pathname.startsWith('/api/presentation/layers/') && !authenticated && !backoffice && publishedLayerAssets) {
    const response=await publishedLayerAssets(new Request(gameOrigin+req.url,{method:req.method,headers:req.headers}),{anonymous:true});
    if(response){res.writeHead(response.status,Object.fromEntries(response.headers));if(!response.body){res.end();return;}
      const stream=Readable.fromWeb(response.body);res.once('close',()=>stream.destroy());stream.once('error',()=>res.destroy());stream.pipe(res);return;}
  }
  const guest=guestPreview && !authenticated && !backoffice && (pathname.startsWith('/api/') || pathname==='/chat');
  if(guest)authenticated=(await previewPlayer(req,res));
  if(pathname==='/api/auth/session' && req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({authenticated:!!authenticated && !guest,guest,sharedCredentials:true,...(playerAccounts ? {playerAccounts:true} : {})}));return;}
  if(!authenticated&&!backoffice && (pathname.startsWith('/api/')||!['GET','HEAD'].includes(req.method))) {
    res.setHeader('Cache-Control','no-store');
    if(pathname.startsWith('/api/')||!['GET','HEAD'].includes(req.method)){res.writeHead(401,{'Content-Type':'application/json'});res.end('{"error":"Sign in required"}');}
    else {res.writeHead(303,{Location:'/login.html'});res.end();}
    return;
  }
  if(authenticated && !backoffice && req.method==='POST' && !playerPostOriginOk(req,{gameOrigin,frontendOrigin})) {
    res.writeHead(403);res.end('Invalid origin');return;
  }
  if (pathname === '/api/roulette/table' && req.method !== 'POST') {
    res.writeHead(405,{'Content-Type':'application/json','Cache-Control':'no-store',Allow:'POST'}); res.end('{"error":"POST only"}'); return;
  }
  if(!backoffice) res.setHeader('Cache-Control','no-store');
  if (pathname === '/api/operator/appearance') {
    const result = operatorAppearanceApi ? await operatorAppearanceApi(new Request(new URL(req.url,gameOrigin),{method:req.method})) : new Response(JSON.stringify({error:'operator_appearance_unavailable'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}});
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());return;
  }
  // Retired with the player camera, microphone, Probe panel and full-file speech
  // (Jakob 2026-11-05): an explicit 410 for every method, never the static 404.
  if (/^\/api\/(?:(?:astrid|dealer)\/(?:observation|transcription)|probe|generated-speech)(?:\/|$)/.test(pathname)) {
    res.writeHead(410, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : '{"error":"route_retired"}'); return;
  }
  if (pathname.startsWith('/api/presentation/') && !pathname.startsWith('/api/presentation/layers/') || presentationPublicSource(pathname)) {
    try {
      presentationApi ??= (await import('./presentation/presentation-api.mjs')).createPresentationApi({ db, frozenDealerContext, qaPublicOrigin:sharedRoomQa?.publicOrigin,
        adviseIdle:sharedIdleAdvice,
        ...(sharedRoomsEnabled?(await import('./shared-room/shared-room-presentation-http.mjs')).createSharedRoomPresentationBridge({
          service:()=>sharedRoomService,origin:roomOrigins.origin,engineOrigin:roomOrigins.engineOrigin}):{}),
        beforeActionPresentation:({playerId,version})=>movingSpeechService?.normalPresentation(playerId,version),
        ...(studioPolicyRuntime ? { store: studioPolicyRuntime.policy.projectStore(), registryLoader: studioMediaRuntime.videoRegistry,
          videoResponse: studioMediaRuntime.videoResponse } : {}) });
      if (await presentationApi(req, res, pathname, authenticated)) return;
    } catch { res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Local presentation unavailable' })); return; }
  }
  if (pathname === '/api/chat/memory' || pathname === '/api/chat/memory/forget') {
    const respond = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }); res.end(JSON.stringify(value)); };
    const handle = async incoming => {
      try {
        (await chatSessionOwner(req, authenticated));
        const {dealerId}=await authorizeChatDealer({dealerId:incoming?.dealer,presentationContext:incoming?.presentationContext});
        // A company's shared table keeps its memory under the company (operatorId); without it, the solo
        // table's memory. Either way only the authenticated player's own memory is read or forgotten.
        const operatorId = incoming?.operatorId;
        if (operatorId !== undefined && (typeof operatorId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(operatorId))) throw Object.assign(Error('invalid_chat_context'), { statusCode: 400 });
        const scope = { playerId: authenticated, dealerId, ...(operatorId === undefined ? {} : { operatorId }) };
        if (pathname.endsWith('/forget')) {
          const key = JSON.stringify([authenticated, dealerId]);
          activePlayerChats.get(key)?.abort('chat_memory_changed');
          if (personaChat(dealerId)) speechStreamService?.cancelPlayer(authenticated);
          (await probeRuntime.forget(scope));
          respond(200, (await playerChatMemory.forget(scope)));
        } else respond(200, (await playerChatMemory.profile(scope)));
      } catch (error) { respond(error.statusCode || 400, { error: error.code || error.message }); }
    };
    if (pathname === '/api/chat/memory' && req.method === 'GET') {
      try {
        const query=new URL(req.url,'http://local').searchParams,raw=query.get('presentationContext');
        if(query.getAll('dealer').length!==1||query.getAll('presentationContext').length>1||query.getAll('operatorId').length>1
          ||raw!==null&&raw.length>1024)throw Error('invalid');
        await handle({dealer:query.get('dealer'),...(raw!==null?{presentationContext:JSON.parse(raw)}:{}),
          ...(query.has('operatorId')?{operatorId:query.get('operatorId')}:{})});
      } catch {respond(400,{error:'invalid_chat_context'});}
    }
    else if (pathname.endsWith('/forget') && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => { body += chunk; if (body.length > 2000) req.destroy(); });
      req.on('end', async () => { try { (await handle(JSON.parse(body || '{}'))); } catch { respond(400, { error: 'invalid_request' }); } });
    } else respond(405, { error: 'method_not_allowed' });
    return;
  }
  // Retired local writer: placement is owned by the published Admin layout.
  if (req.method === 'POST' && req.url === '/calibration') {
    res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end('{"error":"calibration_unavailable"}');
    return;
  }

  if (pathname.startsWith('/bo/') && !(await boSessionOk(req))) {
    res.writeHead(302, { Location: '/admin/login', 'Cache-Control': 'no-store' });
    res.end(); return;
  }
  if (req.method === 'POST' && req.url === '/chat') {
    const controller = new AbortController();
    const stream = req.headers.accept === 'application/x-ndjson';
    const startedAt = performance.now();
    const responseStream = createChatResponseStream(res, { signal: controller.signal, startedAt });
    const frame = responseStream.frame;
    const disconnected = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', disconnected);
    let body = '', bytes = 0, tooLarge = false;
    req.on('data', c => {
      if (tooLarge) return;
      bytes += c.length;
      if (bytes > 224 * 1024) {
        tooLarge = true; body = '';
        res.writeHead(413, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end('{"error":"request_too_large"}');
      } else body += c;
    });
    req.on('end', async () => {
      if (tooLarge) return;
      let memoryTurn, memoryKey, expectedMemoryRevision;
      try {
        const incoming = JSON.parse(body || '{}');
        const owner = await chatSessionOwner(req, authenticated);
        const chatAuthorization=await authorizeChatDealer({dealerId:incoming?.dealer,presentationContext:incoming?.presentationContext});
        const dealerId=chatAuthorization.dealerId;
        if (!dealerId || !CHAT_REVISION.test(incoming.sessionRevision) || !CHAT_REVISION.test(incoming.roundRevision)) {
          res.writeHead(400, { 'Content-Type': 'application/json' }); res.end('{"error":"invalid_chat_context"}'); return;
        }
        const session = (await playerSession(req));
        const status = (await authoritativeChatStatus(authenticated, session, { dealerId, sessionRevision: incoming.sessionRevision, roundRevision: incoming.roundRevision }));
        speechStreamService?.cancelOwner(owner);
        const voiceConfig = await probeRuntime.config();
        const probeConfig = personaChat(dealerId) ? voiceConfig : null;
        // Player camera images are retired with the camera (Jakob 2026-11-05).
        if (incoming.observation !== undefined) throw Object.assign(new Error('observation_retired'), { statusCode: 410 });
        const scope = { playerId: authenticated, dealerId };
        await probeRuntime.cancel(scope);
        memoryTurn = (await playerChatMemory.begin({ ...scope, requestId: incoming.requestId, message: incoming.message }));
        expectedMemoryRevision = memoryTurn.revision;
        memoryKey = JSON.stringify([authenticated, dealerId]);
        activePlayerChats.set(memoryKey, controller);
        const conversation = probeConfig ? (await probeStore.conversation(scope, probeConfig.policy)) : null;
        if (conversation) status.conversationMemory = conversation.context;
        // Neither a browser-supplied player ID nor fabricated assistant history
        // may enter the model. Stable identity and bounded recall are server-owned.
        const request = { requestId: incoming.requestId, message: incoming.message, history: memoryTurn.history };
        const readStatus = async () => {
          await chatAuthorization.recheck();
          if (conversation) {
            const currentPolicy = (await probeRuntime.config()).policy;
            if (['memoryEnabled','memoryDays','maxFacts'].some(key => currentPolicy[key] !== probeConfig.policy[key])) {
              throw Object.assign(new Error('stale_chat_memory'), { statusCode: 409 });
            }
          }
          if ((await playerChatMemory.profile(scope)).revision !== expectedMemoryRevision) throw Object.assign(new Error('stale_chat_memory'), { statusCode: 409 });
          if (conversation && !(await probeStore.conversationCurrent(scope, conversation))) throw Object.assign(new Error('stale_chat_memory'), { statusCode: 409 });
          return (await authoritativeChatStatus(authenticated, (await playerSession(req)), { dealerId, sessionRevision: incoming.sessionRevision, roundRevision: incoming.roundRevision }));
        };
        const speechTrace = randomBytes(8).toString('hex');
        const registeredSpeech = await dealerSpeechRuntime?.requested(dealerId);
        // A moving dealer whose bank is verifying or rejected answers text-only; it never falls back to still-image speech.
        const movingWithheld = movingSpeechService?.withholds(dealerId) === true;
        const selectedSpeechStream = movingSpeechService?.supports(dealerId)
          ? movingSpeechService.forContext(chatAuthorization.presentationContext,incoming.presentationVersion,incoming.sessionRevision)
          : movingWithheld ? null : speechStreamService;
        if(incoming.presentationVersion!==undefined&&(!movingSpeechService?.supports(dealerId)
          ||!Number.isSafeInteger(incoming.presentationVersion)||String(incoming.presentationVersion)!==incoming.roundRevision))
          throw Object.assign(Error('invalid_moving_deal_context'),{statusCode:409});
        const speechRoute = selectChatSpeechStream({ registeredSpeech, selected: selectedSpeechStream,
          acceptsSpeechStream: incoming.acceptsSpeechStream, stillSpeechDisabled: stillSpeechDisabled || movingWithheld });
        const decision = await completeChatWithSpeech({ request, status, owner, playerId: authenticated,
          onTiming: (stage, ms) => {
            if (speechStreamService && incoming.acceptsSpeechStream === true && Number.isSafeInteger(ms) && ms >= 0) {
              // A request-local random correlation key; never log text, player ids,
              // cookies, tickets, provider responses or credential-bearing URLs.
              console.info(JSON.stringify({ event: 'chat_speech_timing', trace: speechTrace, stage, ms }));
            }
          },
          onProgress: (stage, metrics) => { if (stream && Object.hasOwn(CHAT_STAGES, stage)) frame({ type: 'progress', stage, elapsedMs: Math.round(performance.now() - startedAt), ...(metrics ? { metrics } : {}) }); },
          onDecision: exactText => { if (stream) frame({ type: 'preview', exactText }); },
          readOwner: async () => (await chatSessionOwner(req, authenticated)),
          readStatus,
          signal: controller.signal,
          decide: async (value, state) => {
            const model = probeConfig?.policy.model ?? 'gateway-default';
            return openClawChat(value, state, { model, fetchImpl: ((url, options = {}) => fetch(url, {
              ...options, signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal,
            })) });
          },
          streamService: speechRoute.streamService, textOnlyReason: speechRoute.textOnlyReason,
        });
        // completeChatWithSpeech rechecks ownership/round after all async work.
        // Persist a generated response, never claim the browser has played it.
        const memoryReceipt = (await memoryTurn.commit({ kind: decision.kind, exactText: decision.exactText }));
        // This reply's own commit is expected; a later forget/turn remains stale.
        expectedMemoryRevision = memoryReceipt.revision;
        // The memory commit awaits storage: recheck publication and session before returning it.
        await readStatus();
        if(await chatSessionOwner(req,authenticated)!==owner)throw Object.assign(Error('stale_chat_session'),{statusCode:401});
        if(controller.signal.aborted)throw Object.assign(Error('chat_cancelled'),{statusCode:409});
        if(personaChat(dealerId))void probeRuntime.rememberMessage(scope,incoming.requestId,incoming.message).catch(()=>{});
        if (stream) { frame({ type: 'result', decision }); res.end(); return; }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(decision));
      } catch (e) {
        try { if (controller.signal.aborted) await memoryTurn?.cancel(); else await memoryTurn?.fail(); }
        catch { /* Failed persistence cleanup must not replace the original response. */ }
        if (res.destroyed) return;
        if (stream && res.headersSent) {
          frame({ type: 'error', error: controller.signal.aborted ? 'chat_cancelled' : persistenceFailure(e) ? publicFailure(e).error : e?.code || String(e.message || e) });
          res.end(); return;
        }
        if (controller.signal.aborted) {
          res.writeHead(409, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ error: controller.signal.reason === 'chat_memory_changed' ? 'chat_memory_changed' : 'chat_cancelled' }));
          return;
        }
        const status = persistenceFailure(e) ? 503 : Number.isInteger(e?.statusCode) ? e.statusCode : 502;
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: persistenceFailure(e) ? publicFailure(e).error : e?.code || String(e.message || e) }));
      } finally {
        responseStream.close();
        if (activePlayerChats.get(memoryKey) === controller) activePlayerChats.delete(memoryKey);
        res.removeListener('close', disconnected);
      }
    });
    return;
  }
  if (req.method === 'POST' && API[req.url]) {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', async () => {
      let out;
      try {
        const activeSession=(await playerSession(req));
        if (req.url === '/api/roulette/table' && !guestPreview && activeSession?.playerId !== authenticated) throw Object.assign(Error('session_changed'),{statusCode:401});
        if (req.url === '/api/roulette/table' && activeSession?.partnerKeyId) throw Object.assign(Error('roulette_native_account_required'),{statusCode:403});
        const incoming=JSON.parse(body||'{}');let commandSession=activeSession;
        if(req.url==='/api/table'&&incoming.movingSpeech!==undefined){
          if(incoming.op!=='start'||typeof incoming.movingSpeech?.sessionRevision!=='string'
            ||!CHAT_REVISION.test(incoming.movingSpeech.sessionRevision))
            throw Object.assign(Error('invalid_moving_deal_context'),{statusCode:409});
          // An open browser can retain the speech option after it is disabled.
          // Reject before the table command can debit or deal; never retry it.
          if(!movingSpeechService)throw Object.assign(Error('moving_deal_speech_unavailable'),{statusCode:409});
          if(!movingSpeechService.supports(incoming.dealer))throw Object.assign(Error('invalid_moving_deal_context'),{statusCode:409});
          const access=await authorizeChatDealer({dealerId:incoming.dealer,presentationContext:incoming.movingSpeech.context});
          if(!access.presentationContext)throw Object.assign(Error('moving_deal_room_required'),{statusCode:409});
          commandSession={...activeSession,movingSpeech:{context:access.presentationContext,sessionRevision:incoming.movingSpeech.sessionRevision,
            ownerHash:createHash('sha256').update(await chatSessionOwner(req,authenticated)).digest('hex')}};
        }
        // The grant stays in this authenticated publish observation, never in
        // the persisted command, wallet, public receipt, or browser response.
        delete incoming.movingSpeech;
        out = (await API[req.url]({ ...incoming, id: authenticated }, req.url === '/api/table' ? commandSession : null));
        if(req.url==='/api/table')out={...out,movingSpeechAvailable:movingSpeechService?.supports(incoming.dealer)===true};
        if(req.url==='/api/player'&&activeSession?.displayName&&!out?.error)out={...out,name:activeSession.displayName};
      }
      catch (e) { out = publicFailure(e, Number.isInteger(e?.statusCode) ? e.statusCode : 400); }
      res.writeHead(out.statusCode ?? (out.error ? 400 : 200), { 'Content-Type': 'application/json','Cache-Control': req.url === '/api/history' ? 'private, no-store' : 'no-store' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  const url = new URL(req.url, 'http://x');
  if (publishedLayerAssets && url.pathname.startsWith('/api/presentation/layers/')) {
    const response=await publishedLayerAssets(new Request(gameOrigin+req.url,{method:req.method,headers:req.headers}));
    if(response){res.writeHead(response.status,Object.fromEntries(response.headers));if(!response.body){res.end();return;}
      const stream=Readable.fromWeb(response.body);res.once('close',()=>stream.destroy());stream.once('error',()=>res.destroy());stream.pipe(res);return;}
  }
  const gameRedirect = gameEntryRedirect(new URL(req.url,gameOrigin));
  if (gameRedirect) {
    if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405,{Allow:'GET, HEAD'}); res.end(); return; }
    res.writeHead(307,{Location:gameRedirect,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}); res.end(); return;
  }
  let decoded;
  try { decoded = decodeURIComponent(url.pathname); }
  catch { res.writeHead(400); res.end('bad request'); return; }
  const routePaths = publicRoutePaths(decoded, normalize);
  let path = routePaths.path;
  const generationPath = routePaths.route;
  const retiredGenerationPath = isRetiredGenerationRoute(generationPath);
  if (retiredGenerationPath) {
    // Repeat auth after decoding/normalization so encoded slashes cannot bypass
    // the ordinary BO gate above. Windows also ignores directory casing and
    // trailing dots/spaces. None of these aliases may fall through to static files.
    if (!(await boSessionOk(req))) { res.writeHead(302, { Location: '/admin/login' }); res.end(); return; }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
    res.writeHead(410, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : '{"error":"legacy generation catalog retired"}'); return;
  }
  if (studioMediaRuntime) {
    const request=new Request(gameOrigin+url.pathname,{method:req.method,headers:req.headers});
    const response=await webMediaAliasResponse(studioMediaRuntime,url.pathname,request)
      ?? await studioMediaRuntime.publicMediaResponse(url.pathname,request);
    if(response){res.writeHead(response.status,Object.fromEntries(response.headers));
      if(!response.body){res.end();return;}const source=Readable.fromWeb(response.body);res.once('close',()=>source.destroy());source.once('error',()=>res.destroy());source.pipe(res);return;}
  }
  if (isRetiredLocalDealerRoute(generationPath)) {
    res.writeHead(410, {'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({error:'local_dealer_retired'})); return;
  }
  if((/^\/(?:dealers|media|sfx|kevin-cards|assets|review)\//i.test(generationPath)
    ||/^\/(?:scene\.jpg|dealer-fallback\.png|speech-media\.json)$/i.test(generationPath)
    ||/\.(?:mp4|webm|h264|mp3|wav|ogg|m4a)$/i.test(generationPath))){res.writeHead(404,{'Cache-Control':'no-store'});res.end();return;}
  const playerAsset = playerPageAsset(decoded);
  if (playerAsset) {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
    const body = playerAsset.read();
    // Revalidated like the other static files below: a repeat visit gets 304 instead of the typefaces again (~125 KB).
    const etag = `"${createHash('sha1').update(body).digest('base64url')}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); res.end(); return; }
    res.writeHead(200, { 'Content-Type': playerAsset.type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache', ETag: etag });
    res.end(req.method === 'HEAD' ? undefined : body); return;
  }
  if (['/game', '/game/'].includes(decoded)) path = '/index.html';
  if (decoded === '/blackjack' || decoded === '/blackjack/') path = '/index.html';
  if (decoded === '/player-login' || decoded === '/player-login/') {
    path = '/blackjack-entry.html';
  }
  if (path === '/' || path === '\\') path = '/index.html';
  if (/[/\\]$/.test(path)) path += 'index.html';   // directory index on Windows and POSIX
  const file = join(root, path);
  if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404); res.end('not found'); return;
  }
  const size = statSync(file).size;
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  if (type === 'text/html') {
    let selection;
    if (['/blackjack','/blackjack/'].includes(pathname)) {
      let entry;
      try { entry = await selectGameEntry(url.searchParams); }
      catch { res.writeHead(503,{'Cache-Control':'no-store'});res.end('Game entry unavailable');return; }
      if (entry.status === 404) {
        res.writeHead(404,{'Content-Type':'text/html; charset=utf-8','Content-Length':Buffer.byteLength(OPERATOR_NOT_FOUND_HTML),'Cache-Control':'no-store'});
        res.end(req.method === 'HEAD' ? undefined : OPERATOR_NOT_FOUND_HTML); return;
      }
      selection = entry.selection;
      // Nyckel→bolag: a partner session of another company (or of a key without one) never gets a
      // shared-table page whose socket would only be refused; it sees why instead.
      if (sharedRoomsEnabled && selection?.roomId !== undefined) {
        const refusal = await partnerRoomRefusal(await auth.binding(req), selection.operator, { operatorBySlug: partnerOperatorBySlug });
        if (refusal) { partnerRefused(req,res,refusal); return; }
      }
    }
    const html=withSharedRoomEntry(decorateGameEntryHtml(readSync(file,'utf8'),selection),{enabled:sharedRoomsEnabled,selection});
    res.writeHead(200,{'Content-Type':type,'Content-Length':Buffer.byteLength(html),...noStore(file)});
    res.end(req.method === 'HEAD' ? undefined : html); return;
  }
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
    res.writeHead(206, {
      'Content-Type': type, 'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1,
    });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    // media files MUST revalidate: streams are rewritten in place under the
    // same names, and a cached .h264 against a fresh index.json kills the
    // engine (the "stale dealer" poster). ETag makes revalidation a cheap 304.
    const etag = `"${size}-${Math.round(statSync(file).mtimeMs)}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag }); res.end(); return; }
    const cache = LIVE.has(extname(file)) ? noStore(file) : { 'Cache-Control': 'no-cache', ETag: etag };
    res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size, ...cache });
    createReadStream(file).pipe(res);
  }
  } catch {
    // A failed database/transport request must not crash other player sessions
    // or expose PostgreSQL diagnostics and connection details to the browser.
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'Service temporarily unavailable' }));
  }
});
let gameUpgradeDispatcher = null;
if (sharedRoomsEnabled) {
  if (!studioPolicyRuntime || !storage.gamePool) throw Error('shared_room_postgres_registry_required');
  const [{createSharedRoomService},{createGameUpgradeDispatcher},{createSharedCommandAuth},{createSharedRoomCommand},{createSharedRoomChat}] = await Promise.all([
    import('./shared-room/shared-room-service.mjs'), import('./http/game-upgrade-dispatcher.mjs'),
    import('./storage/shared-command-auth.mjs'), import('./shared-room/shared-room-command.mjs'), import('./shared-room/shared-room-chat.mjs'),
  ]);
  const commandAuth = createSharedCommandAuth({db,boDb,scope:studioPolicyRuntime.scope,playerAccounts});
  // PR E (tal under given): the table's opening line, said over the opening deal (shared-room-opening-line.mjs). Only
  // with rörligt tal on; per round only for a dealer with an enabled voice profile and a verified bank (lane), else the
  // start plays goodluck as before. The moving runtime starts after this service, so the speech port reads it per call.
  let openingLine=null;
  if(!speechStartupDisabled&&process.env.CROUPIER_MOVING_SPEECH_ENABLED==='1'){
    const {createSharedRoomOpeningLine,openClawOpeningLine}=await import('./shared-room/shared-room-opening-line.mjs');
    let roomOpening=null;
    const opening=()=>movingSpeechService?(roomOpening??=movingSpeechService.forRoomOpening({evidence:movingRoomEvidence})):null;
    const speaks=async dealerId=>movingSpeechService?.supports(dealerId)===true&&await dealerSpeechRuntime?.requested?.(dealerId)===true;
    // One model pass (escalate false, as the table's chat): the dealer's persona from the status, a short line with the names.
    const askLine=openClawOpeningLine({decide:(request,status,options)=>openClawChat(request,status,{...options,escalate:false})});
    openingLine=createSharedRoomOpeningLine({
      speech:Object.freeze({
        // Asked before the prewarm and the text: a dealer whose material cannot carry the line starts nothing paid.
        plannable:async input=>{if(!await speaks(input.dealerId))throw Object.assign(Error('moving_speech_dealer_unavailable'),{code:'moving_speech_dealer_unavailable'});return opening().plannable(input);},
        // input.signal is the line's own: dropping the line while speaks() is read, or after, stops the submitted job.
        prewarm:async input=>await speaks(input.dealerId)&&!input.signal?.aborted?opening().prewarm(input):false,
        prepare:async input=>{if(!await speaks(input.dealerId))throw Object.assign(Error('moving_speech_dealer_unavailable'),{code:'moving_speech_dealer_unavailable'});return opening().prepare(input);},
        issue:(descriptor,recipient)=>opening()?.issue(descriptor,recipient)??null,
        // Förbuffring: a ticket for the rendered line before its start (the browser buffers it; nobody counts as hearing it yet).
        buffer:(descriptor,recipient)=>opening()?.buffer?.(descriptor,recipient)??null,
        discard:input=>opening()?.discard(input)??Promise.resolve(false),
      }),
      // No line (and no model call) for a dealer that cannot say it.
      requestLine:async input=>await speaks(input.dealerId)?askLine(input):null,
      displayName:(_request,context)=>readChatDisplayName(db,{playerId:context.binding.actorId,sessionId:context.binding.sessionId}),
      onTrace:({event,reason,detail,renders,dealerId,sinceMs,ver,sockets})=>console.info(JSON.stringify({event,...(dealerId?{dealerId}:{}),...(Number.isSafeInteger(sinceMs)?{sinceMs}:{}),
        ...(reason?{reason}:{}),...(detail?{detail}:{}),...(renders?{renders}:{}),...(Number.isSafeInteger(ver)?{ver}:{}),...(sockets?{sockets}:{})})),
    });
  }
  sharedRoomService = createSharedRoomService({
    openingLine,
    pool:storage.gamePool, walletMode:'demo', auth, commandAuth,
    repository:studioPolicyRuntime.repository, scope:studioPolicyRuntime.scope,
    privateMedia:sharedRoomQa?.privateMedia??((record,request)=>(import('./storage/blob-media.mjs')).then(({getPrivateMedia})=>getPrivateMedia(record,request,{repositoryRoot:mediaRepository,signal:request.signal,
      trustedProxyOrigin:cloudRuntime&&frontendOrigin&&new URL(request.url).origin===gameOrigin
        &&[new URL(gameOrigin).host,new URL(frontendOrigin).host].includes(request.headers.get('host'))?frontendOrigin:null}))),
    engineOrigin:roomOrigins.engineOrigin,
    origin:roomOrigins.origin,
    onError:()=>console.warn(JSON.stringify({event:'shared_room_runtime_unavailable'})),
    onCommandTiming:entry=>console.info(JSON.stringify({event:'shared_room_command_timing',...entry})),
    // 11 Nov 2026: shared_room_socket_closed (who closed a room socket, code, cause, age, last read) and shared_room_read_timing
    // (a slow or failed refresh read: ms per step, the pool's waiting count); fields in shared-room-channel.mjs.
    onSocketTrace:entry=>console.info(JSON.stringify(entry)), poolPressure:storagePoolPressure,
    // A plan timed without its lines' measured lengths: code unmeasured_lines or frozen_reserve, the room, lines and budget.
    onPlanBudgetFallback:({code,roomId,configVersion,lines,budgetMs})=>console.warn(JSON.stringify({event:'shared_room_plan_budget_fallback',
      code,roomId,configVersion,lines,budgetMs})),
  });
  sharedRoomCommand = createSharedRoomCommand({service:sharedRoomService,origin:roomOrigins.origin,
    engineOrigin:roomOrigins.engineOrigin});
  sharedRoomFilmError = (await import('./shared-room/shared-room-film-report.mjs')).createSharedRoomFilmReport({auth,origin:roomOrigins.origin,
    engineOrigin:roomOrigins.engineOrigin,log:entry=>console.info(JSON.stringify(entry))});
  // Speech services are created below; the chat reads them per request (PR 2: ticket to the asker).
  const [{createIdleAdviceServer},{createSharedRoomChatReactions}]=await Promise.all([
    import('./presentation/presentation-selection.mjs'),import('./shared-room/shared-room-chat-reactions.mjs')]);
  sharedIdleAdvice=createIdleAdviceServer({settings:{remoteUrl:process.env.CROUPIER_PRESENTATION_DIRECTOR_URL||'',
    remoteToken:process.env.CROUPIER_PRESENTATION_DIRECTOR_TOKEN||'',adviceTimeoutMs:2200}});
  sharedRoomChat = createSharedRoomChat({service:sharedRoomService,origin:roomOrigins.origin,engineOrigin:roomOrigins.engineOrigin,
    react:createSharedRoomChatReactions({service:sharedRoomService,adviseIdle:sharedIdleAdvice,
      log:entry=>console.info(JSON.stringify({event:'shared_room_chat_reaction',...entry}))}),
    onTiming:entry=>console.info(JSON.stringify({event:'shared_room_chat_timing',...entry})),poolPressure:storagePoolPressure,
    // Chat memory at the company's table (6 Nov 2026): the solo table's Postgres history and fact memory,
    // scoped {playerId, dealerId, operatorId}. The name is only a chosen display name (Profil, partner launch).
    memory:{
      begin:(scope,turn)=>playerChatMemory.begin({...scope,...turn}),
      conversation:async scope=>probeStore.conversation(scope,(await probeRuntime.config()).policy),
      current:(scope,snapshot)=>probeStore.conversationCurrent(scope,snapshot),
      remember:(scope,requestId,message)=>probeRuntime.rememberMessage(scope,requestId,message),
    },
    playerName:binding=>readChatDisplayName(db,{playerId:binding.actorId,sessionId:binding.sessionId}),
    onMemoryProblem:code=>console.warn(JSON.stringify({event:'shared_room_chat_memory_unavailable',code})),
    speech:()=>({movingSpeech:movingSpeechService,speechStream:speechStreamService,dealerSpeech:dealerSpeechRuntime,stillSpeechDisabled,roomEvidence:movingRoomEvidence})});
  gameUpgradeDispatcher = createGameUpgradeDispatcher(server);
  gameUpgradeDispatcher.port('room').on('upgrade',sharedRoomService.handleUpgrade);
  // Receiver and game schema readiness precede listener admission. Startup never installs SQL.
  try { await sharedRoomService.start(); }
  catch (error) { gameUpgradeDispatcher.close(); await sharedRoomService.close(); throw error; }
}
if (stillSpeechDisabled) console.info(JSON.stringify({ event: 'generated_speech_still_disabled' }));
else if (!speechStartupDisabled && process.env.CROUPIER_GENERATED_SPEECH_STREAMING === '1') {
  const streaming = generatedSpeechStreamConfiguration(process.env);
  if (!streaming.configured) {
    speechStartupDisabled=true; stillSpeechDisabled=true;
    Object.assign(speechStartupStatus,{state:'unavailable',reason:'configuration_invalid'});
  } else {
    speechStreamService = await createGeneratedSpeechStreamService(gameUpgradeDispatcher?.port('speech') ?? server, streaming.configuration, {
      movingSpeechRoutes:process.env.CROUPIER_MOVING_SPEECH_ENABLED === '1',
      dealerRuntime:dealerSpeechRuntime, replyLibrary:speechReplyLibrary,
      onLibraryStatus:status => console.info(JSON.stringify({event:'speech_reply_library',...status})),
      ...(speechJournal ? { journal: speechJournal } : {}),
      resolveOwner: chatSessionOwner,
    });
    if (speechStreamService) speechStartupStatus.state='ready';
  }
}
if (!speechStartupDisabled && process.env.CROUPIER_MOVING_SPEECH_ENABLED === '1') {
  try {
    if (!studioPolicyRuntime || !speechJournal || !dealerSpeechRuntime) throw Error('moving_speech_registry_required');
    const [{loadMovingBankArtifacts,movingBankStorageOptions},{createMovingSpeechRunPod,createMovingRunPodControlPlane},{createMovingDriftRuntime},{createMovingSpeechRuntime},{getPrivateMedia,withVerifiedPrivateMediaFile},{createRequire}] = await Promise.all([
      import('./speech/moving/moving-speech-bank-artifacts.mjs'),import('./speech/moving/moving-speech-runpod.mjs'),import('./speech/moving/moving-drift-executor.mjs'),
      import('./speech/moving/moving-speech-runtime.mjs'),import('./storage/blob-media.mjs'),import('node:module')]);
    const bankOptions=movingBankStorageOptions(createRequire(new URL('./package.json',import.meta.url))('@vercel/blob'));
    const repository=studioPolicyRuntime.repository;
    const {movingPublicationEvidence,movingBankEvidence,createRoomSpeechEvidence,createSignalledQuery}=await import('./speech/moving/moving-speech-evidence.mjs');
    // An answer's signal reaches every evidence query: an aborted answer issues none and drops a late result.
    // (node-postgres cannot cancel a query in flight; statement_timeout bounds it.)
    const movingQuery=createSignalledQuery((text,values)=>storage.pool.query(text,values));
    const readBankMedia=async(bank,{signal}={})=>(await movingQuery('SELECT id,revision,record FROM croupier_studio.media_records WHERE environment_id=$1 AND workspace_id=$2 AND id=ANY($3::uuid[])',
      [studioPolicyRuntime.scope.environment,studioPolicyRuntime.scope.workspaceId,bank.sourceSet.clips.map(clip=>clip.videoId)],{signal})).rows;
    const readProjectRevision=async({signal}={})=>{
      const rows=(await movingQuery('SELECT revision FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2 AND kind=$3',
        [studioPolicyRuntime.scope.environment,studioPolicyRuntime.scope.workspaceId,'project'],{signal})).rows;
      if(rows.length!==1)throw Error('moving_speech_publication_changed');
      return rows[0].revision;
    };
    // A room answer's publication is its window config (shared-room-service.mjs speechPublication), captured once.
    movingRoomEvidence=sharedRoomService?({presentationContext,operatorId})=>createRoomSpeechEvidence({
      capture:({signal})=>sharedRoomService.speechPublication(presentationContext,{operatorId,signal}),
      unchanged:(configVersion,{signal})=>sharedRoomService.speechPublicationCurrent(presentationContext.roomId,configVersion,{signal}),
      readMedia:readBankMedia,readProjectRevision}):null;
    // One rate-limit-aware management client for every lane: RunPod's quota is
    // per API key, and the shared client also shares each endpoint's receipt.
    // ops/cloud/config.mjs validated the API value; the control plane rejects anything else.
    const movingRunPodControl=createMovingRunPodControlPlane({apiKey:process.env.CROUPIER_MOVING_SPEECH_RUNPOD_API_KEY,
      api:process.env.CROUPIER_MOVING_SPEECH_RUNPOD_API || 'v2'});
    const startup=await startMovingSpeech({env:process.env,
      readProject:()=>repository.readDocument('project'),readProjectRevision,
      onRecovery:status=>console.warn(JSON.stringify({event:'moving_speech_recovery',...status})),
      // A dealer's moving speech turns on only after its archive verified once the server listens.
      // bank_verification_error is an unexpected filesystem/programming error: all moving speech is off until restart.
      onBank:status=>console[status.state==='ready'?'info':status.reason==='bank_verification_error'?'error':'warn'](JSON.stringify({event:'moving_speech_bank',...status})),
      loadBank:(record,{signal})=>loadMovingBankArtifacts(record,{...bankOptions,signal}),
      verifyFile:(record,{signal})=>withVerifiedPrivateMediaFile(record,async()=>true,{...bankOptions,signal}),
      createLane:({dealerId,bank,profile,configuration,foreignEndpointIds})=>{
        const provider=createMovingSpeechRunPod({endpointId:profile.endpointId,
          apiKey:process.env.CROUPIER_MOVING_SPEECH_RUNPOD_API_KEY,expectedImage:process.env.CROUPIER_MOVING_SPEECH_IMAGE,
          controlPlane:movingRunPodControl});
        return createMovingDriftRuntime({pool:storage.pool,scope:studioPolicyRuntime.scope,
          configuration,dealerId,endpointId:profile.endpointId,foreignEndpointIds,
          releaseDigest:process.env.CROUPIER_MOVING_SPEECH_RELEASE_SHA256,bankHash:bank.archive.sha256,provider,
          sessionOptions:{origin:process.env.CROUPIER_MOVING_SPEECH_WORKER_ORIGIN,...movingTrialBudget(dealerId)}});
      },
      createService:lanes=>createMovingSpeechRuntime({server:gameUpgradeDispatcher?.port('moving') ?? server,origin:process.env.PUBLIC_URL,workerOrigin:process.env.CROUPIER_MOVING_SPEECH_WORKER_ORIGIN,
      readPresentation:playerId=>db.prepare('SELECT version,payload FROM native_presentations WHERE player_id=?').get(playerId),
      publicVideo:(frozen,id)=>frozenDealerContext.publicVideo(frozen,id),
      ticketSecret:process.env.CROUPIER_MOVING_SPEECH_TICKET_SECRET,bankOptions,
      lanes:lanes.map(({bank,driftRuntime,ready})=>({bank,ready,sessions:driftRuntime.sessions,admissionCheck:driftRuntime.assertAvailable})),
      releaseSha256:process.env.CROUPIER_MOVING_SPEECH_RELEASE_SHA256,dealerRuntime:dealerSpeechRuntime,
      // The registry per revision (studio-revision-cache.mjs), shared with the voice's source check.
      resolveOwner:movingSpeechOwner,readRegistry:speechVideoRegistry ?? studioMediaRuntime.videoRegistry,
      // 10 Nov 2026: only the project's revision is used here, so only the revision is read (as the room's evidence
      // does), not the whole document; the voice's check still validates the document itself (profileFor).
      readEvidence:async (context,mediaId,bank,{signal}={})=>{
        signal?.throwIfAborted();
        const [frozenContext,projectRevision,rows]=await Promise.all([
          frozenDealerContext.resolve(context),readProjectRevision({signal}),readBankMedia(bank,{signal})]);
        signal?.throwIfAborted();
        return movingPublicationEvidence({frozenContext,projectRevision},rows,mediaId,bank);
      },
      // A preload (10 Nov 2026) has no table: the bank's own registry rows and the project's revision only.
      readBankEvidence:async (bank,{signal}={})=>{
        signal?.throwIfAborted();
        const [projectRevision,rows]=await Promise.all([readProjectRevision({signal}),readBankMedia(bank,{signal})]);
        signal?.throwIfAborted();
        return movingBankEvidence({projectRevision},rows,bank);
      },
      readRest:({record},request)=>getPrivateMedia({provider:'vercel-blob',pathname:record.pathname,sha256:record.sha256,
        size:record.size,contentType:record.contentType},request),
    }),
    });
    movingSpeechService=startup.service;
    if (startup.status==='unavailable') {
      // No still-image or full-file fallback after a rejected moving bank.
      await speechStreamService?.close(); speechStreamService=null;
      speechStartupDisabled=true; stillSpeechDisabled=true;
      Object.assign(speechStartupStatus,{state:'unavailable',reason:startup.reason});
    } else {
      speechStartupStatus.state='ready';
      startMovingBankVerification=startup.startVerification;
      const existing=speechStreamService;
      // Existing login/logout/profile/room cancellation continues to reach both
      // paths; the still-image preparation and relay methods remain unchanged.
      speechStreamService={...existing,
        cancelOwner:value=>Promise.all([existing?.cancelOwner(value),movingSpeechService.cancelOwner(value)]),
        cancelPlayer:value=>Promise.all([existing?.cancelPlayer(value),movingSpeechService.cancelPlayer(value)]),
        close:options=>Promise.all([existing?.close(options),startup.close()])};
    }
  } catch (error) {
    // Fatal readiness/programming errors still release any earlier speech listener.
    await speechStreamService?.close(); speechStreamService=null;
    throw error;
  }
}
if (speechStartupDisabled) console.warn(JSON.stringify({event:'speech_startup_unavailable',...speechStartupStatus}));
const gameShutdown = installGracefulShutdown({ server, closeRuntime: async ({ signal }) => {
  gameUpgradeDispatcher?.close();
  // Persist cancellation/terminal receipts while the journal connection is open.
  const probeCancellations = [];
  for (const [key, controller] of activePlayerChats) {
    controller.abort('server_shutdown');
    try {
      const [playerId, dealerId] = JSON.parse(key);
      if (personaChat(dealerId)) probeCancellations.push(probeRuntime.cancel({ playerId, dealerId }, 'server_shutdown'));
    } catch { /* An invalid internal key cannot delay the remaining cancellations. */ }
  }
  sharedRoomChat?.close?.();
  const outcomes = await Promise.allSettled([sharedRoomService?.close(), speechStreamService?.close({ signal }), ...probeCancellations]);
  if (outcomes.some(outcome => outcome.status === 'rejected')) throw new Error('runtime_shutdown_failed');
}, closeStorage: async () => {
  try { await storage.close(); }
  catch { throw new Error('storage_shutdown_failed'); }
} });
export const sharedRoomQaRuntime = sharedRoomQa ? Object.freeze({
  ready: new Promise((resolveReady, rejectReady) => {
    server.once('listening', () => resolveReady(Object.freeze({ origin: sharedRoomQa.publicOrigin, host, port })));
    server.once('error', rejectReady);
  }),
  close: () => gameShutdown.stop(),
}) : null;
server.listen(port, host, () => {
  console.log(`croupier demo on http://${host}:${port}`);
  // Each moving dealer stays text-only until its bank archive verified (speech-startup.mjs).
  void startMovingBankVerification?.();
});

