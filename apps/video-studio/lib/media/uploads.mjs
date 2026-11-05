// Uppladdning av en mediefil på webben, direkt webbläsare → privat Blob (funktionens gräns på 4,5 MB
// gäller då inte). Två steg, båda med Admin-session som verifieras igen:
//
//   POST /api/media/uploads         {path, sha256, size, contentType}
//     → {key, clientToken, validUntil, exists}: en klienttoken för exakt nyckeln
//       croupier/skapa/media/<sha256>.<ext>, en typ, exakt storlek, ingen överskrivning, 15 minuter.
//       Finns nyckeln redan med samma storlek behövs ingen överföring (exists).
//   POST /api/media/uploads/commit  {path, sha256, size, contentType, measured}
//     → servern läser tillbaka hela filen, kontrollerar storlek, sha256 och de första byten, och
//       skriver posten i medieindexet (etag). Mätningen kommer från webbläsaren (measuredBy: client)
//       tills servern har mätt filen; en post som ffprobe, sharp eller mediabunny (Runway-resultat på
//       webben) redan mätt behåller sin mätning.
//
// Lokalt finns inget av detta: media importeras med npm run media:import (503 upload_web_only). Server only.
import { assertStudioRequest, guardErrorResponse } from '../request-guard.mjs';
import { getStorage } from '../storage/index.mjs';
import { MEDIA_TYPES, maxMediaBytes, mediaExtension, mediaKey } from '../storage/keys.mjs';
import { writeMediaIndexEntries } from '../coordinates/media.mjs';
import { sniffContentType } from '../v3/measure.mjs';

export const UPLOAD_TTL_MS = 15 * 60 * 1000;
const MAX_BODY = 16 * 1024;
const SHA256 = /^[0-9a-f]{64}$/;
const HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
const json = (data, status = 200) => Response.json(data, { status, headers: HEADERS });
const fail = (message, statusCode, code) => { throw Object.assign(new Error(message), { statusCode, code }); };
// Mätningar som servern själv gjort på exakt de byten; en klientmätning ersätter dem aldrig.
const SERVER_MEASURED = new Set(['ffprobe', 'sharp', 'mediabunny']);
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));

/** Kontrollerar {path, sha256, size, contentType} och ger mediepostens nyckel. */
export function uploadTarget(body, allowed = ['path', 'sha256', 'size', 'contentType']) {
  if (!exact(body, allowed)) fail('Okända fält i begäran.', 400, 'upload_invalid');
  const ext = mediaExtension(body.path);
  if (!ext) fail('Sökvägen eller filtypen tas inte emot.', 422, 'upload_path');
  if (body.contentType !== MEDIA_TYPES[ext]) fail(`Filen ska vara ${MEDIA_TYPES[ext]} för .${ext}.`, 422, 'upload_type');
  if (typeof body.sha256 !== 'string' || !SHA256.test(body.sha256)) fail('sha256 saknas eller är ogiltig.', 400, 'upload_sha');
  if (!Number.isSafeInteger(body.size) || body.size < 16) fail('Filen är för liten.', 422, 'upload_size');
  if (body.size > maxMediaBytes(body.contentType)) fail(`Filen är större än ${Math.round(maxMediaBytes(body.contentType) / 1048576)} MB.`, 413, 'upload_size');
  return { path: body.path, sha256: body.sha256, size: body.size, contentType: body.contentType, ext, key: mediaKey(body.sha256, ext) };
}

/** De första byten ska stämma med typen; JSON ska gå att läsa. */
export function assertMediaContent(contentType, head, text) {
  const sniffed = sniffContentType(head);
  const ok = contentType === 'application/json' || contentType === 'model/gltf+json' ? (() => { try { JSON.parse(text ?? ''); return true; } catch { return false; } })()
    : contentType === 'model/gltf-binary' ? Buffer.from(head).subarray(0, 4).toString('latin1') === 'glTF'
      : contentType === 'video/quicktime' || contentType === 'audio/mp4' ? sniffed === 'video/mp4'
        : sniffed === contentType;
  if (!ok) fail(`Filens innehåll är inte ${contentType}.`, 415, 'upload_content');
}

