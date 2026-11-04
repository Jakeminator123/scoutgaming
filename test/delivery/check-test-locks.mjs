import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, checkTestLocks, isTestTreeFile, latestCapabilityVersion, loadExceptions, scanSource, SUITE_REGISTRY_PATH, testCandidates, withoutComments } from '../../tools/check-test-locks.mjs';
import { isolatedGitEnvironment } from '../../tools/precommit-checks.mjs';

const sha256 = '11cd828ab58d55f3e931c8d07b2bcdb52f3280abdf83d9e39963005d73d31a09';
const commit = 'f15b2af16ea7113d451f5c5da14fda031901392a';
const contract = "const contracts = { 1: Object.freeze({ schemaVersion: 1 }), 2: Object.freeze({ schemaVersion: 2 }) };\nconst latest = Object.freeze({ ...contracts[2], schemaVersion: 43 });\n";

test('candidates are what the suite registry runs plus helpers in test directories; declarations and dependencies are not', () => {
  for (const path of ['test/blackjack/core.mjs', 'test/fixtures/layer-media.mjs', 'apps/studio/test/admin/x.test.mjs', 'services/openclaw/lab/test/x.test.mjs', 'ops/cloud/test/version.test.mjs', 'apps/web/test/game-entry.mjs', 'packages/presentation/tests/x.mjs']) {
    assert.equal(isTestTreeFile(path), true, path);
  }
  for (const path of ['apps/studio/components/x.test.mjs', 'test/README.md', 'test/types.d.mts', 'tools/check-test-locks.mjs', 'test/node_modules/x/index.mjs', 'services/game/games/blackjack/core.mjs']) {
    assert.equal(isTestTreeFile(path), false, path);
  }
  // A test beside the code counts once the hook registers it, by the same parser the orphan audit uses.
  // An unquoted ** depends on shell expansion; like the orphan audit, it registers nothing.
  const files = ['apps/web/app/z.test.mjs', 'apps/studio/components/admin/a.test.mjs', 'apps/studio/components/admin/b.mjs', 'services/openclaw/lab/deploy/gateway.test.mjs', 'test/delivery/x.mjs', 'test/fixtures/helper.mjs', 'tools/check-test-locks.mjs', 'docs/a.md'];
  const suite = "run_node_tests contracts admin 'apps/studio/components/**/*.test.mjs' test/delivery/x.mjs\nrun_node_tests contracts deploy services/openclaw/lab/deploy/*.test.mjs\nrun_node_tests contracts shell apps/web/**/*.test.mjs\n";
  assert.deepEqual(testCandidates(files, suite), {
    candidates: ['apps/studio/components/admin/a.test.mjs', 'services/openclaw/lab/deploy/gateway.test.mjs', 'test/delivery/x.mjs', 'test/fixtures/helper.mjs'],
    registered: 3, besideCode: 2,
  });
  assert.deepEqual(testCandidates(files, null).candidates, ['test/delivery/x.mjs', 'test/fixtures/helper.mjs'], 'without the registry only test directories are scanned');
});

