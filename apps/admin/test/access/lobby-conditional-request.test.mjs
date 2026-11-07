import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {LOBBY_CONDITIONAL_HEADER, forwardLobbyConditional, restoreLobbyConditional} from '../../lib/lobby-conditional-request.mjs';
import {serveDesignPreview, servePublicLobby} from '../../lib/design-preview.mjs';

const require = createRequire(new URL('../../package.json', import.meta.url));
const origin = 'https://preview.scoutgaming.tech';
const asset = '/_assets/lobby/videos/hero-end.mp4';
const etag = `"sha256-${'a'.repeat(64)}"`;
const diagnostics = ['x-scout-lobby-proxy', 'x-scout-lobby-forward', 'x-scout-lobby-route'];
function environment(t) {
  for (const [key, value] of Object.entries({CROUPIER_PUBLIC_ORIGIN: origin,
    CROUPIER_BACKEND_ORIGIN: 'https://engine.example', CROUPIER_VERCEL_INGRESS_SECRET: 'synthetic-transport-'.repeat(3)})) {
    const previous = process.env[key]; process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
}
async function load(relative, dependencies = {}) {
  const {outputFiles} = await require('esbuild').build({
    entryPoints: [fileURLToPath(new URL(relative, import.meta.url))],
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    external: ['next/server', ...Object.keys(dependencies)],
  });
  const module = {exports: {}};
  new Function('require', 'module', 'exports', outputFiles[0].text)(
    name => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name), module, module.exports);
  return module.exports;
}

test('only lobby media reads carry a genuine validator, never a client-supplied internal copy', () => {
  for (const prefix of ['/lobby', '/admin-app/lobby', '/admin', '/admin-app/admin']) {
    const request = new Request(origin + prefix + asset, {headers: {'if-none-match': etag, [LOBBY_CONDITIONAL_HEADER]: 'forged'}});
    const headers = new Headers(request.headers); forwardLobbyConditional(request, headers);
    assert.equal(headers.get(LOBBY_CONDITIONAL_HEADER), etag);
    assert.equal(headers.get('if-none-match'), etag);
  }
  for (const [path, method, validator] of [
    ['/lobby' + asset, 'GET', null], ['/lobby' + asset, 'POST', etag],
    ['/lobby/_assets/lobby/app.js', 'GET', etag], ['/admin/_data/catalog', 'GET', etag],
    ['/lobby/_assets/admin/videos/hero-end.mp4', 'GET', etag], ['/api/private', 'GET', etag],
  ]) {
    const headers = new Headers({[LOBBY_CONDITIONAL_HEADER]: 'forged'});
    if (validator !== null) headers.set('if-none-match', validator);
    forwardLobbyConditional(new Request(origin + path, {method, headers}), headers);
    assert.equal(headers.has(LOBBY_CONDITIONAL_HEADER), false, path + ' ' + method);
  }
  const original = new Request(origin + '/lobby' + asset, {headers: {'if-none-match': '"new"', [LOBBY_CONDITIONAL_HEADER]: '"old"'}});
  const restored = restoreLobbyConditional(original);
  assert.equal(restored.headers.get('if-none-match'), '"new"', 'never replace a surviving standard validator');
  assert.equal(restored.headers.has(LOBBY_CONDITIONAL_HEADER), false);
  assert.equal(original.headers.get(LOBBY_CONDITIONAL_HEADER), '"old"', 'do not mutate the incoming request');
});

test('Admin private media of one saved record carries the validator across the same hop, and nothing else does', async t => {
  environment(t);
  const {proxy} = await load('../../proxy.ts');
  const {NextRequest} = require('next/server');
  const id = '00000000-0000-4000-8000-0000000000a1';
  const forge = '/admin-app/api/forge/paow/studio/';
  const carried = path => {
    const proxied = proxy(new NextRequest(origin + path, {headers: {'if-none-match': etag, [LOBBY_CONDITIONAL_HEADER]: 'forged'}}));
    return proxied.headers.get('x-middleware-request-' + LOBBY_CONDITIONAL_HEADER);
  };
  for (const path of ['/admin-app/api/layer-assets/' + id, '/admin-app/api/layer-assets/' + id + '/preview',
    forge + id + '/background', forge + id + '/table/preview', forge + id + '/image', forge + 'materials/' + id])
    assert.equal(carried(path), etag, path);
  for (const path of ['/admin-app/api/layer-assets/upload', '/admin-app/api/layer-assets/' + id + '/other', '/admin-app/api/videos/' + id,
    '/admin-app/api/forge/paow/studio', forge + id + '/background/other'])
    assert.equal(carried(path), null, path);
});

