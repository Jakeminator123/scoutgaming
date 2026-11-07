// Scenloggen (scenkontrollen, components/admin/scene-check.mjs): en rad per körning på scenens sida, med datum, fönstrens
// mått, fynden och åtgärden. GET och POST /admin-app/api/scene-log/<scen-id>, bara för nivå 1 (admin och superadmin).
// Raderna ligger i privat Blob under croupier/scenlogg/<scen-id>.json, utanför produktens mediakontrakt
// (validatePrivateMedia godtar bara croupier/media/): ingen ny tabell, och projektet ändras inte av en kontroll.
// Högst SCENE_LOG_LIMIT rader per scen; de äldsta faller bort. Två samtidiga körningar kan tappa den ena raden
// (Blob har ingen jämförande skrivning); loggen är en historik för människor, inget kvitto. Server only.
import { canonicalStudioJson, StudioStorageError, validateStudioScope } from '../../../packages/studio-registry/server/document-contract.mjs';
import { LANE_ID } from '../../../packages/presentation/contracts/studio-model.mjs';
import { SCENE_LOG_LIMIT, validateSceneLogEntry } from '../components/admin/scene-log.mjs';
import { assertNativeStudioRequest, nativeStudioErrorResponse, studioNativeRuntime } from './studio-native-runtime.mjs';
import { normalizeNativeStudioRequest } from './studio-native-request.mjs';
import { readStudioDocumentJson } from './studio-document-api.mjs';

export const SCENE_LOG_PREFIX = 'croupier/scenlogg/';
const FILE_SCHEMA = 'scenlogg-fil/1';
const fail = (code, status = 403) => { throw new StudioStorageError(code, status); };
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
export const sceneLogKey = sceneId => { if (typeof sceneId !== 'string' || !LANE_ID.test(sceneId)) fail('studio_scene_unknown', 404); return `${SCENE_LOG_PREFIX}${sceneId}.json`; };

async function text(stream, limit = 256 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of stream) { size += chunk.byteLength; if (size > limit) return null; chunks.push(Buffer.from(chunk)); }
  return Buffer.concat(chunks).toString('utf8');
}

/** Loggfilen i privat Blob: read(sceneId) ger raderna (äldst först), append lägger till en och svarar med alla. */
export function createSceneLogStore({ env = process.env, client = () => import('@vercel/blob'), timeoutMs = 15_000 } = {}) {
  let sdk = null;
  const blob = async () => (sdk ??= await client());
  const token = () => { const value = env.BLOB_READ_WRITE_TOKEN?.trim(); if (!value) fail('studio_scene_log_unavailable', 503); return value; };
  async function read(sceneId) {
    const key = sceneLogKey(sceneId), secret = token(), sdkModule = await blob();
    let result;
    try { result = await sdkModule.get(key, { access: 'private', token: secret, useCache: false, abortSignal: AbortSignal.timeout(timeoutMs) }); }
    catch (cause) { if (typeof sdkModule.BlobNotFoundError === 'function' && cause instanceof sdkModule.BlobNotFoundError) return []; fail('studio_scene_log_unavailable', 503); }
    if (!result) return [];
    if (result.statusCode !== 200 || !result.stream) fail('studio_scene_log_unavailable', 503);
    let value = null;
    try { const body = await text(result.stream); value = body === null ? null : JSON.parse(body); } catch { value = null; }
    // En oläsbar fil börjar om: loggen är historik, inget som spelet läser.
    if (value?.schema !== FILE_SCHEMA || value.sceneId !== sceneId || !Array.isArray(value.entries)) return [];
    return value.entries.filter(row => { try { const { at, ...entry } = row; return typeof at === 'string' && !Number.isNaN(Date.parse(at)) && validateSceneLogEntry(entry); } catch { return false; } });
  }
  return Object.freeze({
    read,
    async append(sceneId, row) {
      const entries = [...await read(sceneId), row].slice(-SCENE_LOG_LIMIT), key = sceneLogKey(sceneId), secret = token(), sdkModule = await blob();
      try {
        await sdkModule.put(key, `${JSON.stringify({ schema: FILE_SCHEMA, sceneId, entries })}\n`, { access: 'private', token: secret, addRandomSuffix: false, allowOverwrite: true,
          contentType: 'application/json', cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(timeoutMs) });
      } catch { fail('studio_scene_log_unavailable', 503); }
      return entries;
    },
  });
}

/** API:t för scenloggen. store: createSceneLogStore (utbytbar i prov). Scenen måste finnas i det sparade projektet. */
export function createSceneLogApi({ repository, authorize, config }, { store = createSceneLogStore(), now = () => new Date() } = {}) {
  if (typeof authorize !== 'function' || !repository || !config || !['/api/admin', '/admin-app/api/admin'].includes(config.apiBase)) fail('studio_invalid_configuration', 503);
  const scope = validateStudioScope(config.scope), base = config.apiBase === '/api/admin' ? '/api' : '/admin-app/api';
  async function principal(request) {
    const session = await authorize(request);
    if (!session || !['admin', 'superadmin'].includes(session.role)
      || canonicalStudioJson(validateStudioScope(session.scope)) !== canonicalStudioJson(scope)) fail('studio_request_rejected');
  }
  return { async handle(request) {
    try {
      request = normalizeNativeStudioRequest(request, config); assertNativeStudioRequest(request, config);
      const url = new URL(request.url), prefix = `${base}/scene-log/`;
      if (!url.pathname.startsWith(prefix)) fail('studio_scene_unknown', 404);
      const sceneId = url.pathname.slice(prefix.length);
      sceneLogKey(sceneId);
      if (!['GET', 'POST'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, POST', 'Cache-Control': 'private, no-store' } });
      await principal(request);
      const saved = await repository.readDocument('project');
      if (!(saved?.value?.lanes ?? []).some(lane => lane.id === sceneId)) fail('studio_scene_unknown', 404);
      request.signal.throwIfAborted();
      if (request.method === 'GET') return json({ entries: (await store.read(sceneId)).reverse() });
      if (request.headers.get('origin') !== url.origin || !['same-origin', 'none'].includes(request.headers.get('sec-fetch-site'))) fail('studio_request_rejected');
      const body = await readStudioDocumentJson(request);
      if (!body || typeof body !== 'object' || Object.keys(body).join(',') !== 'entry') fail('studio_invalid_request', 400);
      let entry;
      try { entry = validateSceneLogEntry(body.entry); } catch { fail('studio_invalid_request', 400); }
      const row = { at: now().toISOString(), ...entry };
      const entries = await store.append(sceneId, row);
      return json({ entry: row, entries: [...entries].reverse() }, 201);
    } catch (error) { return nativeStudioErrorResponse(error); }
  } };
}

export async function handleSceneLog(request) {
  try { return await createSceneLogApi(await studioNativeRuntime()).handle(request); }
  catch (error) { return nativeStudioErrorResponse(error); }
}