test('each category is detected with exact lines, and comments or stand-in values never count', () => {
  const source = [
    `// commit ${commit} adapted from review`, // 1 comment
    `assert.equal(hash, '${sha256}');`, // 2 content-hash
    `const ref = '${commit}';`, // 3 commit-sha
    "const fake = 'a'.repeat(40); const sample = 'ABCDEF0123456789ABCDEF0123456789ABCDEF01';", // 4 synthetic
    "url: 'https://fixture.private.blob.vercel-storage.com/x.mp4'", // 5 synthetic host
    "url: 'https://abc123.public.blob.vercel-storage.com/x.mp4', store: 'store_AqwvebTbBHarOjvG'", // 6 blob-reference x2
    "const path = 'croupier/media/dealers/paow/idle.mp4'; const built = `croupier/media/dealers/${id}/idle.mp4`;", // 7 one blob path
    "test('447 poster laddas', () => assert.equal(result.rowCount, 447));", // 8 content-count x2
    "scope: { environment: 'staging_k06_k07' }, origin: 'https://croupier-v3.onrender.com', other: 'https://isolated.onrender.com'", // 9 environment-id x2
    "test('v39 advertises retirement while v38 keeps its contract', () => negotiate('43'));", // 10 version-gate x2
    "const ipv4 = 'ipv4'; const name = 'v2-table'; const header = { 'X-Presentation-Capability-Version': '41' };", // 11 version-gate x1
  ].join('\n');
  assert.equal(withoutComments(source).split('\n').length, source.split('\n').length);
  const warnings = scanSource('test/x.mjs', source, { latestVersion: 43 });
  assert.deepEqual(warnings.map(item => [item.line, item.category]), [
    [2, 'content-hash'], [3, 'commit-sha'], [6, 'blob-reference'], [6, 'blob-reference'], [7, 'blob-reference'],
    [8, 'content-count'], [8, 'content-count'], [9, 'environment-id'], [9, 'environment-id'], [10, 'version-gate'], [10, 'version-gate'], [11, 'version-gate'],
  ]);
  assert.match(warnings[0].detail, /^SHA-256 11cd828ab58d…/);
  assert.ok(warnings.every(item => !item.detail.includes(sha256)), 'full hashes are not echoed');
  assert.match(warnings.find(item => item.line === 7).detail, /dealers\/paow/);
  assert.match(warnings.find(item => item.line === 10).detail, /pinnar v39; capability-contract är på v43/);
  assert.deepEqual(scanSource('test/x.mjs', "test('v43 is current', () => {});", { latestVersion: 43 }), []);
  assert.match(scanSource('test/x.mjs', "test('v39', () => {});", { latestVersion: null })[0].detail, /kunde inte läsas/);
  assert.equal(latestCapabilityVersion(contract), 43);
  assert.equal(latestCapabilityVersion('nothing'), null);
  assert.deepEqual(Object.keys(CATEGORIES), ['content-hash', 'commit-sha', 'blob-reference', 'content-count', 'environment-id', 'version-gate']);
});

test('the exception registry needs scanned paths, known categories, reasons and a finding to except', () => {
  const candidates = new Set(['test/a.mjs', 'test/b.mjs']);
  const valid = loadExceptions(JSON.stringify([{ path: 'test/a.mjs', categories: ['content-hash'], reason: 'The hash is the contract.' }]), candidates);
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.entries.length, 1);
  const invalid = loadExceptions(JSON.stringify([
    { path: 'test/a.mjs', categories: ['content-hash'], reason: 'x' },
    { path: 'test/a.mjs', categories: ['*'], reason: 'duplicate' },
    { path: 'test/missing.mjs', categories: ['*'], reason: 'not scanned' },
    { path: 'test/b.mjs', categories: ['unknown'], reason: 'bad category' },
    { path: 'test/b.mjs', categories: ['commit-sha'] },
  ]), candidates);
  assert.equal(invalid.entries.length, 1);
  assert.deepEqual(invalid.errors.map(error => error.split(': ')[1]), ['duplicate entry for test/a.mjs', 'test/missing.mjs is not a scanned test file', 'test/b.mjs needs categories from content-hash, commit-sha, blob-reference, content-count, environment-id, version-gate or "*"', 'entry 4 needs path and reason']);
  assert.equal(loadExceptions('not json', candidates).errors.length, 1);
  assert.equal(loadExceptions('{}', candidates).errors.length, 1);
  assert.deepEqual(loadExceptions(null, candidates), { entries: [], errors: [] });
  const files = ['test/a.mjs', 'test/b.mjs', 'packages/presentation/capability-contract.mjs'];
  const read = path => ({ 'test/a.mjs': `const hash = '${sha256}';\n`, 'test/b.mjs': "test('v12 only', () => {});\n" })[path] ?? null;
  const result = checkTestLocks({ files, read, capabilitySource: contract, suiteText: 'run_node_tests contracts x test/a.mjs test/b.mjs\n',
    exceptionsText: JSON.stringify([{ path: 'test/a.mjs', categories: ['content-hash'], reason: 'frozen' }, { path: 'test/b.mjs', categories: ['commit-sha'], reason: 'stale' }]) });
  assert.equal(result.scanned, 2);
  assert.equal(result.capabilityVersion, 43);
  assert.deepEqual(result.warnings.map(item => [item.file, item.category]), [['test/b.mjs', 'version-gate']]);
  assert.equal(result.suppressed, 1);
  assert.deepEqual(result.counts['version-gate'], 1);
  assert.deepEqual(result.errors, ['tools/test-locks-exceptions.json: test/b.mjs no longer has a finding to except; remove the entry']);
  assert.deepEqual([result.registered, result.besideCode], [2, 0]);
  // An unreadable suite registry is a registry error, not a quiet smaller scan.
  const blind = checkTestLocks({ files, read, capabilitySource: contract, exceptionsText: '[]' });
  assert.match(blind.errors[0], new RegExp(`^${SUITE_REGISTRY_PATH.replace(/[.]/g, '\\.')} could not be read`));
});

