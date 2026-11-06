import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ALLOWLIST, MAX_FILE_BYTES, allowlistErrors, checkRepoLimits, inspectChanges, inspectCi, inspectPush, inspectTree, parseArgs,
} from '../../tools/check-repo-limits.mjs';
import { appendLedger, ledgerFile } from '../../tools/precommit-checks.mjs';

const entry = (path, maxBytes, reason = 'fixture') => ({ path, maxBytes, reason });
const big = MAX_FILE_BYTES + 10;
const errorsFor = (files, allowlist = [], complete = false) => checkRepoLimits({ files, allowlist, complete }).join('\n');

test('files over 1 MB need an exact, shrinking allowlist entry', () => {
  assert.equal(errorsFor([{ path: 'a.bin', bytes: big }], [entry('a.bin', big)], true), '');
  assert.match(errorsFor([{ path: 'tools/data.json', bytes: big }]), /tools\/data\.json: 1\.00 MB, över gränsen 1 MB och utan undantag\./);
  assert.match(errorsFor([{ path: 'apps/web/public/hero.png', bytes: big }]), /Lägg mediet i Blob via Admin; Git lagrar inte media/);
  assert.match(errorsFor([{ path: 'a.bin', bytes: big + 1 }], [entry('a.bin', big)]), /a\.bin: växer från \d+ till \d+ byte/);
  assert.match(errorsFor([{ path: 'a.bin', bytes: big - 1 }], [entry('a.bin', big)]), /har krympt till \d+ byte; sänk maxBytes/);
  assert.match(errorsFor([{ path: 'a.bin', bytes: 10 }], [entry('a.bin', big)]), /under gränsen 1 MB; ta bort posten/);
  assert.match(errorsFor([{ path: 'a.bin', bytes: null }], [entry('a.bin', big)]), /a\.bin: finns inte längre; ta bort posten/);
  assert.match(errorsFor([], [entry('a.bin', big)], true), /a\.bin: finns inte i trädet; ta bort posten/);
  assert.equal(errorsFor([], [entry('a.bin', big)], false), '', 'a partial diff only judges the entries it inspected');
  assert.equal(errorsFor([{ path: 'small.bin', bytes: MAX_FILE_BYTES }]), '', 'exactly 1 MB is allowed');
});

test('allowlist must be sorted, unique, exact and above the limit', () => {
  assert.deepEqual(allowlistErrors([entry('a', big), entry('b', big)]), []);
  assert.match(allowlistErrors([entry('b', big), entry('a', big)]).join('\n'), /sorterade/);
  assert.match(allowlistErrors([entry('a', big), entry('a', big)]).join('\n'), /bara finnas en gång/);
  assert.match(allowlistErrors([entry('a', MAX_FILE_BYTES)]).join('\n'), /inte är över gränsen/);
  for (const bad of [{ path: 'a', maxBytes: big }, { ...entry('a', big), extra: 1 }, entry('a', '2000000'), entry('a', big, ' '), entry('../a', big), entry('/a', big), null])
    assert.match(allowlistErrors([bad]).join('\n'), /post 0 ska ha exakt path, maxBytes/);
  assert.match(allowlistErrors({}).join('\n'), /ska vara en lista/);
});

test('media binaries: no additions, no growth, moves and shrinking allowed', () => {
  assert.match(errorsFor([{ path: 'media/dealers/x/clip.png', bytes: 100, added: true }]), /ny binär under media\/\. Lägg mediet i Blob via Admin; Git lagrar inte media\./);
  assert.match(errorsFor([{ path: 'media/x/data.bin', bytes: 100, added: true, binary: true }]), /ny binär under media/);
  for (const ext of ['jpg', 'JPEG', 'webp', 'gif', 'mp4', 'mov', 'webm', 'wav', 'mp3', 'm4a', 'ogg', 'flac'])
    assert.match(errorsFor([{ path: `media/x/a.${ext}`, bytes: 1, added: true }]), /ny binär/, ext);
  assert.equal(errorsFor([{ path: 'media/layout.json', bytes: 100, added: true }]), '', 'text under media/ is not media');
  assert.equal(errorsFor([{ path: 'media/x/clip.mp4', bytes: 100, added: true, moved: true }]), '', 'an existing blob may move');
  assert.match(errorsFor([{ path: 'media/x/clip.mp4', bytes: 101, baseBytes: 100 }]), /växer från 100 till 101 byte/);
  assert.equal(errorsFor([{ path: 'media/x/clip.mp4', bytes: 99, baseBytes: 100 }]), '');
  assert.equal(errorsFor([{ path: 'apps/web/public/new.png', bytes: 100, added: true, binary: true }]), '', 'the media rule is limited to media/');
});

