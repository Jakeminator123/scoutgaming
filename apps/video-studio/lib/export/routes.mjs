// Begäranshantering för app/api/export/**. Route-filerna är tunna omslag, så att logiken prövas med
// vanliga Request-objekt. Lokalt svarar allt bara på 127.0.0.1 (lib/request-guard.mjs); POST kräver
// dessutom JSON. På webben (/skapa) finns ingen serverexport: headless Chromium och ffmpeg kör bara
// på datorn, så varje route svarar 503 export_server_unavailable efter skyddet. Sidan /export
// exporterar där i stället i webbläsaren (app/export/web-export-panel.tsx), utan de här routerna och
// med lagrets vanliga uppladdning. Server only.
import { assertLocalFeature, assertStudioRequest, guardErrorResponse } from '../request-guard.mjs';
import { studioRoot } from '../platform.mjs';
import { serveExportFile } from './files.mjs';
import { currentExportJob, getExportJob, listExports, listLobbyMedia, startExportJob, validateExportRequest } from './jobs.mjs';

const HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
const MAX_BODY = 16 * 1024;
export const EXPORT_WEB_MESSAGE = 'Serverexporten (Chromium och ffmpeg) finns bara i den lokala studion. På webben exporterar sidan Exportera video i webbläsaren.';
const json = (data, status = 200) => Response.json(data, { status, headers: HEADERS });

function errorResponse(error) {
  const guarded = guardErrorResponse(error);
  if (guarded) return guarded;
  const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
  if (status === 500 && !error?.code) return json({ error: 'Ett lokalt serverfel uppstod.', code: 'server_error' }, 500);
  return json({ error: String(error.message).slice(0, 600), code: error.code ?? 'error' }, status);
}

async function guard(request, { write = false } = {}) {
  await assertStudioRequest(request, { write });
  assertLocalFeature('export_server_unavailable', EXPORT_WEB_MESSAGE);
}

/** Studions egen port ur Host-huvudet (redan kontrollerat som lokalt). */
export function studioPort(request) {
  try { const url = new URL(`http://${request.headers.get('host')}`); return Number(url.port || 80); } catch { return null; }
}

async function readBody(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw Object.assign(new Error('JSON krävs.'), { statusCode: 415, code: 'json_required' });
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw Object.assign(new Error('Begäran är för stor.'), { statusCode: 413, code: 'body_too_large' });
  const text = await request.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error('Begäran är för stor.'), { statusCode: 413, code: 'body_too_large' });
  try { return JSON.parse(text || '{}'); } catch { throw Object.assign(new Error('Ogiltig JSON.'), { statusCode: 400, code: 'json_invalid' }); }
}

/** GET /api/export: pågående jobb, tidigare exporter och lobbymedia. */
export async function handleExportList(request, { root } = {}) {
  try { await guard(request); root ??= studioRoot(); return json({ job: currentExportJob(), exports: await listExports(root), lobbyMedia: await listLobbyMedia(root) }); }
  catch (error) { return errorResponse(error); }
}

/** POST /api/export {scene, view, from?, to?, half?, lobbyMedia?, environmentStill?}: startar ett jobb. */
export async function handleStartExport(request, { root, start = startExportJob } = {}) {
  try {
    await guard(request, { write: true });
    const exportRequest = validateExportRequest(await readBody(request));
    const port = studioPort(request);
    return json({ job: await start({ root: root ?? studioRoot(), request: exportRequest, port }) }, 202);
  } catch (error) { return errorResponse(error); }
}

/** GET /api/export/<jobb>: förloppet i rutor. */
export async function handleExportJob(request, id, { root } = {}) {
  try { await guard(request); return json({ job: await getExportJob(root ?? studioRoot(), id) }); }
  catch (error) { return errorResponse(error); }
}

/** GET/HEAD /api/export/files/<sökväg>: en fil ur workspace/exports, med Range. */
export async function handleExportFile(request, segments, { root, head = false } = {}) {
  try { await guard(request); return await serveExportFile(root ?? studioRoot(), segments, request, { head }); }
  catch (error) { return errorResponse(error); }
}
