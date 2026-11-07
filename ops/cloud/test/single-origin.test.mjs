import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateCloudConfig, childSpecifications } from '../config.mjs';
import { upstreamForRequest } from '../gateway.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

// Inert, per-run fixture credentials (test/fixtures/database-url.mjs), never a static password in Git.
const gameDatabaseUrl = fixtureDatabaseUrl('postgresql://game.neon.tech/game?sslmode=require', 'game');

// The one production shape: Render croupier-v3 and the preview engine.
const origin = 'https://www.example.test', transport = 'https://croupier-fixture.onrender.com';
const env = {
  NODE_ENV: 'production', PORT: '10000',
  CROUPIER_GAME_DATABASE_URL:gameDatabaseUrl,
  CROUPIER_STUDIO_ENVIRONMENT_ID:'test',CROUPIER_STUDIO_WORKSPACE_ID:'cloud-fixture',
  BLOB_READ_WRITE_TOKEN:'fixture-private-blob-token',
  PUBLIC_URL: origin, CROUPIER_PUBLIC_ORIGIN: origin, RENDER_EXTERNAL_URL: transport,
  CROUPIER_VERCEL_TRANSPORT_ORIGIN: transport, CROUPIER_VERCEL_INGRESS_SECRET: 'fixture-ingress-secret-'.repeat(2),
  OPENCLAW_PRODUCT_SPEECH_URL: 'https://speech.example.test', OPENCLAW_PRODUCT_SPEECH_TOKEN: 'fixture-only',
};

test('signed Vercel ingress for the one public origin is required; the launcher fails closed without it', () => {
  const config = validateCloudConfig(env);
  assert.equal(config.gameOrigin, origin);
  assert.deepEqual({ ...config.vercelIngress }, { transportOrigin: transport, publicOrigin: origin,
    secret: env.CROUPIER_VERCEL_INGRESS_SECRET, canonicalGame: true });
  for (const name of ['CROUPIER_VERCEL_TRANSPORT_ORIGIN', 'CROUPIER_PUBLIC_ORIGIN', 'CROUPIER_VERCEL_INGRESS_SECRET', 'PUBLIC_URL']) {
    assert.throws(() => validateCloudConfig({ ...env, [name]: undefined }), new RegExp(name), name);
    assert.throws(() => validateCloudConfig({ ...env, [name]: '' }), new RegExp(name), name);
  }
  for (const change of [{ PUBLIC_URL: 'https://other.example.test' }, { CROUPIER_PUBLIC_ORIGIN: 'https://other.example.test' },
    { CROUPIER_PUBLIC_ORIGIN: transport }, { CROUPIER_VERCEL_INGRESS_SECRET: 'too-short' },
    { CROUPIER_VERCEL_TRANSPORT_ORIGIN: 'http://croupier-fixture.onrender.com' }, { RENDER_EXTERNAL_URL: 'http://localhost' }]) {
    assert.throws(() => validateCloudConfig({ ...env, ...change }), error => !error.message.includes('fixture-ingress-secret'));
  }
  // PUBLIC_URL is never derived from the Render address any more.
  assert.throws(() => validateCloudConfig({ ...env, PUBLIC_URL: undefined, RENDER_EXTERNAL_URL: origin }), /PUBLIC_URL/);
});

test('the game child receives the validated origin and secret and one-origin host settings', () => {
  const specs = childSpecifications(validateCloudConfig(env), { ...env, CROUPIER_PUBLIC_ORIGIN: 'https://raw.example.test',
    CROUPIER_VERCEL_INGRESS_SECRET: 'raw-environment-value-must-not-pass' });
  assert.deepEqual(Object.keys(specs), ['web']);
  const web = specs.web.env;
  assert.equal(web.CROUPIER_PUBLIC_ORIGIN, origin);
  assert.equal(web.CROUPIER_VERCEL_INGRESS_SECRET, env.CROUPIER_VERCEL_INGRESS_SECRET);
  for (const name of ['PUBLIC_URL', 'BO_URL', 'LAB_PUBLIC_URL']) assert.equal(web[name], origin, name);
  assert.equal(web.CROUPIER_LAB_INTERNAL_SECRET, undefined);
  for (const name of ['CROUPIER_CLOUD_LAYOUT', 'CROUPIER_VERCEL_TRANSPORT_ORIGIN', 'CROUPIER_GAME_ORIGIN', 'LAB_VIDEO_ARCHIVE', 'CROUPIER_CLOUD_DATA_ROOT']) {
    assert.equal(Object.hasOwn(web, name), false, name);
  }
});

test('retired layout and host inputs are not read: separate hosts, BO/Lab URLs and the game origin', () => {
  const expected = childSpecifications(validateCloudConfig(env), env);
  for (const stale of [{ CROUPIER_CLOUD_LAYOUT: 'separate-hosts' }, { CROUPIER_CLOUD_LAYOUT: 'single-origin' },
    { BO_URL: 'https://bo.example.test', LAB_PUBLIC_URL: 'https://lab.example.test' }, { CROUPIER_GAME_ORIGIN: 'https://other.example.test' }]) {
    const input = { ...env, ...stale };
    assert.deepEqual(childSpecifications(validateCloudConfig(input), input), expected, JSON.stringify(stale));
  }
  const config = validateCloudConfig(env);
  for (const key of ['boOrigin', 'labOrigin', 'singleOrigin', 'dataRoot', 'paths', 'videoArchive', 'storageExport', 'database']) {
    assert.equal(Object.hasOwn(config, key), false, key);
  }
});

test('one-origin router closes Studio and the internal identity check and rejects other hosts', () => {
  const config = validateCloudConfig(env);
  const route = (url, host = new URL(origin).host) => upstreamForRequest({ headers: { host }, method: 'GET', url }, config);
  for (const path of ['/', '/blackjack', '/api/table', '/bo/login.html', '/api/bo/users', '/api/auth/lab/start']) assert.equal(route(path), 4173, path);
  for (const path of ['/studio', '/studio/openclaw', '/studio/api/project', '/studio/_next/static/example.js',
    '/admin-app', '/admin-app/admin', '/admin-app/api/project', '/admin-app/_next/static/example.js', '/api/admin', '/api/admin/project']) assert.equal(route(path), null, path);
  for (const path of ['/api/auth/lab/check', '/api/auth/lab/%63heck', '/%73tudio/api/project', '/STUDIO/api/project', '/studio%2fapi/project', '//external.test/studio']) assert.equal(route(path), null, path);
  for (const host of [new URL(transport).host, 'bo.example.test', 'lab.example.test', `${new URL(origin).host}:443`]) {
    assert.equal(route('/api/table', host), null, host);
  }
});
