import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {posix} from 'node:path';
import {spawnSync} from 'node:child_process';

// En versionsmatris för hela repot (START-HERE, "Köra och testa"). apps/studio/package.json
// är källan: dess Volta-pin väljer Node lokalt (övriga paket ärver den med volta.extends) och i
// CI (node-version-file), Docker-imagerna pinnar samma patchversion och Vercel kör samma major
// via engines. Admin-/lobbyklienten i apps/studio/client hör till Studios npm-paket och har
// inget eget manifest; webben kör samma Next/React/TypeScript/Tailwind som Studio och
// videostudion samma Next/React/TypeScript och lagringsklienter.
const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const manifest = path => JSON.parse(read(path));
const version = (pkg, name) => pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
const files = (...patterns) => {
  const run = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...patterns],
    {cwd: root, encoding: 'utf8', windowsHide: true});
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.split('\n').map(line => line.trim()).filter(path => path && !path.includes('node_modules/'));
};
// Paket med namn; services/game/public/card-presentation/package.json anger bara modultyp.
const packages = () => files('package.json', '*/package.json').filter(path => manifest(path).name);
const STUDIO = 'apps/studio/package.json', WEB = 'apps/web/package.json', VIDEO = 'apps/video-studio/package.json';
const studio = manifest(STUDIO), web = manifest(WEB), video = manifest(VIDEO);
const NODE = studio.volta?.node;

function assertSame(source, sourcePath, target, targetPath, names) {
  for (const name of names) {
    const expected = version(source, name);
    assert.match(expected ?? '', /^\d+\.\d+\.\d+$/, `${name} ska vara exakt pinnad i ${sourcePath}`);
    assert.equal(version(target, name), expected, `${name} ska ha samma version i ${targetPath}`);
  }
}

test('Admin-klienten byggs ur Studios paket: inget eget manifest eller egen låsfil', () => {
  // Git-pathspecens * matchar även /, så */ täcker undermappar; **/ skulle missa client/package.json.
  assert.deepEqual(files(...['package.json', 'package-lock.json'].flatMap(name =>
    [`apps/studio/client/${name}`, `apps/studio/client/*/${name}`])), []);
});

test('webben kör samma Next, React, TypeScript, esbuild och Tailwind som Studio', () => {
  assertSame(studio, STUDIO, web, WEB,
    ['next', 'react', 'react-dom', '@types/react', '@types/react-dom', '@types/node', 'esbuild', 'typescript',
      'tailwindcss', '@tailwindcss/postcss', 'postcss', 'tw-animate-css']);
});

test('videostudion kör samma Next, React, TypeScript, Blob, Neon och mediabunny som Studio', () => {
  // /skapa delar Admins session och lagret i Blob/Neon med Studio.
  assertSame(studio, STUDIO, video, VIDEO,
    ['next', 'react', 'react-dom', '@types/react', '@types/react-dom', '@types/node', 'typescript',
      '@vercel/blob', '@neondatabase/serverless', 'mediabunny']);
});

test('Studio äger den enda Node-pinnen; övriga paket ärver den och anger samma Vercel-major', () => {
  assert.match(NODE ?? '', /^\d+\.\d+\.\d+$/, `${STUDIO} ska pinna en exakt Node-version`);
  const major = NODE.split('.')[0], list = packages();
  for (const path of [STUDIO, WEB, VIDEO, 'apps/speech/package.json', 'services/game/package.json'])
    assert.ok(list.includes(path), `${path} saknas i paketlistan: ${list.join(', ')}`);
  for (const path of list) {
    const pkg = manifest(path);
    assert.equal(pkg.engines?.node, `${major}.x`, `${path}: engines.node`);
    if (path === STUDIO) continue;
    assert.deepEqual(Object.keys(pkg.volta ?? {}), ['extends'], `${path}: volta ärver Studios pin`);
    assert.equal(posix.join(posix.dirname(path), pkg.volta.extends), STUDIO, `${path}: volta.extends`);
  }
});

