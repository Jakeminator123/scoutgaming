import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {platformConfiguration, platformRoute} from '../../../packages/navigation/server/platform-routing.mjs';
import {RESERVED_TOP_LEVEL} from '../../../packages/navigation/operator-slug.mjs';
import {isTableAddress, parseTableAddressPath, tableAddressPath} from '../../../packages/navigation/table-address.mjs';

// Operatörsvägen P3: /{bolag}/{spel}/{spelbord}. The router sends exactly the valid form to the engine's
// lookup (services/game/operators/table-address-api.mjs); every other path routes as before.
const env = {CROUPIER_PUBLIC_ORIGIN: 'https://preview.example.test',
  CROUPIER_BACKEND_ORIGIN: 'https://isolated.onrender.com', CROUPIER_VERCEL_INGRESS_SECRET: 'isolated-unit-secret-'.repeat(3)};
const config = platformConfiguration(env);
const route = (path, init) => platformRoute(new URL(path, config.publicOrigin), config, init ? new Request(config.publicOrigin + path, init) : undefined);

test('the table address form is exact: company slug, known game, a 028-shaped name', () => {
  for (const name of ['maud-skogen', 'b2', 'bord-1', 'x'.repeat(48)]) assert.equal(isTableAddress(name), true, name);
  for (const name of ['a', 'x'.repeat(49), 'Maud', 'maud--skogen', '-maud', 'maud-', 'maud_skogen', 'måns', '', null, 7]) assert.equal(isTableAddress(name), false, String(name));
  assert.deepEqual({...parseTableAddressPath('/jakobsspel/blackjack/maud-skogen')}, {operator: 'jakobsspel', game: 'blackjack', address: 'maud-skogen'});
  assert.deepEqual({...parseTableAddressPath('/demo-north/roulette/hjulet')}, {operator: 'demo-north', game: 'roulette', address: 'hjulet'});
  for (const path of ['/jakobsspel', '/jakobsspel/blackjack', '/jakobsspel/blackjack/maud-skogen/', '/jakobsspel/blackjack/maud-skogen/x',
    '/jakobsspel/poker/maud-skogen', '/Jakobsspel/blackjack/maud-skogen', '/jakobsspel/Blackjack/maud-skogen', '/jakobsspel/blackjack/Maud',
    '/jakobsspel/blackjack/maud%2Dskogen', '/jakobs%73pel/blackjack/maud-skogen', '//jakobsspel/blackjack/maud-skogen', 'jakobsspel/blackjack/maud-skogen',
    '/jakobsspel//maud-skogen', '/jakobsspel/blackjack/m', `/${'a'.repeat(64)}/blackjack/maud-skogen`, null]) {
    assert.equal(parseTableAddressPath(path), null, String(path));
  }
  for (const slug of RESERVED_TOP_LEVEL) assert.equal(parseTableAddressPath(`/${slug}/blackjack/maud-skogen`), null, slug);
  assert.equal(tableAddressPath({operator: 'jakobsspel', game: 'roulette', address: 'hjulet'}), '/jakobsspel/roulette/hjulet');
  for (const bad of [{operator: 'admin', game: 'blackjack', address: 'maud'}, {operator: 'jakobsspel', game: 'poker', address: 'maud'},
    {operator: 'jakobsspel', game: 'blackjack', address: null}, {}]) assert.throws(() => tableAddressPath(bad), /Invalid table address/);
});

