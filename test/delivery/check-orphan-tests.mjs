import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, unlinkSync, renameSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { auditOrphanTests } from '../../tools/check-orphan-tests.mjs';
import { isolatedGitEnvironment } from '../../tools/precommit-checks.mjs';

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'croupier-orphan-audit-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return Object.assign((options = {}) => auditOrphanTests({ root, env: isolatedGitEnvironment(), ...options }), { root });
}

function git(root, args, env = isolatedGitEnvironment(), input) {
  const result = spawnSync('git', args, { cwd: root, env, input, encoding: 'utf8' });
  assert.equal(result.status, 0, result.error?.message || result.stderr);
  return result.stdout;
}

test('discovers uncovered domains without mistaking a direct glob or printed command for recursive coverage', t => {
  const audit = fixture(t, {
    '.githooks/pre-commit-full': 'run_node_tests studio components apps/studio/components/*.test.mjs\n',
    '.github/workflows/check.yml': 'steps:\n  - run: echo node --test packages/ui/filter.test.mjs\n  - run: node --check services/openclaw/lab/deploy/config.test.mjs\n',
    'tools/precommit-checks.mjs': "const unrelated = 'ops/cloud/test/entry.test.mjs';\n",
    'apps/studio/components/view.test.mjs': '',
    'apps/studio/components/nested/access.test.mjs': '',
    'apps/studio/lib/scheduler.test.mjs': '',
    'apps/studio/client/admin/view.test.mjs': '',
    'packages/ui/filter.test.mjs': '',
    'apps/frontend/test/login.mjs': '',
    'services/worker/gateway/test/relay.test.mjs': '',
    'services/openclaw/lab/deploy/config.test.mjs': '',
    'ops/cloud/test/entry.test.mjs': '',
    'packages/ui/view.test.mjs': '',
    'apps/frontend/.next/server/test/generated.mjs': '',
    'apps/frontend/node_modules/dependency/test/foreign.mjs': '',
    'apps/frontend/data/test/private.mjs': '',
    'services/worker/vendor/test/dependency.mjs': '',
    'test/fixtures/helper.mjs': '',
  });
  const result = audit();
  assert.equal(result.files.length, 10);
  assert.deepEqual(result.covered.map(item => item.file), ['apps/studio/components/view.test.mjs']);
  assert.equal(result.covered[0].kind, 'full-regression');
  assert.deepEqual(result.orphans, [
    'apps/frontend/test/login.mjs', 'apps/studio/client/admin/view.test.mjs', 'apps/studio/components/nested/access.test.mjs', 'apps/studio/lib/scheduler.test.mjs',
    'ops/cloud/test/entry.test.mjs', 'packages/ui/filter.test.mjs', 'packages/ui/view.test.mjs', 'services/openclaw/lab/deploy/config.test.mjs',
    'services/worker/gateway/test/relay.test.mjs',
  ]);
});

test('follows the invoked package test in its own directory and keeps manual helpers explicit', t => {
  const audit = fixture(t, {
    '.github/workflows/check.yml': 'steps:\n  - run: npm --prefix services/worker/gateway test\n',
    'services/worker/gateway/package.json': JSON.stringify({ scripts: { test: 'node --test test/*.test.mjs' } }),
    'services/worker/gateway/test/relay.test.mjs': '',
    'services/worker/gateway/test/nested/access.test.mjs': '',
    'services/worker/gateway/test/browser-fixture.mjs': '',
    'test/manual.mjs': '',
    'tools/orphan-tests-exceptions.json': JSON.stringify([
      { path: 'services/worker/gateway/test/browser-fixture.mjs', kind: 'helper', reason: 'Manual fixture server.' },
      { path: 'test/manual.mjs', kind: 'opt-in', reason: 'Requires explicitly supplied authoring media.' },
    ]),
  });
  const result = audit();
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.orphans, ['services/worker/gateway/test/nested/access.test.mjs']);
  assert.equal(result.covered[0].file, 'services/worker/gateway/test/relay.test.mjs');
  assert.equal(result.covered[0].kind, 'ci');
  assert.deepEqual(result.exceptions.map(item => item.kind), ['helper', 'opt-in']);
});

