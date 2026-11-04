import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const testExtensions = new Set(['.mjs', '.js', '.cjs', '.ts', '.mts', '.cts']);
const discoveryRoots = ['test', 'apps/studio/test', 'apps/studio/components', 'apps/studio/lib', 'apps/studio/client', 'packages', 'ops', 'apps', 'services'];
const coverageRoots = /^(?:test|ops|apps|services|packages)\//;
const skippedDirectories = new Set(['node_modules', '.git', '.next', '.nuxt', '.cache', '.turbo', 'coverage',
  'playwright-report', 'test-results', '__pycache__', '.venv', '.lipsync-venv', 'vendor', 'arkiv',
  'data', 'media', 'staging', 'fixtures', '__fixtures__']);

// Files under a fixtures directory are helpers imported by tests, not test files.
function isTestFile(rel) {
  const parts = rel.split('/');
  if (parts.includes('fixtures') || parts.includes('__fixtures__')) return false;
  const name = parts[parts.length - 1];
  const dot = name.lastIndexOf('.');
  const extensionOk = dot > 0 && testExtensions.has(name.slice(dot));
  if (extensionOk && /\.(?:test|spec)\.[^.]+$/.test(name)) return true;
  if (!parts.slice(0, -1).some(part => part === 'test' || part === 'tests')) return false;
  return extensionOk;
}

function toRel(abs, root) {
  return relative(root, abs).split('\\').join('/');
}

function walk(absDir, out, root) {
  if (!existsSync(absDir)) return;
  const inTestTree = toRel(absDir, root).split('/').some(part => part === 'test' || part === 'tests');
  for (const entry of readdirSync(absDir, { withFileTypes: true })) {
    // Product media bytes stay outside discovery; a media feature inside a test
    // tree contains executable tests. Fixture folders remain excluded above it.
    const mediaTests = inTestTree && entry.name === 'media';
    if ((skippedDirectories.has(entry.name) && !mediaTests) || entry.name.startsWith('.')) continue;
    const abs = join(absDir, entry.name);
    // Dirent symlinks/junctions are not followed into another checkout or private data.
    if (entry.isDirectory()) walk(abs, out, root);
    else if (entry.isFile()) out.push(toRel(abs, root));
  }
}

function collectTree(relDir, root) {
  const found = [];
  walk(join(root, relDir), found, root);
  return found;
}

