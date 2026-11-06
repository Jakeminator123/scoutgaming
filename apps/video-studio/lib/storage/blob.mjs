// Lagret på Vercel: privat Blob under croupier/skapa/ (keys.mjs). @vercel/blob används direkt, eftersom
// produktens mediakontrakt (validatePrivateMedia) bara godtar croupier/media/; därmed kan Studio aldrig
// läsa, publicera eller radera studions utkast, och studion aldrig produktens objekt. Server only.
//
// - JSON (koordinater, medieindex) läses förbi CDN-cachen och skrivs med etag: create (allowOverwrite:
//   false) eller ifMatch. En krock blir 409. Varje etag som lämnas ut är den starka formen (etag.mjs):
//   get() kan svara med W/"…" när svaret komprimeras, och put({ifMatch}) godtar bara "…".
// - Media är oföränderliga (en nyckel per sha256, allowOverwrite: false; sha256 kontrolleras när filen
//   kommer in: push-media.mjs, uploads.mjs commit och Runway-resultaten). /api/media strömmar intervallet
//   direkt ur Blob (Range vidarebefordras) och kontrollerar storleken mot indexet innan första byten;
//   ingen hash per begäran och ingen /tmp-cache i den vägen. Svaret bär ETag "sha256-<sha>"; med
//   ?v=<sha> som stämmer med indexet cachar webbläsaren det ett år (immutable), annars revalideras det.
// - inspectMedia och readMedia (uppladdningens återläsning, Runway) behöver hela filen och läser den
//   via en cache i /tmp, med storlek och sha256 kontrollerade.
// - Uppladdning går direkt webbläsare → Blob med en klienttoken för exakt nyckel, typ och storlek.
// - Runway-journalen (lib/runway/space-web.mjs) är JSON under croupier/skapa/runway/; readJson ger också
//   den exakta texten, så att request.json:s sha256 räknas på det som faktiskt ligger i lagret.
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, unlink, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRange } from '../coordinates/media.mjs';
import { sha256File } from '../v3/measure.mjs';
import { strongEtag } from './etag.mjs';
import { MEDIA_INDEX_KEY, MEDIA_TYPES, SKAPA_PREFIX, isJsonKey, maxMediaBytes, mediaExtension, mediaKey, parseKey } from './keys.mjs';
import { etagMatches, headerInteger, parseContentRange, sliceStream } from './media-stream.mjs';

const PRIVATE_HOST = /^[a-z0-9]+\.private\.blob\.vercel-storage\.com$/;
const SHA256 = /^[0-9a-f]{64}$/;
const MAX_JSON = 8 * 1024 * 1024;
const MAX_COORDINATE = 2_000_000;
const CACHE_LIMIT = 384 * 1024 * 1024;
// En fil som använts så nyligen (mtime sätts vid varje träff) kan läsas av en pågående läsning.
const IN_USE_MS = 60_000;
const LIST_PAGES = 20;
// Tills Blob har svarat med huvudena; själva strömmen begränsas av routens maxDuration.
const MEDIA_HEADERS_MS = 30_000;
// Ett index som är äldre än indexMaxAgeMs men yngre än så här många gånger den används direkt medan
// ett nytt läses; saknas sökvägen (eller stämmer inte ?v=) i det gamla läses det nya först.
const INDEX_STALE_FACTOR = 6;
// En adress med ?v=<sha256> som stämmer med indexet pekar på exakt de byten: webbläsaren behöver aldrig
// fråga igen. Utan (eller med en annan) version revalideras adressen med ETag, eftersom en sökväg kan få
// nya byte (push-media.mjs skriver över indexposten). Vary: Cookie, eftersom sessionen är en kaka.
const IMMUTABLE = 'private, max-age=31536000, immutable';
const REVALIDATE = 'private, no-cache';

