// Studio ligger under den fasta basePath /studio lokalt och på www.scoutgaming.tech/studio. vercel.json
// skickar /studio/* och den gamla adressen /skapa/* till tjänsten studio; med en annan basePath skulle sidorna
// svara 404 medan bygget är grönt. Next prefixar bara <Link>, inte fetch, <a href> eller <img src>, så varje
// sådan väg i källan ska gå via studioUrl(). Omdirigeringarna prövas med Nexts egen path-to-regexp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import config, { RETIRED_ADMIN_PATHS, STUDIO_OWN_PATHS } from '../next.config.mjs';
import { STUDIO_BASE_PATH, studioUrl, withoutBasePath } from '../lib/base-path.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const vercel = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'));
const { pathToRegexp, compile } = createRequire(new URL('../package.json', import.meta.url))('next/dist/compiled/path-to-regexp');

test('Studio har den fasta basePath /studio som vercel.json skickar till tjänsten studio, och /skapa följer med', () => {
  assert.equal(STUDIO_BASE_PATH, '/studio');
  assert.equal(config.basePath, STUDIO_BASE_PATH);
  assert.deepEqual(vercel.services.studio, { root: 'apps/studio', framework: 'nextjs', installCommand: 'npm ci --ignore-scripts', buildCommand: 'npm run build' });
  assert.equal(vercel.services.skapa, undefined, 'tjänsten heter studio');
  // Den offentliga vägen är basePath: inga routes eller transforms skriver om sökvägen.
  assert.equal(vercel.services.studio.routes, undefined);
  const sources = vercel.rewrites.map(rule => rule.source);
  for (const source of ['/studio/:path*', '/skapa/:path*']) {
    const at = sources.indexOf(source);
    assert.ok(at >= 0, `omskrivningen ${source} finns`);
    assert.deepEqual(vercel.rewrites[at].destination, { service: 'studio' }, source);
    assert.ok(at < sources.indexOf('/') && at < sources.indexOf('/(.*)'), `${source} före webbens / och /(.*)`);
  }
  assert.equal(sources.filter(source => source === '/studio/:path*').length, 1, 'en enda omskrivning för /studio');
  // /studio är Studio sedan 2026-11-07. Bara Admins gamla API-adress /studio/api/<rest> (utom Studios egen
  // medieväg) går fortfarande till Admin som omskrivning, inte omdirigering: en jobbmotor som rullar före
  // Vercel och skripten i återställningsmappen postar dit med redirect: 'error' eller utan att följa 307.
  const studioApi = sources.indexOf('/studio/api/:path*'), studioMedia = sources.indexOf('/studio/api/media/:path*');
  assert.deepEqual(vercel.rewrites[studioMedia].destination, { service: 'studio' });
  assert.deepEqual(vercel.rewrites[studioApi].destination, { service: 'admin' });
  assert.ok(studioMedia >= 0 && studioMedia < studioApi && studioApi < sources.indexOf('/studio/:path*'), 'medievägen före API-aliaset före /studio');
  const transformed = path => {
    const rule = vercel.services.admin.routes.find(row => new RegExp(row.src).test(path));
    return rule ? path.replace(new RegExp(rule.src), rule.transforms[0].args) : null;
  };
  for (const path of ['/studio', '/studio/', '/studio/snabb', '/studio/scen', '/studio/api/media', '/studio/api/media/tables/x.webp', '/studio/admin', '/api/admin/jobs']) {
    assert.equal(transformed(path), null, path);
  }
  // API-roten svarar med Admins JSON (hälsovägen), inte en HTML-404.
  for (const path of ['/studio/api', '/studio/api/']) assert.equal(transformed(path), '/admin-app/api/health', path);
  // Admins API har en enda publika adress, monteringen /admin-app/api; /api/admin är ingen adress.
  assert.equal(sources.includes('/api/admin/:path*'), false);
  for (const [path, to] of [['/studio/api/jobs/snabb', '/admin-app/api/jobs/snabb'], ['/studio/api/jobs/x/import', '/admin-app/api/jobs/x/import'],
    ['/studio/api/project', '/admin-app/api/project'], ['/studio/api/mediax', '/admin-app/api/mediax']]) assert.equal(transformed(path), to, path);
  // Den första omskrivning som träffar avgör tjänsten (path-to-regexp som Vercel).
  const service = path => vercel.rewrites.find(rule => pathToRegexp(rule.source, [], { delimiter: '/', strict: false }).test(path))?.destination.service;
  for (const [path, to] of [['/studio', 'studio'], ['/studio/snabb', 'studio'], ['/studio/api/media', 'studio'], ['/studio/api/media/tables/x.webp', 'studio'],
    ['/studio/api/jobs/x/import', 'admin'], ['/studio/api/project', 'admin'], ['/studio/api/mediax', 'admin'], ['/studio/admin', 'studio'], ['/skapa/snabb', 'studio'], ['/studio/api', 'admin'], ['/admin-app/api/jobs', 'admin'], ['/api/admin/jobs', 'web']]) {
    assert.equal(service(path), to, path);
  }
  // Leveransen styr fortfarande bara main och preview.
  assert.deepEqual(vercel.git.deploymentEnabled, { '**': false, '*': false, main: true, preview: true });
});

