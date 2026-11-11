import {studioRoots} from './studio-roots.mjs';
import * as savedGameDocumentContract from '../../../packages/studio-registry/server/document-contract.mjs';

import {createStudioMediaDeletion} from './studio-media-deletion.mjs';
import {createLayerAssetDeletion} from './layer-asset-deletion.mjs';
import {createSpeechReplyRepository} from '../../../packages/presentation/server/speech-reply-repository.mjs';
import {STUDIO_MEDIA_TYPE_UNSUPPORTED,STUDIO_MEDIA_TYPE_MESSAGE} from '../../../packages/studio-registry/server/stored-media-types.mjs';
import {createHmac} from 'node:crypto';
import { createLayerUploadService } from './layer-upload-service.mjs';
import { layerMediaInspectionMessage } from '../../../packages/presentation/contracts/layer-upload-errors.mjs';
import { inspectMediaTiming } from './layer-media-inspection.mjs';
import { wrapNativePresentationRepository, nativeFilmedPlanningMutations, presentationPackageRequiresV29, presentationPackageRequiresV30, PRESENTATION_RUNTIME_UPDATE_REQUIRED, PRESENTATION_RUNTIME_UPDATE_MESSAGE } from './presentation-runtime-readiness.mjs';
import { createPostgresStore, validateGameConnection } from '../../../packages/storage/server/postgres-store.mjs';
import { createStudioRepository } from '../../../packages/studio-registry/server/document-repository.mjs';
import { planStudioMigrations, isStudioMigrationPlanReady } from '../../../ops/neon-studio/migrations.mjs';
import { validateStudioScope } from '../../../packages/studio-registry/server/document-contract.mjs';
import { StudioStorageError } from '../../../packages/studio-access/studio-scope.mjs';
import { logStudioServerFailure } from './studio-error-log.mjs';
import { createStudioNativeAuth } from '../../../packages/studio-access/studio-native-auth.mjs';
import { createMovingDriftAdminApi } from './moving-drift-admin.mjs';
import { createStudioAdminApi } from './studio-admin-api.mjs';
import { createStudioAdminData } from './studio-admin-data.mjs';
import { createSavedGamePolicy, studioGamePolicyConfiguration } from '../../../packages/presentation/server/saved-game-policy.mjs';
import { createRegisteredDealerIdle } from '../../../packages/presentation/server/registered-dealer-idle.mjs';
import { createStudioAdminAccounts } from './studio-admin-accounts.mjs';
import { createStudioAdminReadouts } from './studio-admin-readouts.mjs';
import { createStudioNativeAuthActions, createStudioLoginRateLimit } from './studio-native-auth-actions.mjs';
import { createStudioGameAuthority } from './studio-game-authority.mjs';
import { createStudioMediaRuntime, createStudioPublicMediaAvailability } from './studio-media-runtime.mjs';
import { createStudioUploadService } from './studio-upload-service.mjs';
import { normalizeNativeStudioRequest } from './studio-native-request.mjs';
import { createNativeStudioMail } from './studio-native-mail.mjs';
import { createPresentationRoomApi, PRESENTATION_ROOM_MUTATION } from './rooms/presentation-room-api.mjs';
import { createRoomGameConfigApi } from './rooms/room-game-config-api.mjs';
import { resolveNativeRoomGameMaterial } from '../../../packages/presentation/server/native-room-game-material.mjs';
import { createSharedTableProofReadout } from './shared-table-proof-readout.mjs';
import { presentationCapabilitiesForVersion } from '../../../packages/presentation/capability-contract.mjs';
import { isStudioRepliesReadQuery } from './studio-replies-query.mjs';
import { isCompanyTeamReadQuery, isPresentationRoomReadQuery, isStandardAppearanceReadQuery } from './studio-admin-contract.mjs';
import { createOperatorPackageApi } from './operator-package-api.mjs';
import { createOperatorMaterialStore } from './operator-material-store.mjs';
import { createDesignCatalogReader } from './design-preview-catalog.mjs';
import { createMovingSpeechBankReader, movingSpeechServedDealerIds } from './moving-speech-banks.mjs';
import { createOperatorAdminApi } from './operator-admin-api.mjs';
import { createResourceLifecycleApi } from './resource-lifecycle-api.mjs';
import { createPermanentDeletionApi } from './permanent-deletion-api.mjs';
import {createOperatorStore} from '../../../packages/operators/server/operator-store.mjs';
import {readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {materialTrashPlan} from './material-trash.mjs';
import {sceneStandardRetirementPlan} from './scene-standard-retirement.mjs';
import {createStandardAppearanceApi} from './standard-appearance.mjs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const { createStudioGamePolicy } = createSavedGamePolicy({ documentContract: savedGameDocumentContract });

// The cause stays server-side for the 503 log; responses never serialize it.
// Admin › Röst och tal: which dealers' moving banks the engine serves: the project document's
// dealers[].movingSpeech with Vercel's CROUPIER_STUDIO_MOVING_DRIFT_PROFILES (env fallback when the
// document cannot be read). Ids only, no endpoints, bank references or hashes.
export function withMovingSpeechDealers(readCatalog, env, readProject) {
  return async () => {
    const catalog = await readCatalog();
    let project;
    if (readProject) { try { project = (await readProject())?.value ?? null; } catch { project = undefined; } }
    return { ...catalog, movingSpeech: { dealerIds: movingSpeechServedDealerIds(env, project) } };
  };
}
const unavailable = cause => { throw Object.assign(cause === undefined ? new Error('studio_native_unavailable') : new Error('studio_native_unavailable', { cause }), { statusCode: 503 }); };
const denied = () => { throw Object.assign(new Error('studio_request_rejected'), { statusCode: 403 }); };
// SQL is bundled source, not persistent user state. Explicit tracing preserves
// it outside the Lab project; no webpack asset URL is passed to Node fs.
const schemaRoot = () => resolve(studioRoots().repositoryRoot, 'ops');
// Admin always runs natively on Vercel, on the one public origin, under the fixed
// basePath /admin-app. No variable selects this (docs/operations/ENVIRONMENT-VARIABLES.md, fixed values).

export function nativeStudioAdminConfiguration(env = process.env) {
  if (!studioGamePolicyConfiguration(env)) unavailable();
  const origins = [env.CROUPIER_PUBLIC_ORIGIN];
  for (const value of origins) {
    let url; try { url = new URL(value); } catch { unavailable(); }
    if (url.origin !== value || url.protocol !== 'https:' || url.username || url.password
      || ['localhost','127.0.0.1','[::1]'].includes(url.hostname)) unavailable();
  }
  let scope, connectionString;
  try {
    scope = validateStudioScope({ environment: env.CROUPIER_STUDIO_ENVIRONMENT_ID, workspaceId: env.CROUPIER_STUDIO_WORKSPACE_ID });
    connectionString = validateGameConnection(env.CROUPIER_GAME_DATABASE_URL, env.CROUPIER_ZONES_DATABASE_URL);
  } catch { unavailable(); }
  if (!new URL(connectionString).hostname.endsWith('.neon.tech')) unavailable();
  return Object.freeze({ scope, connectionString, allowedOrigins: origins, unifiedUi: true,
    publicHosts: origins.map(origin => new URL(origin).host),
    apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth' });
}

export function assertNativeStudioRequest(request, config) {
  if (!config) unavailable();
  request = normalizeNativeStudioRequest(request, config);
  const url = new URL(request.url);
  if (!config.allowedOrigins.includes(url.origin) || !config.publicHosts.includes(url.host)
    || url.username || url.password || url.pathname.includes('%') || url.search && !isPresentationRoomReadQuery(request.method, url) && !isStandardAppearanceReadQuery(request.method,url) && !isStudioRepliesReadQuery(request.method, url) && !isCompanyTeamReadQuery(request.method, url) || url.hash) denied();
  for (const header of ['host','x-forwarded-host']) {
    const host = request.headers.get(header); if (host !== null && host !== url.host) denied();
  }
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site'
    || request.headers.has('next-action')) denied();
}


/**
 * Taldriften per dealer utan HTTP, för rörligt tal på kortet Tal (dealers/rorligt-tal.mjs): samma handlers, scope och
 * produktlås som GET och POST /admin-app/api/admin/moving-drift. drift: createMovingDriftAdminApi; null utan konfiguration.
 */
export function movingDriftControl({drift,scope,mutationTransaction}) {
  const path='/admin-app/api/admin/moving-drift',get=drift?.handlers?.get(`GET ${path}`),post=drift?.handlers?.get(`POST ${path}`);
  if(!drift?.configured||typeof get!=='function'||typeof post!=='function'||typeof mutationTransaction!=='function') return null;
  return Object.freeze({
    status:dealerId=>get({scope,request:{url:`https://admin.invalid${path}?dealerId=${encodeURIComponent(dealerId)}`}}),
    command:(dealerId,command)=>mutationTransaction(()=>post({scope,body:{...command,dealerId}})),
  });
}

export function createNativePresentationMutationTransaction({repository,boDb,pool,scope}) {
  return async (work, options = {}) => {
    const descriptors = options.presentationMutation === undefined ? [] : structuredClone(Array.isArray(options.presentationMutation) ? options.presentationMutation : [options.presentationMutation]);
    const documents=[...(options.presentationDocuments??[])],operatorIds=options.presentationOperatorIds===undefined?undefined:structuredClone(options.presentationOperatorIds);
    const materialTrash=options.presentationMaterialTrash===undefined?undefined:structuredClone(options.presentationMaterialTrash);
    for (const kind of documents) {
      if (!['project','administration'].includes(kind)) unavailable();
      const saved = await repository.readDocument(kind);
      if (!saved) unavailable();
      descriptors.push({kind,value:saved.value});
    }
    // A lifecycle write can retain a frozen package after its draft geometry
    // was removed. Read that exact tenant's current package before either SQL
    // mutation lock; the handler rechecks its revision and features under lock.
    if (operatorIds !== undefined) {
      if (!Array.isArray(operatorIds) || operatorIds.length !== 1) unavailable();
      const operators=await createOperatorStore({sql:pool,scope});
      for (const operatorId of operatorIds) {
        const pack=await operators.getCurrentPackage(operatorId),presentation=readPackagePresentation(pack);
        descriptors.push(...nativeFilmedPlanningMutations(pack));
        if (presentation) descriptors.push({kind:'presentation-package',value:presentation});
      }
    }
    if(options.presentationSceneRetirement!==undefined){
      const plan=await sceneStandardRetirementPlan({repository,...options.presentationSceneRetirement});
      for(const change of plan.changes)descriptors.push(...nativeFilmedPlanningMutations(change),{kind:'presentation-package',value:readPackagePresentation(change)});
    }
    if(materialTrash!==undefined){
      // Ersätt keeps the original, so it never retires a presentation.
      const operators=await createOperatorStore({sql:pool,scope});
      const plan=await materialTrashPlan({repository,operators,...materialTrash});
      // Only retained presentations that this deletion republishes matter.
      // An unrelated operator's frozen anchors cannot widen this preflight.
      for(const change of plan.changes){
        descriptors.push(...nativeFilmedPlanningMutations(change));
        const presentation=readPackagePresentation(change);
        if(presentation)descriptors.push({kind:'presentation-package',value:presentation});
      }
    }
    return repository.withMutationContext(() => boDb.transaction(work), descriptors);
  };
}

// Nytt spelbord och spelbordets spelinställningar: samma koppling i produkten och i
// presentation-room-quick-create.test.mjs (POST presentation-room med gameConfig behöver roomGameConfig).
export function createNativeRoomApis({ repository, scope, videoRegistry, materials }) {
  const roomGameConfig = createRoomGameConfigApi({repository,scope,resolveMaterial:input=>resolveNativeRoomGameMaterial(input,{version:2})});
  const rooms = createPresentationRoomApi({ repository, videoRegistry, scope, materials, roomGameConfig,
    // Verify the negotiated format before reporting readiness. This metadata
    // never substitutes for the saved dealer registry or frozen media record.
    runtimeCapabilities: (presentation,game='blackjack') => repository.withMutationContext(async () => presentationCapabilitiesForVersion(presentation?.registeredDealers?.some(row=>row.filmedProfile)?34:presentation&&presentationPackageRequiresV30(presentation)?30:presentation&&presentationPackageRequiresV29(presentation)?29:presentation?.registeredDealers?.some(row=>row.rouletteStart||row.rouletteIdle)?15:game==='roulette'?9:presentation?.schemaVersion === 3 ? 4 : presentation?.schemaVersion === 2 ? 3 : 2),
      [game==='roulette'?{kind:'administration',value:{rooms:[{schemaVersion:2,game:'roulette'}]}}:PRESENTATION_ROOM_MUTATION, ...(presentation ? [{ kind: 'presentation-package', value: presentation }] : [])]),
  });
  return { roomGameConfig, rooms };
}

// Lazy initialization: importing/building does not connect, migrate, bootstrap
// identities, read old disk state, or silently change the active writer.
export async function createStudioNativeRuntime(config, { poolFactory, storeFactory = createPostgresStore,
  schemaCheck = async pool => {
    const plan = await planStudioMigrations({ pool, directory: resolve(schemaRoot(), 'neon-studio') });
    // The reader cutover requires the imported Neon catalogue schema.
    if (!isStudioMigrationPlanReady(plan)) unavailable();
  },
  repositoryFactory = createStudioRepository, authFactory = createStudioNativeAuth, dataFactory = createStudioAdminData,
  policyFactory = createStudioGamePolicy, accountsFactory = createStudioAdminAccounts, authActionsFactory = createStudioNativeAuthActions,
  env = process.env, fetchImpl = fetch,
} = {}) {
  if (!config) unavailable();
  poolFactory ??= async connectionString => {
    const { Pool } = await import('@neondatabase/serverless');
    return new Pool({ connectionString, max: 4, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 15_000 });
  };
  const pool = await poolFactory(config.connectionString);
  try {
    const store = storeFactory({ pool });
    await store.db.assertInstalled({ source: await readFile(resolve(schemaRoot(), 'neon-game/product-schema.sql'), 'utf8') });
    await schemaCheck(pool);
    // A package over 30 720 characters is measured against the engine and the storage before SQL.
    const presentationStorage = async () => (await createOperatorStore({ sql: pool, scope: config.scope })).assertExtendedPresentationReady();
    const repository = wrapNativePresentationRepository(repositoryFactory({ pool, scope: config.scope }), { env, fetchImpl, presentationStorage });
    const mutationTransaction = createNativePresentationMutationTransaction({repository,boDb:store.boDb,pool,scope:config.scope});
    const repositoryRoot = resolve(schemaRoot(), '..');
    const media = createStudioMediaRuntime({ repository, scope: config.scope, env, repositoryRoot });
    const dealerIdle = createRegisteredDealerIdle({registryLoader:media.videoRegistry});
    const gamePolicy = policyFactory({ repository, scope: config.scope, dealerIdle });
    // Project consumers validate/read the saved project when they use it. Team,
    // company creation and authentication need the installed schema, not media.
    const mediaDeletion=createStudioMediaDeletion({repository,mutationTransaction,env,options:{repositoryRoot}});
    const layerDeletion=createLayerAssetDeletion({repository,mutationTransaction,env,options:{repositoryRoot}});
    const signer = await store.boDb.prepare("SELECT v FROM meta WHERE k='jwt_secret'").get();
    if (!/^[a-f0-9]{64}$/i.test(signer?.v || '')) unavailable();
    // Stable across instances sharing the native account store. Scope and a
    // fixed domain keep receipts separate from login JWTs and upload tickets.
    const speechReceiptKey=createHmac('sha256',Buffer.from(signer.v,'hex'))
      .update('croupier:studio-speech-build:receipt:v1\0')
      .update(config.scope.environment+'\0'+config.scope.workspaceId).digest();
    const uploads = createStudioUploadService({ repository, scope: config.scope, ticketKey: Buffer.from(signer.v, 'hex'), env });
    const layerUploads = createLayerUploadService({repository,scope:config.scope,ticketKey:Buffer.from(signer.v,'hex'),env});
    const authorize = authFactory({ boDb: store.boDb, scope: config.scope });
    const { handlers, gates } = dataFactory({ db: store.db, boDb: store.boDb, repository, scope: config.scope,
      gamePolicy, canAssignDealer: gamePolicy.canAssignDealer });
    for(const [key,handler] of createStudioAdminReadouts({db:store.db,scope:config.scope}).handlers) {
      if(handlers.has(key))unavailable();handlers.set(key,handler);
    }
    const gameAuthority = createStudioGameAuthority({ env, scope: config.scope });
    const mail = createNativeStudioMail({ env });
    const accounts = accountsFactory({ boDb: store.boDb, gameDb: store.db, scope: config.scope, gameAuthority, mail, publicOrigin: env.CROUPIER_PUBLIC_ORIGIN });
    for (const [key, handler] of accounts.handlers) { if (handlers.has(key)) unavailable(); handlers.set(key, handler); }
    for (const [key, gate] of accounts.gates) gates.set(key, gate);
    const authActions = authActionsFactory({ boDb: store.boDb, gameDb: store.db, scope: config.scope, authorize, mail,
      publicOrigin: env.CROUPIER_PUBLIC_ORIGIN, allowedOrigins: config.allowedOrigins, authBase: config.authBase,
      rateLimit: createStudioLoginRateLimit({ boDb: store.boDb }),
      // Use Vercel's trusted connection header only; caller-supplied forwarded
      // chains cannot create unlimited login-rate buckets.
      clientAddress: request => request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'shared-unknown' });
    const videoRegistry = Object.freeze({ loadCaptured: media.videoRegistryCaptured, verifyCapturedMedia: media.verifyCapturedMedia });
    const preparations = new Map();
    // Bolagets eget material in every publication that rebuilds a presentation; empty without 021.
    const materials = sql => createOperatorMaterialStore({ sql, scope: config.scope });
    const lanePackages = createOperatorPackageApi({
      pool, repository, videoRegistry, scope: config.scope, materials,
      project: async () => (await gamePolicy.readSaved()).project,
      gameLanes: async () => (await gamePolicy.readGameConfiguration()).gameLanes,
    });
    for (const [key, handler] of lanePackages.handlers) { if (handlers.has(key)) unavailable(); handlers.set(key, handler); }
    const { roomGameConfig, rooms } = createNativeRoomApis({ repository, scope: config.scope, videoRegistry, materials });
    for (const service of [lanePackages, rooms]) {
      for (const [key, prepare] of service.preparations ?? []) { if (preparations.has(key)) unavailable(); preparations.set(key, prepare); }
    }
    // Pure frozen-material resolution stays inside the captured SQL snapshot;
    // byte inspection is a separate capability and runs before mutation admission.
    for (const service of [roomGameConfig,createSharedTableProofReadout({repository,scope:config.scope})]) {
      for (const [key,handler] of service.handlers) { if(handlers.has(key))unavailable();handlers.set(key,handler); }
    }
    for (const [key, handler] of rooms.handlers) { if (handlers.has(key)) unavailable(); handlers.set(key, handler); }
    const operatorAdmin = createOperatorAdminApi({
      pool, boDb: store.boDb, gameDb: store.db, scope: config.scope, mail, publicOrigin: env.CROUPIER_PUBLIC_ORIGIN,
    });
    for (const [key, handler] of operatorAdmin.handlers) { if (handlers.has(key)) unavailable(); handlers.set(key, handler); }
    for (const [key, handler] of [...createStandardAppearanceApi({repository,scope:config.scope}).handlers,...createResourceLifecycleApi({ repository, scope: config.scope }).handlers, ...createPermanentDeletionApi({ repository, scope: config.scope }).handlers]) {
      if (handlers.has(key)) unavailable(); handlers.set(key, handler);
    }
    // Document-bank slots ("bankHash":"document") resolve their hash from the saved project per request.
    const drift = createMovingDriftAdminApi({pool,boDb:store.boDb,scope:config.scope,env,readProject:() => repository.readDocument('project')});
    for (const [key,handler] of drift.handlers) { if(handlers.has(key)) unavailable(); handlers.set(key,handler); }
    for (const [key,gate] of drift.gates) { if(gates.has(key)) unavailable(); gates.set(key,gate); }
    const api = createStudioAdminApi({ authorize, handlers, gates, preparations, allowedOrigins: config.allowedOrigins,
      publicHosts: config.publicHosts, apiBase: config.apiBase, mutationTransaction });
    const native={ api, authorize, config, repository, gamePolicy, authActions, uploads, layerUploads, mediaDeletion,layerDeletion,
      replyRepository:createSpeechReplyRepository({sql:pool,scope:config.scope}),
      readDesignCatalog: withMovingSpeechDealers(createDesignCatalogReader({ pool, scope: config.scope, policy: gamePolicy }), env,
        () => repository.readDocument('project')),
      // project: the saved project when the caller passes it (document banks count); without it env only.
      movingSpeechDealers: project => movingSpeechServedDealerIds(env, project),
      // Server-only read for the dealer page's bank card: {[dealerId]: {bankHash, builtAtMs, clipCount, enabled, source}}.
      movingSpeechBanks: createMovingSpeechBankReader({ env, readProject: () => repository.readDocument('project') }),
      // Server-only: the dealer's drift state and commands for moving speech on the card Tal (tal-route.mjs).
      movingDrift: movingDriftControl({ drift, scope: config.scope, mutationTransaction }),
      listLaneOperators: lanePackages.listOperators,
      listOperatorDirectory: operatorAdmin.listOperatorDirectory,
      mutationTransaction, ...media,
      inspectMediaTiming: (record,options={}) => inspectMediaTiming(record,{...options,env}),
    };
    // Server-only capability: non-enumerable and copy-on-read. No endpoint
    // serializes this key, and a caller cannot mutate another handler's copy.
    Object.defineProperty(native,'speechReceiptKey',{get:()=>Buffer.from(speechReceiptKey)});
    return Object.freeze(native);
  } catch (cause) {
    try { await pool.end(); } catch { /* Preserve safe initialization failure. */ }
    unavailable(cause);
  }
}

export async function handleNativeAuthAction(request) {
  try {
    const config = nativeStudioAdminConfiguration(); request = normalizeNativeStudioRequest(request, config); assertNativeStudioRequest(request, config);
    return (await studioNativeRuntime()).authActions.handle(request);
  } catch (error) { return nativeStudioErrorResponse(error); }
}

let runtimePromise;
export async function studioNativeRuntime() {
  const config = nativeStudioAdminConfiguration();
  if (!config) unavailable();
  runtimePromise ??= createStudioNativeRuntime(config).catch(error => { runtimePromise = undefined; throw error; });
  return runtimePromise;
}
// context is trusted caller metadata ({method, route: pathname}); bare
// {statusCode:503} objects are deliberate "feature off" answers and stay quiet.
export function nativeStudioErrorResponse(error, context) {
  const status = [400,401,403,404,405,408,409,413,415,422,423,429,503].includes(error?.statusCode) ? error.statusCode : 503;
  const inspectionMessage=layerMediaInspectionMessage(error?.code);
  const readiness = status === 503 && error?.code === PRESENTATION_RUNTIME_UPDATE_REQUIRED;
  if (status === 503 && !readiness && error instanceof Error) logStudioServerFailure(error, context);
  // Storage codes are fixed product identifiers (see StudioStorageError), never provider text.
  const storageCode = status === 503 && error instanceof StudioStorageError && typeof error.code === 'string' && error.code ? error.code : null;
  const lifecycleCodes=new Set(['studio_dealer_background_required','studio_conflict','studio_dealer_not_registered','studio_dealer_base_protected','studio_dealer_missing','studio_dealer_in_use','studio_dealer_published',
    'studio_dealer_delete_pending','studio_dealer_speech_enabled','studio_dealer_restore_conflict','studio_dealer_archived','studio_dealer_lifecycle_required','studio_layer_measurement_required',
    'studio_media_delete_coverage_incomplete','studio_media_upload_grant_active','studio_media_owned_elsewhere','studio_media_delete_failed','studio_media_already_deleted','studio_media_deletion_pending','studio_media_archive_required','studio_media_published','studio_retained_media_immutable',
    'studio_material_published','studio_material_in_archived_scene',
    'studio_speech_take_missing','studio_speech_identity_changed','studio_speech_source_unverified','studio_dealer_voice_invalid','studio_speech_bank_missing','studio_dealer_reserved',
    // Bolagets eget material: fixed codes, incl. 429 for the daily AI limit.
    'operator_materials_unavailable','operator_materials_blocked','operator_materials_limit_reached','operator_ai_limit_reached']);
  const body = inspectionMessage ? {error:inspectionMessage,code:error.code}
    : status===415&&error?.code===STUDIO_MEDIA_TYPE_UNSUPPORTED ? {error:STUDIO_MEDIA_TYPE_MESSAGE,code:STUDIO_MEDIA_TYPE_UNSUPPORTED} : lifecycleCodes.has(error?.code) ? {error:error.code,code:error.code} : readiness ? { error: PRESENTATION_RUNTIME_UPDATE_MESSAGE,
    code: PRESENTATION_RUNTIME_UPDATE_REQUIRED }
    : { error: status === 409 && error?.code === 'studio_media_in_use' ? 'studio_media_in_use' : status === 401 ? 'studio_login_required' : status === 403 ? 'studio_request_rejected' : 'studio_native_unavailable', ...(storageCode ? { code: storageCode } : {}) };
  return Response.json(body,
    { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}

// Test dependencies are trusted server-side functions, never request metadata.
// Keep Next's exported route handlers below as one-argument functions.
export function createNativeStudioRequestHandlers({ configuration = nativeStudioAdminConfiguration,
  runtime = studioNativeRuntime, clock = () => performance.now() } = {}) {
  async function handle(request, phase, work) {
    const times = { studio_runtime: 0, [phase]: 0 };
    const measure = async (name, action) => {
      const start = clock();
      try { return await action(); }
      finally {
        const elapsed = clock() - start;
        times[name] = Number.isFinite(elapsed) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, elapsed)) : 0;
      }
    };
    let response;
    try {
      const config = configuration(); request = normalizeNativeStudioRequest(request, config); assertNativeStudioRequest(request, config);
      response = await work(request, config, measure);
    } catch (error) {
      let route = null; try { route = new URL(request.url).pathname; } catch { /* Log without a route. */ }
      response = nativeStudioErrorResponse(error, { method: request?.method, route });
    }
    const headers = new Headers(response.headers);
    // Constant phase names and finite nonnegative milliseconds only. Preserve
    // response body, status, cookies and cache/security headers without reading it.
    headers.set('Server-Timing', `studio_runtime;dur=${times.studio_runtime.toFixed(2)}, ${phase};dur=${times[phase].toFixed(2)}`);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  return Object.freeze({
    handleNativeAdmin: request => handle(request, 'studio_api', async (current, _config, measure) => {
      const native = await measure('studio_runtime', runtime);
      return measure('studio_api', () => native.api.handle(current));
    }),
    handleNativeSession: request => handle(request, 'studio_auth', async (current, config, measure) => {
      if (current.method !== 'GET' || new URL(current.url).pathname !== `${config.authBase}/session`) {
        return new Response(null, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'private, no-store' } });
      }
      const native = await measure('studio_runtime', runtime);
      return measure('studio_auth', async () => {
        const session = await native.authorize(current);
        return Response.json({ username: session.user, role: session.role, availableActions: native.api.availableActions(session), gameOrigin: config.allowedOrigins[0] },
          { headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
      });
    }),
  });
}
const nativeRequestHandlers = createNativeStudioRequestHandlers();
export async function handleNativeAdmin(request) { return nativeRequestHandlers.handleNativeAdmin(request); }
export async function handleNativeSession(request) { return nativeRequestHandlers.handleNativeSession(request); }
