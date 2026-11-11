// Workerns image och Render-underlag: Dockerfilens COPY-rader täcker det main.mjs och snabblägets steg laddar (också
// repots moduler som biblioteket och ny-dealers skript laddar med sökväg), Dockerfile.dockerignore släpper bara igenom
// samma filer, bara låsta beroenden används, och render.yaml namnger samma variabler som miljöregistret
// (docs/environment-variables.json) och disken.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinModules } from 'node:module';
import { TALBANK_REPO_FILES } from '../kinds/talbank.mjs';
import { TALPLATS_REPO_FILES, TALPLATS_TEMPLATE_FILE } from '../kinds/talplats.mjs';

// Repots filer som jobbtyperna läser med sökväg (talbankens byggare och release, GPU-platsens images.json och mall), utanför importerna.
const REPO_FILES = [...new Set([...TALBANK_REPO_FILES, ...TALPLATS_REPO_FILES, TALPLATS_TEMPLATE_FILE])];

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = path => readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
const service = 'services/studio-worker';
const pipeline = `${service}/pipelines/snabblage`;
const manifest = JSON.parse(read(`${service}/package.json`));

const walkFiles = directory => readdirSync(resolve(root, directory)).flatMap(name =>
  statSync(resolve(root, directory, name)).isDirectory() ? walkFiles(`${directory}${name}/`) : [directory + name]);
const packageName = specifier => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

function closure(entries) {
  const seen = new Set(), bare = new Set(), queue = [...entries];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!file.endsWith('.mjs') && !file.endsWith('.js')) continue;
    const text = read(file);
    for (const match of text.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"`]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g)) {
      const specifier = match[1] ?? match[2] ?? match[3];
      if (specifier.startsWith('.')) queue.push(posix.normalize(posix.join(posix.dirname(file), specifier)));
      else bare.add(specifier);
    }
  }
  return { files: [...seen].sort(), bare: [...bare].sort() };
}