function indexSource(root, env) {
  const git = (args, input) => {
    const result = spawnSync('git', args, { cwd: root, env, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (result.error || result.status !== 0) {
      throw Error('Cannot inspect test registrations in index: ' + (result.error?.message || result.stderr || result.signal || result.status));
    }
    return result.stdout;
  };
  const entries = new Map();
  for (const entry of git(['ls-files', '--stage', '-z']).split('\0').filter(Boolean)) {
    const match = entry.match(/^(\d{6}) ([a-f0-9]{40,64}) ([0-3])\t([\s\S]+)$/);
    if (!match || match[3] !== '0') throw Error('Cannot inspect test registrations in index: invalid or unmerged entry');
    entries.set(match[4], { mode: match[1], oid: match[2] });
  }
  // ls-files includes intent-to-add entries, whose empty blob is also valid for
  // actually staged empty files. Diffing against Git's empty tree inventories
  // only the commit contents, without writing a tree or requiring an existing HEAD.
  const emptyTree = git(['hash-object', '-t', 'tree', '--stdin'], '').trim();
  const committedPaths = new Set(git(['diff', '--cached', '--name-only', '--no-renames', '--no-ext-diff',
    '--ita-invisible-in-index', '-z', emptyTree, '--']).split('\0').filter(Boolean));
  for (const path of entries.keys()) if (!committedPaths.has(path)) entries.delete(path);
  const regularFiles = [...entries].filter(([, entry]) => /^100(?:644|755)$/.test(entry.mode)).map(([path]) => path);
  const texts = new Map();
  return {
    hasFile: path => /^100(?:644|755)$/.test(entries.get(path)?.mode ?? ''),
    read(path) {
      const entry = entries.get(path);
      if (!entry) return null;
      if (!/^100(?:644|755)$/.test(entry.mode)) throw Error(`${path}: runner input is not a regular file in index`);
      if (!texts.has(entry.oid)) texts.set(entry.oid, git(['cat-file', 'blob', entry.oid]));
      return texts.get(entry.oid);
    },
    workflows: [...entries.keys()].filter(path => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)),
    files: regularFiles.filter(file => discoveryRoots.some(directory => {
      if (!file.startsWith(`${directory}/`)) return false;
      const parts = file.slice(directory.length + 1).split('/');
      // Match walk's exclusions without consulting the working tree or following links.
      return parts.every((part, index) => !part.startsWith('.') && (!skippedDirectories.has(part)
        || (part === 'media' && `${directory}/${parts.slice(0, index).join('/')}`.split('/').some(name => name === 'test' || name === 'tests'))));
    })),
  };
}

function workingSource(root) {
  const workflowDir = join(root, '.github/workflows');
  return {
    hasFile: path => existsSync(join(root, path)) && lstatSync(join(root, path)).isFile(),
    read: path => existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null,
    workflows: existsSync(workflowDir) ? readdirSync(workflowDir).filter(name => /\.ya?ml$/.test(name)).map(name => `.github/workflows/${name}`) : [],
    files: [...new Set(discoveryRoots.flatMap(directory => collectTree(directory, root)))],
  };
}

function isPathArg(token) {
  if (!token || token.startsWith('-') || /[$={}\s]/.test(token) || token.includes('..')) return false;
  const bare = token.replaceAll('*', 'x').replaceAll('?', 'x');
  return /^(?:[\w.+@-]+\/)*[\w.+@-]+\.(?:mjs|js|cjs|ts|mts|cts)$/.test(bare);
}

function withCwd(token, cwd) {
  const clean = token.replace(/^\.\//, '').replaceAll('\\', '/');
  if (!cwd || cwd === '.') return clean;
  const base = cwd.replace(/\/$/, '').replaceAll('\\', '/');
  if (clean === base || clean.startsWith(`${base}/`)) return clean;
  return `${base}/${clean}`;
}

function tokenize(command) {
  const argv = [], literalGlobs = new Set();
  let current = '';
  let quote = '';
  let unquotedGlob = false;
  const push = () => {
    if (current) {
      if (!unquotedGlob && /[*?]/.test(current)) literalGlobs.add(argv.length);
      argv.push(current);
    }
    current = '';
    unquotedGlob = false;
  };
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = '';
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      push();
      continue;
    }
    if (ch === '*' || ch === '?') unquotedGlob = true;
    current += ch;
  }
  push();
  return { argv, literalGlobs };
}

function splitShell(line) {
  const parts = [];
  let current = '';
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '#') break;
    if (ch === ';' || (ch === '&' && line[i + 1] === '&') || (ch === '|' && line[i + 1] === '|')) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      if (ch !== ';') i += 1;
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function shellLines(text) {
  const lines = [];
  let pending = '';
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!pending && (line === '' || line.startsWith('#'))) continue;
    if (!pending) {
      const run = line.match(/^(?:-\s+)?run:\s*(.*)$/);
      if (run) line = run[1].trim();
    }
    if (line === '|' || line === '|-' || line === '|+' || line === '>' || line === '>-' || line === '>+') continue;
    if (line.endsWith('\\')) {
      pending = `${pending} ${line.slice(0, -1)}`.trim();
      continue;
    }
    const combined = `${pending} ${line}`.trim();
    pending = '';
    if (combined) lines.push(combined);
  }
  return lines;
}

function npmPrefix(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--prefix' && argv[i + 1]) return argv[i + 1];
    if (argv[i].startsWith('--prefix=')) return argv[i].slice('--prefix='.length);
  }
  return '';
}

function npmRunsTest(argv) {
  const start = argv.indexOf('npm');
  if (start < 0) return false;
  const filtered = [];
  for (let i = start + 1; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--prefix') {
      i += 1;
      continue;
    }
    if (token.startsWith('--prefix=') || token.startsWith('-')) continue;
    filtered.push(token);
  }
  return filtered[0] === 'test' || (filtered[0] === 'run' && filtered[1] === 'test');
}

