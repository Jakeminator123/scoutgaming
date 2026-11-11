// HTTP surface for Dealer Forge. Same N1 admin session, scope, origin and
// CSRF rules as the other native Studio routes; forge-specific errors keep a
// readable message because operators act on them (credits, missing anchor…).
import { canonicalStudioJson, StudioStorageError, validateActor, validateStudioScope } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { assertNativeStudioRequest, nativeStudioErrorResponse, studioNativeRuntime } from '../studio-native-runtime.mjs';
import { normalizeNativeStudioRequest } from '../studio-native-request.mjs';
import { readStudioDocumentJson } from '../studio-document-api.mjs';
import { createDealerForgeService, ForgeError } from './dealer-forge-service.mjs';
import { RunwayError } from '../runway-client.mjs';
import { isDealerId } from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import { orphanProfilePlan, removeOrphanProfile } from './dealer-remains.mjs';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (value, status = 200) => Response.json(value, { status, headers });
const fail = (code, status = 403) => { throw new StudioStorageError(code, status); };
const MAX_ANCHOR_BODY = 4 * 1024 * 1024; // Vercel request body ceiling; the browser downsizes first.
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// Store-level codes travel as StudioStorageError (message === code); give operators readable text.
const CODE_MESSAGES = Object.freeze({
  studio_forge_conflict: 'Något ändrades samtidigt (profil, jobb eller projekt). Ladda om och försök igen.',
  studio_forge_invalid_status: 'Ogiltig jobbstatus.', studio_forge_invalid_job: 'Ogiltigt jobb-ID.', studio_forge_actor_required: 'Inloggad aktör saknas.',
  studio_forge_store_failed: 'Forge-lagret svarade inte.', studio_forge_store_configuration: 'Forge-lagret är felkonfigurerat.',
  studio_forge_dealer_active: 'Dealern finns. Ta bort den under Dealers; det som är sparat för den följer med.',
  studio_forge_profile_missing: 'Det finns inget sparat för dealern längre. Läs om sidan.',
  studio_forge_profile_in_use: 'Projektet eller ett spelbord pekar på något som är sparat för dealern.',
});
function forgeErrorResponse(error) {
  if (error instanceof ForgeError || error instanceof RunwayError || (error?.code && /^(forge_|runway_|studio_forge_)/.test(error.code))) {
    const status = [400, 402, 403, 404, 409, 413, 415, 422, 503].includes(error.statusCode) ? error.statusCode : 503;
    const message = error.detail ?? (error.message && error.message !== error.code ? error.message : CODE_MESSAGES[error.code] ?? error.code);
    return json({ error: error.code ?? 'forge_error', message: String(message ?? '').slice(0, 600) }, status);
  }
  return nativeStudioErrorResponse(error);
}

async function readBinary(request, limit) {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) throw new ForgeError('Bilden är för stor (max 4 MB per uppladdning; förminska i webbläsaren).', { status: 413, code: 'forge_invalid_image' });
  const reader = request.body?.getReader();
  if (!reader) throw new ForgeError('Tom begäran.', { status: 400, code: 'forge_invalid_request' });
  const chunks = []; let size = 0;
  try {
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > limit) { await reader.cancel(); throw new ForgeError('Bilden är för stor (max 4 MB).', { status: 413, code: 'forge_invalid_image' }); } chunks.push(value); }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)));
}

