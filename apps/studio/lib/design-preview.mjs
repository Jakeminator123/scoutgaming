import {studioRoots} from './studio-roots.mjs';
import { lstat, realpath } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { parseByteRange } from './preview-files.mjs';
import { isDesignPreviewPage, designPreviewReturnTo } from './design-preview-paths.mjs';
import { adminDocumentHref } from '../../../packages/navigation/admin-workspace-routes.mjs';
import { revalidatePrivateMedia } from '../../../packages/studio-registry/server/private-media-revalidation.mjs';
import { restoreLobbyConditional } from './lobby-conditional-request.mjs';

const labRoot = studioRoots().appRoot;
export const designPreviewDirectory = resolve(labRoot, 'design-preview-build');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.woff2': 'font/woff2' };
export function designPreviewFile(segments = []) {
  if (!Array.isArray(segments) || segments.length > 8
    || segments.some(part => typeof part !== 'string' || !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(part) || part.includes('..'))) return null;
  const path = segments.join('/');
  if (isDesignPreviewPage(path)) return 'admin/index.html';
  if (path === 'lobby') return 'lobby/index.html';
  if (segments[0] !== '_assets' || !['admin', 'lobby', 'fonts'].includes(segments[1]) || segments.length < 3) return null;
  const file = segments.slice(1).join('/');
  return types[extname(file)] && extname(file) !== '.html' ? file : null;
}
// The public build contains only the lobby UI. Never expose the admin bundle,
// its catalog or arbitrary files through this independent address.
export function publicLobbyFile(segments = []) {
  if (!Array.isArray(segments)) return null;
  if (!segments.length) return 'public-lobby/index.html';
  if (segments[0] !== '_assets' || !['lobby', 'fonts'].includes(segments[1])) return null;
  const file = designPreviewFile(segments);
  return file?.startsWith('lobby/') ? 'public-lobby/' + file.slice(6) : file;
}
export const designPreviewHeaders = Object.freeze({
  'Cache-Control': 'private, no-store', 'Vary': 'Cookie', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; frame-src 'none'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'",
});
// Staff imports use the existing short-lived, path-bound private Blob grant.
const adminDocumentHeaders = Object.freeze({ ...designPreviewHeaders,
  'Content-Security-Policy': designPreviewHeaders['Content-Security-Policy']
    .replace("connect-src 'self'", "connect-src 'self' https://vercel.com/api/blob https://vercel.com/api/blob/")
    .replace("frame-src 'none'", "frame-src 'self'") });
// Only the public lobby document embeds the existing D-ID avatar. Assets and
// staff documents keep their own policies; no wildcard network access is added.
const publicLobbyDocumentHeaders = Object.freeze({ ...designPreviewHeaders,
  'Content-Security-Policy': designPreviewHeaders['Content-Security-Policy']
    .replace("connect-src 'self'", "connect-src 'self' https://api.d-id.com")
    .replace("media-src 'self' blob:", "media-src 'self' blob: https://agents-results.d-id.com") });
