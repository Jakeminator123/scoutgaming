import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDocumentationPath } from './documentation-paths.mjs';

const print = stream => (...items) => { for (const item of items) stream(item); };
const stdout = print(line => console.log(line)), stderr = print(line => console.error(line));

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const indexingFiles = new Set(['.ignore', '.cursorignore']);

// Git exports repository-local variables to hooks. Child commands must discover
// the repository from their explicit cwd, including temporary Git fixtures.
export function isolatedGitEnvironment(env = process.env) {
  const result = { ...env };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_SHALLOW_FILE',
    'GIT_GRAFT_FILE', 'GIT_REPLACE_REF_BASE', 'GIT_NO_REPLACE_OBJECTS',
    'GIT_IMPLICIT_WORK_TREE', 'GIT_INTERNAL_SUPER_PREFIX', 'GIT_CONFIG',
    'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT']) delete result[name];
  for (const name of Object.keys(result)) if (/^GIT_CONFIG_(?:KEY|VALUE)_\d+$/.test(name)) delete result[name];
  return result;
}

export function parseStagedChanges(output) {
  if (output === '') return [];
  if (!output.endsWith('\0')) throw Error('Invalid staged-file output: missing NUL terminator');
  const tokens = output.slice(0, -1).split('\0');
  if (tokens.length % 2 !== 0) throw Error('Invalid staged-file output: incomplete status/path pair');
  const changes = [];
  for (let i = 0; i < tokens.length; i += 2) {
    if (!/^[A-Z]$/.test(tokens[i]) || tokens[i + 1] === '') {
      throw Error('Invalid staged-file output: unexpected status/path');
    }
    changes.push({ status: tokens[i], path: tokens[i + 1] });
  }
  return changes;
}

function stagedDiff(root, env, base = []) {
  const result = spawnSync('git', [
    '-c', 'diff.relative=false', 'diff', '--cached', '--name-status', '-z',
    '--no-renames', '--no-ext-diff', '--no-textconv', ...base, '--',
  ], { cwd: root, encoding: 'utf8', env });
  if (result.error || result.status !== 0) {
    throw Error('Cannot inspect staged changes: ' + (result.error?.message || result.stderr || result.signal || result.status));
  }
  return parseStagedChanges(result.stdout);
}

// The merged commit (MERGE_HEAD) while `git merge` is in progress, else null.
export function readMergeHead(root, { env = isolatedGitEnvironment() } = {}) {
  const result = spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD^{commit}'], { cwd: root, encoding: 'utf8', env });
  if (result.error) throw Error('Cannot inspect merge state: ' + result.error.message);
  const value = result.status === 0 ? result.stdout.trim() : '';
  if (result.status === 0 && !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(value)) throw Error('Cannot inspect merge state: unexpected MERGE_HEAD');
  return value || null;
}

// During a merge the index holds everything the merged branch changed since the
// fork point. Those paths were already checked there, so only paths whose index
// entry differs from BOTH HEAD and MERGE_HEAD are this commit's own work:
// conflict resolutions and edits made during the merge. A deletion counts when
// one side still has the file. This only holds when the merged commit is main
// (or older main): any other branch was never checked, so all paths stay. An
// octopus merge compares with the first head, which can only keep more paths.
// Full CI still checks everything.
export function readStagedChanges(root, { env = isolatedGitEnvironment() } = {}) {
  const changes = stagedDiff(root, env);
  const mergeHead = changes.length ? readMergeHead(root, { env }) : null;
  if (!mergeHead) return changes;
  const onMain = spawnSync('git', ['merge-base', '--is-ancestor', mergeHead, 'refs/remotes/origin/main'], { cwd: root, encoding: 'utf8', env });
  if (onMain.error || onMain.status !== 0) return changes;
  const differsFromMerged = new Set(stagedDiff(root, env, [mergeHead]).map(change => change.path));
  return changes.filter(change => differsFromMerged.has(change.path));
}

export function verificationMode(changes, { forceFull = false, env = process.env } = {}) {
  if (forceFull || env.CI || env.GITHUB_ACTIONS) return 'full';
  return changes.every(change =>
    /^[AMD]$/.test(change.status) &&
    !change.path.split('/').some(part => part === '.' || part === '..') &&
    !change.path.includes('\\') &&
    (indexingFiles.has(change.path) || isDocumentationPath(change.path))
  ) ? 'documentation' : 'focused';
}

// --pr-diff: the committed diff HEAD^1..HEAD instead of the index. In CI that is
// the PR merge commit against main (draft PRs run only these targeted checks);
// locally it is the last commit. CI environment flags do not force --full there.
export function parseArgs(args) {
  // The pre-push hook: --push <remote> <url>, the ref updates on stdin.
  if (args[0] === '--push') {
    if (args.length !== 3 || !args[1] || args[1].startsWith('-')) throw Error('Usage: node tools/precommit-checks.mjs --push <remote> <url>');
    return { forceFull: false, planOnly: false, prDiff: false, push: { remote: args[1], url: args[2] } };
  }
  if (args.some(arg => !['--full', '--plan', '--pr-diff'].includes(arg)) || (args.includes('--full') && args.includes('--pr-diff'))) {
    throw Error('Usage: node tools/precommit-checks.mjs [--full | --pr-diff] [--plan]');
  }
  return { forceFull: args.includes('--full'), planOnly: args.includes('--plan'), prDiff: args.includes('--pr-diff') };
}

export const PR_DIFF = Object.freeze(['HEAD^1', 'HEAD']);

export function readCommittedChanges(root, { env = isolatedGitEnvironment(), range = PR_DIFF } = {}) {
  const result = spawnSync('git', ['-c', 'diff.relative=false', 'diff', '--name-status', '-z',
    '--no-renames', '--no-ext-diff', '--no-textconv', ...range, '--'], { cwd: root, encoding: 'utf8', env });
  if (result.error || result.status !== 0) {
    throw Error('Cannot inspect committed changes: ' + (result.error?.message || result.stderr || result.signal || result.status));
  }
  return parseStagedChanges(result.stdout);
}

// Check both directions when tests are added, removed (including a rename's old
// path), or a known source of registrations changes. Deleted/type-changed source
// files also qualify: node --test may explicitly register a nonstandard filename.
export function changesTestRegistration(changes) {
  return changes.some(({ status, path }) => /^(?:\.githooks\/|\.github\/workflows\/.*\.ya?ml$|tools\/(?:check-orphan-tests\.mjs|orphan-tests-exceptions\.json)$)/.test(path)
    || /(?:^|\/)package\.json$/.test(path)
    || (status !== 'M'
    && /^(?:test|apps|services|packages|ops)\//.test(path)
    && !path.split('/').some(part => ['fixtures', '__fixtures__', 'node_modules'].includes(part))
    && /\.(?:mjs|js|cjs|ts|mts|cts)$/.test(path)
    && (status !== 'A' || /\.(?:test|spec)\.[^.]+$/.test(path) || path.split('/').slice(0, -1).some(part => part === 'test' || part === 'tests'))));
}

