import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Dockerfile.game copies an explicit allowlist instead of the repository root.
// This test keeps that list honest: every module and file the game server or
// the cloud launcher statically resolves must be inside a copied path, and
// every bare package import must be installed by the engine's single lockfile.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const dockerfile = readFileSync(resolve(root, 'ops/cloud/Dockerfile.game'), 'utf8');
const copied = dockerfile.split('\n').filter(line => line.startsWith('COPY '))
  .flatMap(line => line.trim().split(/\s+/).slice(1, -1)).map(source => source.replace(/\/$/, ''));
const manifests = ['services/game'];
const entries = ['ops/cloud/container-entry.mjs', 'ops/cloud/start.mjs', 'services/game/server.mjs'];
const SPECIFIER = /(?:import\s*(?:[^'"]*?from\s*)?|export\s+[^'"]*?from\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;
// createRequire loads, inline createRequire(base)('pkg') or a bound
// requireEngine('pkg'), are not import specifiers but still need the package
// installed in the image.
const INLINE_REQUIRE = /createRequire\((?:[^()]|\([^()]*\))*\)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const BOUND_REQUIRE = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*createRequire\s*\(/g;
function specifiers(source) {
  const found = [...source.matchAll(SPECIFIER), ...source.matchAll(INLINE_REQUIRE)].map(match => match[1]);
  for (const [, name] of source.matchAll(BOUND_REQUIRE)) {
    const call = new RegExp(String.raw`(?<![\w$.])${name.replaceAll('$', '\\$')}\(\s*['"]([^'"]+)['"]\s*\)`, 'g');
    for (const [, specifier] of source.matchAll(call)) found.push(specifier);
  }
  return found;
}
const FILE_URL = /new URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g;

function closure() {
  const files = new Set(), assets = new Set(), bare = [];
  const queue = entries.map(path => resolve(root, path));
  while (queue.length) {
    const file = queue.pop();
    if (files.has(file)) continue;
    assert.ok(existsSync(file), `missing module ${relative(root, file)}`);
    files.add(file);
    const source = readFileSync(file, 'utf8');
    for (const specifier of specifiers(source)) {
      if (specifier.startsWith('node:')) continue;
      if (specifier.startsWith('.')) {
        let target = resolve(dirname(file), specifier);
        if (!existsSync(target) && existsSync(`${target}.mjs`)) target += '.mjs';
        if (existsSync(target) && statSync(target).isDirectory()) continue;
        queue.push(target);
      } else bare.push({ specifier, importer: relative(root, file).split(sep).join('/') });
    }
    // Directory anchors such as new URL('.', import.meta.url) are not copied files.
    for (const [, relativePath] of source.matchAll(FILE_URL)) if (/\.[a-z0-9]+$/i.test(relativePath)) assets.add(resolve(dirname(file), relativePath));
  }
  const toPosix = file => relative(root, file).split(sep).join('/');
  return { files: [...files].map(toPosix).sort(), assets: [...assets].map(toPosix).sort(), bare };
}
const inside = path => copied.some(source => path === source || path.startsWith(`${source}/`));

test('every statically resolved module and SQL/asset file of the game runtime is copied by Dockerfile.game', () => {
  const { files, assets } = closure();
  assert.ok(files.length > 200, 'closure must cover the game server, not only the launcher');
  const outside = [...files, ...assets].filter(path => !inside(path));
  assert.deepEqual(outside, [], 'add the paths to Dockerfile.game COPY or remove the import');
  assert.deepEqual(files.filter(path => path.startsWith('apps/')), [], 'the game image never carries Studio or web application code');
  for (const asset of assets) assert.ok(existsSync(resolve(root, asset)), `missing file ${asset}`);
});

test('bare package imports resolve from the single locked installation that Dockerfile.game performs', () => {
  const dependencies = Object.fromEntries(manifests.map(directory => [directory,
    Object.keys(JSON.parse(readFileSync(resolve(root, directory, 'package.json'), 'utf8')).dependencies ?? {})]));
  for (const { specifier, importer } of closure().bare) {
    const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
    const owner = manifests.find(directory => importer.startsWith(`${directory}/`));
    assert.ok(owner, `${importer} imports ${name} outside services/game; Node would not find a node_modules for it in the image`);
    assert.ok(dependencies[owner].includes(name), `${name} is not a locked dependency of ${owner}`);
  }
  assert.deepEqual(dockerfile.match(/npm --prefix \S+ ci/g), ['npm --prefix services/game ci'], 'the image installs exactly one package');
});

test('createRequire loads count as bare package use, so ws stays a locked engine dependency', () => {
  assert.deepEqual(specifiers("const { WebSocketServer } = createRequire(new URL('./package.json', import.meta.url))('ws');"), ['ws']);
  assert.deepEqual(specifiers("const requireEngine=createRequire(import.meta.url);\nconst S=requireEngine('ws').WebSocketServer;"), ['ws']);
  assert.deepEqual(specifiers("other.requireEngine('x'); notRequire('y');"), []);
  const wsImporters = closure().bare.filter(({ specifier }) => specifier === 'ws').map(({ importer }) => importer);
  for (const importer of ['services/game/shared-room-upgrade.mjs', 'services/game/moving-speech-runtime.mjs'])
    assert.ok(wsImporters.includes(importer), `${importer} loads ws through createRequire`);
});

test('Dockerfile.game includes the game launcher and excludes Studio, the Astrid worker and builds', () => {
  const instructions = dockerfile.split('\n').filter(line => line && !line.startsWith('#')).join('\n');
  assert.doesNotMatch(instructions, /apps\/|next build|npm --prefix apps|astrid-gpu-worker/);
  assert.ok(copied.includes('ops/cloud') && copied.includes('services/game'));
  assert.ok(copied.every(source => !source.startsWith('/') && !source.includes('..')));
  assert.match(dockerfile, /CMD \["node", "ops\/cloud\/container-entry\.mjs"\]/);
  const { files } = closure();
  assert.deepEqual(files.filter(path => path.startsWith('services/astrid-gpu-worker/')), [], 'the engine no longer resolves anything from the Astrid worker');
  assert.ok(files.some(path => path.startsWith('services/game/speech/')), 'the speech transport is resolved from services/game/speech');
});

test('test-only database engines stay out of the game image', () => {
  // PGlite runs local PostgreSQL module tests; production uses Neon through pg.
  const manifest = JSON.parse(readFileSync(resolve(root, 'services/game/package.json'), 'utf8'));
  assert.equal(manifest.dependencies['@electric-sql/pglite'], undefined);
  const pglite = manifest.devDependencies?.['@electric-sql/pglite'];
  if (pglite !== undefined) assert.match(pglite, /^\d+\.\d+\.\d+$/, 'test engine version is pinned exactly');
  assert.match(dockerfile, /npm --prefix services\/game ci --omit=dev/);
  const { files, bare } = closure();
  assert.deepEqual(bare.filter(({ specifier }) => specifier.startsWith('@electric-sql/')), []);
  assert.deepEqual(files.filter(path => path.startsWith('test/')), [], 'runtime never imports test fixtures');
});