// Dealer cards replay the same lobbymedia stills and idle loops (each portrait
// about every 45 s). Only these media files may stay in the viewer's own browser.
// File names are not content-hashed: keep the lifetime short, never immutable,
// and keep `private` so shared caches never store them.
const lobbyMediaHeaders = Object.freeze({ ...designPreviewHeaders, 'Cache-Control': 'private, max-age=3600' });
const lobbyMediaFile = path => /^(?:public-)?lobby\/(?:images|videos)\/.+\.(?:png|jpe?g|webp|mp4)$/.test(path ?? '');
// Chrome fetches <video> as `Range: bytes=0-` and only stores a 206 with a
// strong validator. The ETag hashes the bytes (deploys may normalise mtimes);
// the digest is computed once per file path, size and mtime.
const mediaTags = new Map();
function mediaValidators(file, info) {
  const version = `${info.size}:${info.mtimeMs}`;
  let entry = mediaTags.get(file);
  if (entry?.version !== version) {
    const tag = (async () => {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(file)) hash.update(chunk);
      return `"${hash.digest('base64url')}"`;
    })();
    entry = { version, tag };
    mediaTags.set(file, entry);
    tag.catch(() => { if (mediaTags.get(file)?.tag === tag) mediaTags.delete(file); });
  }
  return entry.tag.then(ETag => ({ ETag, 'Last-Modified': info.mtime.toUTCString() }));
}
const noneMatch = (header, tag) => header?.split(',').some(value => ['*', tag].includes(value.trim().replace(/^W\//, ''))) ?? false;

// Called only for an already validated file and, on Admin, after authorization.
// The reader must reject non-public registrations: null means unregistered.
// A registered but unreadable object must never revive
// the old build's bytes. Keep the browser URL and the original origin checks.
async function readLobbyMedia(request, path, readMedia) {
  if (!lobbyMediaFile(path) || !readMedia) return null;
  const alias = '/media/site/runtime/' + path.replace(/^public-/, '');
  const unavailable = () => new Response(null, { status: 503, headers: designPreviewHeaders });
  try {
    // If-None-Match precedes Range, including an unsatisfiable range. Verify the
    // whole object first; only a changed representation needs the range lookup.
    let lookup = request;
    if (request.headers.has('if-none-match') && request.headers.has('range')) {
      const headers = new Headers(request.headers);
      headers.delete('range'); headers.delete('if-range');
      lookup = new Request(request, { headers });
    }
    let response = await readMedia(alias, lookup);
    if (response === null) return null;
    const sha256 = /^"sha256-([a-f0-9]{64})"$/.exec(response.headers.get('etag') ?? '')?.[1];
    if ([200, 206, 304].includes(response.status) && !sha256) {
      await response.body?.cancel();
      return unavailable();
    }
    response = await revalidatePrivateMedia(response, request, sha256);
    if (lookup !== request && response.status === 200) {
      await response.body?.cancel();
      response = await readMedia(alias, request);
      // The registration changed during the read: retry later, never disk.
      if (response === null) return unavailable();
      const currentSha = /^"sha256-([a-f0-9]{64})"$/.exec(response.headers.get('etag') ?? '')?.[1];
      if ([200, 206, 304].includes(response.status) && !currentSha) {
        await response.body?.cancel();
        return unavailable();
      }
      response = await revalidatePrivateMedia(response, request, currentSha);
    }
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(designPreviewHeaders)) headers.set(name, value);
    if ([200, 206, 304].includes(response.status)) headers.set('Cache-Control', lobbyMediaHeaders['Cache-Control']);
    return new Response(response.body, { status: response.status, headers });
  } catch { return unavailable(); }
}

// Only the native Admin login redirect is translated. Absolute destinations
// must match the configured public origin; remote handoffs stay intact.
export function designPreviewAuthRedirect(destination, { publicOrigin = '', resource = false } = {}) {
  if (resource) return new Response(null, { status: 401, headers: designPreviewHeaders });
  if (typeof destination !== 'string') return null;
  const relative = destination.startsWith('/admin/login?');
  let login; try { login = new URL(destination, 'https://studio.invalid'); } catch { return null; }
  if (login.pathname !== '/admin/login' || login.username || login.password || login.hash
    || !relative && (login.protocol !== 'https:' || login.origin !== publicOrigin)) return null;
  const returnTo = designPreviewReturnTo(login.searchParams.get('returnTo')) ?? '/admin';
  return new Response(null, { status: 307, headers: { ...designPreviewHeaders,
    'Referrer-Policy': 'no-referrer',
    Location: `${relative ? '' : login.origin}/admin/login?returnTo=${encodeURIComponent(returnTo)}` } });
}

// Every document and asset goes through the same server-side staff authorization.
// Static serving accepts no mutations. Dealer import calls the native Studio APIs.
/** @param {Request} request
 * @param {string[]} segments
 * @param {{ authorize: (request: Request) => Promise<void>, root?: string, readMedia?: (path: string, request: Request) => Promise<Response | null> }} options */
export async function serveDesignPreview(request, segments, { authorize, root = designPreviewDirectory, readMedia }) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { ...designPreviewHeaders, Allow: 'GET, HEAD' } });
  if (typeof authorize !== 'function') throw new Error('design_preview_authorization_required');
  await authorize(new Request(request.url, { method: 'GET', headers: request.headers, signal: request.signal }));
  const url = new URL(request.url);
  const source = '/admin' + (segments.length ? '/' + segments.join('/') : '') + url.search + url.hash;
  const target = adminDocumentHref(source);
  if (target !== source) {
    return new Response(null, { status: 307, headers: { ...designPreviewHeaders, Location: target } });
  }
  const path = designPreviewFile(segments);
  if (lobbyMediaFile(path)) request = restoreLobbyConditional(request);
  const media = await readLobbyMedia(request, path, readMedia);
  if (media) return media;
  return servePreviewFile(request, path, root, path === 'admin/index.html' ? adminDocumentHeaders
    : lobbyMediaFile(path) ? lobbyMediaHeaders : designPreviewHeaders);
}

