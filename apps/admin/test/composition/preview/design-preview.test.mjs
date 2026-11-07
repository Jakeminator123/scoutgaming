import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { designPreviewFile, serveDesignPreview, servePublicLobby, designPreviewAuthRedirect } from '../../../lib/design-preview.mjs';
import { studioLoginReturnTo, studioLoginDestination } from '../../../lib/studio-login-client.mjs';
import { platformConfiguration, platformRoute } from '../../../../../packages/navigation/server/platform-routing.mjs';
import { createBlobMediaStore } from '../../../../../packages/studio-registry/server/blob-reader.mjs';
import { createMediaBlobIndex } from '../../../../../packages/studio-registry/server/media-blob-index.mjs';
import { createMediaLayout } from '../../../../../packages/studio-registry/server/media-layout.mjs';
import { createMediaRuntimeServices } from '../../../../../packages/studio-registry/server/media-runtime.mjs';

test('preview documents and assets have exact route boundaries', () => {
  // Gamla Admins dokument (admin/index.html) finns inte längre: Admins sidor är Next-sidor.
  for (const path of [[], ['dealers'], ['admin','operators']]) assert.equal(designPreviewFile(path), null);
  assert.equal(designPreviewFile(['_assets','admin','chat-import.js']), 'admin/chat-import.js');
  assert.equal(designPreviewFile(['lobby']), 'lobby/index.html');
  assert.equal(designPreviewFile(['_assets','lobby','images','dealers','astrid.jpg']), 'lobby/images/dealers/astrid.jpg');
  for (const path of [['api'], ['_assets','admin','..','private.js'], ['_assets','admin','.env'],
    ['_assets','admin','index.html'], ['_assets','elsewhere','file.js'], ['%2e%2e'], ['admin','payments','delete'], ['admin\\accounts']])
    assert.equal(designPreviewFile(path), null);
});

test('lobby media lookup is lazy, validates paths and runs only after Admin authorization', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lobby-lazy-reader-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const clip = ['_assets', 'lobby', 'videos', 'sample.mp4'];
  for (const surface of ['lobby', 'public-lobby']) {
    await mkdir(join(root, surface, 'videos'), { recursive: true });
    await writeFile(join(root, surface, 'videos', 'sample.mp4'), 'build fallback');
  }
  let reads = 0, authorized = false;
  const readMedia = async (alias, request) => {
    reads++;
    assert.equal(alias, '/media/site/runtime/lobby/videos/sample.mp4');
    assert.equal(new URL(request.url).origin, 'https://studio.test');
    assert.equal(request.headers.get('cookie'), 'session=fixture');
    if (request.url.includes('/admin/')) assert.equal(authorized, true);
    return null;
  };
  const request = path => new Request('https://studio.test/' + path, { headers: { cookie: 'session=fixture' } });
  await assert.rejects(serveDesignPreview(request('admin/' + clip.join('/')), clip, {
    root, readMedia, authorize: async () => { throw Error('denied'); },
  }), /denied/);
  assert.equal(reads, 0);
  for (const surface of ['admin', 'lobby']) {
    const serve = surface === 'admin' ? serveDesignPreview : servePublicLobby;
    const options = { root, readMedia, authorize: async () => { authorized = true; } };
    for (const segments of [[], ['_data', 'catalog'], ['_assets', 'admin', 'app.js'],
      ['_assets', 'lobby', 'app.js'], ['_assets', 'lobby', 'theme.css'], ['_assets', 'fonts', 'inter.woff2'],
      ['_assets', 'lobby', 'clip.mp4'], ['_assets', 'lobby', 'images', 'script.svg'],
      ['_assets', 'lobby', 'videos', '..', 'sample.mp4'], ['_assets', 'lobby', 'videos', '%2e%2e', 'sample.mp4'],
      ['_assets', 'lobby', 'videos', 'x%2fsample.mp4'], ['_assets', 'lobby', 'videos', 'x\\sample.mp4']]) {
      const response = await serve(request(surface + '/' + segments.join('/')), segments, options);
      await response.body?.cancel();
    }
    assert.equal(reads, surface === 'admin' ? 0 : 1);
    const fallback = await serve(request(surface + '/' + clip.join('/')), clip, options);
    assert.equal(fallback.status, 200); assert.equal(await fallback.text(), 'build fallback');
    const rejected = await serve(new Request('https://studio.test/' + surface, { method: 'POST' }), clip, options);
    assert.equal(rejected.status, 405);
  }
  assert.equal(reads, 2);
});

