import test from 'node:test';
import assert from 'node:assert/strict';
import { createTableAddressApi } from '../../services/game/operators/table-address-api.mjs';
import { OPERATOR_NOT_FOUND_HTML } from '../../packages/navigation/operator-entry.mjs';
import { RESERVED_TOP_LEVEL } from '../../packages/navigation/operator-slug.mjs';

// Operatörsvägen P3: the engine's answer for /{bolag}/{spel}/{spelbord} with a counting fake store.
// The same handler runs against the real store on PostgreSQL in table-address-postgres.mjs.
const origin = 'https://www.example.test';
const room = (id, extra = {}) => ({ schemaVersion: 2, id, name: id, operatorId: 'jakob', presentationLaneId: 'lane-a', gameLaneId: 'lane-a', state: 'live', ...extra });
function fakeStore({ operator = { id: 'jakob', slug: 'jakobsspel', status: 'active' }, addresses, rooms, packageTables = [], games = ['blackjack', 'roulette'], fail = false } = {}) {
  const calls = [];
  const names = addresses ?? new Map([
    ['maud-skogen', { roomId: 'room-a', state: 'current', current: 'maud-skogen' }],
    ['maud-dalen', { roomId: 'room-a', state: 'previous', current: 'maud-skogen' }],
    ['hjulet', { roomId: 'room-r', state: 'current', current: 'hjulet' }],
    ['vantar', { roomId: 'room-p', state: 'current', current: 'vantar' }],
    ['borta', { roomId: 'room-gone', state: 'current', current: 'borta' }],
    ['namnlos', { roomId: 'room-a', state: 'previous', current: null }],
  ]);
  // rooms: null is a package from before Studio 023 (tables only, from packageTables).
  const tables = rooms === null ? null : rooms ?? [room('room-a'), room('room-r', { game: 'roulette' }), room('room-p', { state: 'pending' })];
  const note = (name, ...args) => { calls.push([name, ...args]); if (fail) throw Error('database down'); };
  return { calls, store: {
    async getOperatorBySlug(slug) { note('getOperatorBySlug', slug); return slug === operator?.slug ? operator : null; },
    // Like the real store: the package it checked the name against comes back only when asked for.
    async resolveTableAddress(id, address, { withPackage = false } = {}) { note('resolveTableAddress', id, address);
      const found = id === 'jakob' ? names.get(address) ?? null : null;
      const pack = { operatorId: id, revision: 3, games, tables: tables ? tables.map(item => item.id) : packageTables, rooms: tables };
      return found && withPackage ? { ...found, package: pack } : found; },
  } };
}
const ask = async (api, path, method = 'GET') => api(new Request(origin + path, { method }));
const location = response => response.headers.get('location');
async function assertNotFound(response, message) {
  assert.equal(response.status, 404, message);
  assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8', message);
  assert.equal(response.headers.get('cache-control'), 'no-store', message);
  assert.equal(location(response), null, message);
  assert.equal(await response.text(), OPERATOR_NOT_FOUND_HTML, message);
}

test('the current name opens today\'s game start with 307, the room from the store and the approved query', async () => {
  const { store } = fakeStore(), api = createTableAddressApi({ store });
  const plain = await ask(api, '/jakobsspel/blackjack/maud-skogen');
  assert.equal(plain.status, 307);
  assert.equal(location(plain), '/game?game=blackjack&operator=jakobsspel&table=room-a');
  assert.equal(plain.headers.get('cache-control'), 'no-store');
  assert.equal(await plain.text(), '');
  const roulette = await ask(api, '/jakobsspel/roulette/hjulet');
  assert.equal(roulette.status, 307);
  assert.equal(location(roulette), '/game?game=roulette&operator=jakobsspel&table=room-r');
  // launch and the other approved selectors follow unchanged.
  // Has the shape approvedGameQuery accepts (three dot-separated base64url parts); deliberately not a JWT.
  const launch = 'fixture-not.a-real.launch-token';
  const carried = await ask(api, `/jakobsspel/blackjack/maud-skogen?launch=${launch}&dealer=paow&lane=lane-a`);
  assert.equal(carried.status, 307);
  const target = new URL(location(carried), origin);
  assert.equal(target.pathname, '/game');
  assert.deepEqual([...target.searchParams], [['game', 'blackjack'], ['operator', 'jakobsspel'], ['table', 'room-a'], ['dealer', 'paow'], ['lane', 'lane-a'], ['launch', launch]]);
});