test('bygget tar med package.json, aldrig workspace eller lokala sökvägar', () => {
  assert.deepEqual(config.outputFileTracingIncludes['/*'], ['./package.json']);
  for (const excluded of ['./workspace/**', './studio.local.json', '../../.env*', './.env*']) assert.ok(config.outputFileTracingExcludes['/*'].includes(excluded), excluded);
});

// Nexts egen matchning: källan som path-to-regexp och destinationen med dess parametrar (som prepareDestination).
function redirectOf(redirects, path) {
  for (const rule of redirects) {
    const keys = [];
    const match = pathToRegexp(rule.source, keys, { delimiter: '/', sensitive: false, strict: false }).exec(path);
    if (!match) continue;
    const params = Object.fromEntries(keys.map((key, index) => [key.name, match[index + 1]]));
    return { ...rule, to: compile(rule.destination, { validate: false })(params) };
  }
  return null;
}

test('omdirigeringarna: roten lokalt, den gamla adressen /skapa och Admins gamla basväg under /studio', async () => {
  const before = process.env.VERCEL;
  try {
    delete process.env.VERCEL;
    assert.deepEqual(redirectOf(await config.redirects(), '/')?.to, '/studio', 'lokalt leder roten till /studio');
    process.env.VERCEL = '1';
    const redirects = await config.redirects();
    assert.equal(redirectOf(redirects, '/'), null, 'på Vercel hör / till webben');
    for (const rule of redirects) {
      assert.equal(rule.permanent, false, `${rule.source} är tillfällig (307), så metod och body följer med`);
      assert.equal(rule.basePath, false, `${rule.source} skrivs utan basePath`);
      assert.ok(rule.destination.startsWith('/'), `${rule.source} stannar på samma ursprung`);
    }
    // /skapa var adressen till 2026-11-07.
    for (const [path, to] of [['/skapa', '/studio'], ['/skapa/snabb', '/studio/snabb'], ['/skapa/api/media/tables/x.webp', '/studio/api/media/tables/x.webp']]) {
      assert.equal(redirectOf(redirects, path)?.to, to, path);
    }
    // Bara Admins kända gamla vägar under /studio leder till /admin-app; allt annat är Studios.
    assert.deepEqual([...STUDIO_OWN_PATHS], ['snabb', 'scen', 'api/media', '_next', 'favicon.ico']);
    for (const path of RETIRED_ADMIN_PATHS) assert.equal(redirectOf(redirects, `/studio/${path}`)?.to, `/admin-app/${path}`, path);
    for (const [path, to] of [['/studio/api/jobs/snabb', '/admin-app/api/jobs/snabb'], ['/studio/api/project', '/admin-app/api/project'],
      ['/studio/admin', '/admin-app/admin'], ['/studio/admin/dealers/paow', '/admin-app/admin/dealers/paow'], ['/studio/lobby', '/admin-app/lobby'],
      ['/studio/partner/login', '/admin-app/partner/login'], ['/studio/assistant-widget.js', '/admin-app/assistant-widget.js'],
      ['/studio/activity', '/admin-app/activity'], ['/studio/administration', '/admin-app/administration'], ['/studio/api', '/admin-app/api'],
      ['/studio/control/clips', '/admin-app/control/clips'], ['/studio/login', '/admin-app/login']]) {
      assert.equal(redirectOf(redirects, path)?.to, to, path);
    }
    // Studios egna sidor, medievägen och Nexts filer leder ingenstans.
    // Nya Studio-sidor och Nexts metadatafiler hamnar inte i Admin, inte heller namn som bara börjar som en gammal väg.
    for (const path of ['/studio', '/studio/snabb', '/studio/api/media/tables/x.webp', '/studio/_next/static/chunk.js', '/studio/favicon.ico', '/admin', '/api/admin/jobs',
      '/studio/robots.txt', '/studio/sitemap.xml', '/studio/icon', '/studio/icon.png', '/studio/apple-icon', '/studio/opengraph-image', '/studio/manifest.webmanifest',
      '/studio/bibliotek', '/studio/snabbare', '/studio/administrationen', '/studio/apis', '/studio/api/media', '/studio/assistant-widget.jsx', '/studio/katalogen', '/studio/scenen']) {
      assert.equal(redirectOf(redirects, path), null, path);
    }
  } finally { if (before === undefined) delete process.env.VERCEL; else process.env.VERCEL = before; }
});