test('the router sends only a valid table address to the engine, with its query, and refuses writes', () => {
  const valid = route('/jakobsspel/blackjack/maud-skogen?launch=a.b.c&dealer=paow');
  assert.deepEqual(valid, {kind: 'backend', tableAddress: true, destination: `${config.backendOrigin}/jakobsspel/blackjack/maud-skogen?launch=a.b.c&dealer=paow`});
  assert.equal(route('/demo-north/roulette/hjulet').destination, `${config.backendOrigin}/demo-north/roulette/hjulet`);
  for (const method of ['GET', 'HEAD']) assert.equal(route('/jakobsspel/blackjack/maud-skogen', {method}).tableAddress, true, method);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.deepEqual(route('/jakobsspel/blackjack/maud-skogen', {method}), {kind: 'reject'}, method);
  // Wrong form stays with the frontend (its 404); the engine is never asked.
  for (const path of ['/jakobsspel', '/jakobsspel/blackjack', '/jakobsspel/poker/maud-skogen', '/jakobsspel/blackjack/Maud',
    '/jakobsspel/blackjack/maud-skogen/x', '/jakobsspel/blackjack/maud-skogen/']) {
    assert.deepEqual(route(path), {kind: 'frontend'}, path);
  }
  // A reserved first segment never reaches the lookup, whatever the rest is.
  for (const slug of RESERVED_TOP_LEVEL) {
    for (const rest of ['/blackjack/maud-skogen', '/roulette/hjulet']) assert.notEqual(route(`/${slug}${rest}`).tableAddress, true, `/${slug}${rest}`);
  }
});

test('the static and engine addresses route exactly as before', () => {
  assert.deepEqual(route('/about'), {kind: 'frontend'});
  assert.deepEqual(route('/player-login'), {kind: 'frontend'});
  assert.deepEqual(route('/game?game=blackjack&operator=jakobsspel&table=room-1'), {kind: 'frontend'});
  assert.deepEqual(route('/game?game=blackjack&operator=jakobsspel&table=room-1&launch=a.b.c'),
    {kind: 'backend', destination: `${config.backendOrigin}/game?game=blackjack&operator=jakobsspel&table=room-1&launch=a.b.c`});
  assert.equal(route('/lobby').kind, 'studio');
  assert.equal(route('/lobby/jakobsspel/blackjack').kind, 'studio');
  assert.equal(route('/partner/jakobsspel/rooms').kind, 'studio');
  assert.equal(route('/admin/bolag/jakobsspel').kind, 'studio');
  assert.deepEqual(route('/play/roulette?operator=jakobsspel&table=room-1'),
    {kind: 'backend', destination: `${config.backendOrigin}/play/roulette?operator=jakobsspel&table=room-1`});
  assert.equal(route('/play/blackjack/maud-skogen').tableAddress, undefined);
  assert.deepEqual(route('/play/profil'), {kind: 'frontend'});
  assert.equal(route('/api/operators/jakobsspel/rooms').kind, 'backend');
  assert.equal(route('/api/operators/jakobsspel/rooms').tableAddress, undefined);
});

test('the real web proxy rewrites a table address to the engine with the ingress credential and no rewrite cache', async () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const {transformSync} = require('esbuild');
  const {NextRequest} = require('next/server');
  const compiled = transformSync(await readFile(new URL('../proxy.ts', import.meta.url), 'utf8'), {loader: 'ts', format: 'cjs', target: 'es2022'}).code;
  const module = {exports: {}};
  new Function('require', 'module', 'exports', compiled)(require, module, module.exports);
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  try {
    const path = '/jakobsspel/blackjack/maud-skogen?launch=a.b.c';
    const response = module.exports.proxy(new NextRequest(config.publicOrigin + path, {headers: {'x-croupier-vercel-secret': 'spoof'}}));
    assert.equal(response.headers.get('x-middleware-rewrite'), config.backendOrigin + path);
    assert.equal(response.headers.get('x-middleware-request-x-croupier-vercel-secret'), config.secret);
    assert.equal(response.headers.get('x-vercel-enable-rewrite-caching'), '0');
    assert.equal(response.headers.get('cdn-cache-control'), 'no-store');
    // A reserved first segment keeps its own route: /about stays the frontend's page.
    assert.equal(module.exports.proxy(new NextRequest(config.publicOrigin + '/about/blackjack/maud-skogen')).headers.get('x-middleware-rewrite'), null);
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