const error = (message, statusCode, code) => Object.assign(new Error(message), { statusCode, code });
const unavailable = () => error('Studions lager är inte konfigurerat här (BLOB_READ_WRITE_TOKEN saknas).', 503, 'skapa_storage_unavailable');
const failed = (message = 'Lagret svarade inte som väntat.') => error(message, 503, 'skapa_storage_failed');
const conflict = () => error('Filen har ändrats av någon annan sedan du läste den. Ladda om sidan och gör ändringen igen.', 409, 'storage_conflict');
const sha256Of = bytes => createHash('sha256').update(bytes).digest('hex');
const fingerprint = info => `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}`;
const notFound = (text = 'Finns inte') => new Response(text, { status: 404, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const missing = () => error('Mediefilen saknas i lagret.', 404, 'media_missing');
const sizeMismatch = () => error('Mediefilens storlek stämmer inte med indexet.', 409, 'media_size_mismatch');

/** Lagrets id ur en läs- och skrivtoken (vercel_blob_rw_<id>_<hemlighet>); aldrig hemligheten. */
export function blobTokenStore(token) {
  const match = /^vercel_blob_rw_([A-Za-z0-9]+)_\S+$/.exec(String(token ?? ''));
  return match ? match[1] : null;
}

async function readStreamText(stream, max) {
  const reader = stream.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) throw error('Filen i lagret är för stor.', 413, 'storage_too_large');
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock?.(); }
  return Buffer.concat(chunks).toString('utf8');
}

