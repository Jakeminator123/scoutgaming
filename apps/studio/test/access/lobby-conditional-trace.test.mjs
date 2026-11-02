import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {lobbyConditionalTrace} from '../../lib/lobby-conditional-trace.mjs';

const require = createRequire(new URL('../../package.json', import.meta.url));
const preview = 'https://preview.scoutgaming.tech';
const asset = '/lobby/_assets/lobby/videos/hero-end.mp4';
const probe = '?__lobby_conditional_probe=1';
const etag = `"sha256-${'a'.repeat(64)}"`;
const traceHeaders = ['x-scout-lobby-proxy', 'x-scout-lobby-forward', 'x-scout-lobby-route'];
const request = (path = asset + probe, headers = {}, method = 'GET') => new Request(preview + path, {headers, method});
function environment(t, publicOrigin = preview) {
  for (const [key, value] of Object.entries({CROUPIER_PUBLIC_ORIGIN: publicOrigin,
    CROUPIER_BACKEND_ORIGIN: 'https://engine.example', CROUPIER_VERCEL_INGRESS_SECRET: 'synthetic-probe-'.repeat(3)})) {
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

test('conditional probe is limited to one preview asset, explicit opt-in and safe methods', t => {
  environment(t, 'https://www.scoutgaming.tech');
  assert.equal(lobbyConditionalTrace(request(), preview), 'inm=0;range=0;ifrange=0');
  assert.equal(lobbyConditionalTrace(request('/studio' + asset + probe, {}, 'HEAD'), preview), 'inm=0;range=0;ifrange=0');
  for (const origin of [undefined, '', 'https://www.scoutgaming.tech', preview + '.evil.test', preview + '/']) {
    assert.equal(lobbyConditionalTrace(request(), origin), null);
  }
  for (const path of [asset, asset + '?__lobby_conditional_probe=0', asset + probe + '&__lobby_conditional_probe=1',
    asset.replace('hero-end', 'other') + probe, '/admin/_assets/lobby/videos/hero-end.mp4' + probe,
    asset + '/extra' + probe]) assert.equal(lobbyConditionalTrace(request(path), preview), null, path);
  assert.equal(lobbyConditionalTrace(request(asset + probe, {}, 'POST'), preview), null);
});

test('actual Studio proxy reports only presence and preserves forwarded request headers', async t => {
  environment(t);
  const {proxy} = await load('../../proxy.ts');
  const {NextRequest} = require('next/server');
  const headers = {'if-none-match': 'W/' + etag, range: 'bytes=99-', 'if-range': 'private-value',
    cookie: 'secret-cookie', authorization: 'Bearer secret-auth', 'x-scout-lobby-proxy': 'forged-diagnostic'};
  const response = proxy(new NextRequest(preview + '/studio' + asset + probe, {headers}));
  assert.equal(response.headers.get('x-scout-lobby-proxy'), 'inm=1;range=1;ifrange=1');
  assert.equal(response.headers.get('x-scout-lobby-forward'), 'inm=1;range=1;ifrange=1');
  for (const [name, value] of Object.entries(headers)) {
    assert.equal(response.headers.get('x-middleware-request-' + name), value, name);
  }
  assert.equal(response.headers.get('cache-control'), null);
  assert.equal(response.headers.get('cdn-cache-control'), 'no-store');
  for (const path of ['/studio' + asset, '/admin/_assets/lobby/videos/hero-end.mp4' + probe]) {
    const quiet = proxy(new NextRequest(preview + path));
    for (const name of traceHeaders) assert.equal(quiet.headers.get(name), null);
  }
  process.env.CROUPIER_PUBLIC_ORIGIN = 'https://www.scoutgaming.tech';
  const production = proxy(new NextRequest('https://www.scoutgaming.tech/studio' + asset + probe));
  for (const name of traceHeaders) assert.equal(production.headers.get(name), null);
});

test('actual lobby route preserves conditional semantics and reports its status without sensitive values', async t => {
  environment(t);
  let fail = false;
  const route = await load('../../app/lobby/[[...path]]/route.ts', {
    '../../../lib/studio-native-runtime.mjs': {studioNativeRuntime: async () => {
      if (fail) throw Error('synthetic runtime failure');
      return {publicMediaResponse: async (_alias, lookup) => {
        assert.equal(lookup.headers.get('cookie'), 'secret-cookie');
        assert.equal(lookup.headers.get('authorization'), 'Bearer secret-auth');
        if (lookup.headers.has('range')) return new Response('invalid range', {status: 416, headers: {'Content-Range': 'bytes */10'}});
        return new Response(lookup.method === 'HEAD' ? null : '0123456789', {headers: {etag, 'Content-Length': '10'}});
      }};
    }},
    '../../../lib/http-guard.mjs': {errorResponse: () => new Response(null, {status: 503})},
  });
  const invoke = (headers, path = asset + probe, method = 'GET') => route[method](request(path,
    {cookie: 'secret-cookie', authorization: 'Bearer secret-auth', ...headers}, method),
  {params: Promise.resolve({path: ['_assets', 'lobby', 'videos', 'hero-end.mp4']})});
  for (const [headers, status, fields] of [
    [{}, 200, 'inm=0;range=0;ifrange=0'],
    [{'if-none-match': 'W/' + etag, range: 'bytes=99-'}, 304, 'inm=1;range=1;ifrange=0'],
    [{'if-none-match': '*', range: 'bytes=99-'}, 304, 'inm=1;range=1;ifrange=0'],
    [{range: 'bytes=99-'}, 416, 'inm=0;range=1;ifrange=0'],
  ]) {
    const response = await invoke(headers);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('x-scout-lobby-route'), fields + ';status=' + status);
    assert.equal(response.headers.get('cache-control'), status === 416 ? 'private, no-store' : 'private, max-age=3600');
    if (status === 200) assert.equal(await response.text(), '0123456789');
    else if (status === 304) { assert.equal(await response.text(), ''); assert.equal(response.headers.get('content-range'), null); }
    else { assert.equal(await response.text(), 'invalid range'); assert.equal(response.headers.get('content-range'), 'bytes */10'); }
  }
  const head = await invoke({}, asset + probe, 'HEAD');
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.equal(head.headers.get('x-scout-lobby-route'), 'inm=0;range=0;ifrange=0;status=200');
  fail = true;
  const failed = await invoke({range: 'bytes=99-'});
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get('x-scout-lobby-route'), 'inm=0;range=1;ifrange=0;status=503');
  fail = false;
  for (const path of [asset, asset + '?__lobby_conditional_probe=0']) {
    const quiet = await invoke({}, path);
    for (const name of traceHeaders) assert.equal(quiet.headers.get(name), null);
    await quiet.body?.cancel();
  }
  process.env.CROUPIER_PUBLIC_ORIGIN = 'https://www.scoutgaming.tech';
  const production = await invoke({});
  for (const name of traceHeaders) assert.equal(production.headers.get(name), null);
  await production.body?.cancel();
});