// One line per check: a Swedish name, and for a failure why it failed. The rerun command is the check itself.
export function describeCheck([command, ...args]) {
  const tool = args[0];
  if (command === 'git' && args.includes('--check')) return { name: 'Radslut och konfliktmarkörer (git diff --check)',
    why: 'blanksteg i radslut, blandade radslut eller kvarlämnade konfliktmarkörer i ändringen; rätta raderna ovan och lägg till filerna igen' };
  if (command === 'sh') return { name: 'Full regression (.githooks/pre-commit-full)', why: 'en svit i den fulla regressionen föll; se utdata ovan' };
  if (tool === 'tools/check-repo-limits.mjs') return { name: 'Repogränser (filstorlek, media)',
    why: 'en fil över 1 MB utan undantag eller en ny binär under media/; lägg media i Blob via Admin, eller motivera ett exakt undantag i tools/repo-limits-allowlist.json' };
  if (tool === 'tools/check-orphan-tests.mjs') return { name: 'Provregistrering',
    why: 'ett prov körs inte av någon svit: registrera filen i .githooks/pre-commit-full, ett CI-workflow eller paketets testskript; '
      + 'ta bort registreringar för raderade eller flyttade prov i samma commit; bara verkliga hjälpmoduler klassas i tools/orphan-tests-exceptions.json' };
  if (tool === 'tools/check-documentation.mjs') return { name: 'Dokumentlänkar och ankare',
    why: 'en relativ länk eller ett ankare pekar på något som inte finns; rätta länken eller rubriken' };
  if (tool === 'tools/check-admin-imports.mjs') return { name: 'Admins importer (Vercel-bygget)',
    why: 'en modul utanför apps/admin som Admin importerar läser ett paket; Vercel installerar bara apps/admin/node_modules, så Admins bygge faller med Module not found. Flytta den rena delen till en modul utan paketet eller gå via en modul i apps/admin' };
  if (tool === 'tools/check-environment-variables.mjs') return { name: 'Miljövariabler',
    why: 'en variabel läses eller tas bort utan att stå rätt i docs/environment-variables.json och docs/operations/ENVIRONMENT-VARIABLES.md, eller saknas Admins beroenden (npm --prefix apps/admin ci)' };
  if (tool === 'tools/image-inventory.mjs') return { name: 'GPU-images i GHCR (docs/operations/images.json)',
    why: 'koden låser en image som inte är bokförd som i bruk, en bokförd fil låser inte längre sin image eller tabellen i docs/operations/IMAGES.md stämmer inte; kör node tools/image-inventory.mjs --live --write och committa datafilen och sidan' };
  if (tool === '--check') return { name: `Syntax: ${args[1]}`, why: 'syntaxfel i filen' };
  if (tool === '-e') return { name: `JSON: ${args.at(-1)}`, why: 'filen är inte giltig JSON' };
  if (/node_modules\/typescript\/bin\/tsc$/.test(tool ?? '')) return { name: `Typer (${args[args.indexOf('--project') + 1]})`, why: 'typfel; se raderna ovan' };
  if (tool === '--test') {
    const files = args.filter(arg => !arg.startsWith('--'));
    return { name: `Prov (${files.length} ${files.length === 1 ? 'fil' : 'filer'})`, why: 'ett eller flera riktade prov föll; se de fallerade proven ovan' };
  }
  return { name: [command, ...args].join(' ').slice(0, 80), why: 'kontrollen föll' };
}

// Shown as "Kör om:" so the exact failing command can be run by hand.
export function commandLine([command, ...args]) {
  const quote = value => /^[\w@%+=:,./-]+$/.test(value) ? value : `'${String(value).replaceAll("'", "'\\''")}'`;
  return [command === process.execPath ? 'node' : command, ...args].map(quote).join(' ');
}

