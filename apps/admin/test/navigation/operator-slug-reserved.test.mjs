import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { RESERVED_TOP_LEVEL, isOperatorSlug } from '../../../../packages/navigation/operator-slug.mjs';
import { platformConfiguration, platformRoute } from '../../../../packages/navigation/server/platform-routing.mjs';
import { presentationPublicModules } from '../../../../packages/presentation/public-modules.mjs';
import webConfig from '../../../web/next.config.mjs';
import adminConfig from '../../next.config.mjs';
import studioConfig from '../../../studio/next.config.mjs';

// A company slug becomes the first segment of /{bolag}/{spel}/{spelbord}. Every top-level address the
// product serves on www must therefore be refused as a slug. The addresses are derived from the sources
// that create them, so a new folder, rewrite, base path, public file or router prefix fails here until
// it is added to RESERVED_TOP_LEVEL in packages/navigation/operator-slug.mjs.
const repo = new URL('../../../../', import.meta.url);
const read = path => readFileSync(new URL(path, repo), 'utf8');
const entries = path => readdirSync(new URL(path, repo), { withFileTypes: true });
const firstSegment = path => path.split('/')[1];

// Next's app router: a folder is a segment unless it is a route group, a private folder, a slot or dynamic.
// Top-level files are either the root document's own files or metadata routes with a public address.
const APP_ROOT_FILES = /^(?:layout|page|error|global-error|not-found|loading|template|default|route)\.(?:tsx?|jsx?|mjs)$|\.(?:css|md)$/;
const METADATA_ROUTES = [
  [/^favicon\.ico$/, () => 'favicon.ico'], [/^robots\.(?:txt|tsx?|jsx?)$/, () => 'robots.txt'],
  [/^sitemap\.(?:xml|tsx?|jsx?)$/, () => 'sitemap.xml'], [/^manifest\.(?:json|webmanifest|tsx?|jsx?)$/, () => 'manifest'],
  [/^((?:apple-)?icon|opengraph-image|twitter-image)\d*\.[a-z]+$/, name => name.replace(/\.[a-z]+$/, '')],
];
function appSegments(path) {
  const segments = [];
  for (const entry of entries(path)) {
    if (entry.isDirectory()) {
      if (/^\(.*\)$/.test(entry.name)) segments.push(...appSegments(`${path}/${entry.name}`));
      else if (!/^[_@[]/.test(entry.name)) segments.push(entry.name);
      continue;
    }
    if (APP_ROOT_FILES.test(entry.name)) continue;
    const metadata = METADATA_ROUTES.find(([pattern]) => pattern.test(entry.name));
    assert.ok(metadata, `${path}/${entry.name}: classify this top-level app file as a route or not`);
    segments.push(metadata[1](entry.name));
  }
  return segments;
}

// vercel.json: literal first segments of rewrites and of the services' route patterns.
function vercelSegments() {
  const vercel = JSON.parse(read('vercel.json'));
  const segments = [];
  for (const { source } of vercel.rewrites) {
    if (source === '/' || source === '/(.*)') continue;
    const segment = /^\/([a-z0-9_-]+)(?:\/|$)/.exec(source)?.[1];
    assert.ok(segment, `vercel.json rewrite ${source}: no literal first segment`);
    segments.push(segment);
  }
  for (const service of Object.values(vercel.services)) for (const { src } of service.routes ?? []) {
    const match = /^\^\/(?:\(([a-z0-9|_-]+)\)|([a-z0-9_-]+))(?:[/$(]|$)/.exec(src);
    assert.ok(match, `vercel.json route ${src}: no literal first segment`);
    segments.push(...(match[1] ?? match[2]).split('|'));
  }
  return segments;
}

async function redirectSegments(config) {
  return (await config.redirects?.() ?? [])
    .filter(rule => rule.basePath === false || !config.basePath)
    .map(rule => firstSegment(rule.source)).filter(Boolean);
}

// The platform router (apps/web/proxy.ts) sends unknown paths to the frontend, and a company's table address
// /{bolag}/{spel}/{spelbord} to the engine's lookup (route.tableAddress). Any word in its sources that it
// handles otherwise, on its own or as the head of a longer path, is a top-level address.
const ROUTER_SOURCES = ['packages/navigation/server/platform-routing.mjs', 'packages/navigation/game-entry.mjs',
  'packages/navigation/workspace-surfaces.mjs', 'packages/server-transport/paths.mjs', 'packages/studio-registry/web-media-aliases.mjs'];
const routing = platformConfiguration({
  CROUPIER_PUBLIC_ORIGIN: 'https://www.example.test', CROUPIER_BACKEND_ORIGIN: 'https://engine.example.invalid',
  CROUPIER_VERCEL_INGRESS_SECRET: 'isolated-unit-secret-'.repeat(3) });
const routeKind = path => { const route = platformRoute(new URL(path, routing.publicOrigin), routing); return route.tableAddress ? 'table-address' : route.kind; };
const companyAddress = kind => kind === 'frontend' || kind === 'table-address';
// Candidates are the words in path position in those sources: after a slash (escaped or not) or as an
// alternative in a pattern group. The router itself decides which of them are addresses.
function routerSegments() {
  const words = [...new Set(ROUTER_SOURCES.flatMap(path =>
    [...read(path).matchAll(/(?:\/|\\\/|\(\?:|\|)([a-z][a-z0-9]*(?:-[a-z0-9]+)*)/g)].map(match => match[1])))];
  const rests = ['', '/', '/blackjack/maud-skogen', ...words.map(next => `/${next}/x`)];
  return words.filter(word => rests.some(rest => !companyAddress(routeKind(`/${word}${rest}`))));
}

// Next serves its own files (/_next/static, /favicon.ico) past the proxy; the matcher names them.
function proxyBypassSegments() {
  const exclusions = /matcher:\s*\['\/\(\(\?!([^)]*)\)/.exec(read('apps/web/proxy.ts'))?.[1];
  assert.ok(exclusions, 'apps/web/proxy.ts: matcher exclusions not found');
  return exclusions.split('|').map(path => path.split('/')[0]);
}

async function topLevelAddresses() {
  const sources = {
    'apps/web/app': appSegments('apps/web/app'),
    'vercel.json': vercelSegments(),
    'base paths': [adminConfig.basePath, studioConfig.basePath].map(firstSegment),
    'next.config redirects': [...await redirectSegments(webConfig), ...await redirectSegments(studioConfig)],
    'apps/web/public': entries('apps/web/public').map(entry => entry.name),
    'services/game/public': entries('services/game/public').map(entry => entry.name),
    'public presentation modules': presentationPublicModules.flatMap(row => row.paths).map(firstSegment),
    'platform router': routerSegments(),
    'apps/web/proxy.ts matcher': proxyBypassSegments(),
  };
  for (const [source, segments] of Object.entries(sources)) assert.ok(segments.length, `${source}: no top-level address found`);
  return sources;
}

test('every top-level address the product serves is refused as a company slug', async () => {
  const sources = await topLevelAddresses();
  for (const [source, segments] of Object.entries(sources)) {
    for (const segment of new Set(segments)) {
      assert.equal(isOperatorSlug(segment), false, `${source}: /${segment} must be in RESERVED_TOP_LEVEL`);
    }
  }
  // The derivation reaches the addresses the operator route must never shadow.
  const all = new Set(Object.values(sources).flat());
  for (const segment of ['admin-app', 'admin', 'partner', 'lobby', 'studio', 'skapa', 'about', 'game', 'play', 'player-login',
    'api', 'snabb', 'lab', 'blackjack', 'roulette', 'control', 'bo', 'chat', '_next']) assert.ok(all.has(segment), segment);
});

test('reserved names are distinct and company slugs outside them stay valid and reach the table address', () => {
  assert.equal(new Set(RESERVED_TOP_LEVEL).size, RESERVED_TOP_LEVEL.length);
  assert.ok(Object.isFrozen(RESERVED_TOP_LEVEL));
  for (const slug of RESERVED_TOP_LEVEL) {
    assert.equal(isOperatorSlug(slug), false, slug);
    // A reserved first segment never reaches the table lookup, whatever follows it.
    assert.notEqual(routeKind(`/${slug}/blackjack/maud-skogen`), 'table-address', slug);
  }
  for (const slug of ['sg-test', 'demo-north', 'demo-south', 'emils-spelbolag', 'jakobsspel', 'kalles-bolag', 'a']) {
    assert.equal(isOperatorSlug(slug), true, slug);
    assert.equal(routeKind(`/${slug}/blackjack/maud-skogen`), 'table-address', slug);
    assert.equal(routeKind(`/${slug}`), 'frontend', slug);
    assert.equal(routeKind(`/${slug}/blackjack`), 'frontend', slug);
  }
});
