import assert from 'node:assert/strict';
import test from 'node:test';
import { createSceneLogApi, createSceneLogStore, sceneLogKey, SCENE_LOG_PREFIX } from '../../lib/scene-log-api.mjs';
import { SCENE_LOG_LIMIT, SCENE_LOG_SCHEMA } from '../../components/admin/scene-log.mjs';

const scope = { environment: 'test', workspaceId: 'scenlogg' }, origin = 'https://studio.example.invalid';
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const repository = { async readDocument(kind) { assert.equal(kind, 'project'); return { value: { lanes: [{ id: 'clown-hall' }] } }; } };
const admin = { user: 'jakob', role: 'admin', scope };
const entry = { schema: SCENE_LOG_SCHEMA, trigger: 'kontroll', views: [{ id: 'dator', width: 1920, height: 1080, railPx: 9 }],
  findings: [{ id: 'ram', text: 'I ett högt fönster syns ingen bakgrund ovanför dealern.', remark: true }], action: null };

/** En Blob i minnet med samma anrop som @vercel/blob (get/put, BlobNotFoundError). */
function memoryBlob() {
  const files = new Map(), puts = [];
  class BlobNotFoundError extends Error {}
  return { files, puts, client: async () => ({ BlobNotFoundError,
    async get(key, options) { assert.equal(options.access, 'private'); if (!files.has(key)) throw new BlobNotFoundError(); return { statusCode: 200, stream: [Buffer.from(files.get(key))] }; },
    async put(key, body, options) { assert.equal(options.access, 'private'); assert.equal(options.addRandomSuffix, false); puts.push(key); files.set(key, body); return { url: key, pathname: key }; },
  }) };
}
const env = { BLOB_READ_WRITE_TOKEN: 'test-token' };
const request = (path, { method = 'GET', body, headers = {} } = {}) => new Request(`${origin}/admin-app/api/scene-log/${path}`, { method,
  headers: { ...(body ? { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });

test('scenloggen sparar en rad per körning med serverns tid, nyast först, i privat Blob utanför mediakontraktet', async () => {
  const blob = memoryBlob(), store = createSceneLogStore({ env, client: blob.client });
  const api = createSceneLogApi({ repository, authorize: async () => admin, config }, { store, now: () => new Date('2026-11-07T20:00:00Z') });
  assert.deepEqual(await (await api.handle(request('clown-hall'))).json(), { entries: [] });
  const saved = await api.handle(request('clown-hall', { method: 'POST', body: { entry } }));
  assert.equal(saved.status, 201);
  assert.deepEqual((await saved.json()).entry, { at: '2026-11-07T20:00:00.000Z', ...entry });
  await api.handle(request('clown-hall', { method: 'POST', body: { entry: { ...entry, trigger: 'rättning', findings: [], action: { kind: 'rätta', applied: ['standard'] } } } }));
  const rows = (await (await api.handle(request('clown-hall'))).json()).entries;
  assert.deepEqual(rows.map(row => row.trigger), ['rättning', 'kontroll']);
  assert.deepEqual(blob.puts, ['croupier/scenlogg/clown-hall.json', 'croupier/scenlogg/clown-hall.json']);
  assert.ok(SCENE_LOG_PREFIX.startsWith('croupier/') && !SCENE_LOG_PREFIX.startsWith('croupier/media/'));
  assert.equal(sceneLogKey('clown-hall'), 'croupier/scenlogg/clown-hall.json');
});

test('scenloggen håller högst SCENE_LOG_LIMIT rader och hoppar över rader av fel form', async () => {
  const blob = memoryBlob(), store = createSceneLogStore({ env, client: blob.client });
  blob.files.set('croupier/scenlogg/clown-hall.json', JSON.stringify({ schema: 'scenlogg-fil/1', sceneId: 'clown-hall', entries: [{ at: 'x', ...entry }, { at: '2026-11-07T19:00:00Z', ...entry, extra: 1 }] }));
  assert.deepEqual(await store.read('clown-hall'), []);
  for (let index = 0; index < SCENE_LOG_LIMIT + 3; index++) await store.append('clown-hall', { at: new Date(Date.UTC(2026, 10, 7, 0, index)).toISOString(), ...entry });
  const rows = await store.read('clown-hall');
  assert.equal(rows.length, SCENE_LOG_LIMIT);
  assert.equal(rows[0].at, new Date(Date.UTC(2026, 10, 7, 0, 3)).toISOString(), 'de äldsta faller bort');
});

test('scenloggen kräver nivå 1, en sparad scen, samma ursprung och en rad av rätt form', async () => {
  const blob = memoryBlob(), store = createSceneLogStore({ env, client: blob.client });
  const api = (session = admin) => createSceneLogApi({ repository, authorize: async () => session, config }, { store });
  assert.equal((await api({ ...admin, role: 'operator' }).handle(request('clown-hall'))).status, 403);
  assert.equal((await api(null).handle(request('clown-hall'))).status, 403);
  assert.equal((await api({ ...admin, scope: { environment: 'test', workspaceId: 'annan' } }).handle(request('clown-hall'))).status, 403);
  assert.equal((await api().handle(request('saknas'))).status, 404, 'scenen finns inte i projektet');
  assert.equal((await api().handle(request('Ogiltig_Scen'))).status, 404);
  assert.equal((await api().handle(request('clown-hall', { method: 'POST', body: { entry }, headers: { origin: 'https://evil.example.invalid', 'sec-fetch-site': 'cross-site' } }))).status, 403);
  assert.equal((await api().handle(request('clown-hall', { method: 'POST', body: { entry: { ...entry, trigger: 'radera' } } }))).status, 400);
  assert.equal((await api().handle(request('clown-hall', { method: 'POST', body: { entry, project: {} } }))).status, 400);
  assert.equal((await api().handle(request('clown-hall', { method: 'DELETE' }))).status, 405);
  assert.deepEqual(blob.puts, [], 'inget nekat anrop skrev något');
  const noToken = createSceneLogApi({ repository, authorize: async () => admin, config }, { store: createSceneLogStore({ env: {}, client: blob.client }) });
  assert.equal((await noToken.handle(request('clown-hall'))).status, 503);
});

// I produktionen ger Next adressen utan basePath (/api/scene-log/<id>); 8 nov 2026 svarade loggen därför 404 och scenens
// sida sa "Kontrollen gjordes men kunde inte sparas i scenloggen". Anropet ska nå samma scen med och utan prefixet.
test('scenloggen nås också när Next lämnar adressen utan /admin-app', async () => {
  const blob = memoryBlob(), store = createSceneLogStore({ env, client: blob.client });
  const api = createSceneLogApi({ repository, authorize: async () => admin, config }, { store, now: () => new Date('2026-11-08T09:00:00Z') });
  const bare = (method = 'GET', body) => new Request(`${origin}/api/scene-log/clown-hall`, { method,
    headers: body ? { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' } : {}, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.equal((await api.handle(bare())).status, 200);
  assert.equal((await api.handle(bare('POST', { entry }))).status, 201);
  assert.deepEqual(blob.puts, ['croupier/scenlogg/clown-hall.json']);
});