test('media feature tests remain discoverable while product bytes, fixtures and junctions stay excluded', t => {
  const audit = fixture(t, {
    '.githooks/pre-commit-full': 'run_node_tests media contract test/media/import.mjs\n',
    'test/media/import.mjs': '',
    'test/media/unregistered.mjs': '',
    'apps/studio/test/media/source.test.mjs': '',
    'test/media/fixtures/helper.mjs': '',
    'test/fixtures/media/helper.mjs': '',
    'apps/studio/media/asset.test.mjs': '',
    'outside/foreign.mjs': '',
  });
  const link = join(audit.root, 'test/media/linked');
  symlinkSync(join(audit.root, 'outside'), link, process.platform === 'win32' ? 'junction' : 'dir');
  try {
    const result = audit();
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.files, ['apps/studio/test/media/source.test.mjs', 'test/media/import.mjs', 'test/media/unregistered.mjs']);
    assert.deepEqual(result.covered.map(row => row.file), ['test/media/import.mjs']);
    assert.deepEqual(result.orphans, ['apps/studio/test/media/source.test.mjs', 'test/media/unregistered.mjs']);
  } finally { unlinkSync(link); }
});

test('quoted recursive globs agree with actual Node discovery at zero, one and several directory levels', t => {
  const included = ['test/root.test.mjs', 'test/dealers/lifecycle.test.mjs', 'test/dealers/import/ownership.test.mjs',
    'components/root.test.mjs', 'components/dealers/panel.test.mjs'];
  const source = "import test from 'node:test'; test('discovered', () => {});\n";
  const audit = fixture(t, {
    '.githooks/pre-commit-full': 'run_node_tests studio tests "apps/studio/test/**/*.test.mjs" "apps/studio/components/**/*.test.mjs"\n',
    'apps/studio/package.json': JSON.stringify({ scripts: { test: 'node --test --test-concurrency=4 "test/**/*.test.mjs" "components/**/*.test.mjs"' } }),
    ...Object.fromEntries(included.map(path => [`apps/studio/${path}`, source])),
    'apps/studio/test/fixtures/helper.mjs': "throw Error('helpers are not test entries');\n",
    'apps/studio/lib/outside.test.mjs': '',
  });
  const result = audit();
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.covered.map(item => item.file), included.map(path => `apps/studio/${path}`).sort());
  assert.ok(result.covered.every(item => item.kind === 'full-regression'));
  assert.deepEqual(result.orphans, ['apps/studio/lib/outside.test.mjs']);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const execution = spawnSync(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=tap',
    'test/**/*.test.mjs', 'components/**/*.test.mjs'], { cwd: join(audit.root, 'apps/studio'), env, encoding: 'utf8' });
  assert.equal(execution.status, 0, execution.stderr || execution.stdout);
  assert.match(execution.stdout, /# tests 5\b/);
});

test('npm passes quoted recursive globs to Node while unquoted shell globs stay unverified', t => {
  const audit = fixture(t, {
    '.github/workflows/check.yml': 'steps:\n  - run: npm --prefix apps/studio test\n  - run: node --test apps/studio/components/**/*.test.mjs\n',
    'apps/studio/package.json': JSON.stringify({ scripts: { test: "node --test 'test/**/*.test.mjs'" } }),
    'apps/studio/test/root.test.mjs': '',
    'apps/studio/test/dealers/nested.test.mjs': '',
    'apps/studio/components/nested/view.test.mjs': '',
  });
  const result = audit();
  assert.deepEqual(result.covered.map(item => item.file), ['apps/studio/test/dealers/nested.test.mjs', 'apps/studio/test/root.test.mjs']);
  assert.ok(result.covered.every(item => item.kind === 'ci'));
  assert.deepEqual(result.orphans, ['apps/studio/components/nested/view.test.mjs']);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /unsupported recursive glob/);
});

test('the removed top-level lab/ is no longer a coverage root', t => {
  // lab/ moved to apps/studio in 2026-10; a leftover registration under it is not judged as a test path.
  const audit = fixture(t, {
    '.githooks/pre-commit-full': 'run_node_tests studio lab lab/components/view.test.mjs\nrun_node_tests studio app apps/studio/test/*.test.mjs\n',
    'apps/studio/test/view.test.mjs': '',
  });
  const result = audit();
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.covered.map(item => item.pattern), ['apps/studio/test/*.test.mjs']);
});

