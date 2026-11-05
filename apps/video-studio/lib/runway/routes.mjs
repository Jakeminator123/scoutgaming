// Request handling for app/api/runway/**. Server only. The route files are thin
// wrappers so that this logic is tested with plain Request objects.
//
// Every route answers only when both the Host header and the client address are
// 127.0.0.1 or localhost. Next sets x-forwarded-for from the socket address
// (base-server.js: `x-forwarded-for ??= socket.remoteAddress`); because `??=` keeps a
// header a client sent itself, the real guarantee is that the server listens on
// 127.0.0.1 only (`next dev/start --hostname 127.0.0.1`). Writes also refuse other
// origins (a page elsewhere in the same browser), and paid submits need the exact
// requestSha256 of request.json.
import { RunwayError } from '../../../studio/lib/runway-client.mjs';
import { StudioRunwayError } from './errors.mjs';
import { defaultStudio } from './jobs.mjs';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost']);
const HEADERS = Object.freeze({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
const MAX_BODY = 256 * 1024;

const refuse = (message = 'Endast lokalt (127.0.0.1).') => { throw new StudioRunwayError(message, 403, 'local_only'); };

export function assertLocalRequest(request, { write = false } = {}) {
  const host = request.headers.get('host');
  let hostname;
  try { hostname = new URL(`http://${host}`).hostname; } catch { refuse(); }
  if (!host || !LOCAL_HOSTS.has(hostname)) refuse();
  const forwarded = request.headers.get('x-forwarded-for');
  if (!forwarded || !forwarded.split(',').map(part => part.trim()).every(address => LOCAL_ADDRESSES.has(address))) refuse();
  let url;
  try { url = new URL(request.url); } catch { refuse(); }
  if (!LOCAL_HOSTS.has(url.hostname) && url.hostname !== '[::1]') refuse();
  if (request.headers.get('sec-fetch-site') === 'cross-site') refuse('Begäran måste komma från studion.');
  const origin = request.headers.get('origin');
  if (origin !== null) {
    let from;
    try { from = new URL(origin); } catch { refuse('Begäran måste komma från studion.'); }
    if (from.host !== host || from.protocol !== 'http:') refuse('Begäran måste komma från studion.');
  }
  if (write && request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new StudioRunwayError('JSON krävs.', 415, 'json_required');
  }
}

async function readJsonBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new StudioRunwayError('Begäran är för stor.', 413, 'body_too_large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new StudioRunwayError('Begäran är för stor.', 413, 'body_too_large');
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new StudioRunwayError('Ogiltig JSON.', 400, 'json_invalid'); }
}

export const json = (data, status = 200) => Response.json(data, { status, headers: HEADERS });

export function errorResponse(error) {
  if (error instanceof StudioRunwayError || error instanceof RunwayError) {
    const status = Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    return json({ error: error.message, code: error.code ?? 'error' }, status);
  }
  // Unknown errors may carry file system paths or provider text: say nothing specific.
  return json({ error: 'Ett lokalt serverfel uppstod.', code: 'server_error' }, 500);
}

const handle = async (request, { write = false } = {}, fn) => {
  try { assertLocalRequest(request, { write }); return await fn(); }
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
export const handleSubmit = (request, id, studio = defaultStudio()) => handle(request, { write: true }, async () => json(await studio.submit(id, await readJsonBody(request))));
export const handleLinkTask = (request, id, studio = defaultStudio()) => handle(request, { write: true }, async () => json(await studio.linkTask(id, await readJsonBody(request))));
export const handleUse = (request, id, studio = defaultStudio()) => handle(request, { write: true }, async () => json(await studio.use(id, await readJsonBody(request)), 201));
