// Begäranshantering för app/api/coordinates/** och app/api/media/**. Route-filerna är tunna omslag, så
// att logiken prövas med vanliga Request-objekt och ett fejkat lager. Server only.
//   GET /api/coordinates/<typ>          alla filer av en typ, med etag och källa per fil
//   GET /api/coordinates/<typ>/<id>     en fil; etag i ETag-huvudet och i svaret
//   PUT /api/coordinates/<typ>/<id>     validera och spara; If-Match krävs på webben, krock 409
//   GET/HEAD /api/media/<sökväg>        ur lagret med Range (lokalt workspace/media, på webben Blob)
import { runsOnVercel } from '../platform.mjs';
import { assertStudioRequest, guardErrorResponse } from '../request-guard.mjs';
import { serveMedia } from './media.mjs';
import { listCoordinates, readCoordinateEntry, saveCoordinateEntry } from './store.mjs';
import { KINDS, isValidId, kindFromSegment } from './validate.mjs';

const MAX_BYTES = 2_000_000;
const HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { ...HEADERS, ...headers } });

function failure(error) {
  const guarded = guardErrorResponse(error);
  if (guarded) return guarded;
  const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
  // Fel med status kommer från studions egna moduler och har svensk text; allt annat säger inget specifikt.
  return json({ error: status === 500 ? 'Internt fel' : error.message, ...(status !== 500 && error?.code ? { code: error.code } : {}) }, status);
}

function target(segment, id) {
  const kind = kindFromSegment(segment);
  if (!kind) return { error: json({ error: 'Okänd typ', kinds: Object.values(KINDS) }, 404) };
  if (id !== undefined && !isValidId(id)) return { error: json({ error: 'Ogiltigt id' }, 400) };
  return { kind, id };
}

export async function handleCoordinateList(request, segment, options = {}) {
  try {
    await assertStudioRequest(request, { env: options.env, session: options.session });
    const t = target(segment);
    if (t.error) return t.error;
    return json({ kind: KINDS[t.kind], items: await listCoordinates(t.kind, options) });
  } catch (error) { return failure(error); }
}

export async function handleCoordinateGet(request, segment, id, options = {}) {
  try {
    await assertStudioRequest(request, { env: options.env, session: options.session });
    const t = target(segment, id);
    if (t.error) return t.error;
    const entry = await readCoordinateEntry(t.kind, t.id, options);
    return json({ doc: entry.doc, etag: entry.etag, source: entry.source }, 200, { etag: entry.etag });
  } catch (error) { return failure(error); }
}

export async function handleCoordinatePut(request, segment, id, options = {}) {
  try {
    await assertStudioRequest(request, { write: true, env: options.env, session: options.session });
    const t = target(segment, id);
    if (t.error) return t.error;
    if (!(request.headers.get('content-type') ?? '').includes('application/json')) return json({ error: 'Skicka application/json' }, 415);
    const text = await request.text();
    if (Buffer.byteLength(text) > MAX_BYTES) return json({ error: 'För stor fil' }, 413);
    let doc;
    try { doc = JSON.parse(text); } catch { return json({ error: 'Ogiltig JSON' }, 400); }
    const saved = await saveCoordinateEntry(t.kind, t.id, doc, { ...options, ifMatch: request.headers.get('if-match') });
    return json({ doc: saved.doc, etag: saved.etag }, 200, { etag: saved.etag });
  } catch (error) { return failure(error); }
}

const ETAG_SHA = /^"sha256-([0-9a-f]{12})[0-9a-f]{52}"$/;
/**
 * En loggrad per mediesvar, för Vercels funktionsloggar: metod, status (och 304/206/200/4xx/5xx),
 * millisekunder tills svaret var klart att skicka (en ström kan pågå längre), sha256-prefixet ur
 * ETag och om begäran hade Range. Inga huvuden, kakor, frågesträngar eller sökvägar.
 */
export function mediaLogLine(request, response, ms, { head = false } = {}) {
  const status = response.status;
  const kind = [200, 206, 304].includes(status) ? String(status) : `${Math.floor(status / 100)}xx`;
  const sha = ETAG_SHA.exec(response.headers.get('etag') ?? '')?.[1] ?? null;
  return JSON.stringify({ event: 'skapa_media', method: head ? 'HEAD' : 'GET', status, kind, ms: Math.max(0, Math.round(ms)), sha, range: request.headers.has('range') });
}

async function mediaResponse(request, segments, { head, ...options }) {
  try {
    await assertStudioRequest(request, { env: options.env, session: options.session });
    const relative = (Array.isArray(segments) ? segments : []).join('/');
    return await serveMedia(request, relative, { ...options, head });
  } catch (error) {
    const guarded = guardErrorResponse(error);
    if (guarded) return guarded;
    return new Response('Mediefilen kunde inte läsas', { status: 503, headers: HEADERS });
  }
}

/** GET/HEAD /api/media/<sökväg>. På Vercel skrivs en loggrad per svar (mediaLogLine); `log` byts i prov. */
export async function handleMedia(request, segments, { head = false, log, now = () => performance.now(), ...options } = {}) {
  const started = now();
  const response = await mediaResponse(request, segments, { ...options, head });
  const write = log ?? (runsOnVercel(options.env ?? process.env) ? line => console.log(line) : null);
  if (write) { try { write(mediaLogLine(request, response, now() - started, { head })); } catch {} }
  return response;
}