export function createBlobStorage({
  env = process.env, client: loadClient = () => import('@vercel/blob'), uploadClient = () => import('@vercel/blob/client'),
  cacheDir = join(tmpdir(), 'croupier-skapa-media'), cacheLimit = CACHE_LIMIT, now = Date.now, indexMaxAgeMs = 10_000,
} = {}) {
  const token = () => { const value = env.BLOB_READ_WRITE_TOKEN?.trim(); if (!value) throw unavailable(); return value; };
  let sdk = null;
  const blob = async () => (sdk ??= await loadClient());
  const isError = (client, name, cause) => typeof client?.[name] === 'function' && cause instanceof client[name];

  function assertPrivate(result, key) {
    let url;
    try { url = new URL(result?.url); } catch { throw failed(); }
    if (url.protocol !== 'https:' || !PRIVATE_HOST.test(url.hostname) || url.username || url.password || url.port || url.search || url.hash
      || url.pathname !== `/${key}` || (result.pathname !== undefined && result.pathname !== key)) throw failed('Lagret svarade inte med det privata objektet.');
  }

  async function head(key) {
    const client = await blob(), secret = token();
    try {
      const result = await client.head(key, { token: secret, abortSignal: AbortSignal.timeout(15_000) });
      return result?.pathname === key ? { size: result.size, contentType: result.contentType, etag: strongEtag(result.etag) } : null;
    } catch (cause) {
      if (isError(client, 'BlobNotFoundError', cause)) return null;
      throw failed();
    }
  }

  async function readJson(key) {
    if (!isJsonKey(key)) throw error('Ogiltig nyckel', 400, 'storage_key_invalid');
    const client = await blob();
    let result;
    try { result = await client.get(key, { access: 'private', token: token(), useCache: false, abortSignal: AbortSignal.timeout(15_000) }); }
    catch (cause) { if (isError(client, 'BlobNotFoundError', cause)) return null; if (cause?.code === 'skapa_storage_unavailable') throw cause; throw failed('Lagret kunde inte läsas.'); }
    if (!result) return null;
    if (result.statusCode !== 200 || !result.stream) throw failed('Lagret kunde inte läsas.');
    assertPrivate(result.blob, key);
    const text = await readStreamText(result.stream, MAX_JSON);
    let value, invalid = false;
    try { value = JSON.parse(text); } catch { invalid = true; }
    // ETag-huvudet kommer från CDN:et och är W/"…" när svaret komprimerats (index.json, 216 KB). Samma
    // innehållsversion, men put({ifMatch}) jämför starkt: utan W/ går skrivningen igenom, med W/ blir det 409.
    return { value, etag: strongEtag(result.blob.etag), invalid, text };
  }

  /** create: allowOverwrite false. ifMatch: bara över exakt den versionen. Utan villkor skrivs inget (428). */
  async function writeJson(key, value, { ifMatch, create } = {}) {
    const parsed = parseKey(key);
    if (!isJsonKey(key)) throw error('Ogiltig nyckel', 400, 'storage_key_invalid');
    const text = `${JSON.stringify(value, null, 2)}\n`;
    if (Buffer.byteLength(text) > (parsed.type === 'coordinate' ? MAX_COORDINATE : MAX_JSON)) throw error('Filen är för stor', 413, 'storage_too_large');
    if (!create && !(typeof ifMatch === 'string' && ifMatch)) throw error('Ladda om sidan: sparningen saknar version (If-Match).', 428, 'storage_precondition_required');
    const client = await blob();
    const options = { access: 'private', token: token(), addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60,
      abortSignal: AbortSignal.timeout(15_000), ...(create ? { allowOverwrite: false } : { ifMatch }) };
    let result;
    try { result = await client.put(key, text, options); }
    catch (cause) {
      if (isError(client, 'BlobPreconditionFailedError', cause)) throw conflict();
      if (cause?.code === 'skapa_storage_unavailable') throw cause;
      if (create && await head(key).catch(() => null)) throw conflict();
      throw failed('Lagret kunde inte skrivas.');
    }
    assertPrivate(result, key);
    return { etag: strongEtag(result.etag) };
  }

  async function list(prefix) {
    if (typeof prefix !== 'string' || !prefix.startsWith(SKAPA_PREFIX) || !prefix.endsWith('/')) throw error('Ogiltigt prefix', 400, 'storage_key_invalid');
    const client = await blob(), out = [];
    let cursor;
    for (let page = 0; page < LIST_PAGES; page += 1) {
      let result;
      try { result = await client.list({ prefix, cursor, limit: 1000, token: token(), abortSignal: AbortSignal.timeout(15_000) }); }
      catch (cause) { if (cause?.code === 'skapa_storage_unavailable') throw cause; throw failed('Lagret kunde inte listas.'); }
      for (const row of result?.blobs ?? []) {
        if (typeof row?.pathname === 'string' && row.pathname.startsWith(prefix) && parseKey(row.pathname)) out.push({ key: row.pathname, size: row.size ?? null, etag: strongEtag(row.etag) });
      }
      if (!result?.hasMore || typeof result.cursor !== 'string' || !result.cursor) return out;
      cursor = result.cursor;
    }
    throw failed('För många objekt i lagret för en listning.');
  }

  function mediaRecord({ key, sha256, size, contentType }) {
    const parsed = parseKey(key);
    if (parsed?.type !== 'media' || parsed.sha256 !== sha256 || MEDIA_TYPES[parsed.ext] !== contentType
      || !Number.isSafeInteger(size) || size < 1 || size > maxMediaBytes(contentType)) throw error('Ogiltig mediepost.', 422, 'media_record_invalid');
    return { key, sha256, size, contentType, ext: parsed.ext };
  }

  /** Oföränderliga bytes (scripts/push-media.mjs). Finns nyckeln redan med samma storlek räknas det som klart. */
  async function putImmutable(key, body, { sha256, size, contentType } = {}) {
    const record = mediaRecord({ key, sha256, size, contentType });
    if (!(body instanceof Uint8Array) || body.byteLength !== size || sha256Of(body) !== sha256) throw error('Filens hash eller storlek stämmer inte.', 409, 'media_hash_mismatch');
    const client = await blob();
    try {
      const result = await client.put(key, body, { access: 'private', token: token(), addRandomSuffix: false, allowOverwrite: false,
        contentType: record.contentType, cacheControlMaxAge: 60, multipart: size > 64 * 1024 * 1024, abortSignal: AbortSignal.timeout(600_000) });
      assertPrivate(result, key);
      return { created: true };
    } catch (cause) {
      if (cause?.code === 'skapa_storage_unavailable') throw cause;
      const existing = await head(key);
      if (existing && existing.size === size) return { created: false };
      throw failed('Mediefilen kunde inte laddas upp.');
    }
  }

  // --- Verifierad cache i /tmp (bara inspectMedia och readMedia; /api/media strömmar direkt) ---
  const verified = new Map(), pending = new Map();
  // Tar bort de äldst använda filerna tills `incoming` ryms. En pågående hämtning (.part, även en annan
  // begärans) och en fil som serverats inom IN_USE_MS tas aldrig bort, men räknas mot gränsen.
  async function evict(incoming) {
    let files = [];
    try { files = await readdir(cacheDir); } catch { return; }
    const rows = [];
    let busy = 0;
    for (const name of files) {
      const file = join(cacheDir, name);
      try {
        const info = await lstat(file);
        if (!info.isFile()) continue;
        if (pending.has(file) || name.endsWith('.part') || now() - info.mtimeMs < IN_USE_MS) busy += info.size;
        else rows.push({ file, size: info.size, used: info.mtimeMs });
      } catch {}
    }
    let total = busy + rows.reduce((sum, row) => sum + row.size, 0);
    for (const row of rows.sort((a, b) => a.used - b.used)) {
      if (total + incoming <= cacheLimit) break;
      await unlink(row.file).catch(() => {}); verified.delete(row.file); total -= row.size;
    }
  }

  async function download(record, file) {
    await evict(record.size);
    const client = await blob();
    let result;
    try { result = await client.get(record.key, { access: 'private', token: token(), useCache: false, abortSignal: AbortSignal.timeout(120_000) }); }
    catch (cause) { if (isError(client, 'BlobNotFoundError', cause)) throw error('Mediefilen saknas i lagret.', 404, 'media_missing'); if (cause?.code === 'skapa_storage_unavailable') throw cause; throw failed('Mediefilen kunde inte hämtas.'); }
    if (!result) throw error('Mediefilen saknas i lagret.', 404, 'media_missing');
    if (result.statusCode !== 200 || !result.stream) throw failed('Mediefilen kunde inte hämtas.');
    assertPrivate(result.blob, record.key);
    const temporary = `${file}.${randomUUID()}.part`;
    const handle = await open(temporary, 'wx');
    const reader = result.stream.getReader(), hash = createHash('sha256');
    let size = 0, closed = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > record.size) throw error('Mediefilens storlek stämmer inte med indexet.', 409, 'media_size_mismatch');
        hash.update(value);
        let offset = 0;
        while (offset < value.byteLength) { const { bytesWritten } = await handle.write(value, offset, value.byteLength - offset); offset += bytesWritten; }
      }
      if (size !== record.size || hash.digest('hex') !== record.sha256) throw error('Mediefilens hash stämmer inte med indexet.', 409, 'media_hash_mismatch');
      await handle.close(); closed = true;
      await rename(temporary, file);
      verified.set(file, fingerprint(await lstat(file)));
      return file;
    } finally {
      await reader.cancel().catch(() => {});
      if (!closed) await handle.close().catch(() => {});
      await unlink(temporary).catch(() => {});
    }
  }

  /** Den verifierade filen i cachen: hämtad, storlek och sha256 kontrollerade, aldrig en annan fil. */
  async function cachedFile(input) {
    const record = mediaRecord(input);
    await mkdir(cacheDir, { recursive: true });
    const file = join(cacheDir, `${record.sha256}.${record.ext}`);
    try {
      const info = await lstat(file);
      if (info.isFile() && !info.isSymbolicLink() && info.size === record.size) {
        if (verified.get(file) !== fingerprint(info)) {
          if ((await sha256File(file)) !== record.sha256) throw error('stale', 409, 'stale');
          verified.set(file, fingerprint(await lstat(file)));
        }
        const at = new Date(now());
        await utimes(file, at, at).catch(() => {});
        verified.set(file, fingerprint(await lstat(file)));
        return file;
      }
      throw error('stale', 409, 'stale');
    } catch (cause) {
      if (cause?.code !== 'ENOENT' && cause?.code !== 'stale') throw cause;
      if (cause?.code === 'stale') { verified.delete(file); await unlink(file).catch(() => {}); }
    }
    if (pending.has(file)) return pending.get(file);
    const job = download(record, file).finally(() => pending.delete(file));
    pending.set(file, job);
    return job;
  }

  // --- Medieindexet: en läsning åt gången, kort cache, gammalt värde medan ett nytt läses ----------
  let indexCache = null, indexLoad = null, indexGeneration = 0;
  function loadIndex() {
    if (indexLoad) return indexLoad;
    const generation = indexGeneration;
    const job = readJson(MEDIA_INDEX_KEY).then(entry => {
      const value = entry && !entry.invalid ? entry.value : null;
      if (generation === indexGeneration) indexCache = { value, at: now() };
      return value;
    }).finally(() => { if (indexLoad === job) indexLoad = null; });
    indexLoad = job;
    return job;
  }
  async function mediaIndex() {
    const age = indexCache ? now() - indexCache.at : Infinity;
    if (age < indexMaxAgeMs) return { value: indexCache.value, stale: false };
    if (age < indexMaxAgeMs * INDEX_STALE_FACTOR) { loadIndex().catch(() => {}); return { value: indexCache.value, stale: true }; }
    return { value: await loadIndex(), stale: false };
  }
  function indexedRecord(index, path, ext) {
    const entry = index?.files && Object.hasOwn(index.files, path) ? index.files[path] : null;
    if (!entry || entry.status !== 'ok' || !SHA256.test(entry.sha256 ?? '') || !Number.isSafeInteger(entry.bytes) || entry.bytes < 1) return null;
    const key = mediaKey(entry.sha256, ext);
    if (entry.key !== undefined && entry.key !== key) return null;
    return { key, sha256: entry.sha256, size: entry.bytes, contentType: MEDIA_TYPES[ext] };
  }

  /**
   * Intervallet [start, end] av posten, strömmat ur Blob medan det läses. Klientens intervall skickas
   * vidare som Range; svarar Blob med hela objektet klipps intervallet ur strömmen. Storleken (Content-Range
   * eller Content-Length) kontrolleras mot indexet innan något skickas. Ger {stream, start, end}.
   */
  async function openMedia(record, start, end) {
    const client = await blob(), secret = token();
    const whole = start === 0 && end === record.size - 1;
    const timer = new AbortController(), timeout = setTimeout(() => timer.abort(), MEDIA_HEADERS_MS);
    let result;
    try {
      result = await client.get(record.key, { access: 'private', token: secret, abortSignal: timer.signal,
        headers: { 'accept-encoding': 'identity', ...(whole ? {} : { range: `bytes=${start}-${end}` }) } });
    } catch (cause) {
      if (isError(client, 'BlobNotFoundError', cause)) throw missing();
      if (cause?.code === 'skapa_storage_unavailable') throw cause;
      throw failed('Mediefilen kunde inte hämtas.');
    } finally { clearTimeout(timeout); }
    if (!result) throw missing();
    const source = result.stream;
    try {
      if (!source) throw failed('Mediefilen kunde inte hämtas.');
      assertPrivate(result.blob, record.key);
      const encoding = (result.headers?.get?.('content-encoding') ?? 'identity').trim().toLowerCase();
      const length = encoding === 'identity' ? headerInteger(result.headers, 'content-length') : null;
      const range = parseContentRange(result.headers?.get?.('content-range'));
      if (range) {
        if (range.total !== record.size) throw sizeMismatch();
        if (range.start > start || range.end < start || (whole && range.end < end)) throw failed('Lagret svarade med fel intervall.');
        if (length !== null && length !== range.end - range.start + 1) throw failed('Lagret svarade med fel längd.');
        const last = Math.min(end, range.end);
        return { stream: sliceStream(source, { skip: start - range.start, take: last - start + 1, tooShort: failed }), start, end: last };
      }
      if (length !== null && length !== record.size) throw sizeMismatch();
      // Hela objektet utan längd (t.ex. komprimerat): strömmen själv får inte bli längre än indexet anger.
      return { stream: sliceStream(source, { skip: start, take: end - start + 1, exactEnd: whole && length === null, tooShort: sizeMismatch, tooLarge: sizeMismatch }), start, end };
    } catch (cause) {
      await source?.cancel?.().catch(() => {});
      throw cause;
    }
  }

  /**
   * GET/HEAD av en logisk mediesökväg. Indexet ger sha256 och storlek; byten strömmas direkt ur Blob
   * med Range, utan att hela filen hämtas eller hashas först. If-None-Match ger 304 utan Blob.
   */
  async function serveMedia(request, path, { head: headOnly = false } = {}) {
    const ext = mediaExtension(path);
    if (!ext) return notFound();
    let version = null;
    try { version = new URL(request.url).searchParams.get('v'); } catch {}
    let input;
    try {
      const { value, stale } = await mediaIndex();
      input = indexedRecord(value, path, ext);
      if (stale && (!input || (version && version !== input.sha256))) input = indexedRecord(await loadIndex(), path, ext);
    } catch { return new Response('Medieindexet kunde inte läsas', { status: 503, headers: { 'cache-control': 'no-store' } }); }
    if (!input) return notFound();
    const failure = cause => {
      const status = [404, 409].includes(cause?.statusCode) ? cause.statusCode : 503;
      return new Response(status === 404 ? 'Mediefilen saknas i lagret' : 'Mediefilen kunde inte läsas', { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    };
    let record;
    try { record = mediaRecord(input); } catch (cause) { return failure(cause); }
    const etag = `"sha256-${record.sha256}"`;
    const headers = {
      'content-type': record.contentType, 'accept-ranges': 'bytes', etag, 'cache-control': version === record.sha256 ? IMMUTABLE : REVALIDATE,
      vary: 'Cookie', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin',
    };
    if (etagMatches(request.headers.get('if-none-match'), etag)) return new Response(null, { status: 304, headers });
    // If-Range med en annan validator: hela filen i stället för intervallet (RFC 9110 §13.1.5).
    const ifRange = request.headers.get('if-range');
    const range = ifRange !== null && ifRange.trim() !== etag ? null : parseRange(request.headers.get('range'), record.size);
    if (range === 'invalid') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${record.size}` } });
    const status = range ? 206 : 200;
    // Content-Length ur indexet (hela filen eller intervallets längd), även för HEAD. Next 16 tar bort
    // huvudet ur en routes svar (next/dist/server/send-response.js, FORBIDDEN_HEADERS), så över HTTP/1.1
    // blir svaret chunked; storleken når webbläsaren via Content-Range vid 206.
    const span = (start, end) => ({ ...headers, 'content-length': String(end - start + 1), ...(range ? { 'content-range': `bytes ${start}-${end}/${record.size}` } : {}) });
    const wanted = range ?? { start: 0, end: record.size - 1 };
    try {
      if (headOnly) {
        const existing = await head(record.key);
        if (!existing) throw missing();
        if (existing.size !== record.size) throw sizeMismatch();
        return new Response(null, { status, headers: span(wanted.start, wanted.end) });
      }
      const { stream, start, end } = await openMedia(record, wanted.start, wanted.end);
      return new Response(stream, { status, headers: span(start, end) });
    } catch (cause) { return failure(cause); }
  }

  /** Klienttoken för en uppladdning: exakt nyckel, en typ, exakt storlek, ingen överskrivning, kort giltighet. */
  async function uploadGrant({ key, sha256, size, contentType, validUntil }) {
    mediaRecord({ key, sha256, size, contentType });
    if (!Number.isSafeInteger(validUntil) || validUntil <= now() || validUntil > now() + 15 * 60 * 1000) throw error('Ogiltig giltighetstid.', 400, 'upload_validity');
    const { generateClientTokenFromReadWriteToken } = await uploadClient();
    let clientToken;
    try {
      clientToken = await generateClientTokenFromReadWriteToken({ token: token(), pathname: key, allowedContentTypes: [contentType], maximumSizeInBytes: size,
        validUntil, addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 60 });
    } catch (cause) { if (cause?.code === 'skapa_storage_unavailable') throw cause; throw failed('Uppladdningen kunde inte förberedas.'); }
    if (typeof clientToken !== 'string' || !clientToken) throw failed('Uppladdningen kunde inte förberedas.');
    return { clientToken };
  }

  /** Hela filen ur den verifierade cachen (storlek och sha256 kontrollerade mot posten). Runway-referenser och resultat. */
  async function readMedia(input) {
    return readFile(await cachedFile(mediaRecord(input)));
  }

  /** Läser tillbaka en uppladdad fil: hela filen hashas (cachen), de första byten och JSON-texten returneras. */
  async function inspectMedia(input) {
    const record = mediaRecord(input);
    const file = await cachedFile(record);
    const handle = await open(file, 'r');
    let head;
    try {
      head = Buffer.alloc(Math.min(64, record.size));
      await handle.read(head, 0, head.length, 0);
    } finally { await handle.close(); }
    const json = record.contentType === 'application/json' || record.contentType === 'model/gltf+json';
    return { head, text: json ? await readFile(file, 'utf8') : null };
  }

  return Object.freeze({
    mode: 'blob', sharesDefaults: false,
    readJson, writeJson, list, putImmutable, serveMedia, uploadGrant, inspectMedia, readMedia,
    headMedia: key => (parseKey(key)?.type === 'media' ? head(key) : Promise.reject(error('Ogiltig nyckel', 400, 'storage_key_invalid'))),
    invalidateIndex() { indexCache = null; indexLoad = null; indexGeneration += 1; },
  });
}