function readTestScript(prefix, read) {
  const pkgPath = prefix && prefix !== '.'
    ? posix.join(prefix.replaceAll('\\', '/'), 'package.json')
    : 'package.json';
  const text = read(pkgPath);
  if (text === null) return null;
  const pkg = JSON.parse(text);
  const script = pkg.scripts && pkg.scripts.test;
  return typeof script === 'string' ? script : null;
}

function commandPatterns({ argv, literalGlobs }, cwd, followNpm, read) {
  if (argv.length === 0) return [];
  if (followNpm && argv[0] === 'npm' && npmRunsTest(argv)) {
    const prefix = npmPrefix(argv) || cwd || '.';
    const script = readTestScript(prefix, read);
    if (!script) return [];
    const patterns = [];
    for (const part of splitShell(script)) {
      patterns.push(...commandPatterns(tokenize(part), prefix, false, read));
    }
    return patterns;
  }
  // Only executable commands, never an echoed command or an arbitrary source string.
  const nodeAt = argv[0] === 'node' || argv[0] === 'run_node_tests' ? 0
    : argv[0] === 'run_check' && argv[4] === 'node' ? 4 : -1;
  if (nodeAt < 0) return [];
  const rest = argv.slice(nodeAt + 1);
  if (rest.some(token => ['--check', '-c', '--eval', '-e', '--print', '-p'].includes(token))) return [];
  const selected = [];
  const testCommand = argv[nodeAt] === 'run_node_tests' || rest.includes('--test');
  if (testCommand) {
    for (let index = nodeAt + 1; index < argv.length; index++) {
      const token = argv[index];
      if (isPathArg(token)) selected.push({ token, literalGlob: literalGlobs.has(index) });
    }
  } else {
    const file = rest.find(token => !token.startsWith('-') && isPathArg(token));
    if (file) selected.push({ token: file, literalGlob: false });
  }
  return selected.map(({ token, literalGlob }) => ({ pattern: withCwd(token, cwd), literalGlob, testCommand }))
    .filter(item => coverageRoots.test(item.pattern));
}

function patternsFromShell(text, cwd, followNpm, read) {
  const patterns = [];
  for (const line of shellLines(text)) {
    for (const part of splitShell(line)) {
      patterns.push(...commandPatterns(tokenize(part), cwd, followNpm, read));
    }
  }
  return patterns;
}

// The files a runner text registers as tests (run_node_tests, node --test), with the
// same parser and the same rule as the orphan audit (an unquoted ** depends on shell
// expansion and registers nothing); tools/check-test-locks.mjs reads the hook this way.
export function registeredTestFiles(text, files) {
  const patterns = patternsFromShell(String(text ?? ''), '', false, () => null).filter(item => item.testCommand && !(item.pattern.includes('**') && !item.literalGlob));
  return files.filter(file => patterns.some(item => patternHits(item, file)));
}

function loadRunnerPatterns({ read, workflows }) {
  const found = [];
  const add = (runner, patterns) => {
    for (const pattern of patterns) found.push({ runner, ...pattern });
  };
  for (const runner of workflows) add(runner, patternsFromShell(read(runner), '', true, read));
  for (const name of ['pre-commit', 'pre-commit-full']) {
    const rel = `.githooks/${name}`;
    const text = read(rel);
    if (text !== null) add(rel, patternsFromShell(text, '', true, read));
  }
  for (const prefix of ['.', 'apps/studio']) {
    const script = readTestScript(prefix, read);
    if (!script) continue;
    const runner = prefix === '.' ? 'package.json' : 'apps/studio/package.json';
    add(runner, patternsFromShell(script, prefix === '.' ? '' : prefix, false, read));
  }
  return found;
}

function patternHits(pattern, file) {
  return /[*?]/.test(pattern.pattern) ? posix.matchesGlob(file, pattern.pattern) : pattern.pattern === file;
}