const int = (value, max) => (Number.isSafeInteger(value) && value >= 1 && value <= max ? value : null);
const finite = (value, max) => (Number.isFinite(value) && value > 0 && value <= max ? value : null);
/** Webbläsarens mätning, bara rimliga värden. */
export function clientMeasurement(measured) {
  const m = measured && typeof measured === 'object' && !Array.isArray(measured) ? measured : {};
  const durationMs = finite(m.durationMs, 24 * 60 * 60 * 1000);
  return {
    width: int(m.width, 16384), height: int(m.height, 16384), fps: finite(m.fps, 240), frames: int(m.frames, 10_000_000),
    durationSec: durationMs === null ? null : Math.round(durationMs) / 1000, hasAudio: typeof m.hasAudio === 'boolean' ? m.hasAudio : null,
  };
}

function webStorage(options) {
  const storage = options.storage ?? getStorage({ root: options.root });
  if (storage.mode !== 'blob') fail('Uppladdning finns bara på webben. Lokalt läggs media i workspace/media med npm run media:import.', 503, 'upload_web_only');
  return storage;
}

async function readBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) fail('Begäran är för stor.', 413, 'body_too_large');
  const text = await request.text();
  if (text.length > MAX_BODY) fail('Begäran är för stor.', 413, 'body_too_large');
  try { return JSON.parse(text || '{}'); } catch { fail('Ogiltig JSON.', 400, 'json_invalid'); }
}

export async function prepareUpload(body, options = {}) {
  const storage = webStorage(options), now = options.now ?? Date.now;
  const target = uploadTarget(body);
  const existing = await storage.headMedia(target.key);
  if (existing) {
    if (existing.size !== target.size) fail('En annan fil med samma sha256 finns redan i lagret.', 409, 'upload_conflict');
    return { key: target.key, exists: true, clientToken: null, validUntil: null };
  }
  const validUntil = now() + UPLOAD_TTL_MS;
  const { clientToken } = await storage.uploadGrant({ key: target.key, sha256: target.sha256, size: target.size, contentType: target.contentType, validUntil });
  return { key: target.key, exists: false, clientToken, validUntil };
}

export async function commitUpload(body, options = {}) {
  const storage = webStorage(options), now = options.now ?? (() => Date.now());
  const target = uploadTarget(body, ['path', 'sha256', 'size', 'contentType', 'measured']);
  const { head, text } = await storage.inspectMedia({ key: target.key, sha256: target.sha256, size: target.size, contentType: target.contentType });
  assertMediaContent(target.contentType, head, text);
  const measured = clientMeasurement(body.measured);
  let entry;
  await writeMediaIndexEntries(files => {
    const previous = Object.hasOwn(files, target.path) ? files[target.path] : null;
    if (previous && previous.status === 'ok' && previous.sha256 && previous.sha256 !== target.sha256) {
      fail('Sökvägen pekar redan på en annan fil i lagret. Ladda upp exakt den fil som koordinatfilen anger.', 409, 'upload_path_taken');
    }
    const keep = previous?.sha256 === target.sha256 && SERVER_MEASURED.has(previous.measuredBy);
    entry = {
      ...(keep ? previous : {}),
      sha256: target.sha256, expectedSha256: target.sha256, bytes: target.size,
      ...(keep ? {} : { ...measured, measuredBy: 'client' }),
      source: previous?.source ?? null, status: 'ok', coordinates: Array.isArray(previous?.coordinates) ? previous.coordinates : [],
      contentType: target.contentType, key: target.key, uploadedAt: new Date(now()).toISOString(),
    };
    return { [target.path]: entry };
  }, { storage, now: () => new Date(now()) });
  return { path: target.path, entry };
}

function failure(error) {
  const guarded = guardErrorResponse(error);
  if (guarded) return guarded;
  const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
  return json(status === 500 ? { error: 'Internt fel', code: 'server_error' } : { error: error.message, code: error.code ?? 'error' }, status);
}

export async function handleUploadPrepare(request, options = {}) {
  try {
    await assertStudioRequest(request, { write: true, env: options.env, session: options.session });
    return json(await prepareUpload(await readBody(request), options));
  } catch (error) { return failure(error); }
}

export async function handleUploadCommit(request, options = {}) {
  try {
    await assertStudioRequest(request, { write: true, env: options.env, session: options.session });
    return json(await commitUpload(await readBody(request), options), 201);
  } catch (error) { return failure(error); }
}