test('the command scans the tracked tests of the repository it runs in; findings warn, broken registries fail', t => {
  const root = mkdtempSync(join(tmpdir(), 'test-locks-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = isolatedGitEnvironment();
  const git = args => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' });
  git(['init', '-q']);
  const write = (path, content) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content); };
  write('packages/presentation/capability-contract.mjs', contract);
  write('test/locks.mjs', `assert.equal(profile.commit, '${commit}');\ntest('requires v41 before writing', () => {});\n`);
  write('test/untracked.mjs', `const x = '${sha256}';\n`);
  write('apps/studio/components/x.test.mjs', `assert.equal(row.sha, '${sha256}');\n`);
  write('apps/studio/components/y.mjs', `const product = '${sha256}';\n`);
  write('.githooks/pre-commit-full', "run_node_tests contracts studio 'apps/studio/components/**/*.test.mjs'\n");
  write('tools/test-locks-exceptions.json', JSON.stringify([{ path: 'test/locks.mjs', categories: ['commit-sha'], reason: 'The frozen profile is identified by its source commit.' }]));
  git(['add', 'packages', 'test/locks.mjs', 'tools', 'apps', '.githooks']);
  const script = fileURLToPath(new URL('../../tools/check-test-locks.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, env, encoding: 'utf8' });
  const json = run('--json');
  assert.equal(json.status, 0, json.stderr);
  const result = JSON.parse(json.stdout);
  assert.equal(result.scanned, 2, 'the registered test beside the code and the test directory; product code is not scanned');
  assert.deepEqual(result.warnings.map(item => `${item.file}:${item.line} ${item.category}`), ['apps/studio/components/x.test.mjs:1 content-hash', 'test/locks.mjs:2 version-gate']);
  assert.deepEqual([result.registered, result.besideCode], [1, 1]);
  assert.equal(result.suppressed, 1);
  const text = run();
  assert.match(text.stdout, /test\/locks\.mjs:2: \[version-gate\] pinnar v41; capability-contract är på v43/);
  assert.match(text.stdout, /Granskade 2 provfiler \(1 registrerade i \.githooks\/pre-commit-full, varav 1 bredvid koden, plus hjälpfiler i provmappar\)/);
  assert.match(text.stdout, /2 datalås \(content-hash 1, version-gate 1\); 1 registrerade undantag/);
  assert.equal(run('--strict').status, 1);
  assert.equal(run('--bogus').status, 1);
  write('tools/test-locks-exceptions.json', JSON.stringify([{ path: 'test/locks.mjs', categories: ['content-hash'], reason: 'nothing to except' }]));
  const stale = run();
  assert.equal(stale.status, 1, 'an exception without a finding is a registry error');
  assert.match(stale.stderr, /no longer has a finding to except/);
});