test('no open redirect: the target is a same-origin path built from the address; foreign keys and overrides are dropped', async () => {
  const { store } = fakeStore(), api = createTableAddressApi({ store });
  const hostile = '?returnTo=https%3A%2F%2Fevil.example&next=%2F%2Fevil.example&redirect=https://evil.example'
    + '&operator=other&table=room-x&game=roulette&labObserverOrigin=https%3A%2F%2Fevil.example&labObserverChannel=00000000-0000-4000-8000-000000000000'
    + '&launch=not-a-token&dealer=BAD%20ID';
  for (const path of ['/jakobsspel/blackjack/maud-skogen', '/jakobsspel/blackjack/maud-dalen']) {
    const response = await ask(api, path + hostile);
    const value = location(response);
    assert.ok(value.startsWith('/') && !value.startsWith('//') && !value.includes('\\'), value);
    assert.equal(new URL(value, origin).origin, origin);
    assert.ok(!/evil|room-x|other|not-a-token|BAD/.test(value), value);
  }
  assert.equal(location(await ask(api, '/jakobsspel/blackjack/maud-skogen' + hostile)), '/game?game=blackjack&operator=jakobsspel&table=room-a');
  assert.equal(location(await ask(api, '/jakobsspel/blackjack/maud-dalen' + hostile)), '/jakobsspel/blackjack/maud-skogen');
});

test('an old name and a wrong game lead with a temporary 307 (a name can pass to another table) to the current address, query kept', async () => {
  const { store } = fakeStore(), api = createTableAddressApi({ store });
  const previous = await ask(api, '/jakobsspel/blackjack/maud-dalen?launch=a.b.c');
  assert.equal(previous.status, 307);
  assert.equal(location(previous), '/jakobsspel/blackjack/maud-skogen?launch=a.b.c');
  const wrongGame = await ask(api, '/jakobsspel/roulette/maud-skogen?dealer=paow');
  assert.equal(wrongGame.status, 307);
  assert.equal(location(wrongGame), '/jakobsspel/blackjack/maud-skogen?dealer=paow');
  const both = await ask(api, '/jakobsspel/blackjack/hjulet');
  assert.equal(both.status, 307);
  assert.equal(location(both), '/jakobsspel/roulette/hjulet');
  assert.equal((await ask(api, '/jakobsspel/roulette/hjulet')).status, 307, 'the redirect target is itself a 307');
});

test('every absence gives the same 404 as an unknown company today, without saying which', async () => {
  const { store } = fakeStore(), api = createTableAddressApi({ store });
  for (const [path, message] of [['/okant-bolag/blackjack/maud-skogen', 'unknown company'], ['/jakobsspel/blackjack/okant-bord', 'unknown name'],
    ['/jakobsspel/blackjack/vantar', 'table not live'], ['/jakobsspel/blackjack/borta', 'table not in the current package'],
    ['/jakobsspel/blackjack/namnlos', 'an old name whose table has no current name']]) await assertNotFound(await ask(api, path), message);
  await assertNotFound(await ask(createTableAddressApi({ store: fakeStore({ operator: { id: 'jakob', slug: 'jakobsspel', status: 'suspended' } }).store }),
    '/jakobsspel/blackjack/maud-skogen'), 'suspended company');
  await assertNotFound(await ask(createTableAddressApi({ store: fakeStore({ games: ['roulette'] }).store }), '/jakobsspel/blackjack/maud-skogen'), 'game not in package');
  await assertNotFound(await ask(createTableAddressApi({ store: fakeStore({ rooms: [] }).store }), '/jakobsspel/blackjack/maud-skogen'), 'no rooms');
  // Without Studio 028 the store answers null; without Studio storage there is no store at all.
  await assertNotFound(await ask(createTableAddressApi({ store: fakeStore({ addresses: new Map() }).store }), '/jakobsspel/blackjack/maud-skogen'), 'store without 028');
  await assertNotFound(await ask(createTableAddressApi({ store: null }), '/jakobsspel/blackjack/maud-skogen'), 'no store');
  await assertNotFound(await ask(createTableAddressApi({ store: {} }), '/jakobsspel/blackjack/maud-skogen'), 'incomplete store');
  const head = await ask(api, '/okant-bolag/blackjack/maud-skogen', 'HEAD');
  assert.equal(head.status, 404); assert.equal(await head.text(), '');
});

