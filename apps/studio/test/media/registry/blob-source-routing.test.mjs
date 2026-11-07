import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { getVideoResponse, getLabVideoResponse, loadVideoRegistry } from '../../fixtures/local-video-registry.mjs';
import { createEmptyRuntimeMediaCatalog } from '../../../../../packages/studio-registry/server/runtime-catalog.mjs';

const bytes = Buffer.from('0000ftypisom00000-isolated-blob-routing-exact-video-bytes');
const hash = value => createHash('sha256').update(value).digest('hex');
const request = (id, method = 'GET', headers = {}) => new Request(`http://localhost:4188/api/videos/${id}`, { method, headers });
const jsonFile = (file, data) => writeFile(file, JSON.stringify(data));

// One uploaded private-Blob clip under the explicit empty runtime catalogue. There is no presentation bank.
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'croupier-blob-routing-'));
  t.after(async () => {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.match(basename(root), /^croupier-blob-routing-/);
    await rm(root, { recursive: true, force: true });
  });
  const id = randomUUID(), sha256 = hash(bytes), pathname = `croupier/videos/${id}/${sha256}.mp4`;
  const uploadDir = join(root, 'uploads');
  await mkdir(uploadDir);
  await jsonFile(join(uploadDir, 'index.json'), { schemaVersion: 1, videos: [{ id, sha256, size: bytes.length, extension: 'mp4',
    classification: { label: 'Exact uploaded goodluck', dealerId: 'vera', eventId: 'speak.goodluck', kind: 'speech', role: 'alternative', situation: 'goodluck', notes: '' },
    storage: { provider: 'vercel-blob', pathname, sha256, size: bytes.length, contentType: 'video/mp4' },
  }] });
  const calls = [], objects = new Map([[pathname, { bytes, contentType: 'video/mp4' }]]);
  const env = { BLOB_READ_WRITE_TOKEN: 'test-only-private-token' };
  const blobClient = {
    async get(path, options) {
      calls.push(path);
      assert.equal(options.access, 'private');
      assert.equal(options.token, env.BLOB_READ_WRITE_TOKEN);
      const object = objects.get(path);
      if (!object) return null;
      return { statusCode: 200, stream: new Response(object.bytes).body, blob: {
        pathname: path, url: `https://routingfixture.private.blob.vercel-storage.com/${path}`,
        size: object.bytes.length, contentType: object.contentType,
      } };
    },
  };
  const options = { repositoryRoot: root, env, blobClient, runtimeCatalog: createEmptyRuntimeMediaCatalog(), cacheDir: join(root, 'cache'), uploadDir };
  return { root, id, pathname, calls, objects, options };
}

test('uploaded private Blob storage is readable under the empty catalogue', async t => {
  const f = await fixture(t);
  const response = await getVideoResponse(f.id, request(f.id), f.options);
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  const inventory = await loadVideoRegistry(f.options);
  assert.deepEqual(inventory.families, []);
  const uploaded = inventory.videos.find(entry => entry.id === f.id);
  assert.equal(uploaded.storage, 'private-blob');
  assert.equal(uploaded.bindingScope, 'lab-only');
  assert.equal(uploaded.reviewStatus, 'unreviewed');
  assert.deepEqual(f.calls, [f.pathname]);
});

test('a catalogue that still carries the retired bank is unavailable, never a partial inventory', async t => {
  const f = await fixture(t);
  const runtimeCatalog = { ...f.options.runtimeCatalog, presentation: { schemaVersion: 2, source: 'emil/dealklipp-v1', families: [], items: [] } };
  await assert.rejects(loadVideoRegistry({ ...f.options, runtimeCatalog, strict: true }), { status: 503 });
  const lenient = await loadVideoRegistry({ ...f.options, runtimeCatalog });
  assert.equal(lenient.summary.snapshotReadable, false);
  assert.equal((await getVideoResponse(f.id, request(f.id), { ...f.options, runtimeCatalog })).status, 503);
  assert.deepEqual(f.calls, []);
});

test('unknown IDs and foreign origins never reach private Blob storage', async t => {
  const f = await fixture(t);
  assert.equal((await getVideoResponse('00000000-0000-0000-0000-000000000000', request('00000000-0000-0000-0000-000000000000'), f.options)).status, 404);
  assert.equal((await getVideoResponse(f.id, request(f.id, 'GET', { Origin: 'https://evil.invalid' }), f.options)).status, 403);
  assert.deepEqual(f.calls, []);
});

test('cloud gateway authenticates Next loopback alias before private HEAD and Range routing', async t => {
  const keys = ['LAB_PUBLIC_URL', 'CROUPIER_LAB_INTERNAL_SECRET'];
  const saved = keys.map(key => [key, process.env[key]]);
  t.after(() => { for (const [key, value] of saved) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  process.env.LAB_PUBLIC_URL = 'https://lab.fixture.invalid';
  process.env.CROUPIER_LAB_INTERNAL_SECRET = 'gateway-fixture-secret-at-least-32-characters';
  const f = await fixture(t);
  const headers = { host: 'lab.fixture.invalid', 'x-forwarded-host': 'lab.fixture.invalid', 'x-forwarded-proto': 'https',
    origin: process.env.LAB_PUBLIC_URL, 'sec-fetch-site': 'same-origin', 'x-croupier-lab-authorized': process.env.CROUPIER_LAB_INTERNAL_SECRET,
  };
  for (const authorization of [undefined, 'foreign-secret']) {
    const denied = { ...headers };
    if (authorization === undefined) delete denied['x-croupier-lab-authorized']; else denied['x-croupier-lab-authorized'] = authorization;
    await assert.rejects(getLabVideoResponse(f.id, request(f.id, 'GET', denied), f.options), { statusCode: 403 });
  }
  assert.equal(f.calls.length, 0);
  const head = await getLabVideoResponse(f.id, request(f.id, 'HEAD', headers), f.options);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(Number(head.headers.get('content-length')), bytes.length);
  const partial = await getLabVideoResponse(f.id, request(f.id, 'GET', { ...headers, range: 'bytes=3-9' }), f.options);
  assert.equal(partial.status, 206);
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), bytes.subarray(3, 10));
  assert.deepEqual(f.calls, [f.pathname]);
});
