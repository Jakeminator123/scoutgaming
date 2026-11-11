import { isIP } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVercelIngressConfig } from './vercel-ingress.mjs';
import { RETIRED_STORAGE_KEYS } from './retired-storage.mjs';
import { createPostgresStore } from '../../services/game/storage/postgres-store.mjs';
import { validateGameConnection } from '../../packages/storage/server/postgres-store.mjs';
import { studioGamePolicyConfiguration } from '../../packages/presentation/server/saved-game-policy.mjs';
import { movingDriftConfiguration, MOVING_DRIFT_DEALER_ID, MOVING_DRIFT_MAX_PROFILES } from '../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import { MOVING_SPEECH_COST_ENV, movingSpeechCostSettingErrors } from '../../services/game/speech/moving/moving-speech-budget.mjs';
import { movingBankRecordShape, movingBankBelongsTo } from '../../packages/presentation/server/moving-speech-bank-record.mjs';

export const REPOSITORY = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const WEB_PORT = 4173;
// The game child compares CROUPIER_STREAM_LANE with this ID: the default keeps the
// cloud lane (chat results and the active presentation default).
// The only other accepted value is 'off', so a mistyped lane stops startup instead
// of silently turning those features off.
// docs/operations/ENVIRONMENT-VARIABLES.md#render-croupier-v3-spelmotorn
export const DEFAULT_STREAM_LANE = 'lissabon-stream-lane';
const STREAM_LANES = new Set([DEFAULT_STREAM_LANE, 'off']);

const fail = name => { throw new Error(`Invalid or missing ${name}.`); };
class OptionalSpeechConfigError extends Error {}
const speechFail = name => { throw new OptionalSpeechConfigError(`Invalid or missing ${name}.`); };
// One rule for every provider key and secret: bounded, no whitespace or control characters
// (a superset of what dealer-speech-runtime and the stream workers refuse).
const credential = (value, minimum = 1) => typeof value === 'string' && value.length >= minimum && value.length <= 2048
  && !/[\s\u0000-\u001f\u007f-\u009f]/u.test(value);
const RUNPOD_ENDPOINT_ID = /^[A-Za-z0-9_-]{1,100}$/;

function httpsOrigin(value, name) {
  let url;
  try { url = new URL(value); } catch { fail(name); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
    || url.pathname !== '/' || url.port || isIP(url.hostname) || url.hostname.includes('*')
    || !url.hostname.includes('.') || url.hostname.endsWith('.local')
    || value !== url.origin) fail(name);
  return url.origin;
}

function port(value) {
  const number = Number(value);
  if (!/^[0-9]+$/.test(String(value ?? '')) || !Number.isInteger(number)
    || number < 1024 || number > 65535 || number === WEB_PORT) fail('PORT');
  return number;
}

function optionalPair(env, urlName, tokenName, reject = fail) {
  const url = env[urlName]?.trim() || '';
  const token = env[tokenName]?.trim() || '';
  if (Boolean(url) !== Boolean(token)) reject(`${urlName}/${tokenName}`);
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash
        || parsed.search || parsed.port || parsed.pathname !== '/' || url !== parsed.origin
        || isIP(parsed.hostname) || !parsed.hostname.includes('.') || parsed.hostname.endsWith('.local')) reject(urlName);
    } catch { reject(urlName); }
    if (token.length > 2048 || /[\s\x00-\x1f]/.test(token)) reject(tokenName);
  }
  return { url, token };
}