test('unknown recursive globs and invalid or stale classifications cannot produce a clean audit', t => {
  const audit = fixture(t, {
    '.githooks/pre-commit-full': 'run_node_tests studio components apps/studio/components/**/*.test.mjs\n',
    'apps/studio/components/view.test.mjs': '',
    'apps/studio/components/nested/access.test.mjs': '',
    'tools/orphan-tests-exceptions.json': JSON.stringify([
      { path: 'apps/studio/components/*.test.mjs', kind: 'opt-in', reason: 'Broad exclusions must fail.' },
      { path: 'test/deleted.mjs', kind: 'opt-in', reason: 'Stale entry must fail.' },
      { path: 'apps/studio/components/view.test.mjs', kind: 'covered', reason: 'Cannot assert runner coverage in an exception.' },
    ]),
  });
  const result = audit();
  assert.equal(result.covered.length, 0);
  assert.deepEqual(result.orphans, ['apps/studio/components/nested/access.test.mjs', 'apps/studio/components/view.test.mjs']);
  assert.ok(result.errors.some(error => error.includes('unsupported recursive glob')));
  assert.ok(result.errors.some(error => error.includes('invalid path')));
  assert.ok(result.errors.some(error => error.includes('is not a discovered test file')));
  assert.ok(result.errors.some(error => error.includes('needs kind helper or opt-in')));
});

test('reports Python separately without treating zero JavaScript orphans as Python coverage', t => {
  const audit = fixture(t, {
    'services/worker/tests/test_stream.py': '',
    'services/worker/tests/helper.py': '',
    'services/worker/.venv/tests/test_foreign.py': '',
    '.github/workflows/check.yml': 'steps:\n  - run: python -m unittest discover -s services/worker/tests -v\n',
  });
  const result = audit();
  assert.deepEqual(result.orphans, []);
  assert.deepEqual(result.python.files, ['services/worker/tests/test_stream.py']);
  assert.equal(result.python.coverage, 'not-evaluated');
});

test('a moved or deleted explicit test fails until its runner is updated or retired', t => {
  const runner = '.githooks/pre-commit-full';
  const audit = fixture(t, {
    [runner]: 'run_node_tests contracts checks test/old.mjs\n',
    'test/old.mjs': '',
  });
  assert.deepEqual(audit().errors, []);
  renameSync(join(audit.root, 'test/old.mjs'), join(audit.root, 'test/new.mjs'));
  assert.deepEqual(audit().errors, [`${runner}: registered test file is missing: test/old.mjs`]);
  assert.deepEqual(audit().orphans, ['test/new.mjs']);
  writeFileSync(join(audit.root, runner), 'run_node_tests contracts checks test/new.mjs\n');
  assert.deepEqual(audit().errors, []);
  assert.deepEqual(audit().orphans, []);
  unlinkSync(join(audit.root, 'test/new.mjs'));
  assert.deepEqual(audit().errors, [`${runner}: registered test file is missing: test/new.mjs`]);
  writeFileSync(join(audit.root, runner), '');
  assert.deepEqual(audit().errors, []);
});

test('known package globs must match a file but opt-in/helper classifications remain valid', t => {
  const audit = fixture(t, {
    '.github/workflows/check.yml': 'steps:\n  - run: npm --prefix services/worker test\n',
    'services/worker/package.json': JSON.stringify({ scripts: { test: 'node --test "test/**/*.test.mjs" test/direct.mjs' } }),
    'services/worker/test/unit.test.mjs': '',
    'services/worker/test/direct.mjs': '',
    'test/manual.mjs': '',
    'tools/orphan-tests-exceptions.json': JSON.stringify([{ path: 'test/manual.mjs', kind: 'opt-in', reason: 'Requires manually supplied media.' }]),
  });
  assert.deepEqual(audit().errors, []);
  assert.deepEqual(audit().orphans, []);
  unlinkSync(join(audit.root, 'services/worker/test/unit.test.mjs'));
  unlinkSync(join(audit.root, 'services/worker/test/direct.mjs'));
  assert.deepEqual(audit().errors, [
    '.github/workflows/check.yml: test glob has no matches: services/worker/test/**/*.test.mjs',
    '.github/workflows/check.yml: registered test file is missing: services/worker/test/direct.mjs',
  ]);
});

