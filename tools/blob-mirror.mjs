#!/usr/bin/env node
// Mirror of one whole Vercel Blob store to a local folder with a SHA-256 receipt per object.
// Read-only against the store: listing and object GETs only, nothing in the store changes.
//
//   node tools/blob-mirror.mjs --env-file .env.local --token-env <NAME> --expect-store store_<id> --target <folder> [--dry-run] [--concurrency 4]
//   node tools/blob-mirror.mjs --verify --target <folder>
//   node tools/blob-mirror.mjs --save-token-from-render <srv-id> --env-file .env.local --token-env <NAME> --expect-store store_<id> [--render-variable BLOB_READ_WRITE_TOKEN] [--replace]
//
// Mirror: lists the store (the Blob API that @vercel/blob's list() calls, cursor pages, every page
// read; a repeated cursor or hasMore without a cursor stops the run), downloads every object to
// <target>/objects/<pathname> through a file in <target>/.partial/ while hashing it, and appends one
// JSON line per object to <target>/receipt.jsonl (pathname, url, size, uploadedAt, etag, sha256,
// path). At the end the store is listed again, the receipt is rewritten sorted and
// <target>/summary.json counts listed and mirrored objects and bytes and lists every deviation.
// Resumable: an object whose earlier receipt line has the listed url, size and uploadedAt and whose
// local file still has that size and hash is not downloaded again. A run whose earlier receipt names
// objects the store no longer lists is refused (receipt_would_shrink): a finished backup is checked
// with --verify, never mirrored again. --dry-run only lists and counts and writes nothing.
// The token is read from the variable --token-env names (the --env-file first, then the process
// environment), must belong to --expect-store and is sent only to that store's Blob hosts.
// Verify: re-hashes every file of the receipt and reports changed, missing and untracked files.
// Save token: reads RENDER_API_KEY from --env-file, reads one variable of a Render service through
// the REST API and stores it in the gitignored env file under --token-env.
// No value is ever printed. Exit codes: 0 no deviation, 1 deviations, 2 refused or failed.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { appendFile, lstat, mkdir, open, readdir, readFile, rename, rm, rmdir, stat, statfs, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { readRenderKey } from './render-deploy.mjs';

export const SCHEMA = 'scoutgaming-blob-mirror/v1';
const BLOB_API = 'https://vercel.com/api/blob';
const BLOB_API_VERSION = '12';
const RENDER_API = 'https://api.render.com/v1';
export const LIST_LIMIT = 1000;
const MAX_PAGES = 1000;
const ATTEMPTS = 4;
const REQUEST_TIMEOUT_MS = 30_000;
const IDLE_TIMEOUT_MS = 60_000;
const DISK_MARGIN_BYTES = 256 * 1024 * 1024;
// Downloads land in PARTIAL, outside OBJECTS: no temporary name can be another object's pathname.
const OBJECTS = 'objects', PARTIAL = '.partial', RECEIPT = 'receipt.jsonl', SUMMARY = 'summary.json', MARKER = 'mirror.json';
const NAME = /^[A-Z][A-Z0-9_]*$/, STORE = /^store_([A-Za-z0-9]+)$/, SERVICE = /^srv-[a-z0-9]+$/;
const TOKEN = /^vercel_blob_rw_([A-Za-z0-9]+)_[A-Za-z0-9]+$/;
const RESERVED = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i;
export const USAGE = [
  'usage: node tools/blob-mirror.mjs --env-file <file> --token-env <NAME> --expect-store store_<id> --target <folder> [--dry-run] [--concurrency <1-16>]',
  '       node tools/blob-mirror.mjs --verify --target <folder>',
  '       node tools/blob-mirror.mjs --save-token-from-render <srv-id> --env-file <file> --token-env <NAME> --expect-store store_<id> [--render-variable <NAME>] [--replace]',
].join('\n');

// Every code the tool reports: refusals stop with exit 2, deviations give exit 1. The storage guide
// (docs/storage/BLOB-NEON.md) names each one; add a new code here and there in the same change.
// MirrorError and every deviation report refuse a code outside these lists.
export const REFUSAL_CODES = Object.freeze(['invalid_arguments', 'env_file_unreadable', 'token_missing', 'token_invalid', 'token_other_store',
  'target_inside_checkout', 'target_unreadable', 'target_not_empty', 'target_other_store', 'disk_space', 'receipt_would_shrink',
  'blob_unauthorized', 'listing_http_failed', 'listing_too_many_pages', 'listing_cursor_repeated', 'listing_incomplete',
  'listing_duplicate_pathname', 'listing_unreadable', 'receipt_write_failed', 'receipt_unreadable', 'mirror_unreadable',
  'env_file_not_ignored', 'token_env_exists', 'token_env_replace_unsafe', 'render_key_missing', 'render_key_invalid',
  'render_transport_failed', 'render_unauthorized', 'render_http_failed', 'render_response_unreadable', 'render_variable_missing',
  'render_variable_unreadable', 'unexpected_error']);
