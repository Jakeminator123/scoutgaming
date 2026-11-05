// Skyddet för /skapa. Lokalt (utan VERCEL) som tidigare: bara 127.0.0.1. På Vercel: Admin-session för
// varje sida och route (proxy.ts), 401 med ärlig sida eller JSON, 503 utan konfiguration, och routerna
// kräver studions eget ursprung. Sessionen prövas mot en fejkad databas genom Studios riktiga
// sessionskontroll och PostgreSQL-adapter; inget anrop når Neon, Blob eller Runway.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';
import { ADMIN_LOGIN_URL, SkapaAccessError, createAdminSession, loginRequired, skapaAdminConfiguration, unavailable } from '../lib/auth/admin-session.mjs';
import { StudioRequestError, assertStudioRequest, proxyDecision } from '../lib/request-guard.mjs';
import { handleJobs, handleSubmit } from '../lib/runway/routes.mjs';
import { handleExportList } from '../lib/export/routes.mjs';
import { handleCoordinatePut } from '../lib/coordinates/routes.mjs';
import { handleUploadPrepare } from '../lib/media/uploads.mjs';

const ORIGIN = 'https://www.scoutgaming.tech';
const DATABASE_URL = fixtureDatabaseUrl('postgresql://ep-example.c-0.eu-central-1.aws.neon.tech/croupier_game?sslmode=require', 'croupier_game_app');
const WEB = Object.freeze({ VERCEL: '1', CROUPIER_PUBLIC_ORIGIN: ORIGIN, CROUPIER_STUDIO_ENVIRONMENT_ID: 'fixture', CROUPIER_STUDIO_WORKSPACE_ID: 'croupier', CROUPIER_GAME_DATABASE_URL: DATABASE_URL });
const SECRET = 'a'.repeat(64), BEARER = 'b'.repeat(64);

