// Workerns image och Render-underlag: Dockerfilens COPY-rader täcker exakt det main.mjs laddar,
// Dockerfile.dockerignore släpper bara igenom samma filer, bara låsta beroenden används, och
// render.yaml namnger samma variabler som miljöregistret (docs/environment-variables.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinModules } from 'node:module';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = path => readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n');
const service = 'services/studio-worker';
const manifest = JSON.parse(read(`${service}/package.json`));

const walkFiles = directory => readdirSync(resolve(root, directory)).flatMap(name =>
  statSync(resolve(root, directory, name)).isDirectory() ? walkFiles(`${directory}${name}/`) : [directory + name]);

function closure(entry) {
  const seen = new Set(), bare = new Set(), queue = [entry];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = read(file);
    for (const [, specifier] of text.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"`]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g).map(match => [match[0], match[1] ?? match[2]])) {
      if (specifier.startsWith('.')) queue.push(posix.normalize(posix.join(posix.dirname(file), specifier)));
      else bare.add(specifier);
    }
  }
  return { files: [...seen].sort(), bare: [...bare].sort() };
}

test('the image copies exactly the files main.mjs loads and installs only the locked dependencies', () => {
  // main.mjs and the snabblage step, which the worker starts as its own process (kinds/snabblage.mjs).
  const main = closure(`${service}/main.mjs`), step = closure(`${service}/pipelines/snabblage/step.mjs`);
  const files = [...new Set([...main.files, ...step.files])].sort(), bare = [...new Set([...main.bare, ...step.bare])].sort();
  // Data the library reads by path: Python helpers and scene templates.
  const data = file => /^services\/studio-worker\/pipelines\/snabblage\/(?:lib\/py\/[a-z_]+\.py|mallar\/[a-z0-9.-]+\.json)$/.test(file);
  assert.ok(files.includes('packages/studio-registry/server/studio-jobs-contract.mjs') && files.includes(`${service}/kinds/echo.mjs`), files.join('\n'));
  const external = bare.filter(name => !name.startsWith('node:') && !builtinModules.includes(name));
  assert.deepEqual(external, Object.keys(manifest.dependencies).sort(), 'every package import is a locked dependency and every dependency is used');
  const dockerfile = read(`${service}/Dockerfile`);
  const copies = [...dockerfile.matchAll(/^COPY\s+(.+)$/gm)].map(([, args]) => args.trim().split(/\s+/)).map(parts => parts.slice(0, -1));
  const sources = copies.flat();
  assert.deepEqual(copies[0], [`${service}/package.json`, `${service}/package-lock.json`], 'the lockfile layer comes first');
  assert.match(dockerfile, /RUN npm --prefix services\/studio-worker ci --omit=dev --ignore-scripts/);
  const covered = file => sources.some(source => source.endsWith('/') ? file.startsWith(source) : file === source);
  for (const file of files) assert.ok(covered(file), `${file} is copied into the image`);
  for (const source of sources.filter(source => source.endsWith('/'))) {
    assert.deepEqual(walkFiles(source).filter(file => !files.includes(file) && !data(file) && !file.endsWith('/SOURCE.md')), [], `${source} holds only loaded files and the library's data`);
  }
  assert.match(dockerfile, /^USER node$/m, 'the worker never runs as root');
  assert.match(dockerfile, /apt-get install -y --no-install-recommends ffmpeg python3/);
  // The build context is default-deny: the allowlist is the COPY list, file by file.
  const allowed = read(`${service}/Dockerfile.dockerignore`).split('\n').filter(line => line.startsWith('!')).map(line => line.slice(1));
  assert.equal(read(`${service}/Dockerfile.dockerignore`).split('\n').find(line => line && !line.startsWith('#')), '**');
  const pipelineData = walkFiles(`${service}/pipelines/`).filter(data);
  const expected = [...new Set([...copies[0], ...files, ...pipelineData])].sort();
  // "dir/*.ext" matches the files with that extension directly in dir; anything else is an exact path.
  const matches = (pattern, file) => {
    const star = /\/\*(\.[a-z]+)$/.exec(pattern);
    return star ? `${posix.dirname(file)}/` === pattern.slice(0, star.index + 1) && file.endsWith(star[1]) : pattern === file;
  };
  for (const file of expected) assert.ok(allowed.some(pattern => matches(pattern, file)), `${file} passes Dockerfile.dockerignore`);
  for (const pattern of allowed) assert.ok(expected.some(file => matches(pattern, file)), `${pattern} matches a loaded file`);
  assert.equal(relative(root, resolve(root, service)).replaceAll('\\', '/'), service);
});

test('render.yaml names the registry variables of the worker, with secrets kept out of the file', () => {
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
  assert.ok(registry.blocked.includes('RUNWAY_API_KEY_DESKTOP'));
});