export const DEVIATION_CODES = Object.freeze(['unsafe_pathname', 'pathname_case_collision', 'pathname_conflict', 'folder_marker_with_bytes',
  'unexpected_host', 'download_size_mismatch', 'download_failed', 'object_vanished', 'write_failed', 'store_changed', 'untracked_file',
  'changed', 'missing', 'receipt_changed', 'receipt_count']);
export class MirrorError extends Error {
  constructor(code, detail = {}) {
    if (!REFUSAL_CODES.includes(code)) throw new TypeError(`blob-mirror: unlisted refusal code ${code}`);
    super(code); this.code = code; this.detail = detail;
  }
}
const knownDeviations = deviations => {
  for (const { code } of deviations) if (!DEVIATION_CODES.includes(code)) throw new TypeError(`blob-mirror: unlisted deviation code ${code}`);
  return deviations;
};
const fail = (code, detail) => { throw new MirrorError(code, detail); };
export const sha256 = data => createHash('sha256').update(data).digest('hex');

export function parseCommand(argv) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
      'env-file': { type: 'string' }, 'token-env': { type: 'string' }, 'expect-store': { type: 'string' },
      target: { type: 'string' }, 'dry-run': { type: 'boolean' }, verify: { type: 'boolean' },
      concurrency: { type: 'string' }, 'save-token-from-render': { type: 'string' },
      'render-variable': { type: 'string' }, replace: { type: 'boolean' } } }));
  } catch { fail('invalid_arguments'); }
  const has = name => values[name] !== undefined;
  const only = allowed => Object.keys(values).every(name => allowed.includes(name));
  if (values.verify) {
    if (!has('target') || !only(['verify', 'target'])) fail('invalid_arguments');
    return { mode: 'verify', target: values.target };
  }
  const tokenEnv = values['token-env'], expect = STORE.exec(values['expect-store'] ?? '')?.[1];
  if (!NAME.test(tokenEnv ?? '') || !expect) fail('invalid_arguments');
  if (has('save-token-from-render')) {
    const variable = values['render-variable'] ?? 'BLOB_READ_WRITE_TOKEN';
    if (!SERVICE.test(values['save-token-from-render']) || !NAME.test(variable) || !has('env-file') ||
      !only(['save-token-from-render', 'env-file', 'token-env', 'expect-store', 'render-variable', 'replace'])) fail('invalid_arguments');
    return { mode: 'save-token', service: values['save-token-from-render'], variable, envFile: values['env-file'], tokenEnv, storeId: expect, replace: values.replace === true };
  }
  const concurrency = values.concurrency === undefined ? 4 : Number(values.concurrency);
  if (!has('target') || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16 ||
    !only(['env-file', 'token-env', 'expect-store', 'target', 'dry-run', 'concurrency'])) fail('invalid_arguments');
  return { mode: 'mirror', envFile: values['env-file'] ?? null, tokenEnv, storeId: expect, target: values.target, dryRun: values['dry-run'] === true, concurrency };
}

// The store a read-write token belongs to (vercel_blob_rw_<store>_<secret>), as @vercel/blob reads it.
export const tokenStore = token => TOKEN.exec(String(token ?? ''))?.[1] ?? null;

