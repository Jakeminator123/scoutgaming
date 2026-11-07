import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { test } from 'node:test';
import { createCloudGateway, upstreamForRequest } from '../gateway.mjs';
import { readVercelIngressConfig } from '../vercel-ingress.mjs';

const origin = 'https://www.example.test', transport = 'https://croupier-fixture.onrender.com';
const ingress = readVercelIngressConfig({ CROUPIER_VERCEL_TRANSPORT_ORIGIN: transport, CROUPIER_PUBLIC_ORIGIN: origin,
  CROUPIER_VERCEL_INGRESS_SECRET: 'fixture-alias-ingress-'.repeat(2) });
const config = { gameOrigin: origin, vercelIngress: ingress };
const signed = { 'x-croupier-vercel-secret': ingress.secret, 'x-croupier-public-origin': origin,
  'x-forwarded-host': new URL(origin).host, 'x-forwarded-proto': 'https' };
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = server => new Promise(resolve => server.close(resolve));

test('Studio paths never become an API mount on the public host', () => {
  const incoming = url => ({ url, method: 'GET', headers: { host: new URL(origin).host } });
  for (const url of ['/studio', '/studio/', '/studio/administration', '/studio/api/project', '/studio/_next/static/chunk.js',
    '/admin-app', '/admin-app/', '/admin-app/admin', '/admin-app/api/project', '/admin-app/_next/static/chunk.js',
    '/api/admin', '/api/admin/', '/api/admin/jobs/x/import', '/api/admin/project', '/api/auth/lab/check']) {
    assert.equal(upstreamForRequest(incoming(url), config), null, url);
  }
  for (const url of ['/', '/api/table', '/api/adminx', '/api/administration', '/api/auth/lab/start?next=%2Fstudio']) assert.equal(upstreamForRequest(incoming(url), config), 4173, url);
});

test('every /studio request is misdirected before any session check; only the Lab bookmark leads to Admin', async () => {
  let sessionChecks = 0, webCalls = 0;
  const web = createServer((_req, res) => { webCalls++; res.writeHead(401); res.end(); });
  const webPort = await listen(web);
  const gateway = createCloudGateway(config, { webPort,
    sessionCheck: async () => { sessionChecks++; return { available: true, authorized: true }; } });
  const gatewayPort = await listen(gateway);
  const read = (url, headers = signed) => new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: gatewayPort, path: url,
      headers: { host: new URL(transport).host, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', ...headers } }, response => {
      response.resume(); response.on('end', () => resolve({ status: response.statusCode, location: response.headers.location }));
    });
    req.on('error', reject); req.end();
  });
  try {
    for (const url of ['/studio', '/studio/api/project', '/studio/_next/static/chunk.js', '/admin-app', '/admin-app/api/project', '/admin-app/_next/static/chunk.js', '/api/admin/project', '/api/admin/jobs/x/import', '/lab', '/api/auth/lab/start?next=%2Fstudio']) {
      assert.equal((await read(url)).status, 421, url);
    }
    assert.deepEqual(await read('/lab?dealer=amira', {}), { status: 307, location: `${origin}/admin?dealer=amira` });
    // The retired Astrid and Lissabon Studio names are no longer bookmarks.
    for (const url of ['/studio-astrid', '/studio-lissabon', '/studio-astrid/', '/lab/api/project']) assert.equal((await read(url, {})).status, 421, url);
    // A request that does not come through the Vercel transport is never routed.
    assert.equal((await read('/api/table', { host: new URL(origin).host })).status, 421);
    assert.equal(sessionChecks, 0); assert.equal(webCalls, 0);
    assert.equal((await read('/api/table')).status, 401);
    assert.equal(webCalls, 1);
  } finally { await close(gateway); await close(web); }
});

test('the gateway refuses to exist without signed ingress for its public origin', () => {
  assert.throws(() => createCloudGateway({ gameOrigin: origin }), /signed Vercel ingress/);
  assert.throws(() => createCloudGateway({ gameOrigin: origin, vercelIngress: null }), /signed Vercel ingress/);
  assert.throws(() => createCloudGateway({ gameOrigin: 'https://other.example.test', vercelIngress: ingress }), /signed Vercel ingress/);
});
