import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { test } from 'node:test';
import { createCloudGateway, studioAliasRedirect, upstreamForRequest } from '../gateway.mjs';

const origin = 'https://croupier-fixture.onrender.com';
const host = new URL(origin).host;
const config = { gameOrigin: origin, boOrigin: origin, labOrigin: origin, singleOrigin: true };
const incoming = (url, method = 'GET', selectedHost = host) => ({ url, method, headers: { host: selectedHost } });
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = server => new Promise(resolve => server.close(resolve));

test('old Studio bookmarks preserve queries on a single canonical document route', () => {
  for (const alias of ['/lab', '/studio-astrid', '/studio-lissabon']) {
    for (const method of ['GET', 'HEAD']) {
      assert.equal(studioAliasRedirect(incoming(alias, method), config), '/admin');
      assert.equal(studioAliasRedirect(incoming(`${alias}/?family=deal_pos1&next=%2Fbo%2F`, method), config), '/admin?family=deal_pos1&next=%2Fbo%2F');
      assert.equal(studioAliasRedirect(incoming(`${alias}?lane=table-v1&dealerId=amira`, method), config), '/admin?composition=table-v1&dealer=amira');
    }
  }
});

test('Studio aliases cannot create an API mount, replay writes, or change host boundaries', () => {
  for (const url of ['/lab/api/project', '/studio-astrid/api/project', '/studio-lissabon/zones',
    '/studio', '/bo', '/api/auth/lab/check', '/%6cab', '/LAB', '/lab//', '/lab/../studio',
    '//external.test/lab', '/lab#fragment', '/lab?x=\r\nLocation: https://external.test', '/lab\\']) {
    assert.equal(studioAliasRedirect(incoming(url), config), null, url);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) assert.equal(studioAliasRedirect(incoming('/lab', method), config), null, method);
  assert.equal(studioAliasRedirect(incoming('/lab', 'GET', 'other.example.test'), config), null);
  assert.equal(studioAliasRedirect(incoming('/lab'), { ...config, singleOrigin: false }), null);
  assert.equal(upstreamForRequest(incoming('/studio/api/project'), config), null);
  assert.equal(upstreamForRequest(incoming('/api/auth/lab/check'), config), null);
});

test('every /studio request is misdirected before any session check; aliases and Web-owned Lab auth remain', async () => {
  // Obsolete caller settings must never reopen a local Studio upstream.
  const gameOnly = { ...config, labChild:true };
  for (const url of ['/studio', '/studio/', '/studio/administration', '/studio/api/project', '/studio/_next/static/chunk.js']) {
    assert.equal(upstreamForRequest(incoming(url), gameOnly), null, url);
    assert.equal(upstreamForRequest(incoming(url), config), null, url);
  }
  for (const url of ['/', '/api/table', '/api/auth/lab/start?next=%2Fstudio', '/api/bo/lab-login?state=abc', '/api/auth/lab/callback']) {
    assert.equal(upstreamForRequest(incoming(url), gameOnly), 4173, url);
  }
  assert.equal(upstreamForRequest(incoming('/api/auth/lab/check'), gameOnly), null);
  assert.equal(studioAliasRedirect(incoming('/lab?view=clips'), gameOnly), '/admin?view=clips');
  let sessionChecks = 0, labCalls = 0, webCalls = 0;
  const lab = createServer((_req, res) => { labCalls++; res.writeHead(200); res.end(); });
  const web = createServer((_req, res) => { webCalls++; res.writeHead(401); res.end(); });
  const [labPort, webPort] = [await listen(lab), await listen(web)];
  const gateway = createCloudGateway(gameOnly, { webPort, labPort,
    sessionCheck: async () => { sessionChecks++; return { available: true, authorized: true }; } });
  const gatewayPort = await listen(gateway);
  const read = url => new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: gatewayPort, path: url,
      headers: { host, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' } }, response => {
      response.resume(); response.on('end', () => resolve({status:response.statusCode,location:response.headers.location}));
    });
    req.on('error', reject); req.end();
  });
  try {
    for (const url of ['/studio', '/studio/api/project', '/studio/_next/static/chunk.js']) assert.equal((await read(url)).status, 421, url);
    for (const url of ['/lab','/studio-astrid','/studio-lissabon']) assert.deepEqual(await read(`${url}?dealerId=amira`),{status:307,location:'/admin?dealer=amira'},url);
    assert.equal(sessionChecks, 0); assert.equal(labCalls, 0); assert.equal(webCalls, 0);
    assert.equal((await read('/api/auth/lab/start?next=%2Fstudio')).status, 401);
    assert.equal(webCalls, 1); assert.equal(labCalls, 0);
  } finally { await close(gateway); await close(lab); await close(web); }
});
