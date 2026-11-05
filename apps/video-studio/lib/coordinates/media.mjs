// Mediefiler och medieindexet. Lokalt ligger de under apps/video-studio/workspace/media (gitignorerat);
// på Vercel i privat Blob under croupier/skapa/media/ (lib/storage). Bara servern läser här.
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { isSafeMediaPath } from './validate.mjs';
import { studioRoot } from '../platform.mjs';
import { getStorage } from '../storage/index.mjs';
import { MEDIA_INDEX_KEY } from '../storage/keys.mjs';

// Ingen SVG: från studions egen origin kan en SVG bära skript (samma regel som lagrets MEDIA_TYPES);
// en .svg serveras som application/octet-stream med nosniff och renderas aldrig.
export const CONTENT_TYPES = Object.freeze({
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.json': 'application/json', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
});
export function contentTypeFor(path) { return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'; }

export function mediaBase(root) { return join(resolve(root ?? studioRoot()), 'workspace', 'media'); }

/** Sökvägsskydd: avvisar '..', bakåtsnedstreck, absoluta sökvägar, dolda delar och allt utanför basen. */
export function resolveMediaPath(relative, { root } = {}) {
  if (!isSafeMediaPath(relative)) return null;
  const base = mediaBase(root);
  const file = resolve(base, ...relative.split('/'));
  return file.startsWith(base + sep) ? file : null;
}

/** Som resolveMediaPath, men följer också länkar och kräver att målet ligger kvar i basen. */
export async function resolveExistingMediaPath(relative, { root } = {}) {
  const file = resolveMediaPath(relative, { root });
  if (!file) return null;
  try {
    const [real, base] = await Promise.all([realpath(file), realpath(mediaBase(root))]);
    return real.startsWith(base + sep) ? real : null;
  } catch { return null; }
}

/** Range-huvudet "bytes=a-b" → {start, end} eller null (hela filen) eller 'invalid'. Bara ett intervall. */
export function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return 'invalid';
  let start, end;
  if (!match[1]) { const suffix = Number(match[2]); if (!suffix) return 'invalid'; start = Math.max(0, size - suffix); end = size - 1; }
  else { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1; }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return 'invalid';
  return { start, end };
}

/** Svaret för en fil på disk: rätt typ, ETag, If-None-Match, ett Range-intervall och HEAD. */
export function fileResponse(request, { file, size, contentType, etag, head = false }) {
  const headers = {
    'content-type': contentType, 'accept-ranges': 'bytes', etag,
    'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin',
  };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const range = parseRange(request.headers.get('range'), size);
  if (range === 'invalid') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${size}` } });
  const { start, end } = range ?? { start: 0, end: size - 1 };
  headers['content-length'] = String(size ? end - start + 1 : 0);
  if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  const status = range ? 206 : 200;
  if (head || !size) return new Response(null, { status, headers });
  return new Response(Readable.toWeb(createReadStream(file, { start, end })), { status, headers });
}

const notFound = () => new Response('Finns inte', { status: 404, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

/** Lokalt: workspace/media/<sökväg> med sökvägsskydd (som studion alltid har gjort). */
export async function serveLocalMedia(request, relative, { root, head = false } = {}) {
  const file = await resolveExistingMediaPath(relative, { root });
  if (!file) return notFound();
  const info = await stat(file);
  if (!info.isFile()) return notFound();
  const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  return fileResponse(request, { file, size: info.size, contentType: contentTypeFor(file), etag, head });
}

/** GET/HEAD /api/media/<sökväg>: ur lagret (lokalt workspace/media, på Vercel Blob via indexet). */
export async function serveMedia(request, relative, { root, storage, head = false } = {}) {
  if (!isSafeMediaPath(relative)) return notFound();
  return (storage ?? getStorage({ root })).serveMedia(request, relative, { head });
}

/** Medieindexet (logisk sökväg → sha256, storlek, mått), eller null när det saknas eller är trasigt. */
export async function readMediaIndex({ root, storage } = {}) {
  try {
    const entry = await (storage ?? getStorage({ root })).readJson(MEDIA_INDEX_KEY);
    return entry && !entry.invalid && entry.value && typeof entry.value === 'object' ? entry.value : null;
  } catch { return null; }
}

/**
 * Lägger poster i medieindexet med optimistisk låsning (etag), högst tre försök vid krock.
 * `entries` är { <logisk sökväg>: <post> } eller en funktion av indexets nuvarande filer som ger
 * dem (och får kasta, t.ex. 409); andra poster lämnas orörda.
 */
export async function writeMediaIndexEntries(entries, { root, storage, now = () => new Date() } = {}) {
  const store = storage ?? getStorage({ root });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await store.readJson(MEDIA_INDEX_KEY);
    if (current?.invalid) throw Object.assign(new Error('Medieindexet är skadat.'), { statusCode: 503, code: 'media_index_invalid' });
    const base = current?.value && typeof current.value === 'object' && current.value.files && typeof current.value.files === 'object'
      ? current.value : { schemaVersion: 1, generatedAt: null, files: {} };
    const added = typeof entries === 'function' ? entries(base.files) : entries;
    const next = { ...base, schemaVersion: 1, generatedAt: now().toISOString(), files: { ...base.files, ...added } };
    try {
      const written = await store.writeJson(MEDIA_INDEX_KEY, next, current ? { ifMatch: current.etag } : { create: true });
      store.invalidateIndex?.();
      return { index: next, etag: written.etag };
    } catch (cause) { if (cause?.statusCode !== 409 || attempt === 2) throw cause; }
  }
  return null;
}

/** Datorns workspace/media/index.json direkt ur filen (scripts/push-media.mjs läser den oavsett läge). */
export async function readLocalMediaIndexFile({ root } = {}) {
  try { return JSON.parse(await readFile(join(mediaBase(root), 'index.json'), 'utf8')); } catch { return null; }
}