// The one production shape: one public origin reached only through signed
// Vercel ingress, Neon as the registry, private Blob for bytes and no disk.
export function validateCloudConfig(env) {
  if (env.NODE_ENV !== 'production') fail('NODE_ENV');
  if (env.CROUPIER_PLAYER_ACCOUNTS && !['0', '1'].includes(env.CROUPIER_PLAYER_ACCOUNTS)) fail('CROUPIER_PLAYER_ACCOUNTS');
  const sharedTableFlag = env.CROUPIER_SHARED_TABLE_ENABLED;
  if (sharedTableFlag !== undefined && !['0', '1'].includes(sharedTableFlag)) fail('CROUPIER_SHARED_TABLE_ENABLED');
  for (const name of ['DEMO_GUEST_ACCESS', 'CROUPIER_GENERATED_SPEECH_PREVIEW']) {
    if (env[name] === '1') fail(name);
  }
  for (const name of RETIRED_STORAGE_KEYS) if (env[name] !== undefined) fail(`${name} (retired: no disk or maintenance mode)`);
  // An empty entry counts as unset, like the other optional flags.
  const streamLane = env.CROUPIER_STREAM_LANE || DEFAULT_STREAM_LANE;
  if (!STREAM_LANES.has(streamLane)) fail('CROUPIER_STREAM_LANE');
  const bootstrapUser = env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER || '';
  const bootstrapPassword = env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD || '';
  if (Boolean(bootstrapUser) !== Boolean(bootstrapPassword)
    || (bootstrapUser && (!/^[a-z][a-z0-9._-]{2,63}$/.test(bootstrapUser)
      || bootstrapUser.toLowerCase() === 'kevin'
      || bootstrapPassword.length < 16 || bootstrapPassword.length > 256
      || /[\u0000-\u001f\u007f-\u009f]/u.test(bootstrapPassword)))) fail('CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD');
  const generatedSpeech = env.CROUPIER_GENERATED_SPEECH === '1' && env.CROUPIER_CLOUD_GENERATED_SPEECH === '1';
  if (Boolean(env.CROUPIER_GENERATED_SPEECH === '1') !== Boolean(env.CROUPIER_CLOUD_GENERATED_SPEECH === '1')
    || (env.CROUPIER_GENERATED_SPEECH && !['0', '1'].includes(env.CROUPIER_GENERATED_SPEECH))
    || (env.CROUPIER_CLOUD_GENERATED_SPEECH && !['0', '1'].includes(env.CROUPIER_CLOUD_GENERATED_SPEECH))) {
    speechFail('CROUPIER_GENERATED_SPEECH/CROUPIER_CLOUD_GENERATED_SPEECH');
  }
  const streaming = env.CROUPIER_GENERATED_SPEECH_STREAMING === '1';
  if (env.CROUPIER_GENERATED_SPEECH_STREAMING && !['0', '1'].includes(env.CROUPIER_GENERATED_SPEECH_STREAMING)) speechFail('CROUPIER_GENERATED_SPEECH_STREAMING');
  if (streaming && !generatedSpeech) speechFail('CROUPIER_GENERATED_SPEECH_STREAMING');
  const dealerSpeechProfiles = env.CROUPIER_DEALER_SPEECH_PROFILES === '1';
  if (env.CROUPIER_DEALER_SPEECH_PROFILES && !['0','1'].includes(env.CROUPIER_DEALER_SPEECH_PROFILES)
    || dealerSpeechProfiles && !streaming) speechFail('CROUPIER_DEALER_SPEECH_PROFILES');
  const elevenLabsKey = dealerSpeechProfiles ? env.ELEVENLABS_API_KEY || '' : '';
  if (elevenLabsKey && !credential(elevenLabsKey)) speechFail('ELEVENLABS_API_KEY');
  const workerSecret = env.CROUPIER_SPEECH_STREAM_WORKER_SECRET || '';
  const ticketSecret = env.CROUPIER_SPEECH_STREAM_TICKET_SECRET || '';
  if (streaming && (!credential(workerSecret, 32) || !credential(ticketSecret, 32) || workerSecret === ticketSecret)) {
    speechFail('CROUPIER_SPEECH_STREAM_WORKER_SECRET/TICKET_SECRET');
  }
  // Ceilings 18 USD per session and 80 USD per day (Jakob 2026-11-07, raised from 10 and 20).
  const sessionReserveUsd = env.CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD || '';
  if (streaming && (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(sessionReserveUsd)
    || Number(sessionReserveUsd) <= 0 || Number(sessionReserveUsd) > 18)) speechFail('CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD');
  const dailyBudgetUsd = env.CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD || '';
  // The full-file job and its reserve are removed (Jakob 2026-11-05); only streams spend the daily budget.
  if (streaming && (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(dailyBudgetUsd)
    || Number(dailyBudgetUsd) <= 0 || Number(dailyBudgetUsd) > 80
    || Number(sessionReserveUsd) > Number(dailyBudgetUsd))) speechFail('CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD');
  // Only streams read provider keys; without streaming none is required, validated or forwarded.
  // Cartesia stands alone: own Cartesia voices (dealer-speech-runtime) and the still stream's voice.
  const cartesiaKey = streaming ? env.CARTESIA_API_KEY || '' : '';
  if (cartesiaKey && !credential(cartesiaKey)) speechFail('CARTESIA_API_KEY');
  const runpodKey = env.RUNPOD_API_KEY || '';
  const runpodEndpointId = env.CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID || '';
  // Still-image speech (the paused speech chain's still worker) is optional: it needs the RunPod
  // pair and Cartesia. A partial, invalid or absent pair only leaves still-image speech off (still
  // dealers answer text-only); moving speech and Cartesia voices are unaffected.
  const stillSpeech = Boolean(cartesiaKey) && credential(runpodKey) && RUNPOD_ENDPOINT_ID.test(runpodEndpointId);
  // A present but unusable pair is classified for start.mjs, naming the variable and never its
  // value, so a typo or half pair differs from deliberate omission (no pair: no warning).
  const stillSpeechWarning = !streaming || stillSpeech || !runpodKey && !runpodEndpointId ? null
    : !runpodKey ? { reason: 'missing', variable: 'RUNPOD_API_KEY' }
    : !runpodEndpointId ? { reason: 'missing', variable: 'CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID' }
    : !credential(runpodKey) ? { reason: 'invalid', variable: 'RUNPOD_API_KEY' }
    : !RUNPOD_ENDPOINT_ID.test(runpodEndpointId) ? { reason: 'invalid', variable: 'CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID' }
    : { reason: 'missing', variable: 'CARTESIA_API_KEY' };
  // Neon is the one registry and private Blob the one media store; no variable selects them
  // (docs/operations/ENVIRONMENT-VARIABLES.md, fixed values).
  const blobToken = env.BLOB_READ_WRITE_TOKEN || '';
  if (!blobToken || blobToken.length > 4096 || /\s/.test(blobToken)) fail('BLOB_READ_WRITE_TOKEN');
  const zonesDatabaseUrl = env.CROUPIER_ZONES_DATABASE_URL || '';
  if (zonesDatabaseUrl) {
    let database;
    try { database = new URL(zonesDatabaseUrl); } catch { fail('CROUPIER_ZONES_DATABASE_URL'); }
    if (!['postgres:', 'postgresql:'].includes(database.protocol)
      || !database.username || !database.password || !database.hostname || database.hash
      || !['require', 'verify-ca', 'verify-full'].includes(database.searchParams.get('sslmode'))
      || zonesDatabaseUrl.length > 8192 || /[\r\n\t]/.test(zonesDatabaseUrl)) fail('CROUPIER_ZONES_DATABASE_URL');
  }
  const gameDatabaseUrl = env.CROUPIER_GAME_DATABASE_URL || '';
  validateGameConnection(gameDatabaseUrl, zonesDatabaseUrl);
  // Signed ingress is required: the public origin and PUBLIC_URL are the same exact
  // origin, and only the Vercel transport reaches this listener.
  const gameOrigin = httpsOrigin(env.PUBLIC_URL, 'PUBLIC_URL');
  // Its errors name the variable, never the value.
  const vercelIngress = readVercelIngressConfig({...env, CROUPIER_MOVING_SPEECH_ENABLED:'0'});
  if (vercelIngress.publicOrigin !== gameOrigin) fail('CROUPIER_PUBLIC_ORIGIN');
  // General Render/ingress identity remains mandatory even if speech is rejected.
  if (env.RENDER_EXTERNAL_URL) httpsOrigin(env.RENDER_EXTERNAL_URL, 'RENDER_EXTERNAL_URL');
  let studioPolicy;
  try { studioPolicy = studioGamePolicyConfiguration(env); } catch { fail('CROUPIER_STUDIO_ENVIRONMENT_ID/WORKSPACE_ID/GAME_DATABASE_URL'); }
  const movingFlag = env.CROUPIER_MOVING_SPEECH_ENABLED;
  if (movingFlag !== undefined && !['', '0', '1'].includes(movingFlag)) speechFail('CROUPIER_MOVING_SPEECH_ENABLED');
  let movingSpeech = null;
  if (movingFlag === '1') {
    if (!dealerSpeechProfiles) speechFail('CROUPIER_MOVING_SPEECH_ENABLED requires Neon, private Blob and registered speech profiles');
    const prefix = 'CROUPIER_MOVING_SPEECH_';
    let workerOrigin;
    try { workerOrigin = httpsOrigin(env[prefix + 'WORKER_ORIGIN'], prefix + 'WORKER_ORIGIN'); }
    catch { speechFail(prefix + 'WORKER_ORIGIN'); }
    if (workerOrigin !== httpsOrigin(env.RENDER_EXTERNAL_URL, 'RENDER_EXTERNAL_URL')
      || workerOrigin !== vercelIngress.transportOrigin) speechFail(prefix + 'WORKER_ORIGIN');
    // One private, hash-bound bank manifest per dealer: {"<dealerId>": <record>}. Empty ({}) only when every bank is
    // in the project document (checked with the profiles below; docs/media/RORLIGT-TAL-FELSOKNING.md#talbanken-i-projektet).
    const banksName = prefix + 'BANK_RECORDS', banksJson = env[banksName];
    let bankRecords;
    try {
      if (typeof banksJson !== 'string' || Buffer.byteLength(banksJson) > 128 * 1024) throw Error();
      const parsed = JSON.parse(banksJson), dealers = parsed && typeof parsed === 'object' ? Object.keys(parsed) : [];
      if (Array.isArray(parsed) || Object.getPrototypeOf(parsed) !== Object.prototype || dealers.length > MOVING_DRIFT_MAX_PROFILES
        || dealers.some(dealerId => !MOVING_DRIFT_DEALER_ID.test(dealerId))) throw Error();
      bankRecords = Object.fromEntries(dealers.map(dealerId => [dealerId, movingBankRecordShape(parsed[dealerId])]));
    } catch { speechFail(banksName); }
    // The same prefix rule as a bank in the project document (moving-speech-bank-record.mjs).
    for (const [dealerId, record] of Object.entries(bankRecords)) {
      if (!movingBankBelongsTo(record, dealerId)) speechFail(`${banksName} (bank of another dealer for ${dealerId})`);
    }
    const runpodKey = env[prefix + 'RUNPOD_API_KEY'];
    const image = env[prefix + 'IMAGE'], releaseSha256 = env[prefix + 'RELEASE_SHA256'], movingTicket = env[prefix + 'TICKET_SECRET'];
    if (!credential(runpodKey)) speechFail(prefix + 'RUNPOD_API_KEY');
    // RunPod management API: v2 by default; v1 only as fallback until RunPod retires it (15 November 2026).
    const runpodApi = env[prefix + 'RUNPOD_API'] || 'v2';
    if (!['v1', 'v2'].includes(runpodApi)) speechFail(prefix + 'RUNPOD_API');
    if (!/^ghcr\.io\/jakeminator123\/moving-gpu-worker@sha256:[a-f0-9]{64}$/.test(image ?? '')) speechFail(prefix + 'IMAGE');
    if (!/^[a-f0-9]{64}$/.test(releaseSha256 ?? '')) speechFail(prefix + 'RELEASE_SHA256');
    if (!credential(movingTicket, 32) || [workerSecret, ticketSecret, cartesiaKey, runpodKey,
      env.RUNPOD_API_KEY, elevenLabsKey, blobToken, vercelIngress.secret].includes(movingTicket)) speechFail(prefix + 'TICKET_SECRET');
    // Exactly one drift profile (own endpoint, this release) per bank, and no profile without a bank. The list may be
    // empty ([]): every dealer's endpoint is then in the project document (dealers[].movingEndpoint), which the engine
    // reads while it runs with its own release (packages/presentation/server/moving-speech-endpoints.mjs).
    let drift;
    try { drift = movingDriftConfiguration(env); }
    catch { speechFail('CROUPIER_STUDIO_MOVING_DRIFT_API/PROFILES'); }
    if (!drift || drift.profiles.some(profile => !/^[a-z0-9]{6,64}$/.test(profile.endpointId)
      || profile.releaseDigest !== releaseSha256)) speechFail('CROUPIER_STUDIO_MOVING_DRIFT_API/PROFILES');
    // No env bank ({}) is release 1 only: every profile is then a document slot.
    if (!Object.keys(bankRecords).length && drift.profiles.some(({ bankHash }) => /^[a-f0-9]{64}$/.test(bankHash ?? ''))) speechFail(banksName);
    // Transition (two releases): a profile without an env bank is the endpoint slot of a bank in the
    // project document; it names no bank hash of its own (e.g. "document"). A 64-hex hash needs its env bank.
    for (const { dealerId, bankHash } of drift.profiles) {
      if (!Object.hasOwn(bankRecords, dealerId) && /^[a-f0-9]{64}$/.test(bankHash ?? '')) speechFail(`CROUPIER_STUDIO_MOVING_DRIFT_PROFILES (profile without a bank for ${dealerId})`);
    }
    for (const dealerId of Object.keys(bankRecords)) {
      const profile = drift.profiles.find(candidate => candidate.dealerId === dealerId);
      if (!profile) speechFail(`${banksName} (bank without a drift profile for ${dealerId})`);
      // An env bank is verified against its profile's hash at start; a document slot there would turn every
      // moving and still-image speech off, so it is refused here, before the deploy.
      if (!/^[a-f0-9]{64}$/.test(profile.bankHash ?? '')) speechFail(`CROUPIER_STUDIO_MOVING_DRIFT_PROFILES (env bank for ${dealerId} needs its 64-hex bankHash; remove it from ${banksName} to serve it from the project document)`);
    }
    // Cost estimate and warm reservation (PR F): optional decimals in USD. A
    // malformed one stops moving speech here at deploy; the engine itself would
    // fall back to the code default rather than refuse to start. Only set
    // values are forwarded, trimmed.
    const costErrors = movingSpeechCostSettingErrors(env);
    if (costErrors.length) speechFail(costErrors.join('/'));
    const costSettings = Object.fromEntries(MOVING_SPEECH_COST_ENV.filter(name => typeof env[name] === 'string' && env[name].trim())
      .map(name => [name, env[name].trim()]));
    // Warm worker (9 Nov 2026): optional price, daily warm cap, hold and presence-only cap; unset uses
    // the defaults. A malformed value turns only warm off (the engine logs it and cools a warm
    // endpoint); turning moving speech off would leave no lane to set workersMin back to 0.
    const warm = Object.fromEntries(['CROUPIER_MOVING_SPEECH_WARM_RATE_USD_PER_HOUR', 'CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD',
      'CROUPIER_MOVING_SPEECH_WARM_HOLD_MS', 'CROUPIER_MOVING_SPEECH_WARM_IDLE_MAX_MS'].map(name => [name, env[name]]).filter(([, value]) => value));
    movingSpeech = Object.freeze({ bankRecords: JSON.stringify(bankRecords), runpodKey, runpodApi, image, releaseSha256,
      ticketSecret: movingTicket, workerOrigin, driftProfiles: JSON.stringify(drift.profiles), costSettings: Object.freeze(costSettings),
      warm: Object.freeze(warm) });
  }
  const frontendOrigin = env.CROUPIER_VERCEL_FRONTEND_ORIGIN
    ? httpsOrigin(env.CROUPIER_VERCEL_FRONTEND_ORIGIN, 'CROUPIER_VERCEL_FRONTEND_ORIGIN') : '';
  if (frontendOrigin && frontendOrigin === gameOrigin) fail('CROUPIER_VERCEL_FRONTEND_ORIGIN');
  const publicPort = port(env.PORT);
  const director = optionalPair(env, 'CROUPIER_PRESENTATION_DIRECTOR_URL', 'CROUPIER_PRESENTATION_DIRECTOR_TOKEN');
  const productSpeech = optionalPair(env, 'OPENCLAW_PRODUCT_SPEECH_URL', 'OPENCLAW_PRODUCT_SPEECH_TOKEN', speechFail);
  // Recorded-media games can run without AI. Enabled AI media still needs its
  // real relay; an absent pair must never be replaced by fixture credentials.
  if ((generatedSpeech || movingSpeech) && !productSpeech.url) speechFail('OPENCLAW_PRODUCT_SPEECH_URL/TOKEN');
  const timeoutMs = Number(env.OPENCLAW_TIMEOUT_MS ?? 8000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) fail('OPENCLAW_TIMEOUT_MS');
  const speechTimeoutMs = Number(env.OPENCLAW_SPEECH_TIMEOUT_MS ?? timeoutMs);
  if (!Number.isInteger(speechTimeoutMs) || speechTimeoutMs < 1000 || speechTimeoutMs > 30000) speechFail('OPENCLAW_SPEECH_TIMEOUT_MS');
  return Object.freeze({ gameOrigin, frontendOrigin, publicPort, gameDatabaseUrl, streamLane,
    vercelIngress: {...vercelIngress, ...(movingSpeech ? {movingWorkerOrigin:movingSpeech.workerOrigin} : {})},
    director, productSpeech, timeoutMs, speechTimeoutMs, generatedSpeech, streaming, dealerSpeechProfiles, elevenLabsKey, cartesiaKey, movingSpeech,
    studioPolicy, blobToken, zonesDatabaseUrl,
    playerAccounts: env.CROUPIER_PLAYER_ACCOUNTS === '1',
    sharedTableEnabled: sharedTableFlag === '1',
    streamSecrets: streaming ? { workerSecret, ticketSecret, sessionReserveUsd, dailyBudgetUsd } : null,
    bootstrapAdmin: bootstrapUser ? { user: bootstrapUser, password: bootstrapPassword } : null,
    speechProvider: stillSpeech ? { runpodKey, runpodEndpointId } : null, stillSpeechWarning });
}