test('explicit test commands check nonstandard filenames without auditing ordinary build commands', t => {
  const audit = fixture(t, {
    '.github/workflows/check.yml': 'steps:\n  - run: node apps/worker/generated.mjs\n  - run: node --test apps/worker/checks.mjs\n',
    'apps/worker/checks.mjs': '',
  });
  assert.deepEqual(audit().errors, []);
  unlinkSync(join(audit.root, 'apps/worker/checks.mjs'));
  assert.deepEqual(audit().errors, ['.github/workflows/check.yml: registered test file is missing: apps/worker/checks.mjs']);
});

test('--cached judges staged paths, runner contents and exceptions despite unstaged repairs', t => {
  const runner = '.githooks/pre-commit-full';
  const audit = fixture(t, {
    [runner]: 'run_node_tests contracts checks test/old.mjs\n',
    'test/old.mjs': '',
    'test/manual.mjs': '',
    'tools/orphan-tests-exceptions.json': JSON.stringify([{ path: 'test/manual.mjs', kind: 'helper', reason: 'Manual fixture server.' }]),
    'tools/check-orphan-tests.mjs': readFileSync(new URL('../../tools/check-orphan-tests.mjs', import.meta.url)),
  });
  const root = audit.root;
  const cached = () => audit({ cached: true });
  git(root, ['init', '-q']);
  git(root, ['add', '-A']);
  assert.deepEqual(cached().errors, []);
  renameSync(join(root, 'test/old.mjs'), join(root, 'test/new.mjs'));
  git(root, ['add', '-A', '--', 'test']);
  writeFileSync(join(root, runner), 'run_node_tests contracts checks test/new.mjs\n');
  assert.deepEqual(audit().errors, [], 'unstaged runner repair makes only the working tree valid');
  assert.deepEqual(cached().errors, [`${runner}: registered test file is missing: test/old.mjs`]);
  assert.deepEqual(cached().orphans, ['test/new.mjs']);
  const runCli = () => spawnSync(process.execPath, ['tools/check-orphan-tests.mjs', '--cached'], {
    cwd: root, env: isolatedGitEnvironment(), encoding: 'utf8',
  });
  const failed = runCli();
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /registered test file is missing: test\/old\.mjs/);
  git(root, ['add', '--', runner]);
  writeFileSync(join(root, runner), 'node --test test/unstaged.mjs\n');
  writeFileSync(join(root, 'test/unstaged.mjs'), '');
  unlinkSync(join(root, 'test/new.mjs'));
  assert.deepEqual(cached().errors, []);
  assert.deepEqual(cached().orphans, [], 'untracked tests and unstaged deletions do not affect the index');
  assert.equal(runCli().status, 0);
  git(root, ['rm', '--cached', '-f', '--', 'test/manual.mjs']);
  writeFileSync(join(root, 'tools/orphan-tests-exceptions.json'), '[]');
  assert.ok(cached().errors.some(error => error.includes('test/manual.mjs is not a discovered test file')),
    'a working-tree helper cannot hide its staged deletion and unstaged exception repair');
  git(root, ['add', '--', 'tools/orphan-tests-exceptions.json']);
  assert.deepEqual(cached().errors, [], 'retiring the helper classification in the same index is valid');
});

test('cached package scripts and supported globs use the index, including a temporary commit index', t => {
  const audit = fixture(t, {
    '.github/workflows/check.yml': 'steps:\n  - run: npm --prefix apps/studio test\n',
    'apps/studio/package.json': JSON.stringify({ scripts: { test: 'node --test "test/**/*.test.mjs"' } }),
    'apps/studio/test/unit.test.mjs': '',
    'apps/studio/test/media/import.test.mjs': '',
    'apps/studio/test/fixtures/helper.mjs': '',
    'apps/studio/media/generated.test.mjs': '',
  });
  const root = audit.root;
  git(root, ['init', '-q']);
  git(root, ['add', '-A']);
  assert.deepEqual(audit({ cached: true }).files, audit().files, 'index discovery preserves filesystem exclusions');
  writeFileSync(join(root, 'apps/studio/package.json'), JSON.stringify({ scripts: { test: 'node --test test/not-staged.test.mjs' } }));
  assert.deepEqual(audit({ cached: true }).errors, [], 'package script comes from its staged blob');
  const env = { ...isolatedGitEnvironment(), GIT_INDEX_FILE: join(root, '.git', 'commit-index') };
  git(root, ['add', '--', '.github/workflows/check.yml', 'apps/studio/package.json'], env);
  const result = audit({ cached: true, env });
  assert.ok(result.errors.some(error => error.includes('registered test file is missing: apps/studio/test/not-staged.test.mjs')));
  assert.deepEqual(result.files, [], 'the default index does not fill gaps in a temporary commit index');
  assert.deepEqual(audit({ cached: true }).errors, [], 'the default index is unchanged');
  assert.throws(() => audit({ root: join(root, 'not-a-repository'), cached: true }), /Cannot inspect test registrations in index/);
});

