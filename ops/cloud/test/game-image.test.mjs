import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Dockerfile.game copies an explicit allowlist instead of the repository root.
// This test keeps that list honest: every module and file the game server or
// the cloud launcher statically resolves must be inside a copied path, and
// every package it loads (bare import or createRequire) must be a locked
// dependency of a manifest that Dockerfile.game installs with `npm ci`. The
// image installs exactly one manifest (services/game, where ws is locked) and
// resolves nothing from other services, such as the GPU workers.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const dockerfile = readFileSync(resolve(root, 'ops/cloud/Dockerfile.game'), 'utf8');
const copied = dockerfile.split('\n').filter(line => line.startsWith('COPY '))
  .flatMap(line => line.trim().split(/\s+/).slice(1, -1)).map(source => source.replace(/\/$/, ''));
// The installed manifests come from the Dockerfile itself, so moving a dependency
// between them needs no edit here.
const manifests = [...dockerfile.matchAll(/npm --prefix (\S+) ci\b/g)].map(match => match[1].replace(/\/$/, ''));
const entries = ['ops/cloud/container-entry.mjs', 'ops/cloud/start.mjs', 'services/game/server.mjs'];
const SPECIFIER = /(?:import\s*(?:[^'"]*?from\s*)?|export\s+[^'"]*?from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;
const FILE_URL = /new URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g;
const PACKAGE_URL = String.raw`new URL\(\s*['"](\.{1,2}\/(?:[^'"]*\/)?package\.json)['"]\s*,\s*import\.meta\.url\s*\)`;
// createRequire(new URL('<dir>/package.json', import.meta.url))('<name>')
const INLINE_REQUIRE = new RegExp(String.raw`createRequire\(\s*${PACKAGE_URL}\s*\)\s*\(\s*['"]([^'"]+)['"]\s*\)`, 'g');
// const load = createRequire(new URL('<dir>/package.json', import.meta.url)); ... load('<name>')
const NAMED_REQUIRE = new RegExp(String.raw`(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*createRequire\(\s*${PACKAGE_URL}\s*\)`, 'g');
const packageName = specifier => specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
const toPosix = file => relative(root, file).split(sep).join('/');

function closure() {
  const files = new Set(), assets = new Set(), bare = [], required = [];
  const queue = entries.map(path => resolve(root, path));
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) continue;
    assert.ok(existsSync(file), `missing module ${relative(root, file)}`);
    files.add(file);
    const source = readFileSync(file, 'utf8');
    const importer = toPosix(file);
    for (const [, specifier] of source.matchAll(SPECIFIER)) {
      if (specifier.startsWith('node:')) continue;
      if (specifier.startsWith('.')) {
        let target = resolve(dirname(file), specifier);
        if (!existsSync(target) && existsSync(`${target}.mjs`)) target += '.mjs';
        if (existsSync(target) && statSync(target).isDirectory()) continue;
        queue.push(target);
      } else bare.push({ specifier, importer });
    }
    // Directory anchors such as new URL('.', import.meta.url) are not copied files.
    for (const [, relativePath] of source.matchAll(FILE_URL)) if (/\.[a-z0-9]+$/i.test(relativePath)) assets.add(resolve(dirname(file), relativePath));
    // Packages loaded through createRequire resolve from the named manifest's node_modules.
    const manifestOf = relativePath => toPosix(dirname(resolve(dirname(file), relativePath)));
    let recognized = 0;
    for (const [, manifestPath, specifier] of source.matchAll(INLINE_REQUIRE)) {
      recognized++; required.push({ specifier, manifest: manifestOf(manifestPath), importer });
    }
    for (const [, name, manifestPath] of source.matchAll(NAMED_REQUIRE)) {
      recognized++;
      // A bare call only: not a member call such as cache.load('x'); names may start with $.
      const calls = [...source.matchAll(new RegExp(String.raw`(?<![\w$.])${name.replace(/\$/g, '\\$')}\(\s*['"]([^'"]+)['"]\s*\)`, 'g'))];
      assert.ok(calls.length > 0, `${importer}: ${name} loads no literal package name, so the image check cannot verify it`);
      for (const [, specifier] of calls) required.push({ specifier, manifest: manifestOf(manifestPath), importer });
    }
    const calls = source.match(/\bcreateRequire\s*\(/g)?.length ?? 0;
    assert.equal(calls, recognized, `${importer}: use createRequire(new URL('<dir>/package.json', import.meta.url)) with a literal package name`);
  }
  return { files: [...files].map(toPosix).sort(), assets: [...assets].map(toPosix).sort(), bare, required };
}
const inside = path => copied.some(source => path === source || path.startsWith(`${source}/`));
const lockedDependencies = Object.fromEntries(manifests.map(directory => [directory,
  Object.keys(JSON.parse(readFileSync(resolve(root, directory, 'package.json'), 'utf8')).dependencies ?? {})]));

test('every statically resolved module and SQL/asset file of the game runtime is copied by Dockerfile.game', () => {
  const { files, assets } = closure();
  assert.ok(files.length > 200, 'closure must cover the game server, not only the launcher');
  const outside = [...files, ...assets].filter(path => !inside(path));
  assert.deepEqual(outside, [], 'add the paths to Dockerfile.game COPY or remove the import');
  assert.deepEqual(files.filter(path => path.startsWith('apps/')), [], 'the game image never carries Studio or web application code');
  for (const asset of assets) assert.ok(existsSync(resolve(root, asset)), `missing file ${asset}`);
});

test('bare package imports resolve from a locked installation that Dockerfile.game performs', () => {
  assert.ok(manifests.includes('services/game'), 'Dockerfile.game installs the game manifest');
  for (const { specifier, importer } of closure().bare) {
    const name = packageName(specifier);
    const owner = manifests.find(directory => importer.startsWith(`${directory}/`));
    assert.ok(owner, `${importer} imports ${name} outside an installed manifest (${manifests.join(', ')}); Node would not find a node_modules for it in the image`);
    assert.ok(lockedDependencies[owner].includes(name), `${name} is not a locked dependency of ${owner}`);
  }
  assert.deepEqual(dockerfile.match(/npm --prefix \S+ ci/g), ['npm --prefix services/game ci'], 'the image installs exactly one package');
});

test('createRequire-loaded packages resolve from a copied, locked installation', () => {
  const { bare, required } = closure();
  assert.ok(required.length > 0, 'the scan recognizes the runtime createRequire calls');
  // Whichever form loads them, the scan must see PostgreSQL and the shared table's WebSocket package.
  for (const name of ['pg', 'ws']) {
    assert.ok([...bare, ...required].some(({ specifier }) => packageName(specifier) === name), `the scan sees ${name}`);
  }
  for (const { specifier, manifest, importer } of required) {
    const name = packageName(specifier);
    assert.ok(manifests.includes(manifest), `${importer} loads ${name} through ${manifest}/package.json, which Dockerfile.game does not install`);
    assert.ok(inside(`${manifest}/package.json`), `${manifest}/package.json is not copied into the image`);
    assert.ok(lockedDependencies[manifest].includes(name), `${name} is not a locked dependency of ${manifest}`);
  }
  // The shared table and the moving speech runtime load ws through createRequire.
  const wsImporters = required.filter(({ specifier }) => specifier === 'ws').map(({ importer }) => importer);
  for (const importer of ['services/game/shared-room/shared-room-upgrade.mjs', 'services/game/speech/moving/moving-speech-runtime.mjs'])
    assert.ok(wsImporters.includes(importer), `${importer} loads ws through createRequire`);
});

test('Dockerfile.game includes the game launcher and excludes Studio, other services and builds', () => {
  const instructions = dockerfile.split('\n').filter(line => line && !line.startsWith('#')).join('\n');
  assert.doesNotMatch(instructions, /apps\/|next build|npm --prefix apps/);
  assert.ok(copied.filter(source => source.startsWith('services/')).every(source => source === 'services/game' || source.startsWith('services/game/')),
    'services/game is the only service copied into the image');
  assert.ok(copied.includes('ops/cloud') && copied.includes('services/game'));
  for (const manifest of manifests) assert.ok(inside(manifest), `${manifest} is installed but not copied`);
  assert.ok(copied.every(source => !source.startsWith('/') && !source.includes('..')));
  assert.match(dockerfile, /CMD \["node", "ops\/cloud\/container-entry\.mjs"\]/);
  const { files } = closure();
  assert.deepEqual(files.filter(path => path.startsWith('services/') && !path.startsWith('services/game/')), [],
    'the engine resolves nothing from other services, such as the GPU workers');
  assert.ok(files.some(path => path.startsWith('services/game/speech/')), 'the speech transport is resolved from services/game/speech');
});

test('test-only database engines stay out of the game image', () => {
  // PGlite runs local PostgreSQL module tests; production uses Neon through pg.
  const manifest = JSON.parse(readFileSync(resolve(root, 'services/game/package.json'), 'utf8'));
  assert.equal(manifest.dependencies['@electric-sql/pglite'], undefined);
  const pglite = manifest.devDependencies?.['@electric-sql/pglite'];
  if (pglite !== undefined) assert.match(pglite, /^\d+\.\d+\.\d+$/, 'test engine version is pinned exactly');
  assert.match(dockerfile, /npm --prefix services\/game ci --omit=dev/);
  const { files, bare, required } = closure();
  assert.deepEqual([...bare, ...required].filter(({ specifier }) => specifier.startsWith('@electric-sql/')), []);
  assert.deepEqual(files.filter(path => path.startsWith('test/')), [], 'runtime never imports test fixtures');
});