// Only explicitly classified optional speech validation failures permit degradation.
// Revalidate the complete game configuration; a second, mandatory failure stays fatal.
export function resolveCloudConfig(env) {
  try { return validateCloudConfig(env); }
  catch (error) {
    if (!(error instanceof OptionalSpeechConfigError)) throw error;
    const effective = {...env, CROUPIER_GENERATED_SPEECH:'0',
      CROUPIER_CLOUD_GENERATED_SPEECH:'0', CROUPIER_GENERATED_SPEECH_STREAMING:'0',
      CROUPIER_DEALER_SPEECH_PROFILES:'0', CROUPIER_MOVING_SPEECH_ENABLED:'0',
      OPENCLAW_SPEECH_TIMEOUT_MS:undefined};
    try { optionalPair(effective, 'OPENCLAW_PRODUCT_SPEECH_URL', 'OPENCLAW_PRODUCT_SPEECH_TOKEN'); }
    catch { effective.OPENCLAW_PRODUCT_SPEECH_URL=''; effective.OPENCLAW_PRODUCT_SPEECH_TOKEN=''; }
    return Object.freeze({...validateCloudConfig(effective), speechUnavailable:true});
  }
}

// A read-only preflight prevents --check from approving a blank CRAIG volume
// that the Web child would reject on startup. It never creates a database.
// The store factory is injectable so the empty-CRAIG refusal is testable without a server.
export async function inspectCloudBootstrap(config, { openStore = createPostgresStore } = {}) {
  if (config.bootstrapAdmin) return;
  const storage = openStore({ connectionString: config.gameDatabaseUrl, zonesConnectionString: config.zonesDatabaseUrl });
  try {
    await storage.db.assertInstalled();
    if (!(await storage.boDb.prepare('SELECT COUNT(*) AS n FROM users').get()).n) fail('CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/PASSWORD');
  } finally { await storage.close(); }
}