// A Blob pathname as a relative local path, or null when it cannot be one on every platform the
// mirror may be read on: no traversal, no absolute or drive path, no Windows-reserved name or
// character. A pathname ending in "/" is a folder marker (createFolder) and becomes a directory.
export function localPath(pathname) {
  if (typeof pathname !== 'string' || !pathname || pathname.length > 1024 || pathname.startsWith('/') ||
    pathname.includes('\\') || /[\x00-\x1f\x7f]/.test(pathname)) return null;
  const parts = (pathname.endsWith('/') ? pathname.slice(0, -1) : pathname).split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[<>:"|?*]/.test(part) || /[. ]$/.test(part) || RESERVED.test(part))) return null;
  return parts.join('/');
}

const isFolder = blob => blob.pathname.endsWith('/');
const iso = value => { const time = Date.parse(value); return Number.isFinite(time) ? new Date(time).toISOString() : null; };

async function attempt(sleep, run) {
  for (let round = 1; ; round++) {
    const result = await run();
    if (!result.retry || round >= ATTEMPTS) return result;
    await sleep(Math.min(30_000, (result.retryAfter ?? 2 ** round) * 1000));
  }
}

// Error bodies are never read (they can echo the request); cancelling one frees its connection.
const discard = response => response.body?.cancel().catch(() => {});

// One GET, tried again after a lost connection, 429 or 5xx (Retry-After, else 2, 4 and 8 s).
// Status 0 is no answer at all; the response is returned only with status 200.
async function getWithRetry({ fetchImpl, sleep }, url, headers) {
  return attempt(sleep, async () => {
    let response;
    try { response = await fetchImpl(url, { headers, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }); }
    catch { return { retry: true, status: 0 }; }
    if (response.status === 200) return { status: 200, response };
    await discard(response);
    if (response.status !== 429 && response.status < 500) return { status: response.status };
    return { retry: true, status: response.status, retryAfter: Number(response.headers.get('retry-after')) || undefined };
  });
}

// Every page of the store. Each row is checked before it is trusted; a pathname seen twice, a
// repeated cursor or hasMore without a cursor means the listing cannot be shown complete.
export async function listStore({ fetchImpl, sleep, token, storeId }) {
  const headers = { authorization: `Bearer ${token}`, 'x-api-version': BLOB_API_VERSION, 'x-vercel-blob-store-id': storeId };
  const blobs = [], pathnames = new Set(), cursors = new Set();
  let cursor = null, pages = 0;
  do {
    if (++pages > MAX_PAGES) fail('listing_too_many_pages', { pages: MAX_PAGES });
    const url = `${BLOB_API}?limit=${LIST_LIMIT}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const result = await getWithRetry({ fetchImpl, sleep }, url, headers);
    if (result.status === 401 || result.status === 403) fail('blob_unauthorized', { status: result.status });
    if (result.status !== 200) fail('listing_http_failed', { status: result.status, page: pages });
    let body;
    try { body = await result.response.json(); } catch { fail('listing_unreadable', { page: pages }); }
    if (!Array.isArray(body?.blobs) || typeof body.hasMore !== 'boolean') fail('listing_unreadable', { page: pages });
    for (const row of body.blobs) {
      if (typeof row?.pathname !== 'string' || !row.pathname || typeof row.url !== 'string' || !Number.isSafeInteger(row.size) || row.size < 0 || !iso(row.uploadedAt)) fail('listing_unreadable', { page: pages });
      if (pathnames.has(row.pathname)) fail('listing_duplicate_pathname', { page: pages });
      pathnames.add(row.pathname);
      blobs.push({ pathname: row.pathname, url: row.url, size: row.size, uploadedAt: iso(row.uploadedAt), ...(typeof row.etag === 'string' ? { etag: row.etag } : {}) });
    }
    if (!body.hasMore) cursor = null;
    else if (typeof body.cursor !== 'string' || !body.cursor) fail('listing_incomplete', { page: pages });
    else if (cursors.has(body.cursor)) fail('listing_cursor_repeated', { page: pages });
    else { cursors.add(body.cursor); cursor = body.cursor; }
  } while (cursor);
  return { blobs, pages, bytes: blobs.reduce((sum, blob) => sum + blob.size, 0) };
}

// Which listed objects can be written, and where. Unsafe names, names that differ only in case
// (one file on NTFS) and a file whose path another object needs as a directory are deviations.
export function planObjects(blobs, storeId) {
  const host = new RegExp(`^${storeId.toLowerCase()}\\.(?:private|public)\\.blob\\.vercel-storage\\.com$`);
  const deviations = [], entries = [], keys = new Map();
  for (const blob of blobs) {
    const path = localPath(blob.pathname);
    let parsed = null;
    try { parsed = new URL(blob.url); } catch { parsed = null; }
    if (!path) deviations.push({ code: 'unsafe_pathname', pathname: blob.pathname });
    else if (parsed?.protocol !== 'https:' || !host.test(parsed.hostname)) deviations.push({ code: 'unexpected_host', pathname: blob.pathname });
    else if (isFolder(blob) && blob.size !== 0) deviations.push({ code: 'folder_marker_with_bytes', pathname: blob.pathname });
    else {
      const key = path.toLowerCase(), other = keys.get(key)?.blob.pathname;
      // "a" and "a/" are a file and a folder at one path; "A" and "a" differ only in case.
      if (other !== undefined) deviations.push({ code: other.replace(/\/$/, '') === blob.pathname.replace(/\/$/, '') ? 'pathname_conflict' : 'pathname_case_collision', pathname: blob.pathname, other });
      else { const entry = { blob, path: `${OBJECTS}/${path}` }; keys.set(key, entry); entries.push(entry); }
    }
  }
  const directories = new Set();
  for (const { path, blob } of entries) {
    const parts = path.toLowerCase().split('/');
    for (let end = 2; end <= (isFolder(blob) ? parts.length : parts.length - 1); end++) directories.add(parts.slice(0, end).join('/'));
  }
  const usable = entries.filter(entry => {
    if (isFolder(entry.blob) || !directories.has(entry.path.toLowerCase())) return true;
    deviations.push({ code: 'pathname_conflict', pathname: entry.blob.pathname });
    return false;
  });
  return { entries: usable, deviations };
}

async function hashFile(path) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) { hash.update(chunk); bytes += chunk.length; }
  return { sha256: hash.digest('hex'), bytes };
}
async function fileSize(path) {
  try { const info = await lstat(path); return info.isFile() ? info.size : null; } catch { return null; }
}

// The whole chunk, also when the file system takes it in parts.
async function writeAll(handle, chunk) {
  for (let at = 0; at < chunk.length;) {
    const { bytesWritten } = await handle.write(chunk, at);
    if (!(bytesWritten > 0)) throw Object.assign(new Error('short write'), { code: 'EIO' });
    at += bytesWritten;
  }
}

// One object to <part> while hashing, renamed to <file> only when the byte count is the listed size.
// The bytes go through a file handle of the run's own, so a local file error (ENOSPC, EACCES, a path
// too long) is told apart from an interrupted transfer: it is thrown and becomes that object's
// write_failed, while only the transfer is tried again.
async function download({ fetchImpl, sleep, openFile, token, entry, file, part }) {
  await mkdir(dirname(file), { recursive: true });
  await mkdir(dirname(part), { recursive: true });
  const result = await attempt(sleep, async () => {
    const controller = new AbortController();
    let timer = null;
    const touch = () => { clearTimeout(timer); timer = setTimeout(() => controller.abort(), IDLE_TIMEOUT_MS); timer.unref?.(); };
    touch();
    try {
      let response;
      // identity: the listed size and the hash are of the stored bytes, never of a compressed transfer.
      try { response = await fetchImpl(entry.blob.url, { headers: { authorization: `Bearer ${token}`, 'accept-encoding': 'identity' }, redirect: 'manual', signal: controller.signal }); }
      catch { return { retry: true, status: 0 }; }
      const status = response.status;
      if (status === 429 || status >= 500) { await response.body?.cancel(); return { retry: true, status, retryAfter: Number(response.headers.get('retry-after')) || undefined }; }
      if (status !== 200) { await response.body?.cancel(); return { status }; }
      const length = response.headers.get('content-length');
      if (length !== null && !response.headers.get('content-encoding') && Number(length) !== entry.blob.size) { await response.body?.cancel(); return { status, mismatch: Number(length) }; }
      let handle;
      try { handle = await openFile(part); } catch (error) { await discard(response); throw error; }
      const hash = createHash('sha256');
      let bytes = 0, local = null, broken = false;
      // Only a failed write or close of the local file sets local; a failed source is the transfer's.
      const sink = new Writable({ write(chunk, _, done) {
        hash.update(chunk); bytes += chunk.length; touch();
        writeAll(handle, chunk).then(() => done(), error => { local ??= error; done(error); });
      } });
      try { await pipeline(response.body ? Readable.fromWeb(response.body) : Readable.from([]), sink); } catch { broken = true; }
      await handle.close().catch(error => { local ??= error; });
      if (local || broken) { await rm(part, { force: true }); if (local) throw local; return { retry: true, status: 0 }; }
      if (bytes !== entry.blob.size) { await rm(part, { force: true }); return { status, mismatch: bytes }; }
      try { await rename(part, file); } catch (error) { await rm(part, { force: true }); throw error; }
      return { status, sha256: hash.digest('hex'), bytes };
    } finally { clearTimeout(timer); }
  });
  if (result.status === 401 || result.status === 403) fail('blob_unauthorized', { status: result.status });
  if (result.sha256) return { sha256: result.sha256 };
  await rm(part, { force: true });
  if (result.status === 404) return { deviation: { code: 'object_vanished', pathname: entry.blob.pathname } };
  if (result.mismatch !== undefined) return { deviation: { code: 'download_size_mismatch', pathname: entry.blob.pathname, size: entry.blob.size, received: result.mismatch } };
  return { deviation: { code: 'download_failed', pathname: entry.blob.pathname, status: result.status } };
}

// Receipt lines, last one per pathname wins (the journal of an interrupted run is appended to).
async function readReceipt(file, strict) {
  let text;
  try { text = await readFile(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return { lines: new Map(), text: null }; throw error; }
  const lines = new Map();
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    let row = null;
    try { row = JSON.parse(line); } catch { row = null; }
    const valid = row && typeof row.pathname === 'string' && typeof row.path === 'string' && Number.isSafeInteger(row.size) && /^[a-f0-9]{64}$/.test(row.sha256 ?? '');
    if (!valid) { if (strict) fail('receipt_unreadable', { line: index + 1 }); continue; }
    lines.set(row.pathname, row);
  }
  return { lines, text };
}

// Every file under objects/ that the receipt does not name, and every leftover in .partial/.
async function untrackedFiles(target, known) {
  const found = [];
  const walk = async (relative) => {
    let names;
    try { names = await readdir(join(target, relative), { withFileTypes: true }); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const item of names) {
      const path = `${relative}/${item.name}`;
      if (item.isDirectory()) await walk(path);
      else if (!known.has(path.toLowerCase())) found.push(path);
    }
  };
  await walk(OBJECTS);
  await walk(PARTIAL);
  return found.sort();
}

// A checkout has .git (a directory, or a file in a worktree) at its root. Read from the file system,
// so a Git refusal (dubious ownership, a broken index) can never pass as "not a checkout".
function insideCheckout(path) {
  for (let folder = resolve(path); ; folder = dirname(folder)) {
    if (existsSync(join(folder, '.git'))) return true;
    if (dirname(folder) === folder) return false;
  }
}

// The target is empty, missing, or an earlier mirror of the same store; never a Git checkout.
async function prepareTarget(target, storeId, dryRun, deps) {
  if (await deps.insideCheckout(target)) fail('target_inside_checkout');
  let names = null;
  try { names = await readdir(target); } catch (error) { if (error.code !== 'ENOENT') fail('target_unreadable'); }
  if (names?.length) {
    let marker = null;
    try { marker = JSON.parse(await readFile(join(target, MARKER), 'utf8')); } catch { marker = null; }
    if (marker?.schema !== SCHEMA) fail('target_not_empty');
    if (marker.store !== `store_${storeId}`) fail('target_other_store');
  }
  if (dryRun) return;
  if (!names?.length) { await mkdir(target, { recursive: true }); await writeFile(join(target, MARKER), `${JSON.stringify({ schema: SCHEMA, store: `store_${storeId}` })}\n`); }
  await mkdir(join(target, OBJECTS), { recursive: true });
}

const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export async function mirror(options, deps) {
  const { log } = deps;
  const target = resolve(deps.cwd, options.target);
  const file = options.envFile ? parseEnv(await deps.readText(resolve(deps.cwd, options.envFile)).catch(() => fail('env_file_unreadable'))) : {};
  const token = file[options.tokenEnv] || deps.env[options.tokenEnv] || null;
  if (!token) fail('token_missing', { variable: options.tokenEnv });
  if (!tokenStore(token)) fail('token_invalid', { variable: options.tokenEnv });
  if (tokenStore(token) !== options.storeId) fail('token_other_store', { variable: options.tokenEnv, expected: `store_${options.storeId}` });
  const say = text => log(String(text).replaceAll(token, '[token]'));
  await prepareTarget(target, options.storeId, options.dryRun, deps);
  const startedAt = deps.now().toISOString();
  const listing = await listStore({ ...deps, token, storeId: options.storeId });
  const plan = planObjects(listing.blobs, options.storeId);
  const { lines: earlier } = await readReceipt(join(target, RECEIPT), false);
  // The rewritten receipt names only what is listed now: rows of objects the store has dropped since
  // would be lost from the backup, so the run stops before anything is fetched or written.
  const listed = new Set(listing.blobs.map(blob => blob.pathname));
  const dropped = [...earlier.keys()].filter(pathname => !listed.has(pathname)).sort();
  if (dropped.length) fail('receipt_would_shrink', { missing: dropped.length, pathnames: dropped.slice(0, 5),
    hint: 'kontrollera en färdig backup med --verify; spegla ett ändrat lager till en ny mapp' });
  const present = await Promise.all(plan.entries.map(async entry => (await fileSize(join(target, entry.path))) === entry.blob.size));
  say(`store_${options.storeId}: ${listing.blobs.length} objekt, ${megabytes(listing.bytes)} på ${listing.pages} sidor; ${present.filter(Boolean).length} finns lokalt med rätt storlek`);
  if (options.dryRun) {
    const summary = { schema: SCHEMA, dryRun: true, store: `store_${options.storeId}`, listed: { objects: listing.blobs.length, bytes: listing.bytes, pages: listing.pages },
      presentLocally: present.filter(Boolean).length, deviations: knownDeviations(plan.deviations) };
    for (const deviation of plan.deviations) say(`avvikelse ${deviation.code}: ${deviation.pathname}`);
    say(JSON.stringify(summary));
    return plan.deviations.length ? 1 : 0;
  }
  const needed = plan.entries.reduce((sum, entry, index) => sum + (present[index] ? 0 : entry.blob.size), 0);
  const free = await deps.freeBytes(target);
  if (free !== null && free < needed + DISK_MARGIN_BYTES) fail('disk_space', { needed, free });

  const deviations = [...plan.deviations], done = new Map();
  let journal = Promise.resolve(), downloaded = 0, skipped = 0, folders = 0, finished = 0, stopped = null;
  const record = row => {
    done.set(row.pathname, row);
    journal = journal.then(() => appendFile(join(target, RECEIPT), `${JSON.stringify(row)}\n`))
      .catch(error => { throw error instanceof MirrorError ? error : new MirrorError('receipt_write_failed', { error: String(error.code ?? 'unknown') }); });
    return journal;
  };
  const worker = async (entry) => {
    const { blob } = entry, local = join(target, ...entry.path.split('/'));
    const row = { pathname: blob.pathname, url: blob.url, size: blob.size, uploadedAt: blob.uploadedAt, ...(blob.etag ? { etag: blob.etag } : {}), path: entry.path };
    if (isFolder(blob)) { await mkdir(local, { recursive: true }); folders++; return record({ ...row, folder: true, sha256: sha256('') }); }
    const before = earlier.get(blob.pathname);
    if (before && before.url === blob.url && before.size === blob.size && before.uploadedAt === blob.uploadedAt && before.path === entry.path &&
      (await fileSize(local)) === blob.size && (await hashFile(local)).sha256 === before.sha256) { skipped++; return record({ ...row, sha256: before.sha256 }); }
    const result = await download({ ...deps, token, entry, file: local, part: join(target, PARTIAL, `${sha256(entry.path)}.part`) });
    if (result.deviation) { deviations.push(result.deviation); return; }
    downloaded++;
    return record({ ...row, sha256: result.sha256 });
  };
  let next = 0;
  await Promise.allSettled(Array.from({ length: Math.min(options.concurrency, plan.entries.length) }, async () => {
    while (!stopped && next < plan.entries.length) {
      const entry = plan.entries[next++];
      // A refused token or an unwritable receipt stops the run; a local file error is that object's deviation.
      try { await worker(entry); }
      catch (error) { if (error instanceof MirrorError) stopped ??= error; else deviations.push({ code: 'write_failed', pathname: entry.blob.pathname, error: String(error.code ?? 'unknown') }); }
      if (++finished % 100 === 0) say(`${finished}/${plan.entries.length} objekt klara`);
    }
  }));
  await journal;
  if (stopped) throw stopped;
  // Each download removes its own temporary file; the folder goes when empty, a leftover is untracked_file.
  await rmdir(join(target, PARTIAL)).catch(() => {});

  // A second listing shows whether the store changed while it was copied.
  const again = await listStore({ ...deps, token, storeId: options.storeId });
  const first = new Map(listing.blobs.map(blob => [blob.pathname, blob]));
  const second = new Map(again.blobs.map(blob => [blob.pathname, blob]));
  for (const [pathname, blob] of second) {
    const was = first.get(pathname);
    if (!was) deviations.push({ code: 'store_changed', change: 'added', pathname });
    else if (was.size !== blob.size || was.uploadedAt !== blob.uploadedAt || was.url !== blob.url) deviations.push({ code: 'store_changed', change: 'changed', pathname });
  }
  for (const pathname of first.keys()) if (!second.has(pathname)) deviations.push({ code: 'store_changed', change: 'removed', pathname });

  const rows = [...done.values()].sort((a, b) => (a.pathname < b.pathname ? -1 : a.pathname > b.pathname ? 1 : 0));
  const receipt = rows.map(row => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
  await writeFile(join(target, `${RECEIPT}.tmp`), receipt);
  await rename(join(target, `${RECEIPT}.tmp`), join(target, RECEIPT));
  for (const path of await untrackedFiles(target, new Set(rows.flatMap(row => row.folder ? [] : [row.path.toLowerCase()])))) deviations.push({ code: 'untracked_file', path });
  const summary = {
    schema: SCHEMA, store: `store_${options.storeId}`, tokenVariable: options.tokenEnv, startedAt, finishedAt: deps.now().toISOString(),
    listed: { objects: listing.blobs.length, bytes: listing.bytes, pages: listing.pages },
    mirrored: { objects: rows.length, bytes: rows.reduce((sum, row) => sum + row.size, 0), downloaded, skipped, folders },
    relisted: { objects: again.blobs.length, bytes: again.bytes },
    receipt: RECEIPT, receiptSha256: sha256(receipt), deviations: knownDeviations(deviations),
  };
  summary.ok = deviations.length === 0 && summary.mirrored.objects === summary.listed.objects && summary.relisted.objects === summary.listed.objects;
  await writeFile(join(target, SUMMARY), `${JSON.stringify(summary, null, 1)}\n`);
  for (const deviation of deviations.slice(0, 50)) say(`avvikelse ${deviation.code}: ${deviation.pathname ?? deviation.path}`);
  if (deviations.length > 50) say(`… och ${deviations.length - 50} avvikelser till i ${SUMMARY}`);
  say(`${summary.mirrored.objects} av ${summary.listed.objects} objekt speglade (${downloaded} hämtade, ${skipped} oförändrade, ${folders} mappar), ${megabytes(summary.mirrored.bytes)}; ${deviations.length} avvikelser; kvitto ${join(target, RECEIPT)}`);
  return summary.ok ? 0 : 1;
}

export async function verify(options, deps) {
  const target = resolve(deps.cwd, options.target);
  let marker, summary;
  try { marker = JSON.parse(await readFile(join(target, MARKER), 'utf8')); summary = JSON.parse(await readFile(join(target, SUMMARY), 'utf8')); }
  catch { fail('mirror_unreadable'); }
  if (marker?.schema !== SCHEMA || summary?.schema !== SCHEMA || summary.store !== marker.store) fail('mirror_unreadable');
  const { lines, text } = await readReceipt(join(target, RECEIPT), true);
  const deviations = [];
  if (text === null || sha256(text) !== summary.receiptSha256) deviations.push({ code: 'receipt_changed' });
  if (lines.size !== summary.mirrored?.objects) deviations.push({ code: 'receipt_count', receipt: lines.size, summary: summary.mirrored?.objects ?? null });
  let bytes = 0;
  for (const row of lines.values()) {
    const path = localPath(row.path.startsWith(`${OBJECTS}/`) ? row.path.slice(OBJECTS.length + 1) : '');
    if (!path || `${OBJECTS}/${path}` !== row.path) { deviations.push({ code: 'unsafe_pathname', pathname: row.pathname }); continue; }
    const local = join(target, ...row.path.split('/'));
    if (row.folder) { const info = await stat(local).catch(() => null); if (!info?.isDirectory()) deviations.push({ code: 'missing', pathname: row.pathname }); continue; }
    const size = await fileSize(local);
    if (size === null) { deviations.push({ code: 'missing', pathname: row.pathname }); continue; }
    const actual = await hashFile(local);
    if (actual.bytes !== row.size || actual.sha256 !== row.sha256) deviations.push({ code: 'changed', pathname: row.pathname });
    else bytes += actual.bytes;
  }
  for (const path of await untrackedFiles(target, new Set([...lines.values()].flatMap(row => row.folder ? [] : [row.path.toLowerCase()])))) deviations.push({ code: 'untracked_file', path });
  for (const deviation of knownDeviations(deviations).slice(0, 50)) deps.log(`avvikelse ${deviation.code}: ${deviation.pathname ?? deviation.path ?? ''}`.trim());
  deps.log(`${summary.store}: ${lines.size} poster i kvittot, ${megabytes(bytes)} kontrollerade; ${deviations.length} avvikelser${summary.ok === true ? '' : '; speglingens sammanfattning har ok: false'}`);
  return deviations.length === 0 && summary.ok === true ? 0 : 1;
}

// One variable of a Render service (env-vars pages: [{ envVar: { key, value }, cursor }]).
// A lost connection, 429 and 5xx are tried again like the Blob listing; error bodies are cancelled unread.
async function renderVariable({ fetchImpl, sleep, key, service, variable }) {
  let cursor = null;
  for (let page = 0; page < 20; page++) {
    const url = `${RENDER_API}/services/${service}/env-vars?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const result = await getWithRetry({ fetchImpl, sleep }, url, { Authorization: `Bearer ${key}`, Accept: 'application/json' });
    if (result.status === 0) fail('render_transport_failed');
    if (result.status === 401 || result.status === 403) fail('render_unauthorized', { status: result.status });
    if (result.status !== 200) fail('render_http_failed', { status: result.status });
    let rows;
    try { rows = await result.response.json(); } catch { fail('render_response_unreadable'); }
    if (!Array.isArray(rows)) fail('render_response_unreadable');
    const row = rows.find(item => item?.envVar?.key === variable);
    if (row) return typeof row.envVar.value === 'string' ? row.envVar.value : fail('render_variable_unreadable', { variable });
    cursor = rows.length === 100 ? rows.at(-1)?.cursor ?? null : null;
    if (!cursor) break;
  }
  fail('render_variable_missing', { variable });
}

// Outside every checkout the file can never be committed; inside one, only Git's own "ignored" answer counts.
function ignoredByGit(file) {
  if (!insideCheckout(dirname(file))) return true;
  return spawnSync('git', ['-C', dirname(file), 'check-ignore', '-q', '--', basename(file)], { encoding: 'utf8', windowsHide: true }).status === 0;
}

export async function saveToken(options, deps) {
  const envFile = resolve(deps.cwd, options.envFile);
  // The token is first written to <file>.tmp and then renamed: Git must ignore both names.
  for (const file of [envFile, `${envFile}.tmp`]) if (!deps.ignored(file)) fail('env_file_not_ignored', { file: basename(file) });
  let key;
  try { key = await readRenderKey([envFile], deps.readText); } catch (error) { fail(error.code ?? 'render_key_missing'); }
  const token = await renderVariable({ ...deps, key, service: options.service, variable: options.variable });
  if (!TOKEN.test(token)) fail('token_invalid', { variable: options.variable });
  if (tokenStore(token) !== options.storeId) fail('token_other_store', { variable: options.variable, expected: `store_${options.storeId}` });
  const text = await deps.readText(envFile);
  const before = parseEnv(text), current = before[options.tokenEnv];
  const where = `${options.tokenEnv} i ${envFile} (store_${options.storeId}, ${options.variable} ur ${options.service})`;
  if (current === token) { deps.log(`oförändrad: ${where}`); return 0; }
  if (current !== undefined && !options.replace) fail('token_env_exists', { variable: options.tokenEnv });
  const line = `${options.tokenEnv}=${token}`;
  // Within one line only ([ \t], never \s across line breaks): blank lines above, the indent and an
  // export prefix (spaces, as parseEnv reads it) stay, and a CRLF line keeps its \r.
  const pattern = new RegExp(`^([ \\t]*(?:export +)?)${options.tokenEnv}[ \\t]*=[^\\r\\n]*(?=\\r?$)`, 'gm');
  const next = current !== undefined ? text.replace(pattern, (_, prefix) => `${prefix}${line}`) : `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`;
  // The written file must read as the old one with only this variable set to the token.
  const after = parseEnv(next), expected = { ...before, [options.tokenEnv]: token };
  if (Object.keys(after).length !== Object.keys(expected).length || Object.keys(expected).some(name => after[name] !== expected[name])) fail('token_env_replace_unsafe', { variable: options.tokenEnv });
  await deps.writeText(`${envFile}.tmp`, next);
  await rename(`${envFile}.tmp`, envFile);
  deps.log(`${current !== undefined ? 'ersatt' : 'sparad'}: ${where}`);
  return 0;
}

export async function runBlobMirror(argv, overrides = {}) {
  const deps = {
    fetchImpl: globalThis.fetch, sleep: ms => new Promise(done => setTimeout(done, ms)), now: () => new Date(), cwd: process.cwd(), env: process.env,
    readText: path => readFile(path, 'utf8'), writeText: (path, text) => writeFile(path, text, { mode: 0o600 }), log: line => console.log(line),
    ignored: ignoredByGit, insideCheckout, openFile: path => open(path, 'w'),
    freeBytes: async path => { try { const info = await statfs(path); return info.bavail * info.bsize; } catch { return null; } },
    ...overrides,
  };
  const options = parseCommand(argv);
  if (options.mode === 'verify') return verify(options, deps);
  if (options.mode === 'save-token') return saveToken(options, deps);
  return mirror(options, deps);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help')) { console.log(USAGE); process.exit(0); }
  runBlobMirror(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
    const known = error instanceof MirrorError;
    console.error(`blob-mirror: refused ${known ? error.code : 'unexpected_error'}${known && Object.keys(error.detail).length ? ` ${JSON.stringify(error.detail)}` : ''}`);
    if (known && error.code === 'invalid_arguments') console.error(USAGE);
    process.exitCode = 2;
  });
}
