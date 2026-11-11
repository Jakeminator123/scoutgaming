import {NATIVE_FILMED_PLANNING_MUTATION} from './presentation-runtime-readiness.mjs';
import {STANDARD_APPEARANCE_MUTATION} from './standard-appearance.mjs';
import {ROOM_RELEASE_ACTION,roomReleaseErrorBody} from './rooms/room-release.mjs';
import {AI_ADOPT_ACTION} from './ai-material-adoption.mjs';
import {presentationRoomMutationOptions} from './rooms/presentation-room-api.mjs';
import {isRoomGameMaterialReason} from './rooms/room-game-config-api.mjs';
import { STUDIO_ADMIN_ENDPOINTS, studioAdminEndpoint, isPresentationRoomReadQuery, isStandardAppearanceReadQuery } from './studio-admin-contract.mjs';
import { normalizeStudioRole, studioRoleMeetsMinimum } from '../../../packages/studio-access/studio-access-policy.mjs';
import { validateStudioScope } from '../../../packages/studio-registry/server/document-contract.mjs';
import { PRESENTATION_RUNTIME_UPDATE_REQUIRED, PRESENTATION_RUNTIME_UPDATE_MESSAGE } from './presentation-runtime-readiness.mjs';

import { publicMovingDriftError } from '../../../packages/presentation/contracts/moving-drift/moving-drift-admin.mjs';
import { StudioStorageError } from '../../../packages/studio-access/studio-scope.mjs';
import { logStudioServerFailure } from './studio-error-log.mjs';
import { aiTableMisfitBody } from './ai-table-publication-guard.mjs';
import { assignmentInvalidBody } from './partner-assignment.mjs';
import { PRESENTATION_PACKAGE_TOO_LARGE, presentationPackageSize } from '../../../packages/presentation/contracts/presentation-package-size.mjs';

// Spelbordets publicering och "Använd i miljön och i spelbordet" delar kontrakt och transaktion.
const ROOM_RELEASE_ACTIONS = [ROOM_RELEASE_ACTION, AI_ADOPT_ACTION];
const MAX_BODY = 64 * 1024;
const administrationMutations = new Set(['tier','game-lane','game-lanes/create','game-lanes/remove','room-state']);
const renderActions = new Set(['players/password', 'players/status', 'apikeys/revoke', 'apikeys/rotate', 'apikeys/launch', 'apikeys/credit']);
const publicErrors = new Map([[400, 'Invalid request'], [401, 'Authentication required'], [403, 'Access denied'], [404, 'Not found'], [405, 'Method not allowed'], [413, 'Request too large'], [415, 'JSON required'], [409, 'Conflict'], [422, 'Invalid data'], [423, 'Resource busy'], [429, 'Too many attempts'], [503, 'Action unavailable'], [500, 'Request failed']]);
// Får använda: förhandsvisningen skriver inget och går utanför skrivtransaktionen (operator-package-api.mjs).
const COMPANY_PREVIEW_ACTION = 'preview-company-assignment';
// Får använda: ett nej som sidan säger med egna ord, med sin status. Ett pausat spelbord bär spelbordets id; en ny scen som
// inte går ihop med det bolaget redan har publicerat (presentation-room-api.mjs mergePresentation), ett fruset klipp eller
// material som tagits bort sedan publiceringen (presentation-availability.mjs, layer-asset-lifecycle.mjs) och scener som
// inte stämmer med bolagets frysta scener (company-assignment-publication.mjs assertCompanyLanes) bär bara koden.
const COMPANY_REFUSAL_CODES = new Map([['studio_company_room_paused',409],['studio_presentation_shared_dealer_conflict',409],
  ['studio_presentation_shared_layer_conflict',409],['studio_presentation_resource_unavailable',409],['studio_layer_asset_deletion_pending',409],
  ['studio_company_lanes_mismatch',422]]);