test('Node-imagerna pinnar samma patchversion som Volta', () => {
  const images = files('*Dockerfile*').filter(path => /^FROM node:/m.test(read(path)));
  assert.deepEqual(images.sort(), ['ops/cloud/Dockerfile.game', 'services/openclaw/lab/Dockerfile', 'services/studio-worker/Dockerfile']);
  for (const path of images) {
    for (const [, tag] of read(path).matchAll(/^FROM node:(\S+)/gm)) assert.equal(tag, `${NODE}-bookworm-slim`, path);
  }
});

test('CI väljer Node ur Studios Volta-pin och ingen annan version', () => {
  const directory = new URL('.github/workflows/', root);
  let setups = 0;
  for (const name of readdirSync(directory).filter(file => /\.ya?ml$/.test(file))) {
    const yaml = readFileSync(new URL(name, directory), 'utf8').replaceAll('\r\n', '\n');
    assert.doesNotMatch(yaml, /^\s+node-version:/m, `${name}: Node-versionen läses ur ${STUDIO}`);
    // Varje steg, oavsett om det börjar med name: eller uses:.
    const steps = yaml.split(/\n(?=\s+- )/).filter(step => /^\s+(?:- )?uses: actions\/setup-node@/m.test(step));
    assert.equal(steps.length, yaml.match(/uses: actions\/setup-node@/g)?.length ?? 0, `${name}: varje setup-node-steg hittas`);
    for (const step of steps) {
      setups++;
      assert.match(step, /\n\s+node-version-file: apps\/studio\/package\.json(?:\n|$)/, `${name}: setup-node`);
    }
  }
  assert.ok(setups > 0);
});

test('versionsmatrisen i START-HERE visar manifestens versioner', () => {
  const section = read('START-HERE.md').replaceAll('\r\n', '\n').split('\n## Köra och testa\n')[1]?.split('\n## ')[0];
  assert.ok(section, 'START-HERE har avsnittet Köra och testa');
  const rows = Object.fromEntries([...section.matchAll(/^\s*\| ([^|\n]+?) \| ([^|\n]+?) \| ([^|\n]+?) \|$/gm)]
    .map(([, tool, value, scope]) => [tool, {value, scope}]));
  const expected = {
    'Node': NODE,
    'Next': version(studio, 'next'),
    'React, react-dom, `@types/react`, `@types/react-dom`': version(studio, 'react'),
    'TypeScript': version(studio, 'typescript'),
    'Tailwind, `@tailwindcss/postcss`': `${version(studio, 'tailwindcss')}, postcss ${version(studio, 'postcss')}`,
    'esbuild': version(studio, 'esbuild'),
  };
  for (const [tool, value] of Object.entries(expected)) assert.equal(rows[tool]?.value, value, `START-HERE: ${tool}`);
  for (const name of ['react-dom', '@types/react', '@types/react-dom']) assert.equal(version(studio, name), version(studio, 'react'), name);
  assert.equal(version(studio, '@tailwindcss/postcss'), version(studio, 'tailwindcss'));
  assert.match(rows.Node.scope, new RegExp(`node:${NODE.replaceAll('.', '\\.')}-bookworm-slim`), 'START-HERE: Docker-taggen');
});

test('en pakethanterare: npm-låsfiler, och file:-beroenden installeras som kopior', () => {
  assert.deepEqual(files('*pnpm-lock.yaml', '*yarn.lock', '*bun.lock', '*bun.lockb', '*pnpm-workspace.yaml'), []);
  const list = packages().map(path => {
    const pkg = manifest(path), directory = posix.dirname(path);
    return {path, directory, specs: Object.values({...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies}).map(String)};
  });
  // Ett file:-paket (packages/server-transport) installeras bara som kopia i sina konsumenters träd.
  const copied = new Set(list.flatMap(({directory, specs}) => specs.filter(spec => spec.startsWith('file:'))
    .map(spec => posix.join(directory, spec.slice(5)))));
  assert.ok(copied.has('packages/server-transport'));
  for (const {path, directory, specs} of list) {
    if (specs.length && !copied.has(directory)) {
      assert.deepEqual(files(`${directory}/package-lock.json`), [`${directory}/package-lock.json`], `${path}: package-lock.json`);
    }
    if (specs.some(spec => spec.startsWith('file:'))) {
      assert.match(read(`${directory}/.npmrc`), /^install-links=true\r?$/m, `${directory}/.npmrc: ett file:-paket kopieras in i trädet`);
    }
  }
});
