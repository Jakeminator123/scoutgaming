// GET /api/media/<sökväg>: läser ur workspace/media med sökvägsskydd, Range för video och rätt Content-Type.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { contentTypeFor, parseRange, resolveExistingMediaPath } from '../../../../lib/coordinates/media.mjs';
import { isLocalRequest } from '../../../../lib/coordinates/local-request.mjs';

export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ path: string[] }> };

async function serve(request: Request, { params }: Params, head: boolean) {
  if (!isLocalRequest(request)) return new Response('Bara lokalt', { status: 403 });
  const segments = (await params).path ?? [];
  const relative = segments.join('/');
  const file = await resolveExistingMediaPath(relative);
  if (!file) return new Response('Finns inte', { status: 404 });
  const info = await stat(file);
  if (!info.isFile()) return new Response('Finns inte', { status: 404 });
  const size = info.size, etag = `"${size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  const headers: Record<string, string> = {
    'content-type': contentTypeFor(file), 'accept-ranges': 'bytes', etag,
    'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff',
  };
  if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const range = parseRange(request.headers.get('range'), size);
  if (range === 'invalid') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${size}` } });
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const length = size ? end - start + 1 : 0;
  Object.assign(headers, { 'content-length': String(length) });
  if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  const status = range ? 206 : 200;
  if (head || !size) return new Response(null, { status, headers });
  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
  return new Response(body, { status, headers });
}

export function GET(request: Request, context: Params) { return serve(request, context, false); }
export function HEAD(request: Request, context: Params) { return serve(request, context, true); }
