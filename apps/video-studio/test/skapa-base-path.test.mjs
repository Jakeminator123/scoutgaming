// Studion ligger under den fasta basePath /skapa lokalt och på www.scoutgaming.tech/skapa. vercel.json
// skickar /skapa/* till tjänsten skapa; med en annan basePath skulle sidorna svara 404 medan bygget är
// grönt. Next prefixar bara <Link>, inte fetch, <a href> eller <img src>, så varje sådan väg i källan
// ska gå via skapaUrl().
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import config from '../next.config.mjs';
import { SKAPA_BASE_PATH, skapaUrl, withoutBasePath } from '../lib/base-path.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const vercel = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8'));

test('studion har den fasta basePath /skapa som vercel.json skickar till tjänsten skapa', () => {
  assert.equal(SKAPA_BASE_PATH, '/skapa');
  assert.equal(config.basePath, SKAPA_BASE_PATH);
  assert.deepEqual(vercel.services.skapa, { root: 'apps/video-studio', framework: 'nextjs', installCommand: 'npm ci --ignore-scripts', buildCommand: 'npm run build' });
  // Den offentliga vägen är basePath: inga routes eller transforms skriver om sökvägen.
  assert.equal(vercel.services.skapa.routes, undefined);
  const sources = vercel.rewrites.map(rule => rule.source);
  const at = sources.indexOf('/skapa/:path*');
  assert.ok(at >= 0, 'omskrivningen /skapa/:path* finns');
  assert.deepEqual(vercel.rewrites[at].destination, { service: 'skapa' });
  assert.ok(at > sources.indexOf('/lobby/:path*') && at < sources.indexOf('/') && at < sources.indexOf('/(.*)'), 'före webbens / och /(.*)');
  // Leveransen styr fortfarande bara main och preview.
  assert.deepEqual(vercel.git.deploymentEnabled, { '**': false, '*': false, main: true, preview: true });
});

test('bygget tar med package.json, aldrig workspace eller lokala sökvägar', () => {
  assert.deepEqual(config.outputFileTracingIncludes['/*'], ['./package.json']);
  for (const excluded of ['./workspace/**', './studio.local.json', '../../.env*', './.env*']) assert.ok(config.outputFileTracingExcludes['/*'].includes(excluded), excluded);
});

test('roten leder till /skapa lokalt, men inte på Vercel där / hör till webben', async () => {
  const before = process.env.VERCEL;
  const retired = [
    { source: '/skapa/:old(katalog|generera|export)/:rest*', destination: '/skapa', basePath: false, permanent: false },
    { source: '/skapa/scen/stol/:rest*', destination: '/skapa', basePath: false, permanent: false },
  ];
  try {
    delete process.env.VERCEL;
    assert.deepEqual(await config.redirects(), [{ source: '/', destination: '/skapa', basePath: false, permanent: false }, ...retired]);
    process.env.VERCEL = '1';
    assert.deepEqual(await config.redirects(), retired);
  } finally { if (before === undefined) delete process.env.VERCEL; else process.env.VERCEL = before; }
});

test('den manuella studions borttagna adresser leder till /skapa, men inte Ny dealer eller exportläget', async () => {
  // Samma mönstermotor som Next använder för redirects().
  const { pathToRegexp } = require('next/dist/compiled/path-to-regexp');
  const rules = (await config.redirects()).filter(rule => rule.source !== '/');
  const match = path => rules.some(rule => pathToRegexp(rule.source, [], { strict: true, sensitive: false, delimiter: '/' }).test(path));
  for (const old of ['/skapa/katalog', '/skapa/generera', '/skapa/generera/anvand', '/skapa/export', '/skapa/scen/stol']) assert.ok(match(old), old);
  for (const kept of ['/skapa', '/skapa/snabb', '/skapa/scen', '/skapa/api/media/a.webp', '/skapa/katalogen']) assert.equal(match(kept), false, kept);
});

test('skapaUrl prefixar bara studions egna absoluta sökvägar', () => {
  assert.equal(skapaUrl('/api/media/a/b.webp'), '/skapa/api/media/a/b.webp');
  assert.equal(skapaUrl('/scen?scene=x'), '/skapa/scen?scene=x');
  assert.equal(skapaUrl('/'), '/skapa');
  for (const bad of ['api/x', '//evil.example/x', 'https://evil.example/', '/skapa/api/x', '/skapa', '\\x', '/a\\b', null, 1]) assert.throws(() => skapaUrl(bad), TypeError, String(bad));
  assert.equal(withoutBasePath('/skapa/api/x'), '/api/x');
  assert.equal(withoutBasePath('/skapa'), '/');
  assert.equal(withoutBasePath('/skapad/x'), null);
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

test("ingen källfil har '/api/ eller en studiolänk utan skapaUrl", () => {
  // lib/base-path.mjs är själva hjälparen och beskriver vägarna i sina kommentarer.
  const files = sources(app).filter(file => relative(app, file).split(/[\\/]/).join('/') !== 'lib/base-path.mjs');
  assert.ok(files.length > 30, `${files.length} källfiler`);
  const offenders = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    // En sträng som börjar med /api/ ska vara argumentet till skapaUrl(.
    for (const match of text.matchAll(/(['"`])\/api\//g)) {
      if (!text.slice(Math.max(0, match.index - 9), match.index).endsWith('skapaUrl(')) offenders.push(`${relative(app, file)}: ${text.slice(match.index, match.index + 40)}`);
    }
    // Absoluta länkar i JSX (<a href="/scen">) prefixas inte av Next.
    for (const match of text.matchAll(/\b(?:href|src)=(?:"\/|\{\s*['"`]\/)/g)) offenders.push(`${relative(app, file)}: ${text.slice(match.index, match.index + 40)}`);
  }
  assert.deepEqual(offenders, []);
});