test('documents use the general file limit and exact allowlist', () => {
  for (const path of ['docs/NEXT-AGENT.md', 'docs/data.json']) {
    assert.equal(errorsFor([{ path, bytes: 256 * 1024 }]), '');
    assert.equal(errorsFor([{ path, bytes: MAX_FILE_BYTES }]), '');
    assert.match(errorsFor([{ path, bytes: big }]), /över gränsen 1 MB och utan undantag/);
    assert.equal(errorsFor([{ path, bytes: big }], [entry(path, big)]), '');
    assert.match(errorsFor([{ path, bytes: big + 1 }], [entry(path, big)]), /växer från/);
  }
});

test('arguments accept only the documented modes', () => {
  assert.deepEqual(parseArgs([]), { tree: 'HEAD' });
  assert.deepEqual(parseArgs(['--cached']), { cached: true });
  assert.deepEqual(parseArgs(['--push', 'origin', 'https://github.com/fixture/repo.git']), { push: true, remote: 'https://github.com/fixture/repo.git' });
  assert.deepEqual(parseArgs(['--tree', 'HEAD', '--changed-since', 'HEAD^1']), { tree: 'HEAD', since: 'HEAD^1' });
  for (const bad of [['--tree'], ['--tree', '--cached'], ['--cached', '--tree', 'HEAD'], ['--tree', 'HEAD', '--changed-since'], ['x']]) assert.equal(parseArgs(bad), null);
});

function repository(run) {
  const root = mkdtempSync(join(tmpdir(), 'repo-limits-'));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
  for (const key of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|PREFIX)$/.test(key)) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (path, content) => { mkdirSync(join(root, ...path.split('/').slice(0, -1)), { recursive: true }); writeFileSync(join(root, path), content); };
  const commit = message => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
  const saved = Object.fromEntries(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].map(name => [name, process.env[name]]));
  for (const name of Object.keys(saved)) delete process.env[name];
  try {
    git('init', '-q', '-b', 'main'); git('config', 'user.name', 'CI fixture'); git('config', 'user.email', 'ci@example.invalid');
    git('config', 'core.hooksPath', join(root, 'no-hooks')); git('config', 'core.autocrlf', 'false');
    run({ root, git, put, commit, env });
  } finally {
    for (const [name, value] of Object.entries(saved)) if (value !== undefined) process.env[name] = value;
    rmSync(root, { recursive: true, force: true });
  }
}

const binary = bytes => { const data = Buffer.alloc(bytes, 7); data[0] = 0; return data; };
const check = result => checkRepoLimits(result).join('\n');