test('actual proxy and lobby route retain conditional precedence across the observed Vercel header loss', async t => {
  environment(t);
  const {proxy} = await load('../../proxy.ts');
  const {NextRequest} = require('next/server');
  const seen = [];
  const route = await load('../../app/lobby/[[...path]]/route.ts', {
    '../../../lib/studio-native-runtime.mjs': {studioNativeRuntime: async () => ({publicMediaResponse: async (_alias, request) => {
      seen.push({validator: request.headers.get('if-none-match'), range: request.headers.get('range')});
      assert.equal(request.headers.has(LOBBY_CONDITIONAL_HEADER), false);
      assert.equal(request.headers.get('cookie'), 'synthetic-session');
      assert.equal(request.headers.get('authorization'), 'Bearer synthetic');
      assert.equal(request.headers.get('origin'), origin);
      assert.equal(request.headers.get('sec-fetch-site'), 'same-origin');
      const headers = {etag, 'Content-Length': '10'};
      const range = request.headers.get('range'), ifRange = request.headers.get('if-range');
      if (range && (!ifRange || ifRange === etag)) {
        if (range !== 'bytes=0-2') return new Response(null, {status: 416, headers: {'Content-Range': 'bytes */10'}});
        return new Response('012', {status: 206, headers: {...headers, 'Content-Length': '3', 'Content-Range': 'bytes 0-2/10'}});
      }
      return new Response(request.method === 'HEAD' ? null : '0123456789', {headers});
    }})},
    '../../../lib/http-guard.mjs': {errorResponse: () => new Response(null, {status: 503})},
  });
  for (const [input, expected, method = 'GET'] of [
    [{'if-none-match': etag, range: 'bytes=99-'}, 304],
    [{'if-none-match': 'W/' + etag, range: 'bytes=0-2'}, 304],
    [{'if-none-match': '*', range: 'bytes=99-'}, 304],
    [{'if-none-match': '"other", W/' + etag, range: 'bytes=99-'}, 304],
    [{'if-none-match': etag}, 304, 'HEAD'],
    [{'if-none-match': '"other"', range: 'bytes=0-2'}, 206],
    [{'if-none-match': '"other"', range: 'bytes=99-'}, 416],
    [{range: 'bytes=99-', 'if-range': '"stale"'}, 200],
    [{range: 'bytes=99-', [LOBBY_CONDITIONAL_HEADER]: '*'}, 416],
  ]) {
    const url = origin + '/admin-app/lobby' + asset + '?__lobby_conditional_probe=1';
    const incoming = new NextRequest(url, {method, headers: {cookie: 'synthetic-session', authorization: 'Bearer synthetic',
      origin, 'sec-fetch-site': 'same-origin', ...input}});
    const proxied = proxy(incoming), headers = new Headers();
    for (const name of proxied.headers.get('x-middleware-override-headers').split(','))
      headers.set(name, proxied.headers.get('x-middleware-request-' + name));
    assert.equal(headers.get('range'), input.range ?? null);
    headers.delete('if-none-match'); // Captured live: proxy/forward=1, route=0.
    seen.length = 0;
    const response = await route[method](new Request(url, {method, headers}), {params: Promise.resolve({path: asset.slice(1).split('/')})});
    assert.equal(response.status, expected, JSON.stringify(input));
    for (const name of diagnostics) {
      assert.equal(proxied.headers.get(name), null); assert.equal(response.headers.get(name), null);
    }
    assert.equal(response.headers.has(LOBBY_CONDITIONAL_HEADER), false);
    if (input['if-none-match']) {
      assert.equal(seen[0].validator, input['if-none-match']);
      assert.equal(seen[0].range, null, 'validate the full representation before Range');
    }
    if (expected === 304) {
      assert.equal(await response.text(), ''); assert.equal(response.headers.get('content-range'), null);
      assert.equal(response.headers.get('content-length'), null); assert.equal(seen.length, 1);
    } else if (expected === 206) {
      assert.equal(await response.text(), '012'); assert.equal(response.headers.get('content-range'), 'bytes 0-2/10');
    } else await response.body?.cancel();
  }
});

test('Admin restores lobby validators only after authorization and invalid paths never reach media', async () => {
  let reads = 0, authorized = false;
  const request = new Request(origin + '/admin' + asset, {headers: {[LOBBY_CONDITIONAL_HEADER]: '*', range: 'bytes=99-'}});
  const readMedia = async (_alias, lookup) => {
    reads++; assert.equal(authorized, true); assert.equal(lookup.headers.get('if-none-match'), '*');
    assert.equal(lookup.headers.get('range'), null); assert.equal(lookup.headers.has(LOBBY_CONDITIONAL_HEADER), false);
    return new Response('0123456789', {headers: {etag}});
  };
  const path = asset.slice(1).split('/');
  await assert.rejects(serveDesignPreview(request, path, {readMedia, authorize: async () => { throw Error('denied'); }}), /denied/);
  assert.equal(reads, 0);
  const response = await serveDesignPreview(request, path, {readMedia, authorize: async () => { authorized = true; }});
  assert.equal(response.status, 304); assert.equal(await response.text(), ''); assert.equal(reads, 1);
  for (const serve of [serveDesignPreview, servePublicLobby]) {
    const invalid = await serve(request, ['_assets', 'lobby', 'videos', '..', 'private.mp4'], {readMedia, authorize: async () => {}});
    assert.equal(invalid.status, 404); assert.equal(reads, 1);
  }
});