/** @param {Request} request
 * @param {string[]} segments
 * @param {{ root?: string, readMedia?: (path: string, request: Request) => Promise<Response | null> }} options */
export async function servePublicLobby(request, segments = [], { root = designPreviewDirectory, readMedia } = {}) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { ...designPreviewHeaders, Allow: 'GET, HEAD' } });
  const path = publicLobbyFile(segments);
  if (lobbyMediaFile(path)) request = restoreLobbyConditional(request);
  const media = await readLobbyMedia(request, path, readMedia);
  if (media) return media;
  const directory = path?.startsWith('fonts/') ? 'fonts' : 'public-lobby';
  return servePreviewFile(request, path ? path.slice(directory.length + 1) : null, resolve(root, directory), path === 'public-lobby/index.html'
    ? publicLobbyDocumentHeaders : lobbyMediaFile(path) ? lobbyMediaHeaders : designPreviewHeaders);
}

async function servePreviewFile(request, path, root, responseHeaders = designPreviewHeaders) {
  if (!path) return new Response(null, { status: 404, headers: designPreviewHeaders });
  let file, info, validators = null;
  try {
    const base = await realpath(root);
    file = await realpath(resolve(base, path));
    const distance = relative(base, file);
    if (!distance || distance === '..' || distance.startsWith('..' + sep) || isAbsolute(distance)) throw new Error('outside_preview');
    info = await lstat(file);
    if (!info.isFile()) throw new Error('not_file');
    // Only browser-cacheable lobby media carries validators.
    if (responseHeaders === lobbyMediaHeaders) validators = await mediaValidators(file, info);
  } catch { return new Response(null, { status: 404, headers: designPreviewHeaders }); }
  if (validators && noneMatch(request.headers.get('if-none-match'), validators.ETag))
    return new Response(null, { status: 304, headers: { ...responseHeaders, ...validators } });
  const headers = { ...responseHeaders, ...validators, 'Content-Type': types[extname(file)], 'Accept-Ranges': 'bytes' };
  // A stale If-Range (bytes cached before a redeploy) gets the whole new file.
  // Only the exact strong ETag matches; a date never does.
  const ifRange = request.headers.get('if-range');
  const stale = validators && ifRange !== null && ifRange.trim() !== validators.ETag;
  const range = parseByteRange(stale ? null : request.headers.get('range'), info.size);
  if (range && range.status !== 'ok') return new Response(null, { status: 416, headers: { ...headers,
    'Cache-Control': designPreviewHeaders['Cache-Control'], 'Content-Range': `bytes */${info.size}` } });
  const start = range?.start ?? 0, end = range?.end ?? info.size - 1;
  headers['Content-Length'] = String(end - start + 1);
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
  const body = request.method === 'HEAD' || info.size === 0 ? null : Readable.toWeb(createReadStream(file, { start, end }));
  return new Response(body, { status: range ? 206 : 200, headers });
}