test('Git modes: whole tree, staged index and a sparse commit diff all read objects, not the file system', () => {
  repository(({ root, git, put, commit, env }) => {
    put('media/old.mp4', binary(2000)); put('assets/big.bin', binary(big)); put('docs/NEXT-AGENT.md', 'a\n'.repeat(150));
    put(ALLOWLIST, JSON.stringify([entry('assets/big.bin', big)]));
    // A copy of the guard, so the CLI below judges this fixture (it always checks its own repository).
    put('tools/check-repo-limits.mjs', readFileSync(new URL('../../tools/check-repo-limits.mjs', import.meta.url)));
    const base = commit('base');
    assert.equal(check(inspectTree({ cwd: root })), '');

    // Staged: a 2 MB file and a new media image are stopped; unstaged edits are not part of the commit.
    put('tmp/two-mb.bin', binary(2 * MAX_FILE_BYTES)); put('media/new.png', binary(50));
    git('add', 'tmp/two-mb.bin', 'media/new.png');
    put('docs/NEXT-AGENT.md', 'a\n'.repeat(200));
    const staged = check(inspectChanges({ cwd: root }));
    assert.match(staged, /tmp\/two-mb\.bin: 2\.00 MB, över gränsen 1 MB/);
    assert.match(staged, /media\/new\.png: ny binär under media\//);
    assert.doesNotMatch(staged, /NEXT-AGENT/);
    git('add', 'docs/NEXT-AGENT.md');
    assert.doesNotMatch(check(inspectChanges({ cwd: root })), /NEXT-AGENT/, 'line wrapping does not block an otherwise small handoff');
    git('reset', '-q');
    put('docs/NEXT-AGENT.md', 'a\n'.repeat(150)); rmSync(join(root, 'tmp'), { recursive: true }); rmSync(join(root, 'media', 'new.png'));

    // The CLI exits non-zero with the Swedish explanation, and passes a clean index.
    const cli = () => spawnSync(process.execPath, ['tools/check-repo-limits.mjs', '--cached'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(cli().status, 0, cli().stderr);
    put('media/new.webm', binary(10)); git('add', 'media/new.webm');
    const refused = cli();
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /media\/new\.webm: ny binär under media\/\. Lägg mediet i Blob via Admin; Git lagrar inte media\.\r?\n/);
    assert.equal(spawnSync(process.execPath, ['tools/check-repo-limits.mjs', '--tree'], { cwd: root, env, encoding: 'utf8' }).status, 2);
    git('reset', '-q'); rmSync(join(root, 'media', 'new.webm'));

    // Moves keep media; growth and stale entries are caught in the diff.
    mkdirSync(join(root, 'media', 'moved')); git('mv', 'media/old.mp4', 'media/moved/old.mp4');
    assert.equal(check(inspectChanges({ cwd: root })), '');
    commit('move');
    put('media/moved/old.mp4', binary(2001)); put('assets/big.bin', binary(big + 5));
    git('add', '-A');
    const grown = check(inspectChanges({ cwd: root }));
    assert.match(grown, /media\/moved\/old\.mp4: binären under media\/ växer från 2000 till 2001 byte/);
    assert.match(grown, /assets\/big\.bin: växer från/);
    git('reset', '-q', '--hard');

    // An allowlist edit is checked even when its file is not in the diff.
    put(ALLOWLIST, JSON.stringify([entry('assets/big.bin', big + 100)]));
    git('add', '-A');
    assert.match(check(inspectChanges({ cwd: root })), /assets\/big\.bin: har krympt till \d+ byte; sänk maxBytes/);
    put(ALLOWLIST, '[]'); git('add', '-A');
    assert.match(check(inspectChanges({ cwd: root })), /assets\/big\.bin: 1\.00 MB, över gränsen 1 MB och utan undantag/);
    git('reset', '-q', '--hard');

    // CI: a sparse checkout without the changed files still sees the merge diff.
    git('checkout', '-qb', 'feature'); put('media/added.jpg', binary(20)); put('docs/plans/BIG.md', 'x'.repeat(big)); commit('feature');
    git('checkout', '-q', 'main'); git('merge', '-q', '--no-ff', 'feature', '-m', 'fixture merge');
    git('sparse-checkout', 'set', '--no-cone', `/${ALLOWLIST}`);
    assert.throws(() => readFileSync(join(root, 'media', 'added.jpg')), { code: 'ENOENT' });
    const ci = check(inspectChanges({ cwd: root, tree: 'HEAD', base: 'HEAD^1' }));
    assert.match(ci, /media\/added\.jpg: ny binär under media\//);
    assert.match(ci, /docs\/plans\/BIG\.md: 1\.00 MB, över gränsen 1 MB och utan undantag/);
    assert.doesNotMatch(ci, /assets\/big\.bin/, 'unchanged allowlisted files are not fetched or judged');
    assert.equal(check(inspectChanges({ cwd: root, tree: 'HEAD^1', base: base })), '', 'the move-only range is clean');
    assert.match(check(inspectTree({ cwd: root, tree: 'HEAD' })), /BIG\.md/);
  });
});

test('the classifier job runs the exact event guard with its files in the sparse checkout', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const changes = yaml.split('  changes:\n')[1]?.split('  documentation:\n')[0];
  assert.ok(changes);
  const sparse = changes.match(/sparse-checkout: \|\n((?:            [^\n]+\n)+)/)?.[1].split('\n').map(line => line.trim());
  for (const file of ['tools/check-repo-limits.mjs', ALLOWLIST, 'test/delivery/check-repo-limits.mjs',
    '.githooks/pre-commit-full', 'tools/regression-group.mjs']) assert.ok(sparse.includes(file), file);
  assert.match(changes, /sh \.githooks\/pre-commit-full repository\n\s+node tools\/check-repo-limits\.mjs --ci/);
  // The full-hook behavior and test registration are checked by regression-group
  // and check-orphan-tests; this sparse classifier job needs no duplicate registry.
  // The committed allowlist itself is well-formed (sizes are judged by the Git modes above).
  assert.deepEqual(allowlistErrors(JSON.parse(readFileSync(new URL('../../' + ALLOWLIST, import.meta.url), 'utf8'))), []);
});


const zeroOid = '0'.repeat(40);
const pushLine = (head, base, name = 'one', local = `refs/heads/jakob/${name}`) => `${local} ${head} refs/heads/jakob/${name} ${base}\n`;
const pushCheck = (root, head, base, remote) => inspectPush({ cwd: root, updates: pushLine(head, base), remote });
const pushErrors = result => result.errors.join('\n');
const localRemote = ({ root, git }) => {
  const remote = join(root, '.git', 'fixture-remote.git');
  git('init', '-q', '--bare', remote);
  git('push', '-q', remote, 'main');
  return remote;
};

const ciPush = (root, head, base) => inspectCi({ cwd: root,
  env: { GITHUB_EVENT_NAME: 'push', GITHUB_SHA: head, GITHUB_REF: 'refs/heads/main' },
  event: { before: base, after: head, ref: 'refs/heads/main' } });

test('CI checks the complete multi-commit push, including hidden A to B to C allowances', () => {
  repository(({ root, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base');
    put('small.txt', 'small'); const small = commit('small');
    assert.deepEqual(ciPush(root, small, base).errors, []);
    put('large.bin', binary(big)); put(ALLOWLIST, JSON.stringify([entry('large.bin', big)])); const a = commit('A');
    const b = binary(big); b[1] = 8; put('large.bin', b); const bHead = commit('B');
    const c = binary(big); c[1] = 9; put('large.bin', c); const head = commit('C');
    const errors = ciPush(root, head, base).errors.join('\n');
    for (const hidden of [a, bHead]) assert.match(errors, new RegExp(`${hidden}: large\\.bin: stor mellanliggande blob`));
    rmSync(join(root, 'large.bin')); put(ALLOWLIST, '[]'); const deleted = commit('delete');
    assert.match(ciPush(root, deleted, base).errors.join('\n'), /Tillfälliga undantag/);
  });
});

test('CI PR identity and complete ancestry include both side parents and hidden blobs', () => {
  repository(({ root, git, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base');
    git('checkout', '-qb', 'side'); put('large.bin', binary(big)); commit('add');
    rmSync(join(root, 'large.bin')); commit('delete');
    git('checkout', '-qb', 'feature', base); put('small.txt', 'small'); commit('small');
    git('merge', '-q', '--no-ff', 'side', '-m', 'side merge'); const feature = git('rev-parse', 'HEAD');
    git('checkout', '-q', 'main'); put('base.txt', 'base moved'); const movedBase = commit('base moves');
    git('merge', '-q', '--no-ff', 'feature', '-m', 'PR merge'); const head = git('rev-parse', 'HEAD');
    const env = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: head, GITHUB_REF: 'refs/pull/42/merge' };
    const event = { number: 42, pull_request: { base: { sha: movedBase }, head: { sha: feature } } };
    const result = inspectCi({ cwd: root, env, event });
    assert.equal(result.commits, 5);
    assert.match(result.errors.join('\n'), /large\.bin: 1\.00 MB/);
    const staleBase = inspectCi({ cwd: root, env, event: { ...event, pull_request: { ...event.pull_request, base: { sha: base } } } });
    assert.deepEqual(staleBase, result, 'stale event metadata must inspect the same commits and hidden oversized blobs in the actual merge');
    assert.throws(() => inspectCi({ cwd: root, env, event: { ...event, pull_request: { ...event.pull_request, head: { sha: base } } } }), /mergeföräldrarna/);
    assert.throws(() => inspectCi({ cwd: root, env, event: { ...event, pull_request: { ...event.pull_request, base: { sha: '--all' } } } }), /PR-identitet/);
    for (const changed of [{ GITHUB_SHA: base }, { GITHUB_REF: 'refs/pull/41/merge' }, { GITHUB_EVENT_NAME: 'pull_request_target' }]) {
      assert.throws(() => inspectCi({ cwd: root, env: { ...env, ...changed }, event }), /CI-gränser/);
    }
    assert.throws(() => inspectCi({ cwd: root, env, event: { number: 42, pull_request: { base: { sha: movedBase }, head: { sha: '--all' } } } }), /PR-identitet/);
    for (const name of ['schedule', 'workflow_dispatch']) {
      const tree = inspectCi({ cwd: root, env: { GITHUB_EVENT_NAME: name, GITHUB_SHA: head } });
      assert.equal(tree.mode, 'tree'); assert.deepEqual(checkRepoLimits(tree), []);
    }
  });
});

test('CI rejects unknown push bases and mismatched events without guessing an interval', () => {
  repository(({ root, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base'); put('small.txt', 'small'); const head = commit('head');
    const env = { GITHUB_EVENT_NAME: 'push', GITHUB_SHA: head, GITHUB_REF: 'refs/heads/main' };
    const event = { before: base, after: head, ref: 'refs/heads/main' };
    for (const bad of [{ before: zeroOid }, { before: '--all' }, { after: base }, { ref: 'refs/heads/other' }, { created: true }, { deleted: true }]) {
      assert.throws(() => inspectCi({ cwd: root, env, event: { ...event, ...bad } }), /pushintervall/);
    }
    assert.throws(() => ciPush(root, head, 'a'.repeat(40)), /metadata/);
  });
});

test('CI unshallows blob:none history and fetches new blobs without touching old media', () => {
  repository(fixture => {
    const { root, git, put, commit, env } = fixture;
    put('old.bin', binary(big + 100)); put(ALLOWLIST, JSON.stringify([entry('old.bin', big + 100)])); const base = commit('old base');
    const old = git('rev-parse', `${base}:old.bin`);
    put('large.bin', binary(big)); const added = commit('hidden large'); const large = git('rev-parse', `${added}:large.bin`);
    rmSync(join(root, 'large.bin')); commit('delete large'); put('small.txt', 'small'); const head = commit('head');
    const remote = localRemote(fixture);
    git('--git-dir', remote, 'config', 'uploadpack.allowFilter', 'true');
    git('--git-dir', remote, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    const clone = join(root, '.git', 'partial-fixture');
    execFileSync('git', ['clone', '-q', '--branch', 'main', '--no-checkout', '--depth', '2', '--filter=blob:none', pathToFileURL(remote).href, clone], { env, stdio: 'pipe' });
    const local = (...args) => execFileSync('git', args, { cwd: clone, env: { ...env, GIT_NO_LAZY_FETCH: '1' }, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    const missing = object => spawnSync('git', ['cat-file', '-e', object], { cwd: clone, env: { ...env, GIT_NO_LAZY_FETCH: '1' }, stdio: 'pipe' }).status !== 0;
    assert.equal(missing(old), true); assert.equal(missing(large), true);
    const result = ciPush(clone, head, base);
    assert.match(result.errors.join('\n'), /large\.bin: 1\.00 MB/);
    assert.equal(result.commits, 3); assert.equal(local('rev-parse', '--is-shallow-repository'), 'false');
    assert.equal(missing(large), false); assert.equal(missing(old), true, 'unrelated old media must remain absent');
    // A clean exact interval still leaves the old media missing.
    assert.deepEqual(ciPush(clone, head, local('rev-parse', `${head}^`)).errors, []);
    assert.equal(missing(old), true);
    // Retiring an old file must not download its bytes through numstat either.
    rmSync(join(root, 'old.bin')); put(ALLOWLIST, '[]'); const retired = commit('retire old media');
    git('push', '-q', remote, 'main');
    local('fetch', '--filter=blob:none', 'origin', retired); local('update-ref', 'HEAD', retired);
    assert.deepEqual(ciPush(clone, retired, head).errors, []);
    assert.equal(missing(old), true, 'deleting old media must not hydrate it');
    // Incomplete graph and unavailable new bytes fail closed, even in CI mode.
    const unavailable = join(root, '.git', 'unavailable');
    execFileSync('git', ['clone', '-q', '--branch', 'main', '--no-checkout', '--depth', '1', '--filter=blob:none', pathToFileURL(remote).href, unavailable], { env, stdio: 'pipe' });
    execFileSync('git', ['remote', 'set-url', 'origin', join(root, 'missing-remote')], { cwd: unavailable, env, stdio: 'pipe' });
    assert.throws(() => ciPush(unavailable, retired, base));
  });
});

// The changes job checks out two commits sparsely with --filter=blob:none. Nightly and manual
// runs judge the whole tree, so every size needs its blob; one lazy fetch per object timed out.
test('scheduled and manual CI fetch exactly the checked tree in one request from a blob:none clone', () => {
  repository(fixture => {
    const { root, git, put, commit, env } = fixture;
    put('retired.bin', binary(300)); put(ALLOWLIST, '[]'); const old = commit('old');
    const retired = git('rev-parse', `${old}:retired.bin`);
    rmSync(join(root, 'retired.bin'));
    put('large.bin', binary(big)); put(ALLOWLIST, JSON.stringify([entry('large.bin', big)]));
    for (let index = 0; index < 30; index++) put(`docs/file-${index}.md`, `file ${index}\n`);
    const head = commit('head');
    const large = git('rev-parse', `${head}:large.bin`);
    const remote = localRemote(fixture);
    git('--git-dir', remote, 'config', 'uploadpack.allowFilter', 'true');
    git('--git-dir', remote, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    const clone = join(root, '.git', 'nightly-fixture');
    execFileSync('git', ['clone', '-q', '--branch', 'main', '--no-checkout', '--depth', '2', '--filter=blob:none', pathToFileURL(remote).href, clone], { env, stdio: 'pipe' });
    const missing = object => spawnSync('git', ['cat-file', '-e', object], { cwd: clone, env: { ...env, GIT_NO_LAZY_FETCH: '1' }, stdio: 'pipe' }).status !== 0;
    assert.equal(missing(large), true); assert.equal(missing(retired), true);
    // Lazy fetching is off for the whole call, so a per-object path cannot pass this test.
    const saved = process.env.GIT_NO_LAZY_FETCH;
    process.env.GIT_NO_LAZY_FETCH = '1';
    try {
      const first = inspectCi({ cwd: clone, env: { GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: head } });
      assert.equal(first.mode, 'tree'); assert.equal(first.fetched, 32, 'every missing blob of the tree in one request');
      assert.deepEqual(checkRepoLimits(first), []);
      assert.equal(first.files.find(file => file.path === 'large.bin').bytes, big);
      const again = inspectCi({ cwd: clone, env: { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_SHA: head } });
      assert.equal(again.fetched, 0); assert.deepEqual(again.files, first.files);
    } finally {
      if (saved === undefined) delete process.env.GIT_NO_LAZY_FETCH; else process.env.GIT_NO_LAZY_FETCH = saved;
    }
    assert.equal(missing(large), false);
    assert.equal(missing(retired), true, 'history outside the checked tree is never downloaded');
    // An unreachable promisor fails closed instead of stalling.
    const offline = join(root, '.git', 'offline-fixture');
    execFileSync('git', ['clone', '-q', '--branch', 'main', '--no-checkout', '--depth', '1', '--filter=blob:none', pathToFileURL(remote).href, offline], { env, stdio: 'pipe' });
    execFileSync('git', ['remote', 'set-url', 'origin', join(root, 'missing-remote')], { cwd: offline, env, stdio: 'pipe' });
    assert.throws(() => inspectCi({ cwd: offline, env: { GITHUB_EVENT_NAME: 'schedule', GITHUB_SHA: head } }));
  });
});

test('pre-push sees an oversized add then delete, and accepts ordinary small commits', () => {
  repository(({ root, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base');
    put('small.txt', 'small'); const small = commit('small');
    assert.deepEqual(pushCheck(root, small, base).errors, []);
    put('assets/transient.bin', binary(big)); const middle = commit('large intermediate object');
    rmSync(join(root, 'assets', 'transient.bin')); const head = commit('delete large file');
    assert.equal(check(inspectChanges({ cwd: root, tree: head, base })), '', 'a final-tree diff misses the deleted blob');
    const result = pushCheck(root, head, base);
    assert.equal(result.commits, 3);
    assert.match(pushErrors(result), new RegExp(middle));
    assert.match(pushErrors(result), /assets\/transient\.bin: 1\.00 MB, över gränsen/);
  });
});

test('pre-push follows merge parents and ignores local replace objects hiding a large commit', () => {
  repository(({ root, git, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base');
    git('checkout', '-qb', 'side'); put('side.bin', binary(big)); const middle = commit('large side commit');
    rmSync(join(root, 'side.bin')); commit('delete on side');
    git('checkout', '-q', 'main'); put('small.txt', 'small'); commit('main change');
    git('merge', '-q', '--no-ff', 'side', '-m', 'merge side'); const head = git('rev-parse', 'HEAD');
    assert.match(pushErrors(pushCheck(root, head, base)), /side\.bin: 1\.00 MB/);
    const replacement = git('commit-tree', `${base}^{tree}`, '-p', base, '-m', 'hide large tree');
    git('replace', middle, replacement);
    assert.match(pushErrors(pushCheck(root, head, base)), /side\.bin: 1\.00 MB/, 'a local replacement cannot hide objects that Git will push');
  });
});

test('pre-push checks all ref updates and refuses malformed or unavailable bases', () => {
  repository(({ root, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base');
    put('small.txt', 'small'); const small = commit('small');
    put('second.bin', binary(big)); const large = commit('large on second ref');
    const result = inspectPush({ cwd: root, updates: pushLine(small, base) + pushLine(large, small, 'two') });
    assert.equal(result.refs, 2);
    assert.match(pushErrors(result), /second\.bin: 1\.00 MB/);
    assert.throws(() => pushCheck(root, small, '1'.repeat(40)), /saknade basen/);
    assert.throws(() => inspectPush({ cwd: root, updates: 'incomplete' }), /ogiltiga pushreferenser/);
    assert.equal(inspectPush({ cwd: root, updates: pushLine(zeroOid, base) }).commits, 0, 'deletion is left to the ownership guard');
  });
});

test('first push uses advertised reachable main, without scanning its old oversized history', () => {
  repository(fixture => {
    const { root, git, put, commit } = fixture;
    // An intentionally unallowlisted OLD blob is outside the new-object range.
    put('old.bin', binary(big)); put(ALLOWLIST, '[]'); commit('old history');
    rmSync(join(root, 'old.bin')); commit('remote main');
    const remote = localRemote(fixture);
    put('small.txt', 'new small'); const small = commit('first feature push');
    assert.deepEqual(pushCheck(root, small, zeroOid, remote).errors, []);
    assert.throws(() => pushCheck(root, small, zeroOid), /verifierbar fjärrbas/);
    put('new.bin', binary(big)); commit('new intermediate large blob');
    rmSync(join(root, 'new.bin')); const head = commit('delete new blob');
    assert.match(pushErrors(pushCheck(root, head, zeroOid, remote)), /new\.bin: 1\.00 MB/);
    git('update-ref', 'refs/remotes/origin/main', small);
    // A stale tracking ref cannot stand in for an unavailable advertised main.
    const other = join(root, '.git', 'other');
    git('init', '-q', '-b', 'main', other);
    git('-C', other, 'config', 'user.name', 'fixture'); git('-C', other, 'config', 'user.email', 'fixture@example.invalid');
    git('-C', other, 'config', 'core.hooksPath', join(other, 'no-hooks'));
    git('-C', other, 'commit', '-q', '--allow-empty', '-m', 'unrelated remote');
    assert.throws(() => pushCheck(root, head, zeroOid, other), /saknade basen/);
  });
});

test('shallow history and missing new objects stop the push instead of skipping unseen commits', () => {
  repository(fixture => {
    const { root, git, put, commit, env } = fixture;
    put(ALLOWLIST, '[]'); const base = commit('base');
    put('small.txt', 'small'); const head = commit('head');
    const remote = localRemote(fixture), shallow = join(root, '.git', 'shallow-fixture');
    execFileSync('git', ['clone', '-q', '--branch', 'main', '--depth', '1', pathToFileURL(remote).href, shallow], { env, stdio: 'pipe' });
    assert.throws(() => pushCheck(shallow, head, zeroOid, remote), /shallow-historik/);
    const blob = git('rev-parse', `${head}:small.txt`);
    rmSync(join(root, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
    assert.throws(() => pushCheck(root, head, base), /metadata|objektlista/);
  });
});

test('partial-clone-style missing old media is not read to check a new small commit', () => {
  repository(({ root, git, put, commit }) => {
    put('old.bin', binary(big)); put(ALLOWLIST, JSON.stringify([entry('old.bin', big)])); const base = commit('base');
    const oldBlob = git('rev-parse', `${base}:old.bin`);
    put('small.txt', 'small'); const head = commit('small');
    rmSync(join(root, '.git', 'objects', oldBlob.slice(0, 2), oldBlob.slice(2)));
    assert.deepEqual(pushCheck(root, head, base).errors, []);
  });
});

test('pre-push binds large allowances to the final blob, rejecting same-sized A to B to C objects', () => {
  repository(({ root, git, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base');
    put('large.bin', binary(big)); put(ALLOWLIST, JSON.stringify([entry('large.bin', big)])); const a = commit('large A');
    assert.deepEqual(pushCheck(root, a, base).errors, [], 'a single visible large blob remains allowed');
    const bData = binary(big); bData[1] = 8;
    put('large.bin', bData); const b = commit('same-sized B');
    assert.notEqual(git('rev-parse', `${a}:large.bin`), git('rev-parse', `${b}:large.bin`));
    assert.deepEqual(pushCheck(root, b, a).errors, [], 'an already remote A is not a hidden new object');
    const aToB = pushErrors(pushCheck(root, b, base));
    assert.match(aToB, new RegExp(`${a}: large\\.bin: stor mellanliggande blob`));
    const cData = binary(big); cData[1] = 9;
    put('large.bin', cData); const c = commit('same-sized C');
    const aToC = pushErrors(pushCheck(root, c, base));
    for (const hidden of [a, b]) assert.match(aToC, new RegExp(`${hidden}: large\\.bin: stor mellanliggande blob`));
    assert.deepEqual(pushCheck(root, c, b).errors, [], 'the final blob is accepted when earlier objects are already remote');
  });
});

test('pre-push preserves persistent exact allowances and rejects transient or stale allowances', () => {
  repository(({ root, put, commit }) => {
    put(ALLOWLIST, '[]'); const base = commit('base');
    put('large.bin', binary(big)); put(ALLOWLIST, JSON.stringify([entry('large.bin', big)])); const allowed = commit('explicit exception');
    assert.deepEqual(pushCheck(root, allowed, base).errors, [], 'a visible exact exception remains reviewable');
    put('small.txt', 'small'); const small = commit('small');
    assert.deepEqual(pushCheck(root, small, allowed).errors, [], 'existing allowances remain valid');
    put(ALLOWLIST, JSON.stringify([entry('large.bin', big + 1)])); const stale = commit('stale allowance');
    assert.match(pushErrors(pushCheck(root, stale, allowed)), /har krympt/);
    rmSync(join(root, 'large.bin')); put(ALLOWLIST, '[]'); const hidden = commit('hide exception and file');
    assert.match(pushErrors(pushCheck(root, hidden, base)), /Tillfälliga undantag/);
  });
  repository(({ root, put, commit }) => {
    put('large.bin', binary(big)); put(ALLOWLIST, JSON.stringify([entry('large.bin', big)])); const base = commit('base');
    put(ALLOWLIST, '[]'); commit('remove allowance while retaining blob');
    put(ALLOWLIST, JSON.stringify([entry('large.bin', big)])); const head = commit('restore allowance');
    assert.match(pushErrors(pushCheck(root, head, base)), /large\.bin: 1\.00 MB, över gränsen/);
  });
});

// The classifier uses a sparse checkout; load only these two named current hook
// sources from HEAD if they are absent on disk. Never inspect historical content.
function hookSource(path) {
  try { return readFileSync(new URL('../../' + path, import.meta.url)); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return execFileSync('git', ['show', `HEAD:${path}`], { cwd: new URL('../..', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'] });
  }
}

test('real pre-push hook feeds both guards the full batch and retains ownership refusal', () => {
  repository(({ root, git, put, commit, env }) => {
    put('tools/check-repo-limits.mjs', readFileSync(new URL('../../tools/check-repo-limits.mjs', import.meta.url)));
    put('tools/check-push-target.mjs', hookSource('tools/check-push-target.mjs'));
    // The third pre-push guard (every pushed commit was checked by pre-commit) and its one import.
    put('tools/precommit-checks.mjs', hookSource('tools/precommit-checks.mjs'));
    put('tools/documentation-paths.mjs', hookSource('tools/documentation-paths.mjs'));
    put('tools/repository-policy.json', JSON.stringify({ repository: 'fixture/repo', branch: 'main', featureBranches: ['jakob/*'], protectedBranches: ['kevin*'] }));
    put(ALLOWLIST, '[]'); const base = commit('base');
    put('small.txt', 'small'); const small = commit('small');
    put('large.bin', binary(big)); const large = commit('large');
    // These fixture commits were made without hooks; record them as checked so only the size guard decides here.

    for (const sha of [small, large]) appendLedger(ledgerFile(join(root, '.git')), { tree: git('rev-parse', `${sha}^{tree}`), base: `${sha}^`, mode: 'focused', hook: 'fixture', trusted: true });
    const hook = join(root, '.git', 'fixture-pre-push'); writeFileSync(hook, hookSource('.githooks/pre-push'));
    const shell = process.platform === 'win32' ? join(git('--exec-path'), '..', '..', '..', 'bin', 'sh.exe') : 'sh';
    const run = input => spawnSync(shell, [hook, 'origin', 'https://github.com/fixture/repo.git'], { cwd: root, env, input, encoding: 'utf8' });
    const clean = run(pushLine(small, base) + pushLine(small, base, 'two'));
    assert.equal(clean.status, 0, clean.stderr || clean.error?.message);
    assert.match(clean.stdout, /2 referenser kontrollerade/);
    assert.match(clean.stdout, /Pushkontroll: alla nya commits är kontrollerade av pre-commit/);
    const refused = run(pushLine(small, base) + pushLine(large, small, 'two'));
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /large\.bin: 1\.00 MB/);
    const foreign = run(pushLine(small, base, 'one', 'refs/heads/kevin-test'));
    assert.equal(foreign.status, 1);
    assert.match(foreign.stderr, /protected branch/);
    assert.doesNotMatch(foreign.stdout, /Pushgränser/);
  });
});