// Real catalog, public-index and private-byte readers with synthetic provider
// bytes. The scoped repository and Blob SDK boundary never contact a service.
async function lobbyBlobFixture(t, mode = 'ok') {
  const root = await mkdtemp(join(tmpdir(), 'lobby-blob-reader-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const body = Buffer.from('0123456789'), sha256 = createHash('sha256').update(body).digest('hex');
  const logicalPath = 'site/runtime/lobby/videos/sample.mp4';
  const storage = { provider: 'vercel-blob', pathname: `croupier/media/site/runtime/lobby/00000000-0000-4000-8000-000000000001/${sha256}.mp4`, sha256, size: body.length, contentType: 'video/mp4' };
  const access = ['private', 'source'].includes(mode) ? mode : 'public';
  const catalog = { schemaVersion: 1, layout: { schemaVersion: 1, roots: {}, files: [
    { path: logicalPath, legacyPath: 'fixture/sample.mp4', access, sha256, size: body.length },
  ] }, blobIndex: { schemaVersion: 1, namespace: 'croupier/media', verification: 'readback-sha256', files: [
    { logicalPath, access, sha256, size: body.length, storage },
  ] }, presentation: {}, legacy: {} };
  if (mode === 'index-mismatch') catalog.blobIndex.files[0].size++;
  if (mode === 'unregistered') { catalog.layout.files = []; catalog.blobIndex.files = []; }
  let reads = 0, downloads = 0;
  const scope = { environment: 'test-lobby', workspaceId: 'isolated' };
  const repository = { scope, readRuntimeCatalog: async () => {
    reads++;
    if (mode === 'catalog-error') throw Error('catalog unavailable');
    return { revision: 'a'.repeat(64), value: structuredClone(catalog) };
  } };
  const { getPrivateMedia } = createBlobMediaStore({ defaultCacheDir: join(root, 'cache'), clientFactory: async () => ({
    get: async (pathname, options) => {
      downloads++; assert.equal(pathname, storage.pathname); assert.equal(options.access, 'private');
      assert.equal(options.token, 'synthetic-only');
      if (mode === 'missing') return null;
      if (mode === 'provider-error') throw Error('provider unavailable');
      return { statusCode: 200, headers: new Headers(), stream: new Response(mode === 'corrupt' ? '9876543210' : body).body,
        blob: { ...storage, url: `https://fixture.private.blob.vercel-storage.com/${pathname}` } };
    },
  }) });
  const readMediaLayout = () => { throw Error('disk catalog forbidden'); };
  const { resolvePublicMedia } = createMediaLayout({ repositoryRoot: root, readMediaLayout });
  const index = createMediaBlobIndex({ repositoryRoot: root, getPrivateMedia, readMediaLayout });
  const { createStudioMediaRuntime } = createMediaRuntimeServices({ repositoryRoot: root,
    createNeonVideoRegistry: () => ({ load: async () => { throw Error('video registry is unrelated'); } }), resolvePublicMedia, ...index });
  const runtime = createStudioMediaRuntime({ repository, scope, env: { BLOB_READ_WRITE_TOKEN: 'synthetic-only' } });
  return { root, body, sha256, catalog,
    publicMediaResponse: runtime.publicMediaResponse,
    readMedia: (path, request) => runtime.publicMediaResponse(path, request, { rejectNonPublic: true }),
    counts: () => ({ reads, downloads }) };
}

test('registered lobby media keeps range, HEAD, validators and isolation on both browser URLs', async t => {
  const fixture = await lobbyBlobFixture(t), { root, readMedia, sha256 } = fixture;
  const segments = ['_assets', 'lobby', 'videos', 'sample.mp4'], etag = `"sha256-${sha256}"`;
  for (const surface of ['admin', 'lobby']) {
    let authorizations = 0;
    const serve = (headers = {}, method = 'GET') => (surface === 'admin' ? serveDesignPreview : servePublicLobby)(
      new Request('https://studio.test/' + surface + '/' + segments.join('/'), { method, headers }), segments,
      { root, readMedia, authorize: async () => { authorizations++; } });
    const full = await serve();
    assert.equal(full.status, 200); assert.equal(await full.text(), '0123456789');
    assert.equal(full.headers.get('etag'), etag);
    assert.equal(full.headers.get('content-type'), 'video/mp4');
    assert.equal(full.headers.get('cache-control'), 'private, max-age=3600');
    assert.equal(full.headers.get('vary'), 'Cookie');
    assert.equal(full.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(full.headers.get('x-content-type-options'), 'nosniff');
    assert.match(full.headers.get('content-security-policy'), /media-src 'self' blob:;/);
    assert.doesNotMatch([...full.headers].flat().join(' '), /vercel-storage|synthetic-only/);
    const head = await serve({ range: 'bytes=2-5' }, 'HEAD');
    assert.equal(head.status, 200); assert.equal(await head.text(), '');
    assert.equal(head.headers.get('content-length'), '10'); assert.equal(head.headers.get('content-range'), null);
    for (const [range, expected, contentRange] of [['bytes=2-5', '2345', 'bytes 2-5/10'], ['bytes=-3', '789', 'bytes 7-9/10'], ['bytes=7-', '789', 'bytes 7-9/10']]) {
      const part = await serve({ range, 'if-range': etag });
      assert.equal(part.status, 206); assert.equal(await part.text(), expected);
      assert.equal(part.headers.get('content-range'), contentRange);
      assert.equal(part.headers.get('content-length'), String(expected.length));
    }
    for (const ifRange of ['"old-build-tag"', 'W/' + etag, 'Thu, 01 Jan 1970 00:00:00 GMT']) {
      const whole = await serve({ range: 'bytes=2-5', 'if-range': ifRange });
      assert.equal(whole.status, 200); assert.equal(await whole.text(), '0123456789');
    }
    for (const method of ['GET', 'HEAD']) for (const tag of [etag, 'W/' + etag, '"other", ' + etag, '*']) {
      const unchanged = await serve({ 'if-none-match': tag, range: 'bytes=100-' }, method);
      assert.equal(unchanged.status, 304); assert.equal(await unchanged.text(), '');
      assert.equal(unchanged.headers.get('content-length'), null); assert.equal(unchanged.headers.get('content-range'), null);
      assert.equal(unchanged.headers.get('etag'), etag); assert.equal(unchanged.headers.get('cache-control'), 'private, max-age=3600');
    }
    const changed = await serve({ 'if-none-match': '"old"', range: 'bytes=2-5' });
    assert.equal(changed.status, 206); assert.equal(await changed.text(), '2345');
    for (const range of ['bytes=100-', 'bytes=1-2,4-5']) {
      const invalid = await serve({ range });
      assert.equal(invalid.status, 416); assert.equal(invalid.headers.get('content-range'), 'bytes */10');
      assert.equal(invalid.headers.get('cache-control'), 'private, no-store'); await invalid.text();
    }
    for (const headers of [{ origin: 'https://foreign.test' }, { 'sec-fetch-site': 'cross-site' }]) {
      const denied = await serve(headers); assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('cache-control'), 'private, no-store'); await denied.text();
    }
    if (surface === 'admin') assert.equal(authorizations, 21);
  }
  assert.equal(fixture.counts().downloads, 1, 'both aliases share the verified byte cache');
  assert.ok(fixture.counts().reads > 40, 'catalog resolution is fresh for every request');
});

test('registered failures never revive build bytes or validators; private/source catalog rows stay hidden', async t => {
  const segments = ['_assets', 'lobby', 'videos', 'sample.mp4'];
  for (const mode of ['catalog-error', 'index-mismatch', 'missing', 'provider-error', 'corrupt', 'private', 'source']) {
    const fixture = await lobbyBlobFixture(t, mode);
    if (['private', 'source'].includes(mode)) assert.equal(await fixture.publicMediaResponse(
      '/media/site/runtime/lobby/videos/sample.mp4', new Request('https://studio.test/media/site/runtime/lobby/videos/sample.mp4')), null,
    'callers without opt-in retain the existing routing signal');
    for (const surface of ['admin', 'lobby']) {
      const directory = surface === 'admin' ? 'lobby' : 'public-lobby';
      await mkdir(join(fixture.root, directory, 'videos'), { recursive: true });
      await writeFile(join(fixture.root, directory, 'videos', 'sample.mp4'), 'old build bytes');
      for (const method of ['GET', 'HEAD']) for (const headers of [{}, { 'if-none-match': '*' }, { range: 'bytes=0-2', 'if-none-match': '*' }]) {
        const response = await (surface === 'admin' ? serveDesignPreview : servePublicLobby)(
          new Request('https://studio.test/' + surface + '/' + segments.join('/'), { method, headers }), segments,
          { ...fixture, authorize: async () => {} });
        assert.equal(response.status, ['private', 'source'].includes(mode) ? 404 : 503, `${mode} ${surface} ${method}`);
        assert.equal(response.headers.get('cache-control'), 'private, no-store');
        assert.equal(response.headers.get('etag'), null); assert.doesNotMatch(await response.text(), /old build bytes/);
      }
    }
    if (['private', 'source', 'catalog-error', 'index-mismatch'].includes(mode)) assert.equal(fixture.counts().downloads, 0);
  }
});

test('only an absent logical registration permits old build bytes and conditional fallback', async t => {
  const fixture = await lobbyBlobFixture(t, 'unregistered');
  const segments = ['_assets', 'lobby', 'videos', 'sample.mp4'];
  for (const surface of ['admin', 'lobby']) {
    const directory = surface === 'admin' ? 'lobby' : 'public-lobby';
    await mkdir(join(fixture.root, directory, 'videos'), { recursive: true });
    await writeFile(join(fixture.root, directory, 'videos', 'sample.mp4'), 'old build bytes');
    for (const method of ['GET', 'HEAD']) for (const conditional of [false, true]) {
      const response = await (surface === 'admin' ? serveDesignPreview : servePublicLobby)(
        new Request('https://studio.test/' + surface + '/' + segments.join('/'), { method,
          headers: conditional ? { 'if-none-match': '*' } : {} }), segments, { ...fixture, authorize: async () => {} });
      assert.equal(response.status, conditional ? 304 : 200);
      assert.equal(await response.text(), method === 'HEAD' || conditional ? '' : 'old build bytes');
      assert.equal(response.headers.get('cache-control'), 'private, max-age=3600');
    }
  }
  assert.equal(fixture.counts().reads, 8); assert.equal(fixture.counts().downloads, 0);
});

test('a conditional lobby response closes the verified descriptor when its unread body is cancelled', async t => {
  const fixture = await lobbyBlobFixture(t);
  const probe = await open(join(fixture.root, 'descriptor-probe'), 'w+');
  const prototype = Object.getPrototypeOf(probe); await probe.close();
  const createStream = prototype.createReadStream, handles = [];
  t.mock.method(prototype, 'createReadStream', function (options) {
    if (options.autoClose === false && options.end !== undefined) handles.push(this);
    return createStream.call(this, options);
  });
  try {
    const segments = ['_assets', 'lobby', 'videos', 'sample.mp4'];
    const response = await servePublicLobby(new Request('https://studio.test/lobby/' + segments.join('/'), {
      headers: { 'if-none-match': `W/"sha256-${fixture.sha256}"` },
    }), segments, fixture);
    assert.equal(response.status, 304); assert.equal(handles.length, 1);
    // Stream destruction closes asynchronously; it must not depend on GC.
    for (let attempt = 0; attempt < 20 && handles.some(handle => handle.fd !== -1); attempt++)
      await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(handles.every(handle => handle.fd === -1), 'the discarded verified body must close its descriptor');
  } finally { await Promise.all(handles.map(handle => handle.close())); }
});

test('login returns only to known preview documents; never assets, queries or another origin', () => {
  for (const path of ['/admin', '/admin/lobby', '/admin/accounts?flik=personal', '/admin/dealers/vera?flik=tal&verktyg=dialog', '/admin/companies/north', '/admin/rooms/room-1', '/admin/scenes',
    '/admin/material?filter=bordsgrafik', '/admin/material?filter=arkiverat&game=roulette', '/admin/scenes?composition=studion&operator=north&table=kvall']) {
    assert.equal(studioLoginReturnTo(path), path);
    assert.equal(studioLoginReturnTo('/admin-app' + path), path);
    assert.equal(studioLoginDestination(path, '/api/auth'), path);
  }
  // Retired documents return to the page that replaced them.
  for (const [path, canonical] of [['/admin/structure', '/admin/system?flik=beroenden'], ['/admin/admin/accounts', '/admin/accounts?flik=personal']]) {
    assert.equal(studioLoginReturnTo(path), canonical);
    assert.equal(studioLoginReturnTo('/admin-app' + path), canonical);
    assert.equal(studioLoginDestination(path, '/api/auth'), canonical);
  }
  for (const value of ['/admin/_assets/admin/app.js', '/admin/unknown', '/admin?returnTo=https://elsewhere.test', '//elsewhere.test/admin', '/admin/../api',
    '/admin/dealers/vera/edit', '/admin/scenes/x/y', '/admin/rooms/-x', '/admin/dealers/vera?flik=tal&flik=klipp', '/admin/dealers?token=x', '/admin/companies/north#x'])
    assert.equal(studioLoginReturnTo(value), '/admin', value);
  // Admins egna sidor: sidan är det viktiga. Ett okänt, upprepat eller konstigt val tas bort eller kodas, och returen står kvar.
  for (const [value, kept] of [['/admin/scenes/x', '/admin/scenes/x'], ['/admin/system?token=x', '/admin/system'], ['/admin/material?filter=a&filter=b', '/admin/material?filter=a'],
    ['/admin/material?filter=<x>', '/admin/material?filter=%3Cx%3E']]) assert.equal(studioLoginReturnTo(value), kept, value);
});

test('public admin documents and assets route to Studio without changing control', () => {
  const config = platformConfiguration({ CROUPIER_VERCEL_UI: '1', CROUPIER_BACKEND_ORIGIN: 'https://engine.example', CROUPIER_PUBLIC_ORIGIN: 'https://www.example.com',
    CROUPIER_VERCEL_INGRESS_SECRET: 'a'.repeat(40) });
  assert.ok(config);
  for (const path of ['/admin','/admin/lobby','/admin/_assets/admin/app.js']) {
    assert.deepEqual(platformRoute(new URL(path, config.publicOrigin), config), { kind: 'studio', destination: config.labUiOrigin + '/admin-app' + path });
  }
});

test('native document login uses the public mounted path; resources fail without redirects or caching', async () => {
  for (const basePath of ['', '/admin-app']) {
    for (const target of ['/admin', '/admin/lobby', '/admin-app/admin/rooms/room-1']) {
      const response = designPreviewAuthRedirect(`/admin/login?returnTo=${encodeURIComponent(target)}`, { basePath });
      const expected = target.replace(/^\/admin-app/, '');
      assert.equal(response.status, 307);
      assert.equal(response.headers.get('location'), `/admin/login?returnTo=${encodeURIComponent(expected)}`);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      assert.equal(response.headers.get('vary'), 'Cookie');
      assert.equal(await response.text(), '');
    }
    const denied = designPreviewAuthRedirect('/admin/login?returnTo=%2Fadmin-app', { basePath, resource: true });
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get('location'), null);
    assert.equal(denied.headers.get('cache-control'), 'private, no-store');
    assert.equal(await denied.text(), '');
  }
  assert.equal(designPreviewAuthRedirect('/admin/login?returnTo=https%3A%2F%2Felsewhere.test', { basePath: '/admin-app' }).headers.get('location'), '/admin/login?returnTo=%2Fadmin');
  assert.equal(designPreviewAuthRedirect('https://public.example/api/auth/lab/start?next=%2Fadmin-app%2Fadmin'), null);
  const publicOrigin='https://public.example';
  assert.equal(designPreviewAuthRedirect(publicOrigin+'/admin/login?returnTo=%2Fadmin%2Frooms%2Froom-1',{publicOrigin}).headers.get('location'),publicOrigin+'/admin/login?returnTo=%2Fadmin%2Frooms%2Froom-1');
  assert.equal(designPreviewAuthRedirect('/admin/login?returnTo=%2Fadmin-app%2Fadmin%2Frooms').headers.get('location'),'/admin/login?returnTo=%2Fadmin%2Fcompanies%3Ftab%3Dspelbord','a retired room list returns to its replacement');
  assert.equal(designPreviewAuthRedirect('https://foreign.invalid/admin/login?returnTo=%2Fadmin',{publicOrigin}),null);
  assert.equal(designPreviewAuthRedirect(publicOrigin+'/admin/login?returnTo=%2Fadmin',{publicOrigin}).headers.get('referrer-policy'),'no-referrer');
});

test('every asset request reauthorizes, rejects writes, streams ranges and sends isolation headers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'croupier-design-preview-'));
  try {
    await mkdir(join(root, 'lobby'));
    await writeFile(join(root, 'lobby', 'clip.mp4'), '0123456789');
    const url = 'http://127.0.0.1/admin/_assets/lobby/clip.mp4';
    const segments = ['_assets', 'lobby', 'clip.mp4'];
    let authorized = 0;
    const authorize = async request => { assert.equal(request.method, 'GET'); authorized++; };
    const denied = Object.assign(new Error('denied'), { statusCode: 401 });
    await assert.rejects(serveDesignPreview(new Request(url), segments, { root, authorize: async () => { throw denied; } }), error => error === denied);
    const response = await serveDesignPreview(new Request(url, { headers: { range: 'bytes=2-5' } }), segments, { root, authorize });
    assert.equal(response.status, 206); assert.equal(await response.text(), '2345');
    assert.equal(response.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/);
    const head = await serveDesignPreview(new Request(url, { method: 'HEAD' }), segments, { root, authorize });
    assert.equal(head.headers.get('content-length'), '10'); assert.equal(await head.text(), '');
    assert.equal(authorized, 2);
    assert.equal((await serveDesignPreview(new Request(url, { method: 'POST', body: '{}' }), segments, { root, authorize })).status, 405);
    assert.equal(authorized, 2);
    assert.equal((await serveDesignPreview(new Request(url, { headers: { range: 'bytes=100-' } }), segments, { root, authorize })).status, 416);
    assert.equal((await serveDesignPreview(new Request(url), ['_assets','lobby','missing.mp4'], { root, authorize })).status, 404);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('staff files keep same-origin policy and old Admin documents are gone; public lobby permits D-ID', async () => {
  const root = await mkdtemp(join(tmpdir(), 'croupier-design-import-'));
  try {
    for (const surface of ['admin', 'lobby', 'public-lobby']) await mkdir(join(root, surface));
    await writeFile(join(root, 'admin', 'chat-import.js'), 'void 0;');
    for (const surface of ['lobby', 'public-lobby']) {
      await writeFile(join(root, surface, 'index.html'), '<!doctype html>');
      await writeFile(join(root, surface, 'app.js'), 'void 0;');
    }
    let authorizations = 0;
    const authorize = async () => { authorizations++; };
    // Gamla Admins dokument: inget svar med Blob-tillstånd, bara 404 (rutten skickar dem vidare innan de når hit).
    const documents = [['dealers'], ['dealers', 'vera'], ['scenes'], ['companies'], ['companies', 'north'], ['rooms', 'room-1'], ['system'], ['guide']];
    for (const segments of documents) {
      const response = await serveDesignPreview(new Request('https://studio.test/admin/' + segments.join('/')), segments, { root, authorize });
      assert.equal(response.status, 404, segments.join('/'));
      assert.doesNotMatch(response.headers.get('content-security-policy'), /vercel\.com|frame-src 'self'/);
    }
    for (const segments of [['lobby'], ['_assets', 'admin', 'chat-import.js'], ['_assets', 'lobby', 'app.js']]) {
      const response = await serveDesignPreview(new Request('https://studio.test/admin/' + segments.join('/')), segments, { root, authorize });
      assert.equal(response.status, 200);
      const csp = response.headers.get('content-security-policy');
      const connect = csp.split(';').find(directive => directive.trim().startsWith('connect-src')).trim();
      assert.equal(connect, "connect-src 'self'");
      assert.match(csp, /frame-src 'none';/);
      assert.match(csp, /script-src 'self';/);
      assert.match(csp, /img-src 'self' blob: data:;/);
      assert.match(csp, /media-src 'self' blob:;/);
      await response.text();
    }
    assert.equal(authorizations, documents.length + 3);
    for (const segments of [[], ['_assets', 'lobby', 'app.js']]) {
      const response = await servePublicLobby(new Request('https://studio.test/lobby/' + segments.join('/')), segments, { root });
      assert.equal(response.status, 200);
      const csp = response.headers.get('content-security-policy');
      assert.match(csp, segments.length ? /connect-src 'self';/ : /connect-src 'self' https:\/\/api\.d-id\.com;/);
      assert.match(csp, segments.length ? /media-src 'self' blob:;/ : /media-src 'self' blob: https:\/\/agents-results\.d-id\.com;/);
      assert.match(csp, /script-src 'self';/);
      assert.doesNotMatch(response.headers.get('content-security-policy'), /vercel.com/);
      assert.match(csp,/frame-src 'none';/);
      await response.text();
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('only lobby images and videos are browser-cacheable; documents, scripts and failures stay uncached', async () => {
  const root = await mkdtemp(join(tmpdir(), 'croupier-lobby-media-'));
  try {
    for (const surface of ['admin', 'lobby', 'public-lobby']) {
      await mkdir(join(root, surface));
      if (surface === 'admin') { await writeFile(join(root, surface, 'chat-import.js'), 'void 0;'); continue; }
      await writeFile(join(root, surface, 'index.html'), '<!doctype html>');
      await writeFile(join(root, surface, 'app.js'), 'void 0;');
      await writeFile(join(root, surface, 'theme.css'), ':root{}');
      await mkdir(join(root, surface, 'images', 'dealers'), { recursive: true });
      await mkdir(join(root, surface, 'videos', 'dealers'), { recursive: true });
      await writeFile(join(root, surface, 'images', 'dealers', 'astrid.jpg'), '0123456789');
      await writeFile(join(root, surface, 'videos', 'dealers', 'astrid-look.mp4'), '0123456789');
    }
    await mkdir(join(root, 'fonts'));
    await writeFile(join(root, 'fonts', 'inter.woff2'), 'font');
    const authorize = async () => {};
    const admin = (segments, init) => serveDesignPreview(new Request('https://studio.test/admin/' + segments.join('/'), init), segments, { root, authorize });
    const lobby = (segments, init) => servePublicLobby(new Request('https://studio.test/lobby/' + segments.join('/'), init), segments, { root });
    const uncached = await serveDesignPreview(new Request('https://studio.test/admin'), [], { root, authorize });
    const media = [['_assets', 'lobby', 'images', 'dealers', 'astrid.jpg'], ['_assets', 'lobby', 'videos', 'dealers', 'astrid-look.mp4']];
    for (const serve of [admin, lobby]) for (const segments of media) {
      const full = await serve(segments);
      const ranged = await serve(segments, { headers: { range: 'bytes=2-5' } });
      assert.equal(full.status, 200); assert.equal(await full.text(), '0123456789');
      assert.equal(ranged.status, 206); assert.equal(await ranged.text(), '2345');
      for (const response of [full, ranged]) {
        assert.equal(response.headers.get('cache-control'), 'private, max-age=3600');
        for (const name of ['vary', 'x-content-type-options', 'x-robots-tag', 'cross-origin-resource-policy'])
          assert.equal(response.headers.get(name), uncached.headers.get(name));
        assert.match(response.headers.get('content-security-policy'), /connect-src 'self'; frame-src 'none'/);
      }
      assert.equal((await serve(segments, { headers: { range: 'bytes=100-' } })).headers.get('cache-control'), 'private, no-store');
      const missing = [...segments.slice(0, -1), 'missing' + segments.at(-1).slice(-4)];
      assert.equal((await serve(missing)).status, 404);
      assert.equal((await serve(missing)).headers.get('cache-control'), 'private, no-store');
    }
    const documentsAndCode = [
      [admin, ['lobby']], [admin, ['_assets', 'admin', 'chat-import.js']], [admin, ['_assets', 'lobby', 'app.js']],
      [admin, ['_assets', 'lobby', 'theme.css']], [admin, ['_assets', 'fonts', 'inter.woff2']],
      [lobby, []], [lobby, ['_assets', 'lobby', 'app.js']], [lobby, ['_assets', 'lobby', 'theme.css']], [lobby, ['_assets', 'fonts', 'inter.woff2']],
    ];
    for (const [serve, segments] of documentsAndCode) {
      const response = await serve(segments);
      assert.equal(response.status, 200, segments.join('/'));
      assert.equal(response.headers.get('cache-control'), 'private, no-store', segments.join('/'));
      await response.text();
    }
    assert.equal((await lobby(['_assets', 'admin', 'chat-import.js'])).headers.get('cache-control'), 'private, no-store');
    await uncached.text();
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('lobby media validators let browsers keep ranged video and never stitch a replaced file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'croupier-lobby-validators-'));
  const digest = body => `"${createHash('sha256').update(body).digest('base64url')}"`;
  try {
    for (const surface of ['lobby', 'public-lobby']) {
      await mkdir(join(root, surface, 'videos', 'dealers'), { recursive: true });
      await writeFile(join(root, surface, 'app.js'), '0123456789');
      await writeFile(join(root, surface, 'videos', 'dealers', 'astrid-look.mp4'), '0123456789');
    }
    const authorize = async () => {};
    const admin = (segments, headers = {}, method = 'GET') => serveDesignPreview(new Request('https://studio.test/admin/' + segments.join('/'), { method, headers }), segments, { root, authorize });
    const lobby = (segments, headers = {}, method = 'GET') => servePublicLobby(new Request('https://studio.test/lobby/' + segments.join('/'), { method, headers }), segments, { root });
    const clip = ['_assets', 'lobby', 'videos', 'dealers', 'astrid-look.mp4'];
    const tag = digest('0123456789');
    for (const [serve, surface] of [[admin, 'lobby'], [lobby, 'public-lobby']]) {
      const full = await serve(clip), ranged = await serve(clip, { range: 'bytes=0-' }), head = await serve(clip, {}, 'HEAD');
      assert.equal(full.status, 200); assert.equal(ranged.status, 206); assert.equal(head.status, 200);
      for (const response of [full, ranged, head]) {
        assert.equal(response.headers.get('etag'), tag);
        assert.ok(Date.parse(response.headers.get('last-modified')));
        assert.equal(response.headers.get('cache-control'), 'private, max-age=3600');
        await response.text();
      }
      // Only the exact strong tag resumes; a stale tag, weak tag or date sends the whole file.
      const resumed = await serve(clip, { range: 'bytes=2-5', 'if-range': tag });
      assert.equal(resumed.status, 206); assert.equal(await resumed.text(), '2345');
      for (const ifRange of ['"stale"', 'W/' + tag, full.headers.get('last-modified')]) {
        const whole = await serve(clip, { range: 'bytes=2-5', 'if-range': ifRange });
        assert.equal(whole.status, 200); assert.equal(whole.headers.get('content-range'), null);
        assert.equal(whole.headers.get('content-length'), '10'); assert.equal(await whole.text(), '0123456789');
      }
      for (const ifNoneMatch of [tag, 'W/' + tag, '"other", ' + tag, '*']) {
        const unchanged = await serve(clip, { 'if-none-match': ifNoneMatch, range: 'bytes=0-' });
        assert.equal(unchanged.status, 304); assert.equal(await unchanged.text(), '');
        assert.equal(unchanged.headers.get('etag'), tag);
        assert.equal(unchanged.headers.get('cache-control'), 'private, max-age=3600');
        assert.equal(unchanged.headers.get('vary'), 'Cookie');
      }
      const changed = await serve(clip, { 'if-none-match': '"other"' });
      assert.equal(changed.status, 200); assert.equal(await changed.text(), '0123456789');
      // A redeployed clip gets a new tag, so the old cached bytes are never resumed.
      await writeFile(join(root, surface, 'videos', 'dealers', 'astrid-look.mp4'), 'replaced clip');
      const replaced = await serve(clip, { range: 'bytes=0-3', 'if-range': tag });
      assert.equal(replaced.status, 200); assert.equal(await replaced.text(), 'replaced clip');
      assert.equal(replaced.headers.get('etag'), digest('replaced clip'));
      // Scripts keep uncached behaviour: no validators and no conditional answers.
      for (const headers of [{}, { 'if-none-match': '*' }, { range: 'bytes=2-5', 'if-range': '"stale"' }]) {
        const script = await serve(['_assets', 'lobby', 'app.js'], headers);
        assert.equal(script.status, headers.range ? 206 : 200);
        assert.equal(script.headers.get('etag'), null); assert.equal(script.headers.get('last-modified'), null);
        assert.equal(script.headers.get('cache-control'), 'private, no-store');
        await script.text();
      }
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('retired Admin library authorizes before redirecting to Material with its filter',async()=>{
  for(const prefix of ['/admin','/admin-app/admin'])for(const method of ['GET','HEAD']){
    const url='https://studio.test'+prefix+'/material-library?role=background&game=roulette&operator=north&room=vip';
    let authorized=0;
    const authorize=async request=>{authorized++;assert.equal(request.url,url);};
    const denied=new Error('denied');
    await assert.rejects(serveDesignPreview(new Request(url,{method}),['material-library'],{authorize:async()=>{throw denied;}}),error=>error===denied);
    const response=await serveDesignPreview(new Request(url,{method}),['material-library'],{authorize});
    assert.equal(authorized,1);assert.equal(response.status,307);assert.equal(await response.text(),'');
    const target=new URL(response.headers.get('location'),'https://studio.test');
    assert.equal(target.pathname,'/admin/material');assert.equal(target.searchParams.has('tab'),false);assert.equal(target.searchParams.get('filter'),'bakgrund');assert.equal(target.searchParams.has('role'),false);
    for(const [key,value] of [['game','roulette'],['operator','north'],['room','vip']])assert.equal(target.searchParams.get(key),value);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal((await serveDesignPreview(new Request(url,{method:'POST'}),['material-library'],{authorize})).status,405);
    assert.equal(authorized,1);
  }
});

test('retired library login returns to the canonical material tab without accepting invalid context',()=>{
  for(const prefix of ['/admin','/admin-app/admin']){
    const target=studioLoginReturnTo(prefix+'/material-library?role=background&game=roulette&room=vip');
    assert.equal(target,'/admin/material?filter=bakgrund&game=roulette&room=vip');
    assert.equal(studioLoginReturnTo(prefix+'/material-library?role=table&role=background'),'/admin');
    assert.equal(studioLoginReturnTo(prefix+'/material-library?returnTo=https://outside.invalid'),'/admin');
  }
});

test('retired Admin pages authenticate before redirecting and retain explicit resource context',async()=>{
  // [old document, destination path, its tab, whether the dealer or company moves into the path]
  const cases=[['tools','/admin/dealers',null],['admin/payments','/admin/accounts','spelare'],['admin/log','/admin/companies/north',null,'operator'],['admin/operators','/admin/companies/north',null,'operator'],
    ['openclaw?tab=models','/admin/system','agenter'],['openclaw?tab=agent','/admin/dealers/nora','tal','dealer'],
    ['openclaw?tab=probe','/admin/dealers/nora','tal','dealer'],['openclaw?tab=drift','/admin/dealers/nora','tal','dealer'],['openclaw?tab=assistant','/admin',null],['ai/chat','/admin',null]];
  for(const [old,destination,flik,inPath] of cases)for(const method of ['GET','HEAD']){
    const url=new URL('https://studio.test/admin/'+old);
    url.searchParams.append('dealer','nora');url.searchParams.append('operator','north');url.searchParams.append('room','one');url.searchParams.append('room','two');
    const segments=url.pathname.slice('/admin/'.length).split('/');
    await assert.rejects(serveDesignPreview(new Request(url,{method}),segments,{authorize:async()=>{throw Error('denied');}}),/denied/);
    let authorized=0;const response=await serveDesignPreview(new Request(url,{method}),segments,{authorize:async()=>{authorized++;}});
    assert.equal(authorized,1);assert.equal(response.status,307);
    const target=new URL(response.headers.get('location'),url);assert.equal(target.pathname,destination,old);assert.equal(target.searchParams.get('flik'),flik,old);
    assert.equal(target.searchParams.get('dealer'),inPath==='dealer'?null:'nora',old);assert.equal(target.searchParams.get('operator'),inPath==='operator'?null:'north',old);
    assert.deepEqual(target.searchParams.getAll('room'),['one','two'],old);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
  }
});