// Static ESM only: do not evaluate helpers, dynamic imports or require calls.
// Keep quoted strings as tokens so comments and example code cannot add edges.
function staticRelativeImports(source) {
  const tokens = [...source.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$]+|[^\s]/g)]
    .map(match => match[0]).filter(token => !token.startsWith('//') && !token.startsWith('/*'));
  const imports = [];
  const add = token => {
    if (/^["']\.\.?\//.test(token) && !token.includes('\\')) imports.push(token.slice(1, -1));
  };
  for (let i = 0; i < tokens.length; i++) {
    const kind = tokens[i], next = tokens[i + 1];
    if (!['import', 'export'].includes(kind) || tokens[i - 1] === '.' || !next) continue;
    if (kind === 'import' && /^["']/.test(next)) { add(next); continue; }
    if (kind === 'import' ? !/^(?:\w|[$*{])/.test(next) : !['*', '{'].includes(next)) continue;
    for (let j = i + 2; j < tokens.length && ![';', 'import', 'export'].includes(tokens[j]); j++) {
      if (tokens[j] === 'from' && /^["']/.test(tokens[j + 1] ?? '')) { add(tokens[j + 1]); break; }
    }
  }
  return imports;
}

const forbiddenTestDirectories = new Set(['node_modules', 'arkiv', 'random-stuff-jakob']);

function safeTestPath(root, path, { missing = false, directory = false } = {}) {
  // Check every path component before reading. In particular, a fixture folder
  // may be a Windows junction even when the final module looks like a file.
  let target = root;
  const parts = path.split('/');
  for (let i = 0; i < parts.length; i++) {
    target = resolve(target, parts[i]);
    let info;
    try { info = lstatSync(target); }
    catch (error) { if (error.code === 'ENOENT') return missing; throw error; }
    if (info.isSymbolicLink()) return false;
    if (i < parts.length - 1 || directory) { if (!info.isDirectory()) return false; }
    else if (!info.isFile()) return false;
  }
  return true;
}

function rootTestFiles(root, directory = 'test') {
  if (!safeTestPath(root, directory, { directory: true })) return [];
  return readdirSync(resolve(root, directory), { withFileTypes: true }).flatMap(entry => {
    if (entry.name.startsWith('.') || forbiddenTestDirectories.has(entry.name) || ['fixtures', '__fixtures__'].includes(entry.name)) return [];
    const path = `${directory}/${entry.name}`;
    if (entry.isSymbolicLink() || !safeTestPath(root, path, { directory: entry.isDirectory() })) return [];
    if (entry.isDirectory()) return rootTestFiles(root, path);
    return entry.isFile() && entry.name.endsWith('.mjs') ? [path] : [];
  });
}

function fixtureConsumerTests(changes, root, tests) {
  const changed = new Set(changes.map(change => change.path));
  if (![...changed].some(path => /\.[cm]?js$/.test(path))) return [];
  const safePath = (path, options) => safeTestPath(root, path, options);
  const dependencies = new Map();
  const isFixture = path => path.startsWith('test/')
    && path.split('/').slice(1, -1).some(part => ['fixtures', '__fixtures__'].includes(part)) && /\.[cm]?js$/.test(path);
  function imports(path) {
    if (dependencies.has(path)) return dependencies.get(path);
    const found = staticRelativeImports(readFileSync(resolve(root, path), 'utf8'))
      .map(specifier => posix.normalize(posix.join(posix.dirname(path), specifier)))
      .filter(target => !target.startsWith('../') && !target.split('/').some(part => forbiddenTestDirectories.has(part) || part.startsWith('.')));
    dependencies.set(path, found);
    return found;
  }
  function reachesChange(path, seen = new Set()) {
    if (seen.has(path)) return false;
    seen.add(path);
    for (const target of imports(path)) {
      const fixture = isFixture(target);
      if (fixture && !safePath(target, { missing: true })) continue;
      // Missing targets still count: deleting a used helper must run its tests.
      // Production modules are leaf dependencies and are never opened here.
      if (changed.has(target) && (fixture || isFixture(path))) return true;
      if (fixture && safePath(target) && reachesChange(target, seen)) return true;
    }
    return false;
  }
  return tests.filter(path => reachesChange(path));
}

// Text sources a test can load by path; documentation keeps its quick path.
const consumerSource = /\.(?:[cm]?[jt]sx?|css|html|json)$/;
// Manifests and lockfiles are read by setup and install tests, not loaded as code.
const manifestOrLock = /(?:^|\/)(?:package[^/]*\.json|npm-shrinkwrap\.json|[^/]*-lock\.(?:json|ya?ml)|[^/]*\.lockb?)$/;
// A source named by more tests than this is a shared contract (studio-model.mjs is
// named by over a hundred). The full regression runs all of them; a subset chosen
// here would only look complete, so such a source adds no consumers.
export const SOURCE_CONSUMER_LIMIT = 8;
// More changed sources without own tests than this is a sweep (a move, a rename,
// a dependency bump); the search would cost more than it adds, and the full
// regression in CI runs every test anyway.
export const SOURCE_CONSUMER_SEARCH_LIMIT = 50;

// The orphan audit knows which tests a runner registers. It is loaded only when a
// search runs. CI's sparse classifier checkout and copied fixtures carry only this
// file; then no consumers are added. A broken audit or runner file (a package.json
// that does not parse) costs the search, never the hook.
function registeredTests(root) {
  const audit = fileURLToPath(new URL('./check-orphan-tests.mjs', import.meta.url));
  if (!existsSync(audit)) return [];
  try {
    return createRequire(import.meta.url)(audit).auditOrphanTests({ root }).covered.map(entry => entry.file);
  } catch (error) {
    console.warn(`Source consumer search skipped: ${String(error?.message ?? error).split('\n')[0]}`);
    return [];
  }
}

// String literals outside comments. A template literal counts only without
// placeholders: a computed path is unknown. Regex literals are not recognized: a
// quote or '//' inside one can hide the strings after it on that line or until the
// next matching quote. That only loses consumers (a false negative, left to CI);
// it never selects a test that does not load the path.
function* stringLiterals(source) {
  for (const { 0: token, index } of source.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\.|[^`\\])*`/g)) {
    if (token[0] !== '/' && !(token[0] === '`' && token.includes('${'))) yield { value: token.slice(1, -1), index };
  }
}

// The call a string is passed to: resolve(root, 'x') gives resolve, new URL('x', base)
// gives URL. A string in an array, an object, a comparison or an assignment is data.
function calleeOf(source, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0 && index - i <= 400; i--) {
    const ch = source[i];
    if (')]}'.includes(ch)) depth++;
    else if ('([{'.includes(ch) && depth) depth--;
    else if (ch === '(') return source.slice(Math.max(0, i - 80), i).match(/([\w$]+)\s*$/)?.[1] ?? '';
    else if ('[{;'.includes(ch) || (ch === '=' && !depth)) return '';
  }
  return '';
}
const pathLoaders = new Set(['import', 'require', 'resolve', 'join', 'read', 'readdir', 'load', 'compile', 'transform',
  'tsx', 'jsx', 'url', 'source', 'module', 'file', 'path', 'stat', 'exists']);
const loadsPath = name => (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? []).some(word => pathLoaders.has(word.toLowerCase()));

// Registered tests in another folder or under another name that load a changed
// source by path, e.g. client/admin/lib/*.test.mjs compiling
// new URL('../components/studio/x.tsx', import.meta.url). Only for sources that
// got no test above; static text, nothing is evaluated.
// Exact: a './' or '../' string resolved from the test's folder, or the path from
// the repository root passed to a loader (import, require, resolve, join, readFile,
// compile, URL, ...; checked by calleeOf/loadsPath), with or without extension.
// Only without an exact name, and only passed to a loader: a trailing part of at
// least two segments ('components/x.tsx', 'ui/kit'), or a hyphenated file name
// with or without extension (tsx('dealer-directory'),
// 'dealer-directory.tsx'). Path lists in classification tests and single words
// such as 'dialog', 'page.tsx' or 'room.mjs' are data or name another file.
// Manifests and lockfiles never search.
function sourceConsumerTests(paths, root) {
  paths = paths.filter(path => !manifestOrLock.test(path));
  if (!paths.length || paths.length > SOURCE_CONSUMER_SEARCH_LIMIT) return [];
  const targets = paths.map(path => {
    const stemPath = path.replace(/\.[^./]+$/, ''), stem = basename(stemPath);
    const trailing = [path, stemPath].flatMap(key => key.split('/').map((_, i, parts) => parts.slice(i).join('/')).slice(1, -1));
    if (/^[\w.]+(?:[-_][\w.]+)+$/.test(stem)) trailing.push(stem, basename(path));
    return { path, exact: new Set([path, stemPath]), loose: new Set(trailing), stem,
      exactTests: new Set(), looseTests: new Set() };
  });
  for (const file of registeredTests(root)) {
    let source;
    try { source = readFileSync(resolve(root, file), 'utf8'); } catch { continue; }
    // Every rule ends in the file name, so only tests containing it are parsed.
    const relevant = targets.filter(target => target.path !== file && source.includes(target.stem));
    if (!relevant.length) continue;
    for (const { value, index } of stringLiterals(source)) {
      if (!value || value.startsWith('/') || /[\s\\?#*]/.test(value)) continue;
      const relative = /^\.\.?\//.test(value);
      if (!relative && value.startsWith('.')) continue;
      const named = relative ? posix.normalize(posix.join(posix.dirname(file), value)) : value;
      let loader;
      const loaded = () => loader ??= loadsPath(calleeOf(source, index));
      for (const target of relevant) {
        if (relative ? target.exact.has(named) : target.exact.has(value) && loaded()) target.exactTests.add(file);
        else if (!relative && target.loose.has(value) && loaded()) target.looseTests.add(file);
      }
    }
  }
  const tests = new Set();
  for (const { exactTests, looseTests } of targets) {
    const found = exactTests.size ? exactTests : looseTests;
    if (found.size <= SOURCE_CONSUMER_LIMIT) for (const test of found) tests.add(test);
  }
  return [...tests];
}

export function focusedTests(changes, root = repositoryRoot) {
  const selected = new Set();
  const withoutOwnTests = [];
  const rootTests = rootTestFiles(root);
  const studioTests = changes.some(({ path }) => path.startsWith('apps/admin/')) ? rootTestFiles(root, 'apps/admin/test') : [];
  let own = 0;
  const add = path => { if (existsSync(resolve(root, path))) { selected.add(path); own++; } };
  for (const { path } of changes) {
    // Only repository-relative paths, never options or traversal from a diff.
    if (path.startsWith('-') || path.startsWith('/') || path.includes('\\') || path.split('/').some(part => ['', '.', '..'].includes(part))) {
      throw Error('Invalid changed path');
    }
    own = 0;
    if (!path.split('/').some(part => ['fixtures', '__fixtures__'].includes(part))
      && /(?:\.test\.[cm]?js$|^test\/.+\.mjs$|^apps\/[^/]+\/test\/[^/]+\.mjs$)/.test(path)) add(path);
    // Moved shared contracts keep their existing behavioral regression suites.
    const registryTests = {
      'runtime-catalog': ['test/media/runtime-media-catalog.mjs'],
      'runtime-object-contract': ['test/media/runtime-object-retirement.mjs','test/media/runtime-media-import.mjs'],
      'runtime-object-lifecycle': ['test/media/runtime-object-retirement.mjs','test/operators/operator-store.mjs'],
      'registry-core': ['apps/admin/test/media/registry/video-registry.test.mjs', 'apps/admin/test/media/registry/blob-source-routing.test.mjs'],
      'registry-reader': ['apps/admin/test/media/registry/neon-video-registry.test.mjs'],
      'blob-reader': ['apps/admin/test/media/registry/cloud-media-store.test.mjs'],
      'private-media-contract': ['apps/admin/test/media/registry/cloud-media-store.test.mjs'],
      'video-manifest': ['test/media/runtime-media-catalog.mjs'],
      'storage-contract': ['test/storage/studio-repository.mjs'],
      'video-dealer-registration': ['apps/admin/test/dealers/dealer-video-registration.test.mjs'],
    };
    if (path.startsWith('packages/studio-registry/server/')) {
      for (const candidate of registryTests[basename(path, '.mjs')] ?? []) add(candidate);
    }
    if (path === 'ops/neon-studio/runtime-object-retirement.mjs') {
      add('test/media/runtime-retirement-runner.mjs');add('test/media/runtime-speech-provenance.mjs');
    }
    if (path === 'ops/neon-studio/runtime-speech-provenance.mjs' || path === 'test/fixtures/runtime-speech-provenance-sql-checks.mjs') add('test/media/runtime-speech-provenance.mjs');
    const stem = basename(path).replace(/\.[^.]+$/, '');
    const directory = dirname(path).replaceAll('\\', '/');
    for (const candidate of [
      `${directory}/${stem}.test.mjs`, `${directory}/${stem}.test.js`,
      `${directory}/test/${stem}.test.mjs`, `${directory}/test/${stem}.mjs`,
      ...rootTests.filter(test => basename(test) === `${stem}.mjs`),
      ...(path.startsWith('apps/admin/') ? studioTests.filter(test => basename(test) === `${stem}.test.mjs`) : []),
      ...(path.startsWith('apps/admin/lib/') ? [`apps/admin/test${directory.slice('apps/admin/lib'.length)}/${stem}.test.mjs`] : []),
      ...(path.startsWith('apps/') ? [`${path.split('/').slice(0, 2).join('/')}/test/${stem}.mjs`] : []),
    ]) add(candidate);
    // Shared CI actions and the ffmpeg installer are read or executed by the same delivery tests.
    if (/^(?:\.githooks\/|\.github\/(?:workflows|actions)\/|tools\/ci-install-ffmpeg\.sh$|tools\/(?:precommit-checks|ci-changes|documentation-paths|check-push-target|push-github-work|main-checkout|worktree-deps)\.mjs$)/.test(path)) {
      for (const file of ['test/delivery/precommit-checks.mjs', 'test/delivery/precommit-ledger.mjs', 'test/delivery/ci-changes.mjs', 'test/delivery/github-workflow.mjs']) add(file);
    }
    if (path === '.githooks/pre-commit-full') add('test/delivery/regression-group.mjs');
    // One toolchain matrix: manifests, lockfiles, npm settings, Node images, workflows and START-HERE.
    if (/(?:^|\/)(?:package(?:-lock)?\.json|\.npmrc|Dockerfile[^/]*)$|^\.github\/workflows\/|^START-HERE\.md$/.test(path)) add('test/delivery/toolchain-versions.mjs');
    // Every tool that reads the repository policy: merge guard, pre-push/delivery, security status and inbox.
    if (path === 'tools/repository-policy.json') {
      for (const file of ['test/delivery/merge-pr.mjs', 'test/delivery/github-workflow.mjs', 'test/delivery/security-status.mjs',
        'test/delivery/gitguardian-read.mjs', 'test/delivery/inbox.mjs']) add(file);
    }
    // The circulation's registries are read by their checks.
    if (path === 'tools/test-locks-exceptions.json') add('test/delivery/check-test-locks.mjs');
    if (path === 'tools/kretslopp-policy.json') add('test/delivery/check-all.mjs');
    // The circulation's one file reader and its consumers.
    if (path === 'tools/repository-files.mjs') for (const file of ['test/delivery/repository-files.mjs', 'test/delivery/check-terminology.mjs', 'test/delivery/check-test-locks.mjs']) add(file);
    if (!own && consumerSource.test(path) && !isDocumentationPath(path)) withoutOwnTests.push(path);
  }
  for (const path of fixtureConsumerTests(changes, root, rootTests)) selected.add(path);
  for (const path of sourceConsumerTests(withoutOwnTests, root)) selected.add(path);
  return [...selected].sort();
}

// The file as checked out now locks a worker image digest, or the image ledger names it as a user.
const imageLockText = 'moving-gpu-worker@sha256:';
function touchesImageLock(root, path) {
  const read = file => { try { return readFileSync(resolve(root, file), 'utf8'); } catch { return ''; } };
  return read('docs/operations/images.json').includes(JSON.stringify(path)) || read(path).includes(imageLockText);
}

// committed: plan for a committed range instead of the index: PR_DIFF (--pr-diff), or [base, head] from
// the pre-push verification of commits that were never checked.
export function checkPlan(mode, { changes = [], root = repositoryRoot, testWorkers = 4, committed = false, range = PR_DIFF } = {}) {
  if (mode === 'full') return [['sh', '.githooks/pre-commit-full']];
  if (!['documentation', 'focused'].includes(mode)) throw Error('Unknown verification mode');
  if (!Number.isInteger(testWorkers) || testWorkers < 1 || testWorkers > 4) throw Error('Focused test workers must be an integer from 1 to 4');
  const tests = focusedTests(changes, root);
  const commands = [committed ? ['git', 'diff', '--check', ...range] : ['git', 'diff', '--cached', '--check']];
  // Repo growth (files over 1 MiB, new media binaries) on the staged diff only.
  if (changes.length && existsSync(resolve(root, 'tools/check-repo-limits.mjs'))) {
    commands.push([process.execPath, 'tools/check-repo-limits.mjs', ...(committed ? ['--tree', range[1], '--changed-since', range[0]] : ['--cached'])]);
  }
  if (mode === 'focused' && changesTestRegistration(changes) && existsSync(resolve(root, 'tools/check-orphan-tests.mjs'))) {
    commands.push([process.execPath, 'tools/check-orphan-tests.mjs', ...(committed ? [] : ['--cached'])]);
  }
  // A deleted code target or renamed heading can break an otherwise unchanged guide.
  if (changes.length && existsSync(resolve(root, 'tools/check-documentation.mjs'))) {
    commands.push([process.execPath, 'tools/check-documentation.mjs', ...(committed ? [] : ['--cached'])]);
  }
  for (const { status, path } of changes) {
    if (status === 'D' || !existsSync(resolve(root, path))) continue;
    if (/\.[cm]?js$/.test(path)) commands.push([process.execPath, '--check', path]);
    if (/\.json$/.test(path)) commands.push([process.execPath, '-e',
      "JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'))", path]);
  }
  // The environment guard (registry reads and hard-coded names) runs for the registry and
  // its tool, and in focused mode for every changed non-documentation file: any of them
  // can reintroduce a read of a fixed name.
  if (existsSync(resolve(root, 'tools/check-environment-variables.mjs')) && changes.some(({path}) =>
    /^(?:docs\/environment-variables\.json|tools\/check-environment-variables\.mjs)$/.test(path)
    || (mode === 'focused' && !isDocumentationPath(path)))) {
    commands.push([process.execPath, 'tools/check-environment-variables.mjs']);
  }
  // The GHCR image ledger (docs/operations/IMAGES.md) runs for its tool, data file and page, and in focused mode for a
  // changed file that locks a worker image or is named in the ledger (a removed lock leaves a stale entry).
  if (existsSync(resolve(root, 'tools/image-inventory.mjs')) && changes.some(({path}) =>
    /^(?:docs\/operations\/(?:images\.json|IMAGES\.md)|tools\/image-inventory\.mjs)$/.test(path)
    || (mode === 'focused' && !isDocumentationPath(path) && touchesImageLock(root, path)))) {
    commands.push([process.execPath, 'tools/image-inventory.mjs', '--check']);
  }
  // Admin's import graph may not reach a package import outside apps/admin (Vercel installs only Admin's
  // packages): any Admin source, any module Admin can reach outside it, or the check itself.
  if (existsSync(resolve(root, 'tools/check-admin-imports.mjs')) && changes.some(({path}) =>
    /^(?:apps\/admin\/(?:app|lib|components|client)\/.+\.[cm]?[jt]sx?|(?:services|packages|ops)\/.+\.[cm]?[jt]s|tools\/check-admin-imports\.mjs)$/.test(path)
    && !/\.(?:test|spec)\.[^.]+$/.test(path))) {
    commands.push([process.execPath, 'tools/check-admin-imports.mjs']);
  }
  if (changes.some(({path}) => /^apps\/web\/.+\.[cm]?[jt]sx?$/.test(path))) {
    commands.push([process.execPath, 'apps/web/node_modules/typescript/bin/tsc',
      '--project', 'apps/web/tsconfig.json', '--noEmit', '--incremental', 'false']);
  }
  if (tests.length) commands.push([process.execPath, '--test', `--test-concurrency=${testWorkers}`, ...tests]);
  return commands;
}

// ---- Running the checks ---------------------------------------------------------------------------
//
// Every check only reads, so independent checks run side by side: the test run and the type check start
// first, the rest share the remaining slots. Each check prints one line when it ends; output is shown only
// for checks that failed, followed by why and the exact command to run it again. Every check always runs
// to the end: one commit attempt shows every failure.

const INDEX_READERS = new Set(['tools/check-repo-limits.mjs', 'tools/check-documentation.mjs', 'tools/check-orphan-tests.mjs']);
const heavy = ([, first]) => first === '--test' || /typescript\/bin\/tsc$/.test(first ?? '');
const DETAIL_LINES = 150;

export const defaultConcurrency = () => Math.max(2, Math.min(4, Math.floor(availableParallelism() / 2)));

function spawnCheck(command, args, options) {
  // The spec reporter names the failing tests at the end; TAP (the piped default) does not summarise.
  const argv = command === process.execPath && args[0] === '--test' && !args.some(arg => arg.startsWith('--test-reporter'))
    ? ['--test', '--test-reporter=spec', ...args.slice(1)] : args;
  return new Promise(done => {
    let output = '', child;
    try { child = spawn(command, argv, { ...options, stdio: options.stdio ?? ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (error) { done({ error }); return; }
    child.stdout?.on('data', chunk => { output += chunk; });
    child.stderr?.on('data', chunk => { output += chunk; });
    child.on('error', error => done({ error, output }));
    child.on('close', (status, signal) => done({ status, signal, output }));
  });
}

function details(text) {
  const all = String(text ?? '').replaceAll('\r\n', '\n').trimEnd();
  const failing = all.lastIndexOf('✖ failing tests:');
  const lines = (failing >= 0 ? all.slice(failing) : all).split('\n');
  return lines.length > DETAIL_LINES ? [`… (${lines.length - DETAIL_LINES} rader tidigare)`, ...lines.slice(-DETAIL_LINES)] : lines;
}

const seconds = ms => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

export async function runChecks(commands, { cwd = repositoryRoot, run = spawnCheck, concurrency = defaultConcurrency(), log = stdout,
  stream = false } = {}) {
  const started = Date.now();
  const order = commands.map((command, index) => ({ command, index })).sort((a, b) => Number(heavy(b.command)) - Number(heavy(a.command)));
  const results = new Array(commands.length);
  let next = 0;
  const worker = async () => {
    while (next < order.length) {
      const { command: [command, ...args], index } = order[next++];
      const env = isolatedGitEnvironment();
      // Index readers keep the commit's own index (for example git commit --only); other checks stay isolated.
      const readsIndex = args.includes('--cached') && (command === 'git' || INDEX_READERS.has(args[0]));
      if (readsIndex && process.env.GIT_INDEX_FILE) env.GIT_INDEX_FILE = process.env.GIT_INDEX_FILE;
      const begin = Date.now();
      let result;
      try { result = await run(command, args, { cwd, env, ...(stream ? { stdio: 'inherit' } : {}) }); }
      catch (error) { result = { error }; }
      const failed = Boolean(result?.error) || result?.status !== 0;
      results[index] = { ...result, failed, ms: Date.now() - begin };
      const { name } = describeCheck(commands[index]);
      log(`${failed ? 'FEL' : 'ok '}  ${seconds(results[index].ms).padStart(7)}  ${name}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(stream ? 1 : concurrency, commands.length)) }, worker));
  const failures = results.map((result, index) => ({ result, command: commands[index] })).filter(item => item.result.failed);
  for (const { result, command } of failures) {
    const { name, why } = describeCheck(command);
    log('', `--- FEL: ${name} ---`);
    if (!stream) for (const line of details(result.output ?? `${result.stdout ?? ''}${result.stderr ?? ''}`)) if (line) log(line);
    if (result.error) log(`Kunde inte starta: ${result.error.message}`);
    else if (result.signal) log(`Avbruten av ${result.signal}`);
    log(`Varför: ${why}.`, `Kör om: ${commandLine(command)}`);
  }
  if (commands.length) log(failures.length
    ? `${failures.length} av ${commands.length} kontroller föll (${seconds(Date.now() - started)}).`
    : `Alla ${commands.length} kontroller godkända på ${seconds(Date.now() - started)}.`);
  if (!failures.length) return 0;
  const status = failures.find(item => Number.isInteger(item.result.status) && item.result.status > 0)?.result.status;
  return status ?? 1;
}

// ---- Paths that are never committed ---------------------------------------------------------------

// A name a broken shell line leaves behind, e.g. `console.log(p.number` or `>` (same rule as clean-worktrees).
export const SHELL_FRAGMENT = /[()"'|<>;&`$]/;
const SESSION_FILE = /^(?:rollout-.+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
const shellQuote = value => `'${String(value).replaceAll("'", "'\\''")}'`;

// Added or changed paths that must never be committed. sizeOf(path) gives the committed size of a candidate
// stray file (called only for names with shell characters). check-repo-limits covers size and media; this
// covers what may not be in Git at all. Deleting such a path is always allowed.
export function forbiddenPaths(changes, { sizeOf = () => null } = {}) {
  const problems = [];
  for (const { status, path } of changes) {
    if (status === 'D') continue;
    const parts = path.split('/'), name = parts.at(-1);
    let why = null;
    if (parts.includes('scoutgaming-recovery')) why = 'återställningsmappen ligger bredvid repot och aldrig i Git (AGENTS.md, Lokala resurser)';
    else if (/^\.env/i.test(name) && name !== '.env.example') why = '.env-filer bär hemligheter och committas aldrig (bara .env.example)';
    else if (parts.some(part => ['.claude', '.codex', '.worktrees'].includes(part)) || SESSION_FILE.test(name)) why = 'sessionsfiler, agenttillstånd och worktrees committas aldrig';
    else if (status === 'A' && SHELL_FRAGMENT.test(name) && sizeOf(path) === 0) why = 'tom fil med skaltecken i namnet, troligen en rest från en trasig skalrad';
    if (why) problems.push({ path, why, fix: `git restore --staged -- ${shellQuote(path)}${why.startsWith('tom fil') ? ` && rm -- ${shellQuote(path)}` : ''}` });
  }
  return problems;
}

// ---- The main checkout stays on main --------------------------------------------------------------

function gitText(root, env, args, input) {
  const result = spawnSync('git', args, { cwd: root, env, encoding: 'utf8', input, maxBuffer: 256 << 20, windowsHide: true });
  return { status: result.error ? null : result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function featurePatternsOf(root) {
  try { return JSON.parse(readFileSync(resolve(root, 'tools/repository-policy.json'), 'utf8')).featureBranches ?? ['jakob/*']; }
  catch { return ['jakob/*']; }
}

// The main checkout is where other agents read code: it stays on main and never switches branch. A commit
// there on a detached HEAD or on a feature branch is refused; main itself (Jakob's admin emergency path,
// push-github-work --admin-main) and other branches (environment branches, other people's clones) are not.
export function mainCheckoutProblem({ linked, branch, patterns = ['jakob/*'] }) {
  if (linked) return null;
  if (!branch) return 'huvudcheckouten har ingen branch (detached HEAD): en commit här hamnar utanför alla brancher';
  if (patterns.some(pattern => pattern.endsWith('/*') && branch.startsWith(pattern.slice(0, -1)))) {
    return `huvudcheckouten står på ${branch}; den ska stå på main, och arbete på ${patterns.join(', ')} görs i en egen worktree under .worktrees/`;
  }
  return null;
}

function checkoutKind(root, env) {
  const dirs = gitText(root, env, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  const [gitDir, commonDir] = dirs.status === 0 ? lines(dirs.stdout) : [];
  const branch = gitText(root, env, ['symbolic-ref', '-q', '--short', 'HEAD']);
  return { gitDir, commonDir, linked: Boolean(gitDir && commonDir) && resolve(gitDir) !== resolve(commonDir),
    branch: branch.status === 0 ? branch.stdout.trim() || null : null };
}

// ---- Ledger of checked trees ----------------------------------------------------------------------
//
// <git-common-dir>/scoutgaming/precommit-ledger, never tracked, one line per passed run:
//   <tree> <base> <mode> <hook> <trusted> <time>
// tree is what the checks approved (the index), base the HEAD they compared against ('-' without HEAD),
// hook a hash of the hook code on disk. trusted is 1 when base itself was checked or is on a remote: then the
// tree is the end of an unbroken chain of checked steps. The pre-commit skips a run whose tree, base, mode
// and hook already passed (the same checks on the same input). The pre-push accepts a new commit whose tree
// has a trusted line; any other commit is checked again before the push or the push is refused. The file is
// a convenience: a missing, damaged or edited ledger only causes checks to run again.

const HOOK_FILES = ['.githooks/pre-commit', '.githooks/pre-push', 'tools/precommit-checks.mjs'];
const OID = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;
const lines = text => String(text).split(/\r?\n/).filter(Boolean);

export function hookHash(root = repositoryRoot) {
  const hash = createHash('sha256');
  for (const file of HOOK_FILES) { hash.update(file); try { hash.update(readFileSync(resolve(root, file))); } catch { hash.update('missing'); } }
  return hash.digest('hex').slice(0, 16);
}

export function ledgerFile(commonDir) { return join(commonDir, 'scoutgaming', 'precommit-ledger'); }

export function readLedger(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { return []; }
  return lines(text).map(line => line.split(' ')).filter(fields => fields.length >= 6 && OID.test(fields[0]))
    .map(([tree, base, mode, hook, trusted, at]) => ({ tree, base, mode, hook, trusted: trusted === '1', at }));
}

export function appendLedger(file, { tree, base, mode, hook, trusted }) {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${tree} ${base || '-'} ${mode} ${hook} ${trusted ? 1 : 0} ${new Date().toISOString()}\n`);
}

// A commit counts as checked when it is on a remote-tracking ref, its tree has a trusted ledger line, or it is
// an automatic merge (the tree an automatic merge of its two parents gives) of checked parents.
export function checkedCommits(git, trustedTrees) {
  const memo = new Map();
  const visit = (sha, depth = 0) => {
    if (memo.has(sha)) return memo.get(sha);
    const info = git(['log', '-1', '--format=%T %P', sha]);
    const [tree, ...parents] = info.status === 0 ? info.stdout.trim().split(' ') : [];
    let checked = Boolean(tree) && (trustedTrees.has(tree) || git(['rev-list', '-n', '1', sha, '--not', '--remotes']).stdout.trim() === '');
    if (!checked && tree && parents.length === 2 && depth < 20 && isAutomaticMerge(git, tree, parents)) checked = parents.every(parent => visit(parent, depth + 1));
    memo.set(sha, checked);
    return checked;
  };
  return visit;
}

function isAutomaticMerge(git, tree, parents) {
  const merged = git(['merge-tree', '--write-tree', '--no-messages', parents[0], parents[1]]);
  return merged.status === 0 && lines(merged.stdout)[0] === tree;
}

// ---- Pre-push: every pushed commit was checked ------------------------------------------------------

// Hook code: a commit that changes it without having been checked cannot be vouched for by running the same
// changed code afterwards, so such a commit is refused rather than checked again.
export const HOOK_PATHS = /^(?:\.githooks\/|tools\/(?:precommit-checks|check-push-target|check-repo-limits|check-orphan-tests|check-documentation|documentation-paths|check-environment-variables|check-admin-imports|image-inventory|worktree-deps|main-checkout|auto-clean)\.mjs$|tools\/(?:repository-policy|repo-limits-allowlist|orphan-tests-exceptions)\.json$)/;

// The commits of a push that were never checked. updates: the pre-push stdin lines.
export function uncheckedCommits(git, updates, trustedTrees) {
  const checked = checkedCommits(git, trustedTrees);
  const refs = [];
  for (const line of lines(updates)) {
    const [, sha, remoteRef, remoteSha] = line.trim().split(/\s+/);
    if (!OID.test(sha ?? '') || /^0+$/.test(sha) || !remoteRef?.startsWith('refs/heads/')) continue;
    const known = OID.test(remoteSha ?? '') && !/^0+$/.test(remoteSha) && git(['cat-file', '-e', `${remoteSha}^{commit}`]).status === 0 ? [remoteSha] : [];
    const listed = git(['rev-list', '--topo-order', '--reverse', '--parents', sha, '--not', '--remotes', ...known]);
    if (listed.status !== 0) { refs.push({ sha, ref: remoteRef, error: `commitsen kunde inte läsas (${(listed.stderr || '').trim().split('\n')[0]})`, unchecked: [] }); continue; }
    const unchecked = [];
    for (const row of lines(listed.stdout)) {
      const [commit, ...parents] = row.split(' ');
      // An automatic merge (main brought in) needs nothing of its own; its parents are judged on their own rows.
      if (parents.length === 2) {
        const tree = git(['rev-parse', `${commit}^{tree}`]).stdout.trim();
        if (trustedTrees.has(tree) || isAutomaticMerge(git, tree, parents)) continue;
      } else if (checked(commit)) continue;
      const subject = git(['log', '-1', '--format=%s', commit]).stdout.trim();
      const touched = lines(git(['diff-tree', '-r', '--no-commit-id', '--name-only', '--no-renames', ...(parents.length ? [parents[0]] : ['--root']), commit]).stdout);
      unchecked.push({ commit, parents, subject, touched });
    }
    refs.push({ sha, ref: remoteRef, unchecked });
  }
  return refs;
}

async function verifyPush({ updates, root = repositoryRoot, log = stdout, error = stderr, run, concurrency }) {
  const env = isolatedGitEnvironment();
  const git = (args, input) => gitText(root, env, args, input);
  const kind = checkoutKind(root, env);
  if (!kind.commonDir) { error('Pushkontroll: git-katalogen kunde inte läsas; pushen nekas.'); return 1; }
  const file = ledgerFile(kind.commonDir);
  const trusted = new Set(readLedger(file).filter(entry => entry.trusted).map(entry => entry.tree));
  const refs = uncheckedCommits(git, updates, trusted);
  const unreadable = refs.filter(ref => ref.error);
  if (unreadable.length) { for (const ref of unreadable) error(`Pushkontroll: ${ref.ref}: ${ref.error}; pushen nekas.`); return 1; }
  const pending = refs.filter(ref => ref.unchecked.length);
  const total = refs.reduce((sum, ref) => sum + ref.unchecked.length, 0);
  if (!pending.length) { log(`Pushkontroll: alla nya commits är kontrollerade av pre-commit (${refs.length} ${refs.length === 1 ? 'referens' : 'referenser'}).`); return 0; }
  const list = items => items.map(item => `  ${item.commit.slice(0, 10)} ${item.subject}`);
  const head = git(['rev-parse', '-q', '--verify', 'HEAD']).stdout.trim();
  const dirty = git(['status', '--porcelain', '--untracked-files=no']).stdout.trim() !== '';
  // An amend compares against the unchecked commit itself and proves nothing about it; a reset to the last
  // checked commit makes the new commit's checks cover every change.
  const advice = ref => [
    'Rätta på ett av sätten (aldrig --no-verify, AGENTS.md):',
    `  - stå på ${ref.sha.slice(0, 10)} med rent arbetsträd och pusha igen: då kör pre-push samma riktade kontroller här`,
    `  - eller gör om dem med hookar: git reset --soft ${(ref.unchecked[0]?.parents[0] ?? '<senast kontrollerade commit>').slice(0, 10)} && git commit`
      + ' (bara toppcommiten: git reset --soft HEAD^ && git commit -C ORIG_HEAD); en amend utan ändring kontrollerar inget nytt'];
  for (const ref of pending) {
    const name = ref.ref.slice(11);
    const hookCommits = ref.unchecked.filter(item => item.touched.some(path => HOOK_PATHS.test(path)));
    if (hookCommits.length) {
      error(`Pushen nekas: ${name} har ${hookCommits.length} okontrollerade commits som ändrar hookkoden; de kan inte kontrolleras med sin egen kod i efterhand.`,
        ...list(hookCommits), ...advice(ref).filter((_, index) => index !== 1));
      return 1;
    }
    // The files the unchecked commits touched, as they are in the pushed tree, against the fork from origin/main.
    ref.fork = git(['merge-base', ref.sha, 'refs/remotes/origin/main']).stdout.trim() || ref.unchecked[0].parents[0] || null;
    const paths = [...new Set(ref.unchecked.flatMap(item => item.touched))];
    const diff = !ref.fork ? null : !paths.length ? { status: 0, stdout: '' } : git(['--literal-pathspecs', '-c', 'diff.relative=false', 'diff', '--name-status', '-z', '--no-renames',
      '--no-ext-diff', '--no-textconv', ref.fork, ref.sha, '--', ...paths]);
    try { ref.changes = diff && diff.status === 0 ? parseStagedChanges(diff.stdout) : null; } catch { ref.changes = null; }
    if (!ref.changes) { error(`Pushen nekas: ändringarna på ${name} kunde inte läsas.`, ...advice(ref)); return 1; }
    const forbidden = forbiddenPaths(ref.changes, { sizeOf: path => { const size = git(['cat-file', '-s', `${ref.sha}:${path}`]); return size.status === 0 ? Number(size.stdout.trim()) : null; } });
    if (forbidden.length) {
      error(`Pushen nekas: okontrollerade commits på ${name} lägger till sökvägar som aldrig får committas:`, ...list(ref.unchecked),
        ...forbidden.map(({ path, why }) => `  ${path}: ${why}.`), ...advice(ref).filter((_, index) => index !== 1));
      return 1;
    }
    if (ref.sha !== head || dirty) {
      error(`Pushen nekas: ${ref.unchecked.length} commits på ${name} har aldrig kontrollerats av pre-commit (troligen --no-verify, rebase eller cherry-pick):`,
        ...list(ref.unchecked), ref.sha !== head ? `HEAD står inte på ${ref.sha.slice(0, 10)}, så de kan inte kontrolleras här.` : 'Arbetsträdet har ändringar, så de kan inte kontrolleras här.', ...advice(ref));
      return 1;
    }
  }
  // Check once per ref, on the pushed tree: ten commits cost one run, and main's own commits brought in by a
  // merge are not run again.
  for (const ref of pending) {
    log(`Pushkontroll: ${ref.unchecked.length} av de nya commitsen på ${ref.ref.slice(11)} har inte kontrollerats av pre-commit:`, ...list(ref.unchecked),
      'Kör samma riktade kontroller på pushens träd nu.');
    const { fork, changes } = ref;
    const mode = verificationMode(changes, { env: {} });
    const commands = checkPlan(mode, { changes, root, committed: true, range: [fork, ref.sha] });
    const status = await runChecks(commands, { cwd: root, run, concurrency, log });
    if (status !== 0) { error(`Pushen nekas: kontrollerna föll för ${ref.ref.slice(11)}. Rätta, committa med hookar och pusha igen.`); return status; }
    const hook = hookHash(root);
    for (const item of ref.unchecked) {
      const tree = git(['rev-parse', `${item.commit}^{tree}`]).stdout.trim();
      if (OID.test(tree)) appendLedger(file, { tree, base: item.parents[0], mode: `push-${mode}`, hook, trusted: true });
    }
  }
  log(`Pushkontroll: ${total} tidigare okontrollerade commits godkända.`);
  return 0;
}

// ---- Entry ----------------------------------------------------------------------------------------

export async function main(args = process.argv.slice(2), { root = repositoryRoot, log = stdout, error = stderr, run, concurrency, stdin = () => readFileSync(0, 'utf8') } = {}) {
  const { forceFull, planOnly, prDiff, push } = parseArgs(args);
  if (push) return verifyPush({ ...push, updates: stdin(), root, log, error, run, concurrency });
  const indexEnv = isolatedGitEnvironment();
  // The invoking Git commit can own a temporary index (for example --only).
  // Keep that exact index only for this hook's own inspection, never its checks.
  if (process.env.GIT_INDEX_FILE) indexEnv.GIT_INDEX_FILE = process.env.GIT_INDEX_FILE;
  const changes = prDiff ? readCommittedChanges(root) : readStagedChanges(root, { env: indexEnv });
  // --pr-diff is the targeted CI path for draft PRs: never the full product there.
  const mode = prDiff ? verificationMode(changes, { env: {} }) : verificationMode(changes, { forceFull });
  // Limit simultaneous disposable servers on constrained local machines.
  // This changes scheduling only: CI/full checks and every test stay intact.
  const workerSetting = mode === 'focused' ? process.env.CROUPIER_PRECOMMIT_TEST_WORKERS : undefined;
  if (workerSetting !== undefined && !['1','2','3','4'].includes(workerSetting)) throw Error('CROUPIER_PRECOMMIT_TEST_WORKERS must be 1, 2, 3 or 4');
  const commands = checkPlan(mode, { changes, root, committed: prDiff, testWorkers: workerSetting === undefined ? 4 : Number(workerSetting) });
  if (planOnly) {
    log(JSON.stringify({ mode, commands }));
    return 0;
  }
  // Paths that never belong in Git, before anything slow runs.
  const sizeOf = path => {
    const size = gitText(root, indexEnv, ['cat-file', '-s', prDiff ? `HEAD:${path}` : `:${path}`]);
    return size.status === 0 ? Number(size.stdout.trim()) : null;
  };
  const forbidden = forbiddenPaths(changes, { sizeOf });
  if (forbidden.length) {
    error(`Commit stoppad: ${forbidden.length} ${forbidden.length === 1 ? 'sökväg' : 'sökvägar'} får aldrig committas.`);
    for (const { path, why, fix } of forbidden) error(`  ${path}: ${why}.`, `    Nästa steg: ${fix}`);
    return 1;
  }
  const local = !prDiff && mode !== 'full' && !process.env.CI && !process.env.GITHUB_ACTIONS;
  const kind = local ? checkoutKind(root, indexEnv) : null;
  if (kind?.linked) {
    // tools/main-checkout.mjs writes this marker when the main checkout leaves main.
    try {
      const moved = JSON.parse(readFileSync(join(kind.commonDir, 'scoutgaming', 'main-checkout.json'), 'utf8'));
      log(`Obs: huvudcheckouten står på ${moved.branch ?? `detached ${String(moved.head).slice(0, 10)}`} sedan ${moved.at}, inte main; kod som läses där kan vara fel version.`);
    } catch {}
  }
  if (kind) {
    const problem = mainCheckoutProblem({ ...kind, patterns: featurePatternsOf(root) });
    if (problem) {
      error(`Commit stoppad: ${problem}.`, `  Nästa steg: git switch main i huvudcheckouten, sedan git worktree add .worktrees/<uppdrag> ${kind.branch ?? '-b jakob/<verktyg>-<uppdrag> origin/main'}`
        + ' och flytta ändringarna dit (git diff --binary HEAD > <fil> här, git apply <fil> där).');
      return 1;
    }
  }
  // The same tree, base, mode and hook code already passed: running again would repeat identical checks.
  let ledger = null;
  if (kind?.commonDir) {
    const tree = gitText(root, indexEnv, ['write-tree']);
    const base = gitText(root, indexEnv, ['rev-parse', '-q', '--verify', 'HEAD^{commit}']);
    if (tree.status === 0 && OID.test(tree.stdout.trim())) {
      ledger = { file: ledgerFile(kind.commonDir), tree: tree.stdout.trim(), base: base.status === 0 ? base.stdout.trim() : '-', mode, hook: hookHash(root) };
      const earlier = readLedger(ledger.file).findLast(entry => entry.tree === ledger.tree && entry.base === ledger.base && entry.mode === mode && entry.hook === ledger.hook);
      if (earlier) {
        log(`Samma staged ändringar mot samma HEAD och samma hookkod godkändes ${earlier.at}: kontrollerna körs inte om (träd ${ledger.tree.slice(0, 10)}).`);
        return 0;
      }
    }
    if (kind.linked && mode === 'focused') await linkDependencies(root, log);
  }
  log(mode === 'full'
    ? 'Full regression: CI eller uttryckligt --full.'
    : prDiff ? `Riktade kontroller (${mode}) på ${PR_DIFF.join('..')}: ändrade filer och deras prov. Full regression körs när PR:en är klar för granskning.`
    : `Lokala kontroller (${mode}): ändrade filer och deras prov. Full regression körs i CI; --full kör den lokalt.`);
  const status = await runChecks(commands, { cwd: root, run, concurrency, log, stream: mode === 'full' });
  if (status !== 0) {
    if (!prDiff) error('Commit stoppad. Rätta felen ovan och committa igen; --no-verify är förbjudet (AGENTS.md).');
    return status;
  }
  if (ledger) {
    const env = indexEnv;
    const git = args2 => gitText(root, env, args2);
    const trusted = ledger.base === '-' || checkedCommits(git, new Set(readLedger(ledger.file).filter(entry => entry.trusted).map(entry => entry.tree)))(ledger.base);
    try { appendLedger(ledger.file, { ...ledger, trusted }); }
    catch (failure) { log(`Obs: liggaren kunde inte skrivas (${failure.code ?? failure.message}); pre-push kontrollerar commiten igen.`); }
    if (!trusted) log(`Obs: HEAD ${ledger.base.slice(0, 10)} har inte kontrollerats av pre-commit (--no-verify, rebase eller cherry-pick); pre-push kontrollerar om de ändringarna före push.`);
  }
  return 0;
}

// Worktrees have no node_modules of their own; tools/worktree-deps.mjs links the main checkout's, recorded so
// that worktree-deps unlink and clean-worktrees remove exactly those links without following them.
async function linkDependencies(root, log) {
  const tool = resolve(root, 'tools/worktree-deps.mjs');
  if (!existsSync(tool)) return;
  const { ensureLinks, describeLinks } = await import(pathToFileURL(tool).href);
  for (const line of describeLinks(ensureLinks({ root }))) log(line);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }, failure => { console.error(failure.message); process.exitCode = 1; });
}