// Repots moduler som snabblägets bibliotek, stegprocessen och ny-dealers skript laddar med sökväg (join(repo, …),
// join(studioApp, …), load('…'), repo('…'), imp('…'), `${APP}/…`). entre och lobbymedia (entreUtgang.mjs, lobbymedia.mjs,
// stills.mjs) laddar ur en körande videostudio i en worktree, som workern aldrig har; adaptern nekar dem (studioServer).
const NEEDS_STUDIO_SERVER = new Set([`${pipeline}/lib/entreUtgang.mjs`, `${pipeline}/lib/lobbymedia.mjs`, `${pipeline}/skript/skript/entre-utgang/stills.mjs`]);
function repoEntries() {
  const sources = [`${pipeline}/step.mjs`, ...walkFiles(`${pipeline}/lib/`), ...walkFiles(`${pipeline}/skript/`)]
    .filter(file => /\.m?js$/.test(file) && !NEEDS_STUDIO_SERVER.has(file));
  const base = { repo: '', ROOT: '', app: 'apps/studio/', studioApp: 'apps/studio/' };
  const found = new Set();
  for (const file of sources) {
    const text = read(file);
    for (const [, path] of text.matchAll(/\b(?:load|repo|imp)\(\s*'((?:apps|packages)\/[^']+)'\s*\)/g)) found.add(path);
    for (const [, name, args] of text.matchAll(/join\(\s*(?:ctx\.)?(?:roots\.)?(repo|ROOT|app|studioApp)\s*,\s*((?:'[^']*'\s*,\s*)*'[^']*')\s*\)/g)) {
      found.add(base[name] + [...args.matchAll(/'([^']*)'/g)].map(([, part]) => part).join('/'));
    }
    for (const [, path] of text.matchAll(/\$\{APP\}\/([^`]+)`/g)) found.add(`apps/studio/${path}`);
  }
  return [...found].filter(path => /\.m?js$/.test(path)).sort();
}

test('the image copies what main.mjs and the snabblage steps load and installs only the locked dependencies', () => {
  const entries = repoEntries();
  for (const expected of ['apps/admin/lib/runway-client.mjs', 'apps/studio/lib/runway/jobs.mjs', 'apps/studio/lib/runway/submit.mjs',
    'apps/studio/lib/v3/manifest.mjs', 'apps/studio/scene/geometry.mjs', 'packages/presentation/compositor/geometry.js',
    'packages/presentation/server/presentation-package.mjs', 'apps/admin/lib/layer-media-inspection-worker.mjs', 'apps/admin/lib/mp4-media-timing.mjs']) {
    assert.ok(entries.includes(expected), `${expected} is found as a loaded repository module`);
  }
  for (const entry of entries) assert.ok(statSync(resolve(root, entry)).isFile(), `${entry} exists in the repository`);
  // main.mjs, the snabblage step (its own process, kinds/snabblage.mjs) and the repository modules the steps load.
  const loaded = closure([`${service}/main.mjs`, `${pipeline}/step.mjs`, ...entries]);
  const files = loaded.files, worker = files.filter(file => file.startsWith(`${service}/`)), repo = files.filter(file => !file.startsWith(`${service}/`));
  assert.ok(files.includes('packages/studio-registry/server/studio-jobs-contract.mjs') && files.includes(`${service}/kinds/echo.mjs`), files.join('\n'));
  const external = [...new Set(loaded.bare.filter(name => !name.startsWith('node:') && !builtinModules.includes(name)).map(packageName))].sort();
  assert.deepEqual(external, Object.keys(manifest.dependencies).sort(), 'every package import is a locked dependency and every dependency is used');

  const dockerfile = read(`${service}/Dockerfile`);
  const copies = [...dockerfile.matchAll(/^COPY\s+(.+)$/gm)].map(([, args]) => args.trim().split(/\s+/)).map(parts => ({ sources: parts.slice(0, -1), target: parts.at(-1) }));
  const app = copies.filter(copy => !copy.target.startsWith('/opt/'));
  assert.deepEqual(app[0].sources, [`${service}/package.json`, `${service}/package-lock.json`], 'the lockfile layer comes first');
  assert.match(dockerfile, /RUN npm --prefix services\/studio-worker ci --omit=dev --ignore-scripts && ln -s services\/studio-worker\/node_modules node_modules/);
  for (const copy of app) for (const source of copy.sources) assert.equal(copy.target, source.endsWith('/') ? source : `${posix.dirname(source)}/`, `${source} keeps its repository path`);
  const sources = app.flatMap(copy => copy.sources);
  const covered = file => sources.some(source => (source.endsWith('/') ? file.startsWith(source) : file === source));
  for (const file of files) assert.ok(covered(file), `${file} is copied into the image`);
  // Filerna som läses med sökväg (CPU-poolens byggare, talworkerns release och imagebokföringen), utanför importerna.
  for (const file of REPO_FILES) { assert.ok(statSync(resolve(root, file)).isFile(), file); assert.ok(covered(file), `${file} is copied into the image`); }
  // The worker's own directories hold only loaded files and the library's data; a repository directory is copied whole
  // (its modules change with the product) but only when a step loads something from it.
  const data = file => file.startsWith(`${pipeline}/skript/`) || /^services\/studio-worker\/pipelines\/snabblage\/(?:lib\/py\/[a-z_]+\.py|mallar\/[a-z0-9.-]+\.json|requirements\.txt)$/.test(file);
  for (const source of sources.filter(source => source.endsWith('/'))) {
    if (source.startsWith(`${service}/`)) assert.deepEqual(walkFiles(source).filter(file => !files.includes(file) && !data(file) && !file.endsWith('/SOURCE.md')), [], `${source} holds only loaded files and the library's data`);
    else assert.ok(repo.some(file => file.startsWith(source)), `${source} holds a module a step loads`);
  }
  // Render mounts the disk owned by root: the entrypoint gives node the state directory, then drops to node before CMD.
  assert.doesNotMatch(dockerfile, /^USER /m, 'the entrypoint starts as root only to prepare the disk');
  assert.match(dockerfile, /^ENTRYPOINT \["\/bin\/sh", "\/app\/services\/studio-worker\/entrypoint\.sh"\]$/m);
  assert.match(dockerfile, /^CMD \["node", "services\/studio-worker\/main\.mjs"\]$/m);
  const entrypoint = read(`${service}/entrypoint.sh`);
  assert.match(entrypoint, /mkdir -p \/var\/data\/snabblage && chown node:node \/var\/data\/snabblage/, 'the state directory on the disk belongs to node');
  assert.match(entrypoint, /^ {2}exec setpriv --reuid=node --regid=node --init-groups -- "\$@"$/m, 'the worker never runs as root');
  assert.equal(entrypoint.match(/^\s*exec /gm).length, 2, 'every path ends in exec: as node after setpriv, or unchanged when already unprivileged');
  assert.ok(!entrypoint.includes('\r'), 'LF line endings');
  assert.match(dockerfile, /apt-get install -y --no-install-recommends ffmpeg python3 python3-venv/);
  // Python: the snabblage modules and Dealer Factory each in a venv of their own, pinned, without pip's cache.
  assert.match(dockerfile, /python3 -m venv \/opt\/snabblage-py\s*\\\n\s*&& \/opt\/snabblage-py\/bin\/pip install --no-cache-dir --disable-pip-version-check -r \/opt\/snabblage-py\/requirements\.txt/);
  assert.match(dockerfile, /python3 -m venv \/opt\/dealer-factory\/\.venv\s*\\\n\s*&& \/opt\/dealer-factory\/\.venv\/bin\/pip install --no-cache-dir --disable-pip-version-check -r \/opt\/dealer-factory\/requirements\.txt -c \/opt\/dealer-factory\/constraints\.txt/);
  for (const line of read(`${pipeline}/requirements.txt`).split('\n').filter(line => line && !line.startsWith('#'))) assert.match(line, /^[A-Za-z0-9-]+==[\d.]+$/, 'pinned');
  const constraints = read(`${service}/dealer-factory/constraints.txt`).split('\n').filter(line => line && !line.startsWith('#'));
  for (const line of constraints) assert.match(line, /^[a-z0-9-]+==[\d.]+$/, 'pinned');
  for (const requirement of read(`${service}/dealer-factory/requirements.txt`).split('\n').filter(Boolean)) {
    assert.ok(constraints.some(line => line.startsWith(`${requirement.split(/[<>=]/)[0]}==`)), `${requirement} is pinned by constraints.txt`);
  }
  const opt = copies.filter(copy => copy.target.startsWith('/opt/')).flatMap(copy => copy.sources);
  const factory = walkFiles(`${service}/dealer-factory/`).filter(file => !file.endsWith('/SOURCE.md'));
  assert.deepEqual(factory.filter(file => !opt.some(source => (source.endsWith('/') ? file.startsWith(source) : file === source))), [], 'all of Dealer Factory\'s copied code reaches /opt/dealer-factory');
  assert.deepEqual(factory.filter(file => !/(?:\.py|requirements\.txt|constraints\.txt)$/.test(file)), [], 'Dealer Factory carries code only: no bank, media, outputs or keys');

  // The build context is default-deny: the allowlist is the COPY list.
  const ignore = read(`${service}/Dockerfile.dockerignore`);
  const allowed = ignore.split('\n').filter(line => line.startsWith('!')).map(line => line.slice(1));
  assert.equal(ignore.split('\n').find(line => line && !line.startsWith('#')), '**');
  const pipelineData = walkFiles(`${service}/pipelines/`).filter(file => data(file) && !file.endsWith('/SOURCE.md'));
  const expected = [...new Set([...app[0].sources, ...worker, `${service}/entrypoint.sh`, ...pipelineData, ...factory, ...repo, ...REPO_FILES])].sort();
  // "dir/*.ext" matches the files with that extension directly in dir, "dir/**" everything below dir; anything else is exact.
  const matches = (pattern, file) => {
    if (pattern.endsWith('/**')) return file.startsWith(pattern.slice(0, -2));
    const star = /\/\*(\.[a-z]+)$/.exec(pattern);
    return star ? `${posix.dirname(file)}/` === pattern.slice(0, star.index + 1) && file.endsWith(star[1]) : pattern === file;
  };
  for (const file of expected) assert.ok(allowed.some(pattern => matches(pattern, file)), `${file} passes Dockerfile.dockerignore`);
  for (const pattern of allowed) assert.ok(expected.some(file => matches(pattern, file)), `${pattern} matches a loaded file`);
  for (const pattern of allowed.filter(pattern => pattern.endsWith('/**'))) {
    assert.ok(sources.includes(pattern.slice(0, -2)), `${pattern} is a copied repository directory`);
    assert.deepEqual(walkFiles(pattern.slice(0, -2)).filter(file => /(?:^|\/)\.env|\.local\.json$|\.(?:pem|key)$/.test(file)), [], `${pattern} carries no keys`);
  }
  assert.ok(manifest.dependencies.sharp === JSON.parse(read('apps/admin/package.json')).dependencies.sharp, 'sharp has Studio\'s version');
  assert.ok(manifest.dependencies.mediabunny === JSON.parse(read('apps/admin/package.json')).dependencies.mediabunny, 'mediabunny has Studio\'s version');
});

test('the reused ny-dealer scripts carry no Windows path and point at their copied source', () => {
  for (const file of walkFiles(`${pipeline}/skript/`).filter(file => !file.endsWith('/SOURCE.md'))) {
    const text = read(file);
    assert.ok(read(`${pipeline}/skript/SOURCE.md`).includes(`\`${file.slice(`${pipeline}/skript/`.length)}\``), `${file} is listed in SOURCE.md`);
    // robot-import.mjs keeps its Windows ffprobe default; the library always passes --ffprobe and --repo.
    const lines = text.split('\n').filter(line => /C:\/Users|AppData|\.exe['"]|r'\\\\|\+ r'\\|\\\\\{A\./.test(line));
    if (file.endsWith('/robot-import.mjs')) assert.deepEqual(lines.map(line => line.includes("opt('ffprobe'")), [true]);
    else assert.deepEqual(lines, [], `${file} has Linux paths`);
  }
  assert.match(read(`${pipeline}/lib/paket.mjs`), /'--repo', ctx\.roots\.repo, '--ffprobe', ctx\.tools\.ffprobe/);
});

test('render.yaml names the registry variables of the worker, with secrets kept out of the file, and the disk', () => {
  const blueprint = read(`${service}/render.yaml`);
  const keys = [...blueprint.matchAll(/- key: ([A-Z0-9_]+)/g)].map(([, key]) => key);
  const registry = JSON.parse(read('docs/environment-variables.json')).services['render-studio-worker'];
  assert.ok(registry, 'docs/environment-variables.json has render-studio-worker');
  assert.deepEqual(registry.blueprint, { path: `${service}/render.yaml`, service: 'scoutgaming-studio-worker' });
  for (const key of keys) assert.ok([...registry.required, ...registry.conditional].includes(key), `${key} is registered`);
  for (const key of registry.required) assert.ok(keys.includes(key), `${key} is in render.yaml`);
  for (const secret of ['STUDIO_WORKER_DATABASE_URL', 'BLOB_READ_WRITE_TOKEN', 'RUNWAY_API_KEY']) {
    assert.match(blueprint, new RegExp(`- key: ${secret}\\n\\s+sync: false`), `${secret} has no value in Git`);
  }
  assert.match(blueprint, /- key: STUDIO_WORKER_TOKEN\n\s+generateValue: true/);
  assert.match(blueprint, /healthCheckPath: \/healthz/);
  assert.match(blueprint, /autoDeployTrigger: commit\r?\n/);
  assert.match(blueprint, /maxShutdownDelaySeconds: 60\r?\n/);
  // The snabblage state (/var/data/snabblage, kinds/snabblage.mjs) lives on the disk.
  assert.match(blueprint, /\n {4}disk:\n {6}name: studio-worker-data\n {6}mountPath: \/var\/data\n {6}sizeGB: 25\n/);
  assert.match(blueprint, /\n {4}plan: standard\n/);
  assert.ok(registry.blocked.includes('RUNWAY_API_KEY_DESKTOP'));
});

test('render.yaml buildFilter is exactly the Dockerfile COPY sources, so unrelated merges do not restart the worker', () => {
  const blueprint = read(`${service}/render.yaml`);
  const list = name => [...(new RegExp(`\\n {6}${name}:\\n((?: {8}- .+\\n)+)`).exec(blueprint)?.[1] ?? '').matchAll(/- (.+)/g)].map(([, path]) => path.trim());
  const [paths, ignored] = [list('paths'), list('ignoredPaths')];
  const covers = (pattern, file) => pattern.endsWith('/**') ? file.startsWith(pattern.slice(0, -2)) : pattern === file;
  const sources = [...read(`${service}/Dockerfile`).matchAll(/^COPY\s+(.+)$/gm)].flatMap(([, args]) => args.trim().split(/\s+/).slice(0, -1));
  assert.ok(sources.length > 5, 'the Dockerfile has COPY lines');
  for (const source of sources) {
    assert.ok(paths.some(pattern => covers(pattern, source)), `${source} is in buildFilter.paths`);
    assert.ok(!ignored.some(pattern => covers(pattern, source)), `${source} is not in buildFilter.ignoredPaths`);
  }
  // Every filter path is the source of a COPY line (or contains one), so the filter grows and shrinks with the image.
  for (const pattern of paths) assert.ok(sources.some(source => covers(pattern, source)), `${pattern} matches a COPY source`);
});