for (const temporaryIndex of [false, true]) {
  test(`cached discovery excludes intent-to-add but keeps staged empty files (${temporaryIndex ? 'temporary' : 'default'} index)`, t => {
    const runner = '.githooks/pre-commit-full';
    const stagedName = process.platform === 'win32' ? 'test/staged name.mjs' : 'test/staged\tname\n.mjs';
    const pendingName = process.platform === 'win32' ? 'test/pending name.mjs' : 'test/pending\tname\n.mjs';
    const audit = fixture(t, {
      [runner]: 'node --test test/pending.mjs test/pending-empty.mjs test/empty.mjs\n',
      'test/pending.mjs': "throw Error('not staged');\n",
      'test/pending-empty.mjs': '',
      'test/empty.mjs': '',
      [stagedName]: '',
      [pendingName]: '',
    });
    const root = audit.root;
    git(root, ['init', '-q']);
    const indexPath = join(root, '.git', temporaryIndex ? 'commit-index' : 'index');
    const env = { ...isolatedGitEnvironment(), ...(temporaryIndex ? { GIT_INDEX_FILE: indexPath } : {}) };
    git(root, ['add', '--', runner, 'test/empty.mjs', stagedName], env);
    git(root, ['add', '-N', '--', 'test/pending.mjs', 'test/pending-empty.mjs', pendingName], env);
    unlinkSync(join(root, pendingName));
    const indexBefore = readFileSync(indexPath);
    const result = audit({ cached: true, env });
    assert.deepEqual(result.files, ['test/empty.mjs', stagedName].sort());
    assert.deepEqual(result.errors, [
      `${runner}: registered test file is missing: test/pending.mjs`,
      `${runner}: registered test file is missing: test/pending-empty.mjs`,
    ]);
    assert.deepEqual(result.orphans, [stagedName], 'intent-to-add never creates a covered or orphan test');
    assert.deepEqual(readFileSync(indexPath), indexBefore, 'the audit does not write or refresh the index');
    const tree = git(root, ['write-tree'], env).trim();
    const committedTests = git(root, ['ls-tree', '-r', '--name-only', '-z', tree], env)
      .split('\0').filter(path => path.startsWith('test/')).sort();
    assert.deepEqual(result.files, committedTests, 'discovery agrees with the actual commit tree');
    git(root, ['add', '--', 'test/pending.mjs', 'test/pending-empty.mjs'], env);
    const staged = audit({ cached: true, env });
    assert.deepEqual(staged.errors, [], 'actually staging the files satisfies the runner');
    assert.deepEqual(staged.files, [...committedTests, 'test/pending.mjs', 'test/pending-empty.mjs'].sort());
    assert.deepEqual(staged.orphans, [stagedName]);
  });
}

test('unmerged index entries and non-regular runner files fail closed', t => {
  const audit = fixture(t, {});
  git(audit.root, ['init', '-q']);
  const oid = git(audit.root, ['hash-object', '-w', '--stdin'], undefined, '').trim();
  git(audit.root, ['update-index', '--index-info'], undefined, `100644 ${oid} 1\ttest/conflict.mjs\n`);
  assert.throws(() => audit({ cached: true }), /invalid or unmerged entry/);
  git(audit.root, ['read-tree', '--empty']);
  git(audit.root, ['update-index', '--add', '--cacheinfo', `120000,${oid},.github/workflows/check.yml`]);
  assert.throws(() => audit({ cached: true }), /runner input is not a regular file in index/);
});
