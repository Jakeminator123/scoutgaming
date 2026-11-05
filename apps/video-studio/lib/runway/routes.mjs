// Request handling for app/api/runway/**. Server only. The route files are thin
// wrappers so that this logic is tested with plain Request objects.
//
// Locally every route answers only when both the Host header and the client address are
// 127.0.0.1 or localhost (assertLocalRequest in lib/request-guard.mjs). Writes also refuse other
// origins (a page elsewhere in the same browser), and paid submits need the exact requestSha256
// of request.json. On Vercel (/skapa) the journal and the paid calls do not exist yet: after the
// Admin session and origin checks every route answers 503 runway_unavailable (PR 2 moves the
// journal to Blob).
import { RunwayError } from '../../../studio/lib/runway-client.mjs';
import { assertLocalFeature, assertLocalRequest, assertStudioRequest, guardErrorResponse } from '../request-guard.mjs';
import { StudioRunwayError } from './errors.mjs';
import { defaultStudio } from './jobs.mjs';

export { assertLocalRequest };
const HEADERS = Object.freeze({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
const MAX_BODY = 256 * 1024;
export const RUNWAY_WEB_MESSAGE = 'Generering med Runway finns bara i den lokala studion än så länge.';

async function readJsonBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new StudioRunwayError('Begäran är för stor.', 413, 'body_too_large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new StudioRunwayError('Begäran är för stor.', 413, 'body_too_large');
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new StudioRunwayError('Ogiltig JSON.', 400, 'json_invalid'); }
}

export const json = (data, status = 200) => Response.json(data, { status, headers: HEADERS });

export function errorResponse(error) {
  const guarded = guardErrorResponse(error);
  if (guarded) return guarded;
  if (error instanceof StudioRunwayError || error instanceof RunwayError) {
    const status = Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    return json({ error: error.message, code: error.code ?? 'error' }, status);
  }
  // Unknown errors may carry file system paths or provider text: say nothing specific.
  return json({ error: 'Ett lokalt serverfel uppstod.', code: 'server_error' }, 500);
}

/** Lokalt Runways egen regel; på webben sessionen och ursprunget, sedan 503 tills journalen finns i Blob. */
export async function guardRunway(request, { write = false, paid = false } = {}) {
  await assertStudioRequest(request, { write, paid, local: 'runway' });
  assertLocalFeature('runway_unavailable', RUNWAY_WEB_MESSAGE);
}

const handle = async (request, { write = false, paid = false } = {}, fn) => {
  try { await guardRunway(request, { write, paid }); return await fn(); }
  catch (error) { return errorResponse(error); }
};

export const handleStatus = (request, studio = defaultStudio()) => handle(request, {}, async () => json(studio.status()));
export const handleReferences = (request, studio = defaultStudio()) => handle(request, {}, async () => json(await studio.references()));
export const handlePlan = (request, studio = defaultStudio()) => handle(request, { write: true }, async () => json(await studio.plan(await readJsonBody(request)), 201));
export const handleJobs = (request, studio = defaultStudio()) => handle(request, {}, async () => json({ jobs: await studio.list() }));
export const handleJob = (request, id, studio = defaultStudio()) => handle(request, {}, async () => {
  const poll = new URL(request.url).searchParams.get('poll') !== '0';
  return json(await studio.get(id, { poll }));
});
export const handleSubmit = (request, id, studio = defaultStudio()) => handle(request, { write: true, paid: true }, async () => json(await studio.submit(id, await readJsonBody(request))));
export const handleLinkTask = (request, id, studio = defaultStudio()) => handle(request, { write: true }, async () => json(await studio.linkTask(id, await readJsonBody(request))));
export const handleUse = (request, id, studio = defaultStudio()) => handle(request, { write: true }, async () => json(await studio.use(id, await readJsonBody(request)), 201));