test('a path without the form, a reserved first segment and a write never ask the store', async () => {
  const { store, calls } = fakeStore(), api = createTableAddressApi({ store });
  for (const path of ['/jakobsspel', '/jakobsspel/blackjack', '/jakobsspel/poker/maud-skogen', '/jakobsspel/blackjack/Maud', '/jakobsspel/blackjack/m',
    '/jakobsspel/blackjack/maud-skogen/', '/jakobsspel/blackjack/maud%2Dskogen', '/game', '/api/operators/jakobsspel/rooms',
    ...RESERVED_TOP_LEVEL.map(slug => `/${slug}/blackjack/maud-skogen`)]) {
    assert.equal(await ask(api, path), null, path);
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const response = await ask(api, '/jakobsspel/blackjack/maud-skogen', method);
    assert.equal(response.status, 405, method); assert.equal(response.headers.get('allow'), 'GET, HEAD');
  }
  // Methods a Request refuses still get the 405, given as the plain {url, method} the engine passes.
  for (const method of ['TRACE', 'TRACK', 'CONNECT']) {
    assert.throws(() => new Request(origin + '/jakobsspel/blackjack/maud-skogen', { method }), TypeError, method);
    const response = await api({ url: origin + '/jakobsspel/blackjack/maud-skogen', method });
    assert.equal(response.status, 405, method); assert.equal(response.headers.get('allow'), 'GET, HEAD');
  }
  assert.deepEqual(calls, []);
  // The lookup order: company first, then the name with the package the store checked it against (read once).
  await ask(api, '/jakobsspel/blackjack/maud-skogen');
  assert.deepEqual(calls.map(([name]) => name), ['getOperatorBySlug', 'resolveTableAddress']);
  calls.length = 0;
  await ask(api, '/okant-bolag/blackjack/maud-skogen');
  assert.deepEqual(calls, [['getOperatorBySlug', 'okant-bolag']], 'an unknown company asks nothing more');
});

test('a storage failure is the same 404 outward, never a redirect or another table, and only the log says why', async () => {
  const logged = [];
  const log = { error: (...args) => logged.push(args), warn: () => assert.fail('no warning') };
  const response = await ask(createTableAddressApi({ store: fakeStore({ fail: true }).store, log }), '/jakobsspel/blackjack/maud-skogen');
  await assertNotFound(response, 'storage failure');
  assert.deepEqual(logged, [['table_address_lookup_failed', { operator: 'jakobsspel', code: 'error' }]]);
});

test('a table in a package without rooms (before Studio 023) is the same 404 that today\'s start gives it, with the reason in the log', async () => {
  const logged = [];
  const log = { warn: (...args) => logged.push(args), error: () => assert.fail('no error') };
  const api = createTableAddressApi({ store: fakeStore({ rooms: null, packageTables: ['room-a', 'room-r'] }).store, log });
  await assertNotFound(await ask(api, '/jakobsspel/blackjack/maud-skogen'), 'package without rooms');
  await assertNotFound(await ask(api, '/jakobsspel/blackjack/maud-dalen'), 'old name, package without rooms');
  const undecided = { operator: 'jakobsspel', packageRevision: 3, reason: 'package_without_rooms' };
  assert.deepEqual(logged, [['table_address_undecided', undecided], ['table_address_undecided', undecided]]);
  // A table outside the package's tables is a plain absence, not logged.
  logged.length = 0;
  await assertNotFound(await ask(api, '/jakobsspel/blackjack/borta'), 'table outside tables');
  assert.deepEqual(logged, []);
});