test('den manuella studions borttagna adresser leder till /studio, men inte Ny dealer eller det lokala exportläget', async () => {
  // Samma mönstermotor och villkor (has/missing) som Next använder för redirects().
  const { matchHas } = createRequire(new URL('../package.json', import.meta.url))('next/dist/shared/lib/router/utils/prepare-destination');
  const before = process.env.VERCEL;
  const matcher = rules => address => {
    const url = new URL(address, 'http://127.0.0.1:64690'), query = Object.fromEntries(url.searchParams);
    const rule = rules.find(row => row.source !== '/' && pathToRegexp(row.source, [], { strict: true, sensitive: false, delimiter: '/' }).test(url.pathname)
      && matchHas({ headers: {} }, query, row.has, row.missing) !== false);
    return rule?.destination ?? false;
  };
  try {
    delete process.env.VERCEL;
    const local = matcher(await config.redirects());
    for (const old of ['/studio/katalog', '/studio/generera', '/studio/generera/anvand', '/studio/export', '/studio/scen/stol', '/studio/scen', '/studio/scen?scene=x', '/studio/scen?export=0']) assert.equal(local(old), '/studio', old);
    for (const kept of ['/studio', '/studio/snabb', '/studio/scen?export=1&scene=palma-man-boden', '/studio/api/media/a.webp', '/studio/katalogen', '/studio/scenen']) assert.equal(local(kept), false, kept);
    process.env.VERCEL = '1';
    const web = matcher(await config.redirects());
    for (const old of ['/studio/scen', '/studio/scen?export=1&scene=x', '/studio/katalog']) assert.equal(web(old), '/studio', old);
    for (const kept of ['/studio', '/studio/snabb', '/studio/api/media/a.webp']) assert.equal(web(kept), false, kept);
  } finally { if (before === undefined) delete process.env.VERCEL; else process.env.VERCEL = before; }
});

test('/scen laddar renderaren (ExportView, three.js) bara i exportgrenen', () => {
  const page = readFileSync(new URL('../app/scen/page.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /^import[^\n]*scene\/(?:ExportView|StudioScene|Room3D|PhotoBackground)/m, 'ingen statisk import av renderaren');
  assert.match(page, /await import\('\.\.\/\.\.\/scene\/ExportView'\)/);
});

test('studioUrl prefixar bara Studios egna absoluta sökvägar', () => {
  assert.equal(studioUrl('/api/media/a/b.webp'), '/studio/api/media/a/b.webp');
  assert.equal(studioUrl('/scen?scene=x'), '/studio/scen?scene=x');
  assert.equal(studioUrl('/'), '/studio');
  for (const bad of ['api/x', '//evil.example/x', 'https://evil.example/', '/studio/api/x', '/studio', '\\x', '/a\\b', null, 1]) assert.throws(() => studioUrl(bad), TypeError, String(bad));
  assert.equal(withoutBasePath('/studio/api/x'), '/api/x');
  assert.equal(withoutBasePath('/studio'), '/');
  assert.equal(withoutBasePath('/studios/x'), null);
  assert.equal(withoutBasePath('/skapa/api/x'), null, 'den gamla adressen är ingen basePath; den omdirigeras');
  assert.equal(withoutBasePath('/api/x'), null);
});

function sources(directory, out = []) {
  for (const name of readdirSync(directory)) {
    if (['node_modules', '.next', 'workspace', 'test'].includes(name)) continue;
    const path = join(directory, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.(?:mjs|ts|tsx)$/.test(name) && !name.endsWith('.d.mts') && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

test("ingen källfil har '/api/ eller en studiolänk utan studioUrl", () => {
  // lib/base-path.mjs är själva hjälparen och beskriver vägarna i sina kommentarer.
  const files = sources(app).filter(file => relative(app, file).split(/[\\/]/).join('/') !== 'lib/base-path.mjs');
  assert.ok(files.length > 30, `${files.length} källfiler`);
  const offenders = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    // En sträng som börjar med /api/ ska vara argumentet till studioUrl(.
    for (const match of text.matchAll(/(['"`])\/api\//g)) {
      if (!text.slice(Math.max(0, match.index - 10), match.index).endsWith('studioUrl(')) offenders.push(`${relative(app, file)}: ${text.slice(match.index, match.index + 40)}`);
    }
    // Absoluta länkar i JSX (<a href="/scen">) prefixas inte av Next.
    for (const match of text.matchAll(/\b(?:href|src)=(?:"\/|\{\s*['"`]\/)/g)) offenders.push(`${relative(app, file)}: ${text.slice(match.index, match.index + 40)}`);
  }
  assert.deepEqual(offenders, []);
});