export function childSpecifications(config, env = process.env) {
  // Never pass the deployment environment wholesale to the game child.
  const base = Object.fromEntries(['PATH', 'Path', 'TMPDIR', 'TEMP', 'TMP', 'TZ']
    .filter(name => env[name] !== undefined).map(name => [name, env[name]]));
  return {
    web: { command: process.execPath, args: [join(REPOSITORY, 'services/game/server.mjs')], cwd: REPOSITORY,
      env: { ...base, NODE_ENV: 'production',
        CROUPIER_STUDIO_ENVIRONMENT_ID: config.studioPolicy.scope.environment,
        CROUPIER_STUDIO_WORKSPACE_ID: config.studioPolicy.scope.workspaceId,
        CROUPIER_PUBLIC_ORIGIN: config.vercelIngress.publicOrigin,
        CROUPIER_VERCEL_INGRESS_SECRET: config.vercelIngress.secret,
        CROUPIER_STREAM_LANE: config.streamLane,
        BLOB_READ_WRITE_TOKEN: config.blobToken,
        HOST: '127.0.0.1', PORT: String(WEB_PORT), PUBLIC_URL: config.gameOrigin,
        CROUPIER_GAME_DATABASE_URL: config.gameDatabaseUrl,
        // The game still reads the retired Lab host name; on the one public origin it is that origin.
        LAB_PUBLIC_URL: config.gameOrigin,
        CROUPIER_VERCEL_FRONTEND_ORIGIN: config.frontendOrigin,
        CROUPIER_CLOUD_RUNTIME: '1',
        CROUPIER_SPEECH_STARTUP_DISABLED: config.speechUnavailable ? '1' : '0',
        CROUPIER_PLAYER_ACCOUNTS: config.playerAccounts ? '1' : '',
        CROUPIER_SHARED_TABLE_ENABLED: config.sharedTableEnabled ? '1' : '0',
        ...(config.bootstrapAdmin ? {
          CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER: config.bootstrapAdmin.user,
          CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD: config.bootstrapAdmin.password,
        } : {}),
        DEMO_GUEST_ACCESS: '',
        CROUPIER_GENERATED_SPEECH: config.generatedSpeech ? '1' : '',
        CROUPIER_CLOUD_GENERATED_SPEECH: config.generatedSpeech ? '1' : '',
        CROUPIER_GENERATED_SPEECH_STREAMING: config.streaming ? '1' : '',
        CROUPIER_DEALER_SPEECH_PROFILES: config.dealerSpeechProfiles ? '1' : '',
        ...(config.dealerSpeechProfiles && config.elevenLabsKey ? {ELEVENLABS_API_KEY:config.elevenLabsKey} : {}),
        ...(config.streamSecrets ? {
          CROUPIER_SPEECH_STREAM_WORKER_SECRET: config.streamSecrets.workerSecret,
          CROUPIER_SPEECH_STREAM_TICKET_SECRET: config.streamSecrets.ticketSecret,
          CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: config.streamSecrets.sessionReserveUsd,
          CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: config.streamSecrets.dailyBudgetUsd,
        } : {}),
        // Read only by own Cartesia voices and the still stream, gated like ELEVENLABS_API_KEY above.
        ...((config.dealerSpeechProfiles || config.speechProvider) && config.cartesiaKey ? {CARTESIA_API_KEY:config.cartesiaKey} : {}),
        ...(config.speechProvider ? {
          RUNPOD_API_KEY: config.speechProvider.runpodKey,
          CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: config.speechProvider.runpodEndpointId,
        } : {}),
        ...(config.movingSpeech ? {
          CROUPIER_MOVING_SPEECH_ENABLED: '1',
          CROUPIER_STUDIO_MOVING_DRIFT_API: '1',
          CROUPIER_STUDIO_MOVING_DRIFT_PROFILES: config.movingSpeech.driftProfiles,
          CROUPIER_MOVING_SPEECH_BANK_RECORDS: config.movingSpeech.bankRecords,
          CROUPIER_MOVING_SPEECH_RUNPOD_API_KEY: config.movingSpeech.runpodKey,
          CROUPIER_MOVING_SPEECH_RUNPOD_API: config.movingSpeech.runpodApi,
          CROUPIER_MOVING_SPEECH_IMAGE: config.movingSpeech.image,
          CROUPIER_MOVING_SPEECH_RELEASE_SHA256: config.movingSpeech.releaseSha256,
          CROUPIER_MOVING_SPEECH_TICKET_SECRET: config.movingSpeech.ticketSecret,
          CROUPIER_MOVING_SPEECH_WORKER_ORIGIN: config.movingSpeech.workerOrigin,
          ...config.movingSpeech.costSettings,
          ...config.movingSpeech.warm,
        } : {}),
        CROUPIER_PRESENTATION_DIRECTOR_URL: config.director.url,
        CROUPIER_PRESENTATION_DIRECTOR_TOKEN: config.director.token,
        OPENCLAW_PRODUCT_SPEECH_URL: config.productSpeech.url,
        OPENCLAW_PRODUCT_SPEECH_TOKEN: config.productSpeech.token,
        OPENCLAW_SPEECH_TIMEOUT_MS: String(config.speechTimeoutMs),
        OPENCLAW_TIMEOUT_MS: String(config.timeoutMs) } },
  };
}
