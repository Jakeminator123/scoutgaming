// Publiceringens kontroll läser Blobs metadata i stället för att ladda ner klippet, och nedladdningscachen
// i tmpdir har ett bytes-tak (Vercels /tmp är 512 MB; emils-spelbolag hade ≈ 655 MB klipp, 6–7 nov 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,readdir,rm,utimes,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createBlobMediaStore,PRIVATE_MEDIA_CACHE_BYTES} from '../../../../../packages/studio-registry/server/blob-reader.mjs';

const token = 'fixture-server-only', contentType = 'video/mp4';
function clip(label, padding = 0) {
  const bytes = Buffer.concat([Buffer.from(`0000ftypisom00000cache-budget:${label}`), Buffer.alloc(padding, 7)]), sha256 = createHash('sha256').update(bytes).digest('hex');
  return {bytes, record:{provider:'vercel-blob', pathname:`croupier/videos/${randomUUID()}/${sha256}.mp4`, sha256, size:bytes.length, contentType}};
}
class BlobNotFoundError extends Error {}
async function fixture(t, extraEnv = {}) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'croupier-private-media-check-'));
  t.after(() => rm(cacheDir, {recursive:true, force:true}));
  const objects = new Map(), calls = [];
  const blobClient = {
    BlobNotFoundError,
    async get(path) {
      calls.push({method:'get', path});
      const value = objects.get(path); if (!value) return null;
      return {statusCode:200, stream:new Response(value.bytes).body, blob:{pathname:path, url:`https://fixture.private.blob.vercel-storage.com/${path}`, contentType:value.contentType, size:value.bytes.length}};
    },
    async head(path, options) {
      calls.push({method:'head', path}); assert.equal(options.token, token); assert.ok(options.abortSignal instanceof AbortSignal);
      const value = objects.get(path); if (!value) throw new BlobNotFoundError('missing');
      if (value.headFailure) throw value.headFailure;
      return {pathname:value.pathname ?? path, url:value.url ?? `https://fixture.private.blob.vercel-storage.com/${path}`, size:value.bytes.length, contentType:value.contentType, uploadedAt:new Date()};
    },
  };
  const store = createBlobMediaStore({clientFactory:async () => assert.fail('every call names its fixture client'), defaultCacheDir:cacheDir});
  const options = {env:{BLOB_READ_WRITE_TOKEN:token, ...extraEnv}, blobClient, cacheDir};
  const add = ({bytes, record}, patch = {}) => objects.set(record.pathname, {bytes, contentType, ...patch});
  const files = async () => (await readdir(cacheDir)).sort();
  const cacheName = record => `${createHash('sha256').update(record.pathname).digest('hex')}.mp4`;
  return {store, options, objects, calls, add, files, cacheName, cacheDir};
}

test('the publication check compares Blob metadata with the registered record and never downloads', async t => {
  const f = await fixture(t), item = clip('metadata'), check = record => f.store.checkPrivateMediaMetadata(record, f.options);
  assert.equal(await check(item.record), 404, 'missing object');
  f.add(item);
  assert.equal(await check(item.record), 200);
  f.add(item, {bytes:Buffer.concat([item.bytes, Buffer.from('x')])});
  assert.equal(await check(item.record), 409, 'another size');
  f.add(item, {contentType:'video/webm'});
  assert.equal(await check(item.record), 409, 'another content type');
  f.add(item, {pathname:'croupier/other.mp4'});
  assert.equal(await check(item.record), 503, 'another object');
  f.add(item, {url:`https://fixture.public.blob.vercel-storage.com/${item.record.pathname}`});
  assert.equal(await check(item.record), 503, 'not the private store');
  f.add(item, {headFailure:Object.assign(Error('provider down'), {statusCode:500})});
  assert.equal(await check(item.record), 503, 'provider error');
  f.add(item);
  assert.equal(await f.store.checkPrivateMediaMetadata(item.record, {...f.options, env:{}}), 503, 'storage not configured');
  assert.equal(await check({...item.record, sha256:'0'.repeat(64)}), 422, 'invalid record');
  assert.equal(f.calls.some(call => call.method === 'get'), false);
  assert.deepEqual(await f.files(), [], 'nothing is cached');
});

