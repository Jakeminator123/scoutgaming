import { canonicalStudioJson, StudioStorageError, validateActor, validateStudioScope, STUDIO_JSON_LIMIT } from '../../../packages/studio-registry/server/document-contract.mjs';
import { createNeonProjectStore } from './neon-project-store.mjs';
import { assertNativeStudioRequest, nativeStudioErrorResponse, studioNativeRuntime } from './studio-native-runtime.mjs';
import { normalizeNativeStudioRequest } from './studio-native-request.mjs';
import { movingSpeechBanksAllowed } from '../../../packages/presentation/contracts/dealer-speech-profile.mjs';
import { SNABB_RESERVED_CODE, createSnabbReservations } from './snabb-reservation.mjs';
import { carryServerOwnedMovingSpeech } from '../../../packages/studio-registry/server/moving-speech-registration.mjs';

const fail = (code, statusCode = 503) => { throw new StudioStorageError(code, statusCode); };
const json = value => Response.json(value, { headers: {
  'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
} });
export async function readStudioDocumentJson(request) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') || '')) fail('studio_json_required', 415);
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > STUDIO_JSON_LIMIT)) fail('studio_invalid_request', /^\d+$/.test(length) ? 413 : 400);
  const reader = request.body?.getReader();
  if (!reader) fail('studio_invalid_request', 400);
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > STUDIO_JSON_LIMIT) { await reader.cancel(); fail('studio_request_too_large', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail('studio_invalid_request', 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('studio_invalid_request', 400);
  return body;
}
function documentSession(session, scope) {
  if (!session || !['admin', 'superadmin'].includes(session.role)) fail('studio_request_rejected', 403);
  const actor = validateActor(session.user);
  if (canonicalStudioJson(validateStudioScope(session.scope)) !== canonicalStudioJson(scope)) fail('studio_scope_mismatch', 403);
  return actor;
}

// These are Studio policy endpoints, not BO reader/staff administration access.
// Exact saved documents only; request drafts never become game policy implicitly.
// movingSpeechDealers(savedProject): the dealers whose moving bank the engine serves (env profiles and the saved
// project's dealers[].movingSpeech, the same list Admin shows); none when absent.
// lobbyMediaAuto (lobbyMediaAutoScheduler, dealer-lobby-media-api.mjs): a dealer that gets its base loop in a save and
// has no lobbymedia gets them after the response; absent, a save does nothing more.
export function createStudioDocumentApi({ repository, authorize, config, validateProjectBindings, gamePolicy, mutationTransaction, movingSpeechDealers = () => [], lobbyMediaAuto, reservations = null } = {}) {
  if (typeof authorize !== 'function' || !config) fail('studio_invalid_configuration');
  const scope = validateStudioScope(config.scope);
  reservations ??= createSnabbReservations({ repository, scope });
  if (!['/api/admin', '/admin-app/api/admin'].includes(config.apiBase)) fail('studio_invalid_configuration');
  config = Object.freeze({ ...config, scope,
    allowedOrigins: Object.freeze([...config.allowedOrigins]), publicHosts: Object.freeze([...config.publicHosts]),
  });
  const base = config.apiBase === '/api/admin' ? '/api' : '/admin-app/api';
  const endpoint = `${base}/project`;
  return Object.freeze({ async handle(request) {
    try {
      request = normalizeNativeStudioRequest(request, config);
      assertNativeStudioRequest(request, config);
      if (new URL(request.url).pathname !== endpoint) fail('studio_document_unknown', 404);
      if (!['GET', 'PUT'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, PUT', 'Cache-Control': 'private, no-store' } });
      const session = await authorize(request), actor = documentSession(session, scope);
      const role = session.role;
      const store = gamePolicy ? gamePolicy.projectStore({ actor }) : createNeonProjectStore({ repository, scope, actor });
      if (request.method === 'GET') return json({ project: await store.load() });
      if (request.headers.get('origin') !== new URL(request.url).origin
        || !['same-origin', 'none'].includes(request.headers.get('sec-fetch-site'))) fail('studio_request_rejected', 403);
      if (typeof mutationTransaction !== 'function') fail('studio_mutation_transaction_required');
      const body = await readStudioDocumentJson(request);
      if (Object.keys(body).sort().join(',') !== ['expectedRevision', 'project'].sort().join(',')) fail('studio_invalid_request', 400);
      // Native policy writes cannot use an unverified old upload/index on disk.
      // The active media adapter must validate exact IDs/families/hash bindings.
      if (typeof validateProjectBindings !== 'function') fail('studio_media_verifier_required');
      await validateProjectBindings(body.project);
      // En dealer som läggs till får inte ha ett id som ett pågående snabbjobb har reserverat (snabb-reservation.mjs).
      // Prövas inne i mutationen, efter spelmotorns kapabilitetskontroll (ingen SQL före den); det sparade projektet
      // läses bara när utkastet innehåller ett reserverat id.
      const assertReservations = async () => {
        const reserved = await reservations.reserved((body.project?.dealers ?? []).map(row => row?.id));
        if (!reserved.size) return;
        const saved = new Set(((await store.load())?.dealers ?? []).map(row => row.id));
        if ([...reserved.keys()].some(id => !saved.has(id))) fail(SNABB_RESERVED_CODE, 409);
      };
      // The bank check is the server's, not only Admin's: the saved project is read only when the draft requests AI
      // speech with a motion reference. Its banks are the saved project's (what Admin shows, document banks
      // included), and an unchanged active profile (Dragan) stays saveable.
      if (!movingSpeechBanksAllowed(body.project, null, [])) {
        const savedProject = await store.load(), banks = movingSpeechDealers(savedProject);
        if (!movingSpeechBanksAllowed(body.project, null, banks) && !movingSpeechBanksAllowed(body.project, savedProject, banks))
          fail('studio_speech_bank_missing', 422);
      }
      // The saved project is read first only when the draft has a dealer with a base loop and no lobbymedia, so the
      // save can tell a dealer that gets its base loop now from one that already had it.
      const before = lobbyMediaAuto?.candidates(body.project).length ? await store.load().catch(() => null) : null;
      const saved = await mutationTransaction(async () => {
        const current = await authorize(request);
        if (documentSession(current,scope) !== actor || current.role !== role) fail('studio_request_rejected',403);
        await assertReservations();
        // Talbanken (dealers[].movingSpeech) är serverägd: utkastet får det sparade värdet tillbaka och en ändring nekas med
        // 409 (bara jobbet talbank skriver fältet, apps/admin/lib/talbank-route.mjs). Läses inne i transaktionen, efter
        // spelmotorns kapabilitetskontroll; en samtidig ny talbank ändrar revisionen, så sparningen nekas då i stället för att
        // skriva över den.
        let project;
        try { project = carryServerOwnedMovingSpeech(body.project, await store.load()); }
        catch (error) { if (error?.code === 'studio_moving_speech_server_owned') fail(error.code, 409); throw error; }
        return store.save(project,body.expectedRevision);
      }, {presentationMutation:{kind:'project',value:body.project}});
      if (before) { try { lobbyMediaAuto.schedule({ request, dealerIds: lobbyMediaAuto.changes(before, saved) }); } catch { /* The save stands. */ } }
      return json({project:saved});
    } catch (error) { return nativeStudioErrorResponse(error); }
  } });
}

export async function handleNativeStudioDocument(request, { lobbyMediaAuto } = {}) {
  try {
    const runtime = await studioNativeRuntime();
    return await createStudioDocumentApi(lobbyMediaAuto ? { ...runtime, lobbyMediaAuto } : runtime).handle(request);
  } catch (error) { return nativeStudioErrorResponse(error); }
}