function loadExceptions(read) {
  const rel = 'tools/orphan-tests-exceptions.json';
  const text = read(rel);
  if (text === null) return { entries: [], errors: [] };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { entries: [], errors: [`${rel}: ${error.message}`] };
  }
  if (!Array.isArray(parsed)) {
    return { entries: [], errors: [`${rel} must be a list of { "path", "kind", "reason" }`] };
  }
  const entries = [];
  const errors = [];
  parsed.forEach((entry, index) => {
    if (!entry || typeof entry.path !== 'string' || !entry.path.trim()
      || typeof entry.reason !== 'string' || !entry.reason.trim()) {
      errors.push(`${rel}: entry ${index} needs path and reason`);
      return;
    }
    const path = entry.path.trim();
    if (path.startsWith('/') || path.includes('\\') || path.split('/').includes('..') || /[*?\[\]]/.test(path)) {
      errors.push(`${rel}: invalid path ${path}`);
      return;
    }
    if (!['helper', 'opt-in'].includes(entry.kind)) {
      errors.push(`${rel}: ${path} needs kind helper or opt-in`);
      return;
    }
    if (entries.some(item => item.path === path)) {
      errors.push(`${rel}: duplicate classification for ${path}`);
      return;
    }
    entries.push({ path, kind: entry.kind, reason: entry.reason.trim() });
  });
  return { entries, errors };
}

export function auditOrphanTests({ root = repositoryRoot, cached = false, env = process.env } = {}) {
  const source = cached ? indexSource(root, env) : workingSource(root);
  const items = loadRunnerPatterns(source);
  // Quoted globs reach Node unchanged. Unquoted ** depends on shell expansion.
  const unsupported = items.filter(item => item.pattern.includes('**') && !item.literalGlob);
  const patterns = items.filter(item => !unsupported.includes(item));
  const files = source.files.sort();
  const unique = files.filter(isTestFile);
  const pythonFiles = files.filter(file => file.startsWith('services/') && /\/tests?\/test_[^/]+\.py$/.test(file));
  const { entries, errors } = loadExceptions(source.read);
  for (const item of unsupported) errors.push(`${item.runner}: unsupported recursive glob ${item.pattern}; coverage needs an explicit runner pattern`);
  // Reverse the same known registrations, not arbitrary executable source paths.
  // Supported globs use the existing discovery scope, not a general shell resolver.
  for (const item of patterns.filter(item => item.testCommand || isTestFile(item.pattern))) {
    const glob = /[*?]/.test(item.pattern);
    if (!(glob ? files.some(file => patternHits(item, file)) : source.hasFile(item.pattern))) {
      errors.push(`${item.runner}: ${glob ? 'test glob has no matches' : 'registered test file is missing'}: ${item.pattern}`);
    }
  }
  const known = new Set(unique);
  for (const entry of entries) {
    if (!known.has(entry.path)) errors.push(`tools/orphan-tests-exceptions.json: ${entry.path} is not a discovered test file`);
  }
  const excepted = new Set(entries.map(entry => entry.path));
  const orphans = [];
  const covered = [];
  for (const file of unique) {
    const matches = patterns.filter(item => patternHits(item, file));
    const hit = matches.find(item => item.runner === '.githooks/pre-commit-full') || matches[0];
    if (hit) covered.push({ file, runner: hit.runner, pattern: hit.pattern,
      kind: hit.runner === '.githooks/pre-commit-full' ? 'full-regression'
        : hit.runner.startsWith('.github/workflows/') ? 'ci' : 'package-or-local' });
    else if (!excepted.has(file)) orphans.push(file);
  }
  return { files: unique, orphans, covered, exceptions: entries, errors,
    python: { files: pythonFiles, coverage: 'not-evaluated',
      note: 'Limited to discovered test_*.py files in test/ or tests/ directories under services/. '
        + 'Python tests elsewhere are not inventoried; Python runner coverage is outside this JavaScript audit.' } };
}

function main(args = process.argv.slice(2)) {
  if (args.some(arg => arg !== '--cached')) throw Error('Usage: node tools/check-orphan-tests.mjs [--cached]');
  const result = auditOrphanTests({ cached: args.includes('--cached') });
  for (const error of result.errors) console.error(error);
  if (result.orphans.length > 0) {
    console.error('Orphan JavaScript/TypeScript tests:');
    for (const file of result.orphans) console.error(file);
  } else if (result.errors.length === 0) {
    console.log(`Checked ${result.files.length} JavaScript/TypeScript test candidates. Orphans: 0. Explicit helper/opt-in classifications: ${result.exceptions.length}.`);
  }
  console.log(`Separate Python inventory under services/: ${result.python.files.length} matching test files. ${result.python.note}`);
  return result.orphans.length > 0 || result.errors.length > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