export function createDealerForgeApi(runtime, { service } = {}) {
  const { authorize, config } = runtime;
  if (typeof authorize !== 'function' || !config || !['/api/admin', '/admin-app/api/admin'].includes(config.apiBase)) fail('studio_invalid_configuration', 503);
  const scope = validateStudioScope(config.scope), prefix = config.apiBase === '/api/admin' ? '/api' : '/admin-app/api', base = `${prefix}/forge`;
  const forge = service ?? createDealerForgeService({ repository: runtime.repository, scope, env: process.env, mutationTransaction: runtime.mutationTransaction,
    gamePolicy: runtime.gamePolicy, videoRegistry: runtime.videoRegistry, validateProjectBindings: runtime.validateProjectBindings });
  async function principal(request) {
    const session = await authorize(request);
    if (!session || !['admin', 'superadmin'].includes(session.role) || canonicalStudioJson(validateStudioScope(session.scope)) !== canonicalStudioJson(scope)) fail('studio_request_rejected');
    return Object.freeze({ actor: validateActor(session.user), role: session.role });
  }
  return Object.freeze({ async handle(request) {
    try {
      request = normalizeNativeStudioRequest(request, config); assertNativeStudioRequest(request, config);
      const url = new URL(request.url);
      if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) fail('studio_media_unknown', 404);
      const parts = url.pathname.slice(base.length).split('/').filter(Boolean);
      const first = await principal(request), actor = first.actor;
      const stillAuthorized = async () => { const current = await principal(request); if (current.actor !== actor || current.role !== first.role) fail('studio_request_rejected'); return true; };
      const mutating = !['GET','HEAD'].includes(request.method);
      if (mutating && (request.headers.get('origin') !== url.origin || !['same-origin', 'none'].includes(request.headers.get('sec-fetch-site')))) fail('studio_request_rejected');

      if (request.method === 'GET' && parts.length === 0) return json({ ...(await forge.status()), dealers: await forge.listDealers() });
      if (request.method === 'POST' && parts.length === 1 && parts[0] === 'dealers') {
        const body = await readStudioDocumentJson(request);
        if (Object.keys(body).sort().join(',') !== 'dealerId,label') fail('studio_invalid_request', 400);
        await stillAuthorized();
        return json(await forge.createDealer(body, { actor, stillAuthorized }));
      }
      // Töm arkivet: alla dealers sparade scener. 'studio' är reserverat och kan aldrig vara ett dealer-id.
      if (request.method === 'POST' && parts.length === 3 && parts[0] === 'studio' && parts[1] === 'archive' && ['delete-check', 'delete'].includes(parts[2])) {
        const body = await readStudioDocumentJson(request);
        await stillAuthorized();
        if (parts[2] === 'delete') return json(await forge.studio.clearArchive(body, { actor, stillAuthorized }));
        if (Object.keys(body).length) fail('studio_invalid_request', 400);
        return json(await forge.studio.archiveCheck());
      }
      const dealerId = parts[0];
      if (!isDealerId(dealerId)) fail('studio_media_unknown', 404);
      const rest = parts.slice(1);
      if (['GET','HEAD'].includes(request.method) && rest.length===1 && rest[0]==='studio') return json(await forge.studio.state(dealerId));
      // Standardbord, read only: /admin-app/table-standard[/<environment>[/<table graphic>]] (path segments: the
      // native request guards admit no query string on /api/forge).
      if (['GET','HEAD'].includes(request.method) && rest.length>=2 && rest.length<=4 && rest[0]==='studio' && rest[1]==='table-standard')
        return json(await forge.studio.tableStandard(dealerId, {compositionId:rest[2]??null, tableId:rest[3]??null}));
      if (['GET','HEAD'].includes(request.method) && rest.length===3 && rest[0]==='studio' && uuid.test(rest[1]) && rest[2]==='image') return forge.studio.image(dealerId,rest[1],request);
      if (['GET','HEAD'].includes(request.method) && (rest.length===3||rest.length===4&&rest[3]==='preview') && rest[0]==='studio' && uuid.test(rest[1]) && ['background','table','chair'].includes(rest[2])) return forge.studio.material(dealerId,rest[1],rest[2],request,{preview:rest.length===4});
      if (['GET','HEAD'].includes(request.method) && rest.length===3 && rest[0]==='studio' && rest[1]==='materials' && uuid.test(rest[2])) return forge.studio.materialImage(dealerId,rest[2],request);
      if (['GET', 'HEAD'].includes(request.method) && rest.length === 0) return json(await forge.state(dealerId));
      if (['GET', 'HEAD'].includes(request.method) && rest.length === 2 && rest[0] === 'anchor' && ['vila', 'redo'].includes(rest[1])) return forge.anchorResponse(dealerId, rest[1], request);
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, POST' } });
      // Ta bort en version: kontrollen först, raderingen med kontrollens token.
      if(rest.length===3&&rest[0]==='studio'&&uuid.test(rest[1])&&['delete-check','delete'].includes(rest[2])) {
        const body=await readStudioDocumentJson(request);
        await stillAuthorized();
        return json(rest[2]==='delete'?await forge.studio.removeVersion(dealerId,rest[1],body,{actor,stillAuthorized}):await forge.studio.removalCheck(dealerId,rest[1]));
      }
      // Det som är sparat för en dealer som inte finns i projektet (en föräldralös rad): kontrollen först, sedan tömning
      // med kontrollens token (dealer-remains.mjs). En dealer som finns nekas; den tas bort under Dealers.
      if(rest.length===3&&rest[0]==='studio'&&rest[1]==='profile'&&['delete-check','delete'].includes(rest[2])) {
        const body=await readStudioDocumentJson(request);
        await stillAuthorized();
        if(rest[2]==='delete')return json(await removeOrphanProfile(runtime.repository,dealerId,body,{actor,stillAuthorized}));
        if(Object.keys(body).length)fail('studio_invalid_request',400);
        const {revision,...plan}=await orphanProfilePlan(runtime.repository,dealerId);
        return json(plan);
      }
      // Ta bort ett material som är sparat hos dealern: kontrollen först, raderingen med kontrollens token.
      if(rest.length===4&&rest[0]==='studio'&&rest[1]==='materials'&&uuid.test(rest[2])&&['delete-check','delete'].includes(rest[3])) {
        const body=await readStudioDocumentJson(request);
        await stillAuthorized();
        return json(rest[3]==='delete'?await forge.studio.removeMaterial(dealerId,rest[2],body,{actor,stillAuthorized}):await forge.studio.materialRemovalCheck(dealerId,rest[2]));
      }
      if(rest[0]==='studio'&&(rest.length===1||rest.length===2&&rest[1]==='materials')) {
        let body,imageBytes,contentType;
        if((request.headers.get('content-type')??'').startsWith('multipart/form-data;')) {
          const bytes=await readBinary(request,MAX_ANCHOR_BODY);
          let form;
          try {form=await new Request(url,{method:'POST',headers:{'content-type':request.headers.get('content-type')},body:bytes}).formData();}
          catch {throw new ForgeError('Bilden kunde inte läsas.',{status:400});}
          const file=form.get('file'),metadata=form.get('metadata');
          if([...form.keys()].sort().join(',')!=='file,metadata'||!(file instanceof File)||typeof metadata!=='string'||metadata.length>10000)throw new ForgeError('Ogiltigt bildunderlag.',{status:400});
          try {body=JSON.parse(metadata);}catch {throw new ForgeError('Ogiltigt versionsunderlag.',{status:400});}
          imageBytes=Buffer.from(await file.arrayBuffer());contentType=file.type;
        } else body=await readStudioDocumentJson(request);
        await stillAuthorized();
        return json(await forge.studio[rest[1]==='materials'?'createMaterial':'create'](dealerId,body,{actor,stillAuthorized,imageBytes,contentType}));
      }
      if (rest.length === 1 && rest[0] === 'anchor') {
        const pose = request.headers.get('x-forge-pose') ?? '', contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
        const bytes = await readBinary(request, MAX_ANCHOR_BODY);
        await stillAuthorized();
        return json(await forge.uploadAnchor(dealerId, { pose, contentType, dataBase64: bytes.toString('base64') }, { actor }));
      }
      const body = await readStudioDocumentJson(request);
      await stillAuthorized();
      if (rest.length === 1 && rest[0] === 'profile') return json(await forge.saveProfile(dealerId, body, { actor }));
      if (rest.length === 1 && rest[0] === 'preview') return json(await forge.preview(dealerId, body));
      if (rest.length === 1 && rest[0] === 'jobs') return json(await forge.createJob(dealerId, body, { actor }));
      if (rest.length === 2 && rest[0] === 'pose' && rest[1] === 'adopt') return json(await forge.adoptPose(dealerId, body, { actor }));
      if (rest.length === 3 && rest[0] === 'jobs' && uuid.test(rest[1])) {
        if (rest[2] === 'poll') return json(await forge.pollJob(dealerId, rest[1], { actor }));
        if (rest[2] === 'cancel') return json(await forge.cancelJob(dealerId, rest[1], { actor }));
        if (rest[2] === 'resolve') return json(await forge.resolveUnknown(dealerId, rest[1], body, { actor }));
      }
      fail('studio_media_unknown', 404);
    } catch (error) { return forgeErrorResponse(error); }
  }, service: forge });
}

let apiPromise;
async function nativeForgeApi() {
  apiPromise ??= studioNativeRuntime().then(runtime => createDealerForgeApi(runtime)).catch(error => { apiPromise = undefined; throw error; });
  return apiPromise;
}
export async function handleNativeDealerForge(request) {
  try { return await (await nativeForgeApi()).handle(request); }
  catch (error) { return forgeErrorResponse(error); }
}