// Konton och sessioner som Studios sessionskontroll läser genom den riktiga PostgreSQL-adaptern.
function database({ role = 'admin', offline = false } = {}) {
  const user = { id: '7', username: 'operator', email: 'operator@example.invalid', salt: 'salt', hash: 'c'.repeat(128), role };
  const stamp = createHash('sha256').update(`${user.salt}:${user.hash}`).digest('hex');
  const state = { user, stamp, epoch: 2, offline, queries: 0, pools: 0 };
  const lab = { token_digest: createHash('sha256').update(BEARER).digest('hex'), craig_user_id: '7', role, source_stamp: stamp, auth_epoch: 2, expires: Date.now() + 60_000 };
  const client = {
    async query(sql, values = []) {
      if (/^(?:BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [], command: sql.startsWith('COMMIT') ? 'COMMIT' : 'BEGIN' };
      state.queries += 1;
      if (state.offline) throw Error('PRIVATE DATABASE URL');
      let rows = [];
      if (sql.includes('FROM croupier_auth.meta')) rows = [{ v: SECRET }];
      else if (sql.includes('FROM croupier_auth.lab_sessions')) rows = lab.token_digest === values[0] && lab.expires > values[1] ? [lab] : [];
      else if (sql.includes('LEFT JOIN croupier_auth.bo_auth_epochs')) {
        rows = (sql.includes('lower(u.username)') ? [user].filter(row => row.username === values[0]) : [user].filter(row => row.id === String(values[0]))).map(row => ({ ...row, epoch: state.epoch }));
      }
      return { rows, fields: [] };
    },
    release() {},
  };
  const pool = { async query() { throw Error('Unexpected query outside the borrowed connection'); }, async connect() { return client; } };
  const session = createAdminSession({ env: WEB, poolFactory: async url => { assert.equal(url, DATABASE_URL); state.pools += 1; return pool; } });
  const token = (claims = {}) => {
    const parts = [{ alg: 'HS256', typ: 'JWT' }, { aud: 'backoffice', sub: user.username, role, source_stamp: stamp, auth_epoch: 2, exp: Math.floor(Date.now() / 1000) + 3600, ...claims }]
      .map(value => Buffer.from(JSON.stringify(value)).toString('base64url'));
    return `${parts.join('.')}.${createHmac('sha256', Buffer.from(SECRET, 'hex')).update(parts.join('.')).digest('base64url')}`;
  };
  return { state, session, token };
}
const page = (path, headers = {}, init = {}) => new Request(`${ORIGIN}${path}`, { ...init, headers });
const code = expected => error => error.code === expected;

test('konfigurationen följer Studios regler: exakt https-origin, scope och Neon med TLS', () => {
  const config = skapaAdminConfiguration(WEB);
  assert.equal(config.publicOrigin, ORIGIN);
  assert.deepEqual(config.scope, { environment: 'fixture', workspaceId: 'croupier' });
  for (const patch of [{ CROUPIER_PUBLIC_ORIGIN: undefined }, { CROUPIER_PUBLIC_ORIGIN: 'http://www.scoutgaming.tech' }, { CROUPIER_PUBLIC_ORIGIN: `${ORIGIN}/` },
    { CROUPIER_PUBLIC_ORIGIN: 'https://localhost' }, { CROUPIER_STUDIO_ENVIRONMENT_ID: '' }, { CROUPIER_STUDIO_WORKSPACE_ID: undefined },
    { CROUPIER_GAME_DATABASE_URL: undefined }, { CROUPIER_GAME_DATABASE_URL: DATABASE_URL.replace('?sslmode=require', '') },
    { CROUPIER_GAME_DATABASE_URL: DATABASE_URL.replace('neon.tech', 'example.invalid') }]) {
    assert.equal(skapaAdminConfiguration({ ...WEB, ...patch }), null, JSON.stringify(Object.keys(patch)));
  }
});

test('Admin-sessionen godtar bo_jwt och lab_session för admin och nekar allt annat utan att läcka databasfel', async () => {
  const { state, session, token } = database();
  assert.equal((await session.authorize(page('/skapa', { cookie: `bo_jwt=${token()}` }))).role, 'admin');
  assert.equal((await session.authorize(page('/skapa', { cookie: `lab_session=${BEARER}` }))).user, 'operator');
  assert.equal(state.pools, 1, 'en pool per process');
  const before = state.queries;
  await assert.rejects(session.authorize(page('/skapa')), code('login_required'));
  assert.equal(state.queries, before, 'utan kaka lånas ingen anslutning');
  await assert.rejects(session.authorize(page('/skapa', { cookie: `bo_jwt=${token({ exp: 1 })}` })), error => error.statusCode === 401);
  await assert.rejects(session.authorize(page('/skapa', { cookie: `bo_jwt=${token({ auth_epoch: 3 })}` })), code('login_required'));
  await assert.rejects(session.authorize(page('/skapa', { cookie: `bo_jwt=${token()}x` })), code('login_required'));
  state.offline = true;
  await assert.rejects(session.authorize(page('/skapa', { cookie: `bo_jwt=${token()}` })), error => {
    assert.equal(error.statusCode, 503); assert.equal(error.code, 'skapa_unavailable'); assert.ok(!error.message.includes('PRIVATE'));
    return true;
  });
  // En session utan rollen admin (Studios kontroll släpper bara admin, men studion prövar igen).
  const viewer = createAdminSession({ env: WEB, poolFactory: async () => ({}), storeFactory: () => ({ boDb: {} }), authFactory: () => async () => ({ role: 'player' }) });
  await assert.rejects(viewer.authorize(page('/skapa')), code('admin_required'));
  // Utan konfiguration skapas ingen pool.
  let pools = 0;
  const missing = createAdminSession({ env: { ...WEB, CROUPIER_GAME_DATABASE_URL: undefined }, poolFactory: async () => { pools += 1; return {}; } });
  await assert.rejects(missing.authorize(page('/skapa')), code('skapa_unavailable'));
  assert.equal(pools, 0);
});

function fakeSession({ config = { publicOrigin: ORIGIN }, outcome = { role: 'admin', user: 'operator' } } = {}) {
  const calls = [];
  return { calls, configuration: () => config, async authorize(request) { calls.push(request.url); if (outcome instanceof Error) throw outcome; return outcome; } };
}
const LOCAL = { host: '127.0.0.1:64690', 'x-forwarded-for': '127.0.0.1' };
const local = (path, headers = {}, init = {}) => new Request(`http://127.0.0.1:64690${path}`, { ...init, headers: { ...LOCAL, ...headers } });

test('lokalt gäller samma regel som tidigare: lokal värd, klientadress och ursprung', async () => {
  const session = fakeSession();
  assert.deepEqual(await assertStudioRequest(local('/skapa/api/coordinates/tables'), { env: {}, session }), { mode: 'local', session: null });
  for (const headers of [{ host: 'evil.example' }, { 'x-forwarded-for': '10.0.0.5' }, { origin: 'https://evil.example' }, { 'sec-fetch-site': 'cross-site' }]) {
    await assert.rejects(assertStudioRequest(local('/skapa/api/coordinates/tables', headers), { env: {}, session }), code('local_only'), JSON.stringify(headers));
  }
  // Runways regel kräver dessutom vidarebefordrad klientadress och JSON för skrivningar.
  await assert.rejects(assertStudioRequest(new Request('http://127.0.0.1:64690/skapa/api/runway/jobs', { headers: { host: '127.0.0.1:64690' } }), { env: {}, session, local: 'runway' }), code('local_only'));
  await assert.rejects(assertStudioRequest(local('/skapa/api/runway/plan', { origin: 'http://127.0.0.1:64690', 'content-type': 'text/plain' }, { method: 'POST' }), { env: {}, session, local: 'runway', write: true }), code('json_required'));
  assert.equal(session.calls.length, 0, 'ingen sessionskontroll lokalt');
});

test('på webben kräver routerna studions eget ursprung; skrivningar kontrollerar sessionen igen', async () => {
  const session = fakeSession();
  const read = headers => assertStudioRequest(page('/skapa/api/coordinates/tables', headers), { env: WEB, session });
  assert.deepEqual(await read({ 'sec-fetch-site': 'same-origin' }), { mode: 'web', session: null });
  assert.deepEqual(await read({ 'sec-fetch-site': 'none' }), { mode: 'web', session: null });
  assert.equal(session.calls.length, 0, 'en läsning litar på proxyns kontroll');
  for (const headers of [{ origin: 'https://evil.example' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'next-action': 'x' }]) {
    await assert.rejects(read(headers), code('request_rejected'), JSON.stringify(headers));
  }
  const write = (headers, outcome) => assertStudioRequest(page('/skapa/api/coordinates/tables/x', { 'content-type': 'application/json', ...headers }, { method: 'PUT', body: '{}' }),
    { env: WEB, session: outcome ? fakeSession({ outcome }) : session, write: true });
  for (const headers of [{}, { origin: ORIGIN }, { origin: ORIGIN, 'sec-fetch-site': 'none' }, { origin: 'https://preview.scoutgaming.tech', 'sec-fetch-site': 'same-origin' }]) {
    await assert.rejects(write(headers), code('request_rejected'), JSON.stringify(headers));
  }
  await assert.rejects(write({ origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'text/plain' }), code('json_required'));
  assert.equal(session.calls.length, 0, 'ett nekat anrop når aldrig databasen');
  assert.deepEqual(await write({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' }), { mode: 'web', session: { role: 'admin', user: 'operator' } });
  assert.equal(session.calls.length, 1);
  await assert.rejects(write({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' }, loginRequired()), error => {
    assert.ok(error instanceof StudioRequestError);
    assert.equal(error.statusCode, 401);
    assert.equal(error.extra.login, ADMIN_LOGIN_URL);
    return true;
  });
  await assert.rejects(assertStudioRequest(page('/skapa/api/x'), { env: WEB, session: fakeSession({ config: null }) }), code('skapa_unavailable'));
});

test('proxyn: lokalt bara lokala anrop; på webben Admin-session, 401 med sida eller JSON och 503 utan konfiguration', async () => {
  assert.equal(await proxyDecision(local('/skapa/scen'), { env: {}, session: fakeSession() }), null);
  const remoteApi = await proxyDecision(new Request('http://127.0.0.1:64690/skapa/api/media/x.webp', { headers: { host: 'evil.example' } }), { env: {}, session: fakeSession() });
  assert.equal(remoteApi.status, 403); assert.equal((await remoteApi.json()).code, 'local_only');
  const remotePage = await proxyDecision(new Request('http://127.0.0.1:64690/skapa/scen', { headers: { host: 'evil.example' } }), { env: {}, session: fakeSession() });
  assert.equal(remotePage.status, 403); assert.match(remotePage.headers.get('content-type'), /^text\/html/);

  const admin = fakeSession();
  assert.equal(await proxyDecision(page('/skapa/scen'), { env: WEB, session: admin }), null);
  assert.equal(admin.calls.length, 1, 'varje sida kontrolleras');
  const login = fakeSession({ outcome: loginRequired() });
  const api = await proxyDecision(page('/skapa/api/coordinates/tables'), { env: WEB, session: login });
  assert.equal(api.status, 401);
  assert.deepEqual(await api.json(), { error: 'Logga in i Admin först.', code: 'login_required', login: ADMIN_LOGIN_URL });
  assert.equal(api.headers.get('cache-control'), 'no-store');
  const action = await proxyDecision(page('/skapa/generera/anvand', {}, { method: 'POST', body: '{}' }), { env: WEB, session: login });
  assert.match(action.headers.get('content-type'), /json/);
  const document = await proxyDecision(page('/skapa/scen'), { env: WEB, session: login });
  assert.equal(document.status, 401);
  const html = await document.text();
  assert.match(html, /<html lang="sv">/);
  assert.ok(html.includes(`href="${ADMIN_LOGIN_URL}"`), 'länken till inloggningen');
  const forbidden = await proxyDecision(page('/skapa'), { env: WEB, session: fakeSession({ outcome: new SkapaAccessError('x', 403, 'admin_required') }) });
  assert.equal(forbidden.status, 403);
  for (const session of [fakeSession({ outcome: unavailable() }), fakeSession({ outcome: new Error('PRIVATE DATABASE URL') })]) {
    const off = await proxyDecision(page('/skapa/scen'), { env: WEB, session });
    assert.equal(off.status, 503); assert.ok(!(await off.text()).includes('PRIVATE'));
    const offApi = await proxyDecision(page('/skapa/api/x'), { env: WEB, session });
    assert.deepEqual([offApi.status, (await offApi.json()).code], [503, 'skapa_unavailable']);
  }
});

test('på webben svarar Runway efter skyddet; skrivningar och betalda anrop prövar sessionen innan journalen rörs; serverexporten svarar 503', async () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, WEB);
    const calls = [];
    const studio = { list: async () => { calls.push('list'); return []; }, submit: async id => { calls.push(['submit', id]); return { status: 'submitted' }; }, status: async () => ({ mode: 'web' }) };
    const jobs = await handleJobs(page('/skapa/api/runway/jobs', { 'sec-fetch-site': 'same-origin' }), studio);
    assert.deepEqual([jobs.status, await jobs.json()], [200, { jobs: [] }]);
    const evil = await handleJobs(page('/skapa/api/runway/jobs', { origin: 'https://evil.example' }), studio);
    assert.equal(evil.status, 403);
    const id = '20261105-100000-background-image-abcdef';
    const body = JSON.stringify({ confirm: true, requestSha256: 'a'.repeat(64) });
    const submit = (headers, session) => handleSubmit(page(`/skapa/api/runway/jobs/${id}/submit`, { 'content-type': 'application/json', ...headers }, { method: 'POST', body }), id, studio, { env: WEB, session });
    const session = fakeSession();
    for (const headers of [{}, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, { origin: ORIGIN, 'sec-fetch-site': 'same-site' }]) {
      assert.equal((await submit(headers, session)).status, 403, JSON.stringify(headers));
    }
    assert.equal(session.calls.length, 0, 'ett nekat betalt anrop når aldrig databasen');
    const login = await submit({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' }, fakeSession({ outcome: loginRequired() }));
    assert.deepEqual([login.status, (await login.json()).login], [401, ADMIN_LOGIN_URL]);
    assert.deepEqual(calls, ['list'], 'inget betalt anrop utan session');
    const sent = await submit({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' }, session);
    assert.equal(sent.status, 200);
    assert.equal(session.calls.length, 1, 'det betalda anropet prövar sessionen igen');
    assert.deepEqual(calls.at(-1), ['submit', id]);
    const exports = await handleExportList(page('/skapa/api/export', { 'sec-fetch-site': 'same-origin' }), { root: '/finns-inte' });
    assert.deepEqual([exports.status, (await exports.json()).code], [503, 'export_server_unavailable']);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});

test('koordinater och uppladdning på webben: fel ursprung skriver inget, och sessionen prövas före lagret', async () => {
  const writes = [];
  const storage = { mode: 'blob', sharesDefaults: false, async readJson() { return null; }, async list() { return []; }, async writeJson(key) { writes.push(key); return { etag: '"e"' }; },
    async headMedia() { writes.push('head'); return null; }, async uploadGrant() { writes.push('grant'); return { clientToken: 't' }; } };
  const put = (headers, session = fakeSession()) => handleCoordinatePut(page('/skapa/api/coordinates/tables/olive-blackjack-v1', { 'content-type': 'application/json', ...headers }, { method: 'PUT', body: '{}' }),
    'tables', 'olive-blackjack-v1', { env: WEB, session, storage });
  assert.equal((await put({ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })).status, 403);
  const login = await put({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' }, fakeSession({ outcome: loginRequired() }));
  assert.deepEqual([login.status, (await login.json()).login], [401, ADMIN_LOGIN_URL]);
  const body = JSON.stringify({ path: 'backgrounds/x.webp', sha256: 'a'.repeat(64), size: 100, contentType: 'image/webp' });
  const upload = (headers, session = fakeSession()) => handleUploadPrepare(page('/skapa/api/media/uploads', { 'content-type': 'application/json', ...headers }, { method: 'POST', body }), { env: WEB, session, storage });
  assert.equal((await upload({ origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' })).status, 403);
  assert.equal((await upload({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' }, fakeSession({ outcome: loginRequired() }))).status, 401);
  assert.deepEqual(writes, [], 'inget nekat anrop når lagret');
  const granted = await upload({ origin: ORIGIN, 'sec-fetch-site': 'same-origin' });
  assert.equal(granted.status, 200);
  assert.deepEqual(writes, ['head', 'grant']);
});