test('the download cache keeps its byte budget: least recently used files go first, counted from what is already on disk', async t => {
  const size = clip('x').bytes.length, budget = size * 2 + 4;
  const f = await fixture(t, {CROUPIER_PRIVATE_MEDIA_CACHE_BYTES:String(budget)});
  // Left by an earlier instance: an old cache file is counted and removed first; a .part file is a
  // download in progress and is never counted or removed.
  await writeFile(join(f.cacheDir, 'earlier.mp4'), Buffer.alloc(size));
  const old = new Date(Date.now() - 3600_000); await utimes(join(f.cacheDir, 'earlier.mp4'), old, old);
  await writeFile(join(f.cacheDir, 'in-progress.mp4.part'), Buffer.alloc(budget * 4));
  const [a, b, c] = ['a', 'b', 'c'].map(clip); for (const item of [a, b, c]) f.add(item);
  const head = async item => assert.equal((await f.store.getPrivateMedia(item.record, new Request('http://localhost/media', {method:'HEAD'}), f.options)).status, 200);
  await head(a);
  assert.deepEqual(await f.files(), [f.cacheName(a.record), 'earlier.mp4', 'in-progress.mp4.part'].sort());
  await head(b);
  assert.deepEqual(await f.files(), [f.cacheName(a.record), f.cacheName(b.record), 'in-progress.mp4.part'].sort());
  await head(a); // a is now the most recently used
  await head(c);
  assert.deepEqual(await f.files(), [f.cacheName(a.record), f.cacheName(c.record), 'in-progress.mp4.part'].sort());
  // An evicted file is downloaded and hashed again when it is needed.
  const gets = f.calls.filter(call => call.method === 'get').length;
  const response = await f.store.getPrivateMedia(b.record, new Request('http://localhost/media'), f.options);
  assert.equal(response.status, 200); assert.deepEqual(Buffer.from(await response.arrayBuffer()), b.bytes);
  assert.equal(f.calls.filter(call => call.method === 'get').length, gets + 1);
});

test('a file being served is never evicted', async t => {
  // a is large enough that its response is still reading the file when the others arrive.
  const a = clip('a', 4 * 1024 * 1024), [b, c, d] = ['b', 'c', 'd'].map(name => clip(name));
  const f = await fixture(t, {CROUPIER_PRIVATE_MEDIA_CACHE_BYTES:String(a.bytes.length + b.bytes.length + 4)});
  for (const item of [a, b, c, d]) f.add(item);
  const head = item => f.store.getPrivateMedia(item.record, new Request('http://localhost/media', {method:'HEAD'}), f.options);
  // a is open for a response that has not been read yet.
  const serving = await f.store.getPrivateMedia(a.record, new Request('http://localhost/media'), f.options);
  assert.equal(serving.status, 200);
  assert.equal((await head(b)).status, 200);
  assert.equal((await head(c)).status, 200);
  assert.deepEqual(await f.files(), [f.cacheName(a.record), f.cacheName(c.record)].sort(), 'b went instead of the served a');
  assert.deepEqual(Buffer.from(await serving.arrayBuffer()), a.bytes, 'the served response is complete');
  // Once a is released it is the oldest, and the next download removes it.
  assert.equal((await head(d)).status, 200);
  assert.deepEqual(await f.files(), [f.cacheName(c.record), f.cacheName(d.record)].sort());
});

test('a removal that fails never fails a serving', async t => {
  const size = clip('x').bytes.length, f = await fixture(t, {CROUPIER_PRIVATE_MEDIA_CACHE_BYTES:String(size * 2 + 4)});
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(clip); for (const item of [a, b, c, d]) f.add(item);
  const head = item => f.store.getPrivateMedia(item.record, new Request('http://localhost/media', {method:'HEAD'}), f.options);
  assert.equal((await head(a)).status, 200);
  assert.equal((await head(b)).status, 200);
  // a cannot be removed (a directory took its name).
  await rm(join(f.cacheDir, f.cacheName(a.record)));
  await mkdir(join(f.cacheDir, f.cacheName(a.record)));
  assert.equal((await head(c)).status, 200);
  assert.deepEqual(await f.files(), [a, b, c].map(item => f.cacheName(item.record)).sort());
  // It is counted again, and later removals still keep the budget for the rest.
  assert.equal((await head(d)).status, 200);
  assert.deepEqual(await f.files(), [f.cacheName(a.record), f.cacheName(d.record)].sort());
});

test('the cache budget defaults to 400 MB and ignores an unreadable setting', async t => {
  assert.equal(PRIVATE_MEDIA_CACHE_BYTES, 400 * 1024 * 1024);
  for (const value of ['abc', '0', '-5', '']) {
    const f = await fixture(t, {CROUPIER_PRIVATE_MEDIA_CACHE_BYTES:value}), items = ['a', 'b', 'c'].map(clip);
    for (const item of items) { f.add(item); assert.equal((await f.store.getPrivateMedia(item.record, new Request('http://localhost/media', {method:'HEAD'}), f.options)).status, 200); }
    assert.equal((await f.files()).length, 3);
  }
});