const RESOURCE_DELETE_CODES = new Set(['studio_resource_delete_blocked','studio_delete_name_mismatch','studio_conflict','studio_room_not_found','studio_composition_not_found','studio_operator_not_found','studio_operator_package_missing','studio_scene_replacement_scope_conflict','studio_scene_replacement_material_incompatible']);
function failure(status) { return Object.assign(new Error(publicErrors.get(status)), { statusCode: status }); }
function json(value, status = 200, extra = {}) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
}
function sessionActor(session) {
  if (!session || typeof session.user !== 'string' || !session.user.trim()) throw failure(401);
  const role = normalizeStudioRole(session.role);
  if (!role) throw failure(403);
  return Object.freeze({ user: session.user, role, ...(session.accountId ? { accountId: String(session.accountId) } : {}) });
}
function readActorHeaders(actor) {
  if (actor.user.length > 254 || /[\u0000-\u001f\u007f-\u009f]/.test(actor.user)) throw failure(403);
  try {
    return { 'X-Croupier-Studio-Actor': encodeURIComponent(actor.user), 'X-Croupier-Studio-Role': actor.role };
  } catch { throw failure(403); }
}
async function readObject(request) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') || '')) throw failure(415);
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY)) throw failure(length && /^\d+$/.test(length) ? 413 : 400);
  const reader = request.body?.getReader();
  if (!reader) throw failure(400);
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); throw failure(413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw failure(400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw failure(400);
  if (['actor', 'scope', 'session'].some(key => Object.hasOwn(body, key))) throw failure(400);
  return body;
}

/** Dependency-only factory. It neither installs routes nor creates an identity/store. */
export function createStudioAdminApi({ authorize, allowedOrigins, publicHosts, handlers, gates = new Map(), preparations = new Map(), apiBase = '/admin-app/api/admin', mutationTransaction }) {
  if (!['/admin-app/api/admin', '/api/admin'].includes(apiBase)) throw new TypeError('Invalid admin API base');
  if (typeof authorize !== 'function' || !(handlers instanceof Map) || !(gates instanceof Map) || !(preparations instanceof Map)
    || !Array.isArray(allowedOrigins) || !allowedOrigins.length || !Array.isArray(publicHosts) || !publicHosts.length) throw new TypeError('Explicit admin dependencies required');
  const origins = new Set(allowedOrigins);
  const hosts = new Set(publicHosts);
  for (const origin of origins) { const url = new URL(origin); if (url.origin !== origin || url.username || url.password || !['http:', 'https:'].includes(url.protocol)) throw new TypeError('Invalid allowed origin'); }
  for (const host of hosts) { if (typeof host !== 'string' || new URL(`https://${host}`).host !== host || /[\s/@?#]/.test(host)) throw new TypeError('Invalid public host'); }
  // Snapshot trusted registrations so later mutation cannot widen this factory.
  const registered = new Map(handlers); const requirements = new Map(gates); const preparedHandlers = new Map(preparations);
  for (const [key, prepare] of preparedHandlers) {
    const endpoint = STUDIO_ADMIN_ENDPOINTS.find(endpoint => `${endpoint.method} ${endpoint.path}` === key);
    if (!endpoint || endpoint.method !== 'POST' || renderActions.has(endpoint.action) || typeof prepare !== 'function' || !registered.has(key)) throw new TypeError('Unknown admin preparation');
  }
  for (const [key, handler] of registered) {
    if (typeof handler !== 'function' || !STUDIO_ADMIN_ENDPOINTS.some(endpoint => `${endpoint.method} ${endpoint.path}` === key)) throw new TypeError('Unknown admin handler');
  }
  const ready = endpoint => (endpoint.method === 'GET' || renderActions.has(endpoint.action) || typeof mutationTransaction === 'function')
    && typeof registered.get(`${endpoint.method} ${endpoint.path}`) === 'function'
    && endpoint.handlerRequirements.every(requirement => typeof requirements.get(requirement) === 'function');
  function availableActions(session) {
    let actor; try { actor = sessionActor(session); } catch { return []; }
    return STUDIO_ADMIN_ENDPOINTS.filter(endpoint => ready(endpoint) && studioRoleMeetsMinimum(actor.role, endpoint.minimumRole)).map(endpoint => `${endpoint.method} ${endpoint.action}`);
  }
  async function handle(request) {
    let action, release = false, companyAssignment = false;
    try {
      const url = new URL(request.url);
      if (!hosts.has(url.host) || !origins.has(url.origin) || url.username || url.password) throw failure(403);
      for (const header of ['host', 'x-forwarded-host']) { const value = request.headers.get(header); if (value !== null && value !== url.host) throw failure(403); }
      if (url.pathname.includes('%') || url.pathname.includes('\\') || url.search && !isPresentationRoomReadQuery(request.method, url)&&!isStandardAppearanceReadQuery(request.method,url) || url.hash) throw failure(404);
      if (!url.pathname.startsWith(`${apiBase}/`)) throw failure(404);
      const canonicalPath = `/admin-app/api/admin${url.pathname.slice(apiBase.length)}`;
      const matches = STUDIO_ADMIN_ENDPOINTS.filter(endpoint => endpoint.path === canonicalPath);
      if (!matches.length) throw failure(404);
      const endpoint = studioAdminEndpoint(request.method, canonicalPath);
      if (!endpoint) return json({ error: publicErrors.get(405) }, 405, { Allow: [...new Set(matches.map(item => item.method))].join(', ') });
      action = endpoint.action;
      const session = await authorize(request);
      const actor = sessionActor(session);
      if (!studioRoleMeetsMinimum(actor.role, endpoint.minimumRole)) throw failure(403);
      // Safe UI identity from this request's fresh authorization, never handler
      // data, credentials, a token or a cached session. Keep payload contracts intact.
      const readIdentity = request.method === 'GET' ? readActorHeaders(actor) : {};
      // Trusted authorization owns the scope; copy its validated scalar fields
      // before async input/gates so handlers never share a mutable session scope.
      const scope = validateStudioScope(session.scope);
      if (request.method !== 'GET') {
        if (request.headers.get('origin') !== url.origin || !origins.has(request.headers.get('origin'))
          || !['same-origin', 'none'].includes(request.headers.get('sec-fetch-site'))) throw failure(403);
      }
      if (!ready(endpoint)) throw failure(503);
      const body = request.method === 'GET' ? null : await readObject(request);
      // Rummets publicering svarar med sitt fasta felkontrakt {error, code, step}.
      release = endpoint.action === 'room-release' || endpoint.action === 'operator-package' && ROOM_RELEASE_ACTIONS.includes(body?.action);
      companyAssignment = endpoint.action === 'operator-package' && ['publish-company-assignment', COMPANY_PREVIEW_ACTION].includes(body?.action);
      if (['users/role', 'users/remove'].includes(endpoint.action)) {
        if (typeof body.username !== 'string' || !body.username.trim()) throw failure(400);
        if (body.username.trim().toLowerCase() === actor.user.trim().toLowerCase()) throw failure(403);
        if (endpoint.action === 'users/role' && body.role !== 'admin') throw failure(400);
      }
      const localMutation = request.method !== 'GET' && !renderActions.has(endpoint.action)
        && !(endpoint.action === 'operator-package' && body?.action === COMPANY_PREVIEW_ACTION);
      const deferred = []; let queueOpen = true;
      const context = Object.freeze({ request, body, actor, scope, endpoint,
        ...(localMutation ? { afterCommit(work) {
          if (!queueOpen || typeof work !== 'function' || deferred.length >= 10) throw failure(503);
          deferred.push(work);
        } } : {}) });
      const refresh = async () => {
        const current = await authorize(request), principal = sessionActor(current), currentScope = validateStudioScope(current.scope);
        if (principal.accountId !== actor.accountId || principal.user !== actor.user || principal.role !== actor.role
          || !studioRoleMeetsMinimum(principal.role, endpoint.minimumRole)
          || currentScope.environment !== scope.environment || currentScope.workspaceId !== scope.workspaceId) throw failure(403);
      };
      // Input and gates may yield for an arbitrary time. Recheck the cookie's
      // fingerprint/epoch before any mutation capability observes this actor.
      if (request.method !== 'GET') await refresh();
      for (const requirement of endpoint.handlerRequirements) {
        if (await requirements.get(requirement)(context) !== true) throw failure(403);
      }
      // Provider verification uses trusted server data before either SQL lock.
      // Authorization is refreshed again inside the product transaction.
      const prepare = preparedHandlers.get(`${endpoint.method} ${endpoint.path}`);
      const invocation = prepare ? Object.freeze({ ...context, prepared: await prepare(context) }) : context;
      // Negotiate the exact saved-scene candidate before the transaction.
      const sceneLayout = endpoint.action === 'operator-package' && body?.action === 'publish-scene-layout';
      if (sceneLayout && (invocation.prepared?.action !== 'publish-scene-layout' || !invocation.prepared.presentation)) throw failure(503);
      const roomRelease = endpoint.action === 'operator-package' && ROOM_RELEASE_ACTIONS.includes(body?.action);
      if (roomRelease && (invocation.prepared?.action !== body.action || !invocation.prepared.presentation)) throw failure(503);
      // Bolag › Tilldelat: den förberedda kandidaten bär exakt det paket transaktionen förhandlar.
      const assignment = endpoint.action === 'operator-package' && ['publish-assignment','publish-company-assignment'].includes(body?.action);
      if (assignment && (invocation.prepared?.action !== body.action || !Array.isArray(invocation.prepared.mutations))) throw failure(503);
      const invoke = async () => {
        if (request.method !== 'GET') await refresh();
        const value = await registered.get(`${endpoint.method} ${endpoint.path}`)(invocation);
        if (value === undefined || value instanceof Response) throw failure(503);
        return value;
      };
      // Render revalidates inside its own product transaction. Local mutations
      // hold that same product lock while validating current identity and writing.
      const presentationOptions = endpoint.action==='standard-appearance'
        ? {presentationDocuments:['project'],presentationMutation:STANDARD_APPEARANCE_MUTATION}
        : ['material-replace-check','material-replace'].includes(endpoint.action)
        ? {presentationDocuments:['project','administration'],presentationMaterialTrash:{id:body.id,replacementId:body.replacementId,useStandard:body.useStandard??false,expectedRevision:body.expectedRevision},presentationMutation:{kind:'material-trash',value:{}}}
        // Ta bort: both documents, and for a room or a company that company's frozen package (the new version keeps it).
        : ['resource-delete-check','resource-delete'].includes(endpoint.action)
        ? { presentationDocuments: ['project','administration'], ...(body?.useStandard===true?{presentationSceneRetirement:{id:body.id}}:{}),
          ...(body?.kind==='room'&&typeof body.operatorId==='string'?{presentationOperatorIds:[body.operatorId]}:body?.kind==='operator'&&typeof body.id==='string'?{presentationOperatorIds:[body.id]}:{}),
          presentationMutation: {kind:body?.useStandard===true?'scene-retirement':'resource-lifecycle',value:{}} }
        : endpoint.action === 'room-state'
        ? { presentationDocuments: ['project','administration'], presentationOperatorIds: [body.operatorId], presentationMutation: {kind:'resource-lifecycle',value:{}} }
        : endpoint.action === 'room-game-config'
        // Both actions write administration.roomGameConfigs; negotiate v23 before either SQL lock.
        ? { presentationDocuments: ['project','administration'], presentationMutation: [{ kind: 'administration', value: { roomGameConfigs: [] } }, ...(body?.action==='publish'?[NATIVE_FILMED_PLANNING_MUTATION]:[])],
          ...(body?.action === 'publish' ? { presentationOperatorIds: [body.operatorId] } : {}) }
        : endpoint.action === 'presentation-room'
        // Nytt spelbord (med spelinställningar: samma förhandling som room-game-config publish).
        ? presentationRoomMutationOptions(body, invocation.prepared)
        : administrationMutations.has(endpoint.action)
        ? { presentationDocuments: ['administration'], ...(endpoint.action === 'game-lanes/create'
          ? { presentationMutation: { metadata: { dealerId: body.definition?.dealer } } } : {}) }
        // The room publication writes the package, the room's game settings (v31 film
        // planning) and administration without the room's draft; negotiate all before SQL.
        : roomRelease ? { presentationDocuments: ['project', 'administration'], presentationOperatorIds: [body.operatorId],
          presentationMutation: [{ kind: 'presentation-package', value: invocation.prepared.presentation },
            { kind: 'administration', value: { roomGameConfigs: [] } }, NATIVE_FILMED_PLANNING_MUTATION,
            // Med AI-materialet skrivs även scenmallen i samma transaktion.
            ...(invocation.prepared.projectWrite ? [{ kind: 'project', value: invocation.prepared.projectWrite }] : [])] }
        : assignment ? { presentationDocuments: ['project', 'administration'], presentationOperatorIds: [body.operatorId],
          presentationMutation: invocation.prepared.mutations }
        : endpoint.action === 'operator-package' ? { presentationDocuments: ['project', 'administration'], ...(body?.operatorId?{presentationOperatorIds:[body.operatorId]}:{}), ...(invocation.prepared?.presentation ? { presentationMutation: { kind: 'presentation-package', value: invocation.prepared.presentation } } : {}) } : undefined;
      const result = localMutation ? await mutationTransaction(invoke, presentationOptions) : await invoke();
      queueOpen = false;
      // Mail is an effect of committed identity state. Never send a token whose
      // surrounding transaction may still roll back or hold the product lock.
      for (const work of deferred) await work();
      return json(result, 200, readIdentity);
    } catch (error) {
      if (action === 'moving-drift') {
        const safe = publicMovingDriftError(error) ?? (error?.statusCode === 503 && !error?.code
          ? publicMovingDriftError({code:'drift_api_unavailable',statusCode:503}) : null);
        if (safe) return json(safe.body,safe.status);
      }
      const status = publicErrors.has(error?.statusCode) ? error.statusCode : 500;
      if (action === 'room-game-config' && status === 422 && error?.code === 'studio_room_game_material_unavailable') {
        const code = 'studio_room_game_material_unavailable';
        return json({ error: code, code }, status);
      }
      // Nytt spelbord med spelinställningar: ett öppet utseendeutkast (409) och materialets skäl (422) som room-release.
      if (action === 'presentation-room' && error instanceof StudioStorageError && error.statusCode === status
        && (status === 409 && error.code === 'studio_room_choices_draft_pending' || status === 422 && error.code === 'studio_room_game_material_unavailable')) {
        return json({ error: error.code, code: error.code, ...(status === 422 && isRoomGameMaterialReason(error.materialReason) ? { materialReason: error.materialReason } : {}) }, status);
      }
      // Nyckel→bolag: Admin names why the chosen company cannot own a new key.
      if (action === 'apikeys/create' && status === 422 && error instanceof StudioStorageError && error.code === 'partner_key_operator_invalid') {
        return json({ error: publicErrors.get(status), code: error.code }, status);
      }
      // A refused AI table graphic: fixed code, scene template, material and reason code.
      const misfit = status === 422 ? aiTableMisfitBody(error) : null;
      if (misfit) return json(misfit, status);
      // A refused list in the company's tilldelning: the list, the id and the fixed reason (partner-assignment.mjs).
      const assignmentInvalid = status === 422 && action === 'operator-package' ? assignmentInvalidBody(error) : null;
      if (assignmentInvalid) return json(assignmentInvalid, status);
      if (companyAssignment && COMPANY_REFUSAL_CODES.get(error?.code) === status) {
        const room = error.code === 'studio_company_room_paused' && typeof error.roomId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(error.roomId) ? { roomId: error.roomId } : {};
        return json({ error: error.code, code: error.code, ...room }, status);
      }
      if (status === 503 && error?.code === PRESENTATION_RUNTIME_UPDATE_REQUIRED) {
        return json({ error: PRESENTATION_RUNTIME_UPDATE_MESSAGE, code: PRESENTATION_RUNTIME_UPDATE_REQUIRED }, status);
      }
      const releaseBody = release ? roomReleaseErrorBody(error, status) : null;
      if (releaseBody) {
        if (status >= 500) logStudioServerFailure(error, { method: request.method, route: action });
        return json(releaseBody, status);
      }
      // A publication that does not fit names its size and limit for Admin and scripts (presentation-package-size.mjs).
      if (status === 413 && error instanceof StudioStorageError && error.code === PRESENTATION_PACKAGE_TOO_LARGE) {
        const details = presentationPackageSize(error.details);
        return json({ error: error.code, code: error.code, ...(details ? { details } : {}) }, status);
      }
      // Ta bort names why it refused (a requirement, wrong name, stale check), never provider text.
      if (['resource-delete','resource-delete-check'].includes(action) && error instanceof StudioStorageError && RESOURCE_DELETE_CODES.has(error.code)) return json({ error: publicErrors.get(status), code: error.code }, status);
      if (status !== 503 && status !== 500) return json({ error: publicErrors.get(status) }, status);
      logStudioServerFailure(error, { method: request.method, route: action });
      // Storage codes are fixed product identifiers (see StudioStorageError), never provider text.
      const code = error instanceof StudioStorageError && typeof error.code === 'string' && error.code ? error.code : null;
      return json({ error: publicErrors.get(status), ...(code ? { code } : {}) }, status);
    }
  }
  return Object.freeze({ handle, availableActions });
}
