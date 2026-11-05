// GET /api/export/files/<sökväg>: filer ur workspace/exports med skydd mot path traversal.
// Bara kända mappar (<ÅÅÅÅ-MM-DD>, lobbymedia, environment, jobs) och kända filtyper; inga dolda
// delar, inga '..', inga bakåtsnedstreck och inga halvfärdiga filer. Den verkliga sökvägen (länkar
// följda) måste ligga kvar under workspace/exports. Server only.
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { parseRange } from '../coordinates/media.mjs';

export const EXPORT_FILE_TYPES = Object.freeze({
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
});
const TOP = /^(?:\d{4}-\d{2}-\d{2}|lobbymedia|environment|jobs)$/;
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;

export const exportsBase = root => join(resolve(root), 'workspace', 'exports');

const inside = (base, target) => { const rel = relative(base, target); return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel); };

/** Sökvägens delar (redan avkodade) → absolut fil under workspace/exports, eller null. Ren funktion. */
export function exportFilePath(root, segments) {
  if (!Array.isArray(segments) || segments.length < 2 || segments.length > 4) return null;
  for (const part of segments) {
    if (typeof part !== 'string' || !SEGMENT.test(part) || part.includes('..') || /\.(?:tmp|part)(?:\.|$)/i.test(part)) return null;
  }
  if (!TOP.test(segments[0])) return null;
  if (!EXPORT_FILE_TYPES[extname(segments.at(-1)).toLowerCase()]) return null;
  const base = exportsBase(root), file = resolve(base, ...segments);
  return inside(base, file) ? file : null;
}

/** Som exportFilePath, men filen ska finnas och dess verkliga sökväg ligga kvar i basen. */
export async function resolveExportFile(root, segments) {
  const file = exportFilePath(root, segments);
  if (!file) return null;
  try {
    const [real, base] = await Promise.all([realpath(file), realpath(exportsBase(root))]);
    if (!inside(base, real)) return null;
    const info = await stat(real);
    return info.isFile() ? { file: real, size: info.size, mtimeMs: info.mtimeMs, contentType: EXPORT_FILE_TYPES[extname(real).toLowerCase()] } : null;
  } catch { return null; }
}

/** Svaret för en fil, med Range (ett intervall), ETag och HEAD. */
export async function serveExportFile(root, segments, request, { head = false } = {}) {
  const found = await resolveExportFile(root, segments);
  if (!found) return new Response('Finns inte', { status: 404, headers: { 'cache-control': 'no-store' } });
  const { file, size, mtimeMs, contentType } = found;
  const etag = `"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
  const headers = { 'content-type': contentType, 'accept-ranges': 'bytes', etag, 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff' };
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