// The real engine HTTP callback (services/game/server.mjs), compiled without its startup side effects:
// the address is answered before any player session or sign-in gate, with the handler's own response.
async function engineHandler({ tableAddressApi, playerSession }) {
  const [{ readFile }, { createRequire }] = await Promise.all([import('node:fs/promises'), import('node:module')]);
  const { handleSharedRoomHttp } = await import('../../services/game/shared-room/shared-room-http.mjs');
  const { parse } = createRequire(new URL('../../apps/admin/package.json', import.meta.url))('next/dist/compiled/acorn');
  const source = await readFile(new URL('../../services/game/server.mjs', import.meta.url), 'utf8');
  const tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
  const server = tree.body.find(node => node.type === 'VariableDeclaration' && node.declarations.some(row => row.id.name === 'server')).declarations.find(row => row.id.name === 'server');
  assert.equal(server.init.callee.name, 'createServer');
  const handlerNode = server.init.arguments[0];
  const bindings = { URL, Request, Response, Buffer, process: { env: {} }, gameOrigin: origin, studioOrigin: origin, frontendOrigin: 'https://frontend.example.invalid',
    movingSpeechService: null, sharedRoomsEnabled: false, handleSharedRoomHttp, sharedRoomCommand: null, sharedRoomChat: null, sharedRoomFilmError: null, sharedRoomQa: null, studioLabSession: null,
    studioPolicyRuntime: {}, studioGameCommand: null, presentationCapabilitiesResponse: () => null, compositionRuntimeResponse: async () => null,
    auth: { handle: async () => false }, legacyBackofficeRedirect: () => null, playerSession, guestPreview: false, playerPostOriginOk: () => true,
    playerAccounts: true, tableAddressApi };
  const handler = Function(...Object.keys(bindings), `return (${source.slice(handlerNode.start, handlerNode.end)});`)(...Object.values(bindings));
  return async (path, method = 'GET') => {
    let body = ''; const headers = {};
    const res = { statusCode: 0, headersSent: false, writableEnded: false, setHeader(key, value) { headers[key.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.statusCode = status; this.headersSent = true; for (const [key, value] of Object.entries(values)) this.setHeader(key, value); },
      end(value = '') { body += value ?? ''; this.writableEnded = true; }, destroy() {} };
    await handler({ url: path, method, headers: { host: 'www.example.test' } }, res);
    assert.equal(res.writableEnded, true, path);
    return { status: res.statusCode, headers, body };
  };
}

test('the real engine callback answers a table address before the player session, with the handler\'s status and headers', async () => {
  let sessions = 0;
  const { store } = fakeStore();
  const invoke = await engineHandler({ tableAddressApi: createTableAddressApi({ store }), playerSession: async () => { sessions += 1; return null; } });
  const current = await invoke('/jakobsspel/blackjack/maud-skogen?launch=a.b.c');
  assert.equal(current.status, 307);
  assert.equal(current.headers.location, '/game?game=blackjack&operator=jakobsspel&table=room-a&launch=a.b.c');
  assert.equal(current.headers['cache-control'], 'no-store');
  assert.equal((await invoke('/jakobsspel/blackjack/maud-dalen')).headers.location, '/jakobsspel/blackjack/maud-skogen');
  const missing = await invoke('/okant-bolag/blackjack/maud-skogen');
  assert.equal(missing.status, 404); assert.equal(missing.body, OPERATOR_NOT_FOUND_HTML);
  const head = await invoke('/okant-bolag/blackjack/maud-skogen', 'HEAD');
  assert.equal(head.status, 404); assert.equal(head.body, '');
  assert.equal((await invoke('/jakobsspel/blackjack/maud-skogen', 'POST')).status, 405);
  for (const method of ['TRACE', 'TRACK', 'CONNECT']) {
    const refused = await invoke('/jakobsspel/blackjack/maud-skogen', method);
    assert.equal(refused.status, 405, method); assert.equal(refused.headers.allow, 'GET, HEAD', method);
  }
  assert.equal(sessions, 0, 'no player session is read for a table address');
});

test('the engine ingress admits a signed table address and nothing reserved or malformed', async () => {
  const { readVercelIngressConfig, vercelIngressRequest } = await import('../../ops/cloud/vercel-ingress.mjs');
  const ingress = readVercelIngressConfig({ CROUPIER_VERCEL_TRANSPORT_ORIGIN: 'https://isolated.onrender.com', CROUPIER_PUBLIC_ORIGIN: 'https://preview.example.test',
    CROUPIER_VERCEL_INGRESS_SECRET: 'isolated-ingress-fixture-'.repeat(3) });
  const signed = (url, extra = {}) => ({ url, method: 'GET', headers: { host: 'isolated.onrender.com', 'x-croupier-vercel-secret': ingress.secret,
    'x-croupier-public-origin': ingress.publicOrigin, 'x-forwarded-host': 'preview.example.test', 'x-forwarded-proto': 'https', ...extra } });
  assert.equal(vercelIngressRequest(signed('/jakobsspel/blackjack/maud-skogen?launch=a.b.c'), ingress).accepted, true);
  assert.equal(vercelIngressRequest(signed('/jakobsspel/blackjack/maud-skogen', { 'x-croupier-vercel-secret': 'wrong' }), ingress).accepted, false);
  for (const path of ['/jakobsspel/poker/maud-skogen', '/jakobsspel/blackjack/Maud', '/about/blackjack/maud-skogen', '/admin/blackjack/maud-skogen', '/jakobsspel/blackjack']) {
    assert.equal(vercelIngressRequest(signed(path), ingress).accepted, false, path);
  }
});
