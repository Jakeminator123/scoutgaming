import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {access,lstat,open,realpath} from 'node:fs/promises';
import {isAbsolute,join,relative,resolve} from 'node:path';
import {Readable} from 'node:stream';
import {MEDIA_FILE_TYPES} from '../../shared/media-file-types.mjs';
import {validatePresentationManifest} from './video-manifest.mjs';
import {isCloudMediaConfigured} from './private-media-contract.mjs';
export function exactHttpsOrigin(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value && /^[a-z0-9.-]+$/i.test(url.hostname)
      && !url.username && !url.password;
  } catch { return false; }
}
const verified = new Map();

export function createVideoRegistry({repositoryRoot:defaultRepositoryRoot,previewUrl,uploadDirectory,readUploads,readClassifications,getPrivateMedia,mediaBlobIndex,isMediaConfigured=isCloudMediaConfigured}) {
  if(typeof isMediaConfigured!=='function')throw new TypeError('Explicit synchronous media configuration predicate required.');
  if(typeof defaultRepositoryRoot!=='string'||!isAbsolute(defaultRepositoryRoot)||![previewUrl,uploadDirectory,readUploads,readClassifications,getPrivateMedia].every(value=>typeof value==='function'))throw new TypeError('Explicit registry readers, root and URL formatter required.');
  const {isMediaBlobIndexConfigured,readMediaBlobIndex}=mediaBlobIndex;

  // Server-only: the browser receives logical IDs, never archive paths or credentials.
  const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;


  class RegistryError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }

  function safeRelativeMediaPath(value, extension) {
    if (typeof value !== 'string' || value.length > 240 || value.includes('\\') || isAbsolute(value)) return false;
    const parts = value.split('/');
    return parts.every(part => part && part !== '.' && part !== '..')
      && value.toLowerCase().endsWith(`.${extension}`);
  }

  // The catalogue carries no presentation bank; only its empty manifest is valid.
  function checkPresentation(options) {
    if (!Object.hasOwn(options,'runtimeCatalog')) return;
    try { validatePresentationManifest(options.runtimeCatalog?.presentation); }
    catch { throw new RegistryError(503, 'Video inventory unavailable.'); }
  }

  function samePath(a, b) {
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  }

  async function archiveLocation(selection) {
    if (!selection.path || typeof selection.path !== 'string') throw new RegistryError(503, 'Local video archive is not configured.');
    if (!isAbsolute(selection.path)) throw new RegistryError(403, 'Absolute video archive required.');
    const absolute = resolve(selection.path);
    const info = await lstat(absolute);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new RegistryError(403, 'Unsafe local video archive.');
    const canonical = await realpath(absolute);
    if (!samePath(absolute, canonical)) throw new RegistryError(403, 'Archive symlinks are not allowed.');
    await access(canonical, constants.R_OK);
    return canonical;
  }

  function fingerprint(info) {
    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
  }

  function cacheKey(path, entry, info) {
    return `${path}:${entry.sha256}:${fingerprint(info)}`;
  }

  async function inspectFile(archive, entry) {
    const relativeFile = entry.relativePath ?? `${entry.id}.${entry.extension ?? 'mp4'}`;
    if (!safeRelativeMediaPath(relativeFile, entry.extension ?? 'mp4')) throw new RegistryError(403, 'Unsafe local video file.');
    const file = join(archive, ...relativeFile.split('/'));
    const info = await lstat(file, { bigint: true });
    if (info.isSymbolicLink() || !info.isFile()) throw new RegistryError(403, 'Unsafe local video file.');
    const canonical = await realpath(file);
    const distance = relative(archive, canonical);
    if (!samePath(file, canonical) || !distance || distance.startsWith('..') || isAbsolute(distance)) throw new RegistryError(403, 'Video file must be inside the archive.');
    if (info.size !== BigInt(entry.size)) throw new RegistryError(409, 'Video differs from the inventory.');
    await access(file, constants.R_OK);
    return { file, info };
  }

  function publicEntry(entry, available, integrity) {
    const contentType=entry.storage?.contentType??Object.entries(MEDIA_FILE_TYPES).find(([,extension])=>extension===entry.extension)?.[0];
    return {
      id: entry.id, label: entry.classification.label, dealer: entry.classification.dealerId,
      fileName: `${entry.id}.${entry.extension}`, verdict: 'unrated', bytes: entry.size,
      sha256: entry.sha256, available, contentType, previewUrl: previewUrl(entry.id),
      reviewStatus: 'unreviewed', integrity, suggestedEventId: entry.classification.eventId,
      bindingScope: 'lab-only', source: 'upload', classification: entry.classification, addedAt: entry.addedAt,
      ...(entry.revision ? {revision:entry.revision} : {}),
      ...(entry.mediaTiming ? {mediaTiming:structuredClone(entry.mediaTiming)} : {}),
      ...(entry.deletion ? {deletion:entry.deletion,available:false,integrity:'unavailable',previewUrl:null} : {}),
      storage: entry.storage ? 'private-blob' : 'disk',
    };
  }

  /** Read-only inventory. Availability checks bytes/readability; preview verifies SHA-256. */
  async function loadVideoRegistry(options = {}) {
    const summary = {
      total: 0, available: 0, missing: 0, unavailable: 0,
      readable: false, snapshotReadable: false, intakeCounts: { want: 0, no: 0, unrated: 0 },
      notes: [
        'Uppladdade klipp läses från det sparade registret och privat Blob.',
        'Registrering är inte visuell acceptans; exakta bytes verifieras före uppspelning.',
      ],
    };
    try { checkPresentation(options); summary.snapshotReadable = true; }
    catch (error) { if (options.strict) throw error; summary.notes.push('Mediekatalogen kunde inte läsas.'); }
    const entries = new Map();
    let uploads = [];
    try { uploads = await (options.readUploads ?? readUploads)(options); }
    catch (error) { if (options.strict) throw error; summary.notes.push('Uppladdningsregistret kunde inte läsas; befintliga filer är bevarade.'); }
    uploads=uploads.filter(entry=>entry.deletion?.state!=='deleted');
    for (const entry of uploads) {
      if (entries.has(entry.id)) throw new RegistryError(503, 'Duplicate video identity.');
      entries.set(entry.id, entry);
    }
    if(isMediaBlobIndexConfigured(options)){
      try { readMediaBlobIndex(options); summary.readable=isMediaConfigured(options.env??process.env)===true; }
      catch { summary.notes.push('Det aktiva Blob-indexet kunde inte verifieras. Lokal disk används inte som reserv.'); }
    }else summary.readable=true;
    const videos = [];
    let classifications = [];
    try { classifications = await (options.readClassifications ?? readClassifications)(options); }
    catch (error) { if (options.strict) throw error; summary.notes.push('Kategorisering kunde inte läsas. Inga nya klassificeringar används.'); }
    const classified = new Map(classifications.map(item => [item.id, item]));
    // Sequential metadata checks avoid opening hundreds of files at once.
    for (const entry of entries.values()) {
      let available = false, integrity = 'unavailable';
      const location = uploadDirectory(options);
      if (entry.storage) {
        // Immutable Blob references were hashed on upload. Availability here means
        // configured retrieval; playback still verifies all bytes before serving.
        available = isMediaConfigured(options.env ?? process.env,entry.storage)===true;
        integrity = available ? 'unchecked' : 'unavailable';
      } else if (location) {
        try {
          const { file, info } = await inspectFile(location, entry);
          available = true;
          integrity = verified.has(cacheKey(file, entry, info)) ? 'verified' : 'unchecked';
        } catch (error) {
          if (error.code === 'ENOENT') summary.missing += 1;
        }
      }
      if(entry.deletion){available=false;integrity='unavailable';}
      const video = publicEntry(entry, available, integrity);
      const recorded = classified.get(video.id);
      if (recorded && recorded.sha256 === video.sha256) {
        video.classification = recorded.metadata;
        video.label = recorded.metadata.label;
        video.dealer = recorded.metadata.dealerId;
        video.suggestedEventId = recorded.metadata.eventId;
      }
      videos.push(video);
      summary.intakeCounts[video.verdict] += 1;
      if (available) summary.available += 1;
    }
    summary.total = videos.length;
    summary.unavailable = summary.total - summary.available;
    return { videos, families: [], summary };
  }

  const commonHeaders = {
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };

  function errorResponse(request, status, message, headers = {}) {
    return new Response(request.method === 'HEAD' ? null : JSON.stringify({ error: message }), {
      status, headers: { ...commonHeaders, 'Content-Type': 'application/json; charset=utf-8', ...headers },
    });
  }

  function parseRange(header, size) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(header);
    if (!match || (!match[1] && !match[2])) return null;
    const first = match[1] ? Number(match[1]) : null;
    const last = match[2] ? Number(match[2]) : null;
    if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return null;
    if (first === null && last === 0) return null;
    const start = first === null ? Math.max(0, size - last) : first;
    const end = first !== null && last !== null ? Math.min(last, size - 1) : size - 1;
    return start <= end && start < size ? { start, end } : null;
  }

  /** Product callers authenticate before resolving a video ID through this reader. */
  async function getVideoResponse(id, request, options = {}) {
    if (!['GET', 'HEAD'].includes(request.method)) return errorResponse(request, 405, 'GET or HEAD only.', { Allow: 'GET, HEAD' });
    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    const proxyOriginAllowed = origin && exactHttpsOrigin(options.trustedProxyOrigin)
      && origin === options.trustedProxyOrigin && (!fetchSite || fetchSite === 'same-origin');
    if (fetchSite === 'cross-site'
      || (origin && origin !== new URL(request.url).origin && !proxyOriginAllowed)) {
      return errorResponse(request, 403, 'Same-origin preview required.');
    }
    if (typeof id !== 'string' || !UUID.test(id)) return errorResponse(request, 404, 'Unknown video.');
    let handle;
    try {
      checkPresentation(options);
      const entry = (await (options.readUploads ?? readUploads)(options)).find(v => v.id === id);
      if (entry?.deletion) return new Response(null,{status:410,headers:{'Cache-Control':'private, no-store'}});
      if (!entry) return errorResponse(request, 404, 'Unknown video.');
      if (entry.storage) return getPrivateMedia(entry.storage, request, options);
      const archive = await archiveLocation({ path: uploadDirectory(options) });
      const { file, info } = await inspectFile(archive, entry);
      // Validate and stream the same open file descriptor, not a second path lookup.
      handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const openedInfo = await handle.stat({ bigint: true });
      if (!openedInfo.isFile() || fingerprint(openedInfo) !== fingerprint(info)) throw new RegistryError(409, 'Video changed during verification.');
      const key = cacheKey(file, entry, openedInfo);
      // Windows timestamp precision can miss a rapid same-size rewrite. Hash every
      // requested preview so cached metadata can never authorize changed bytes.
      const hash = createHash('sha256');
      for await (const chunk of handle.createReadStream({ autoClose: false, start: 0 })) hash.update(chunk);
      if (hash.digest('hex') !== entry.sha256 || fingerprint(await handle.stat({ bigint: true })) !== fingerprint(openedInfo)) {
        for (const cached of verified.keys()) if (cached.startsWith(`${file}:`)) verified.delete(cached);
        throw new RegistryError(409, 'Video hash differs from the inventory.');
      }
      if (verified.size >= 512) verified.delete(verified.keys().next().value);
      verified.set(key, true);
      const etag = `"sha256-${entry.sha256}"`;
      let range = { start: 0, end: entry.size - 1 }, status = 200;
      const rangeHeader = request.method === 'GET' && request.headers.get('range');
      const ifRange = request.headers.get('if-range');
      if (rangeHeader && (!ifRange || ifRange === etag)) {
        range = parseRange(rangeHeader, entry.size);
        if (!range) {
          await handle.close(); handle = null;
          return errorResponse(request, 416, 'Invalid video byte range.', { 'Content-Range': `bytes */${entry.size}` });
        }
        status = 206;
      }
      const headers = {
        ...commonHeaders, 'Content-Type': entry.extension === 'webm' ? 'video/webm' : 'video/mp4', 'Accept-Ranges': 'bytes', ETag: etag,
        'Content-Length': String(range.end - range.start + 1),
        ...(status === 206 ? { 'Content-Range': `bytes ${range.start}-${range.end}/${entry.size}` } : {}),
      };
      if (request.method === 'HEAD') {
        await handle.close(); handle = null;
        return new Response(null, { status, headers });
      }
      const stream = handle.createReadStream({ start: range.start, end: range.end, autoClose: true });
      handle = null; // The stream owns the descriptor; cancellation closes it too.
      return new Response(Readable.toWeb(stream), { status, headers });
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      const status = error instanceof RegistryError ? error.status : error.code === 'ENOENT' ? 404 : ['EACCES', 'EPERM', 'ELOOP'].includes(error.code) ? 403 : 503;
      const message = error instanceof RegistryError ? error.message : status === 404 ? 'Local video unavailable.' : 'Local preview unavailable.';
      return errorResponse(request, status, message);
    }
  }

  return {loadVideoRegistry,getVideoResponse};
}
