// The pre-push deletion rule against a real Git origin (a bare repository in a temp folder).
// A feature branch may be deleted only when nothing on it can be lost; see tools/check-push-target.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deletedBranches, pullRequestEvidence, runPrePush, validatePush } from '../../tools/check-push-target.mjs';

const URL_OK = 'https://github.com/fixture/repo.git';
const POLICY = { mode: 'github-only', repository: 'fixture/repo', branch: 'main', featureBranches: ['jakob/*'],
  environmentBranches: ['preview', 'dev'], protectedBranches: ['kevin*', 'codex/kevin-*', 'jakob-gren'] };
const ZERO = '0'.repeat(40);

// origin.git (bare), a clone "work" whose origin points at it, and a second clone "other" that moves origin.
function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'pre-push-deletion-'));
  const hooks = join(root, 'no-hooks');
  mkdirSync(hooks);
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Prov', GIT_AUTHOR_EMAIL: 'prov@example.invalid', GIT_COMMITTER_NAME: 'Prov',
    GIT_COMMITTER_EMAIL: 'prov@example.invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
    GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: hooks, GIT_CONFIG_KEY_1: 'core.autocrlf', GIT_CONFIG_VALUE_1: 'false' };
  for (const name of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX)$/.test(name)) delete env[name];
  writeFileSync(join(root, 'gitconfig'), '');
  const saved = Object.fromEntries(['GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0',
    'GIT_CONFIG_KEY_1', 'GIT_CONFIG_VALUE_1', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'].map(name => [name, process.env[name]]));
  // runPrePush spawns git with the process environment: point it at the fixture's config too.
  for (const name of Object.keys(saved)) process.env[name] = env[name];
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const origin = join(root, 'origin.git'), work = join(root, 'work'), other = join(root, 'other');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, work);
  let n = 0;
  const commit = (cwd, file, text = `${file} ${++n}\n`) => {
    mkdirSync(join(cwd, file, '..'), { recursive: true });
    writeFileSync(join(cwd, file), text);
    git(cwd, 'add', '--', file);
    git(cwd, 'commit', '-q', '-m', `ändra ${file}`);
    return git(cwd, 'rev-parse', 'HEAD');
  };
  commit(work, 'base.txt');
  git(work, 'push', '-q', 'origin', 'HEAD:main');
  git(root, 'clone', '-q', origin, other);
  try { return run({ root, origin, work, other, git, commit, env }); }
  finally {
    for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    rmSync(root, { recursive: true, force: true });
  }
}

const deletion = (name, sha) => `(delete) ${ZERO} refs/heads/${name} ${sha}\n`;
const noPrs = () => [];

test('a head already in main, or in main only as the same patch, is deleted; the hook fetches main itself', () => fixture(({ work, other, git, commit }) => {
  // jakob/patch: one commit that main later got as a cherry-pick (squash or rebase merge).
  git(work, 'switch', '-q', '-c', 'jakob/patch');
  const patch = commit(work, 'feature.txt', 'feature\n');
  git(work, 'push', '-q', 'origin', 'jakob/patch');
  // jakob/merged: merged with a merge commit.
  git(work, 'switch', '-q', '-c', 'jakob/merged', 'origin/main');
  const merged = commit(work, 'merged.txt');
  git(work, 'push', '-q', 'origin', 'jakob/merged');
  git(other, 'fetch', '-q', 'origin');
  // Another commit first, so the cherry-pick gets a new parent and a new SHA.
  commit(other, 'main-first.txt');
  git(other, 'cherry-pick', patch);
  git(other, 'merge', '-q', '--no-ff', '--no-edit', 'origin/jakob/merged');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  // work's origin/main is stale: it does not know main moved. The hook must fetch on its own.
  const stale = git(work, 'rev-parse', 'origin/main');
  // Only the patch path asks gh (no open PR); a head already in main does not.
  const asked = [];
  const result = runPrePush({ remote: 'origin', url: URL_OK, policy: POLICY, cwd: work, prsFor: name => { asked.push(name); return []; },
    updates: deletion('jakob/patch', patch) + deletion('jakob/merged', merged) });
  assert.notEqual(git(work, 'rev-parse', 'origin/main'), stale, 'origin/main was refreshed by the hook');
  assert.deepEqual(asked, ['jakob/patch']);
  assert.deepEqual(result.deletions.map(item => item.name), ['jakob/patch', 'jakob/merged']);
  assert.match(result.deletions[0].reason, /samma patch/);
  assert.match(result.deletions[1].reason, /ingår i origin\/main/);
}));

test('a commit that differs from main only in indentation is unique work and is refused', () => fixture(({ work, other, git, commit }) => {
  // YAML (or Python, Makefile): the indentation is the content. patch-id --stable would call these equal.
  git(work, 'switch', '-q', '-c', 'jakob/indent');
  const own = commit(work, 'deploy.yml', 'steg:\n    kör: ja\n');
  git(work, 'push', '-q', 'origin', 'jakob/indent');
  git(other, 'fetch', '-q', 'origin');
  commit(other, 'deploy.yml', 'steg:\n  kör: ja\n');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  assert.throws(() => runPrePush({ remote: 'origin', url: URL_OK, policy: POLICY, cwd: work, prsFor: noPrs, updates: deletion('jakob/indent', own) }),
    error => new RegExp(`jakob/indent \\(${own.slice(0, 10)}\\): 1 ändring finns inte i origin/main`).test(error.message)
      && new RegExp(`\\+ ${own.slice(0, 10)} ändra deploy\\.yml`).test(error.message));
}));

test('an open PR, or no answer from gh, refuses both the patch path and the PR path', () => fixture(({ origin, work, other, git, commit }) => {
  // jakob/open-patch: its only commit is in main as the same patch, but its PR is still open.
  git(work, 'switch', '-q', '-c', 'jakob/open-patch');
  const patch = commit(work, 'open.txt', 'open\n');
  git(work, 'push', '-q', 'origin', 'jakob/open-patch');
  git(other, 'fetch', '-q', 'origin');
  commit(other, 'main-first.txt');
  git(other, 'cherry-pick', patch);
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  // jakob/open-pr: a closed PR has exactly its tip as head, and another PR from it is open.
  git(work, 'switch', '-q', '-c', 'jakob/open-pr', 'origin/main');
  const tip = commit(work, 'open-pr.txt');
  git(work, 'push', '-q', 'origin', 'jakob/open-pr');
  git(origin, 'update-ref', 'refs/pull/7/head', tip);
  const rows = head => [{ number: 7, state: 'CLOSED', headRefOid: head, isCrossRepository: false }, { number: 9, state: 'OPEN', headRefOid: head, isCrossRepository: false }];
  const attempt = (name, sha, prsFor) => () => runPrePush({ remote: 'origin', url: URL_OK, policy: POLICY, cwd: work, prsFor, updates: deletion(name, sha) });
  assert.throws(attempt('jakob/open-patch', patch, () => rows(patch)), /jakob\/open-patch \([0-9a-f]{10}\): inte bevisat säker; öppen PR #9: radering skulle stänga den/);
  assert.throws(attempt('jakob/open-patch', patch, () => null), /jakob\/open-patch .*inte bevisat säker; PR-status kunde inte läsas \(gh saknas/);
  assert.throws(attempt('jakob/open-pr', tip, () => rows(tip)), /jakob\/open-pr .*öppen PR #9: radering skulle stänga den/);
  // Without the open PR both are deleted, as before.
  assert.match(attempt('jakob/open-patch', patch, noPrs)().deletions[0].reason, /samma patch/);
  assert.match(attempt('jakob/open-pr', tip, () => rows(tip).slice(0, 1))().deletions[0].reason, /PR #7 stängd med exakt denna head/);
}));

test('a branch that only merged main after its own work landed is deleted; a hand-made merge is not', () => fixture(({ work, other, git, commit }) => {
  git(work, 'switch', '-q', '-c', 'jakob/merge-only');
  commit(work, 'own.txt');
  git(work, 'push', '-q', 'origin', 'jakob/merge-only');
  git(other, 'fetch', '-q', 'origin');
  git(other, 'merge', '-q', '--no-ff', '--no-edit', 'origin/jakob/merge-only');
  commit(other, 'later.txt');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  git(work, 'fetch', '-q', 'origin');
  git(work, 'merge', '-q', '--no-edit', 'origin/main');
  const mergeOnly = git(work, 'rev-parse', 'HEAD');
  git(work, 'push', '-q', 'origin', 'jakob/merge-only');
  // jakob/evil: the same shape, but the merge commit carries a change of its own.
  git(work, 'switch', '-q', '-c', 'jakob/evil', 'jakob/merge-only~1');
  git(work, 'merge', '-q', '--no-commit', '--no-ff', 'origin/main');
  writeFileSync(join(work, 'later.txt'), 'löst för hand\n');
  git(work, 'add', 'later.txt');
  git(work, 'commit', '-q', '--no-edit');
  const evil = git(work, 'rev-parse', 'HEAD');
  git(work, 'push', '-q', 'origin', 'jakob/evil');
  assert.deepEqual(runPrePush({ remote: 'origin', url: URL_OK, policy: POLICY, cwd: work, prsFor: noPrs,
    updates: deletion('jakob/merge-only', mergeOnly) }).deletions.map(item => item.name), ['jakob/merge-only']);
  assert.throws(() => runPrePush({ remote: 'origin', url: URL_OK, policy: POLICY, cwd: work, prsFor: noPrs, updates: deletion('jakob/evil', evil) }),
    error => /jakob\/evil .*1 ändring finns inte i origin\/main/.test(error.message) && /merge med egen lösning/.test(error.message));
}));

test('unique work without a PR is refused with the commits, the bundle command and the safe rest of the batch', () => fixture(({ work, git, commit }) => {
  git(work, 'switch', '-q', '-c', 'jakob/unique');
  const unique = commit(work, 'unique.txt');
  git(work, 'push', '-q', 'origin', 'jakob/unique');
  git(work, 'switch', '-q', '-c', 'jakob/done', 'origin/main');
  const done = git(work, 'rev-parse', 'HEAD');
  git(work, 'push', '-q', 'origin', 'jakob/done');
  let message = '';
  assert.throws(() => runPrePush({ remote: 'origin', url: URL_OK, policy: POLICY, cwd: work, prsFor: noPrs, today: new Date(2026, 10, 6),
    updates: deletion('jakob/unique', unique) + deletion('jakob/done', done) }), error => { message = error.message; return true; });
  assert.match(message, /^Radering nekad för 1 av 2 brancher; inget raderades\./);
  assert.match(message, new RegExp(`jakob/unique \\(${unique.slice(0, 10)}\\): 1 ändring finns inte i origin/main; ingen PR från branchen`));
  assert.match(message, new RegExp(`\\+ ${unique.slice(0, 10)} ändra unique\\.txt`));
  assert.match(message, new RegExp(`git update-ref refs/sparad/jakob/unique ${unique} && git bundle create ".*scoutgaming-recovery/2026-11-06/jakob-unique\\.bundle" refs/sparad/jakob/unique \\^origin/main`));
  assert.match(message, /Säkra i samma push .*: jakob\/done\.\n  Radera bara dem: git push origin --delete jakob\/done/);
  assert.match(message, /Ägaren \(Jakob\) kan radera den i GitHub/);
  // The suggested commands work: the bundle restores the exact commit.
  const file = join(work, '..', 'saved.bundle');
  git(work, 'update-ref', 'refs/sparad/jakob/unique', unique);
  git(work, 'bundle', 'create', file, 'refs/sparad/jakob/unique', '^origin/main');
  git(work, 'fetch', '-q', file, 'refs/sparad/jakob/unique:refs/heads/restored');
  assert.equal(git(work, 'rev-parse', 'restored'), unique);
}));

test('a merged or closed PR whose head is exactly the tip is enough; open, moved, unconfirmed or unreadable is not', () => fixture(({ origin, work, git, commit }) => {
  git(work, 'switch', '-q', '-c', 'jakob/closed');
  const tip = commit(work, 'closed.txt');
  git(work, 'push', '-q', 'origin', 'jakob/closed');
  // GitHub keeps refs/pull/<n>/head after the branch is gone; the fixture origin has it too.
  git(origin, 'update-ref', 'refs/pull/7/head', tip);
  const pr = (state, head = tip, number = 7) => [{ number, state, headRefOid: head, isCrossRepository: false }];
  const attempt = prsFor => () => runPrePush({ remote: 'origin', url: URL_OK, policy: POLICY, cwd: work, prsFor, updates: deletion('jakob/closed', tip) });
  for (const state of ['CLOSED', 'MERGED']) {
    const result = attempt(() => pr(state))();
    assert.match(result.deletions[0].reason, new RegExp(`PR #7 ${state === 'MERGED' ? 'mergad' : 'stängd'} med exakt denna head; GitHub behåller den under refs/pull/7/head`));
  }
  assert.throws(attempt(() => null), /PR-status kunde inte läsas \(gh saknas/, 'gh missing or failing refuses');
  assert.throws(attempt(() => [...pr('CLOSED'), { number: 9, state: 'OPEN', headRefOid: tip, isCrossRepository: false }]), /öppen PR #9: radering skulle stänga den/);
  assert.throws(attempt(() => pr('CLOSED', 'f'.repeat(40))), /ingen mergad eller stängd PR har/, 'commits pushed after the PR closed');
  assert.throws(attempt(() => pr('CLOSED', tip, 8)), /refs\/pull\/8\/head kunde inte bekräftas/, 'GitHub must still hold the head');
  assert.throws(attempt(() => [{ number: 7, state: 'CLOSED', headRefOid: tip, isCrossRepository: true }]), /ingen PR från branchen/, 'a fork PR with the same name proves nothing');
  assert.deepEqual(pullRequestEvidence(tip, 'not an array', () => tip).safe, false);
}));

test('protections hold whatever the evidence says: main, environment, protected, other refs, force push, foreign source', () => {
  const safe = () => ({ safe: true, unique: [], reason: 'påstått säker' });
  const all = () => true;
  for (const [name, error] of [['main', /deletion is not allowed for main/], ['preview', /deletion is not allowed for environment branch preview/],
    ['dev', /deletion is not allowed for environment branch dev/], ['kevin', /protected branch kevin/], ['kevin/x', /protected branch/],
    ['codex/kevin-fix', /protected branch/], ['jakob-gren', /protected branch/], ['codex/other', /feature branches/]]) {
    assert.throws(() => validatePush(URL_OK, deletion(name, 'd'.repeat(40)), POLICY, all, () => 'e'.repeat(40), safe), error, name);
  }
  assert.throws(() => validatePush(URL_OK, `(delete) ${ZERO} refs/tags/v1 ${'d'.repeat(40)}`, POLICY, all, () => 'e'.repeat(40), safe), /Tag/);
  assert.throws(() => validatePush(URL_OK, `refs/heads/jakob/x ${'c'.repeat(40)} refs/heads/jakob/x ${'d'.repeat(40)}`, POLICY, () => false, () => 'e'.repeat(40), safe), /no force push/);
  assert.throws(() => validatePush(URL_OK, `refs/heads/kevin ${'c'.repeat(40)} refs/heads/jakob/port ${ZERO}`, POLICY, all, () => 'e'.repeat(40), safe), /Pushing from protected branch kevin/);
  assert.throws(() => validatePush('https://github.com/other/repo.git', deletion('jakob/x', 'd'.repeat(40)), POLICY, all, () => 'e'.repeat(40), safe), /approved GitHub/);
  // Without origin/main nothing is proven and the evidence is never asked.
  assert.throws(() => validatePush(URL_OK, deletion('jakob/x', 'd'.repeat(40)), POLICY, () => false, () => null, () => assert.fail('asked')), /refs\/remotes\/origin\/main saknas/);
  assert.deepEqual(deletedBranches(`${deletion('jakob/a', 'd'.repeat(40))}refs/heads/x ${'c'.repeat(40)} refs/heads/jakob/b ${ZERO}\n(delete) ${ZERO} refs/tags/t ${'d'.repeat(40)}\n`), ['jakob/a']);
});

test('a failed fetch is reported and only what is local decides: known merged passes, unknown commits are refused', () => fixture(({ work, git, commit }) => {
  const merged = git(work, 'rev-parse', 'origin/main');
  const result = runPrePush({ remote: 'saknas', url: URL_OK, policy: POLICY, cwd: work, prsFor: noPrs, updates: deletion('jakob/old', merged) });
  assert.deepEqual(result.deletions.map(item => item.name), ['jakob/old']);
  assert.match(result.notes[0], /^origin\/main kunde inte hämtas .*bedömningen använder den lokala kopian$/);
  assert.throws(() => runPrePush({ remote: 'saknas', url: URL_OK, policy: POLICY, cwd: work, prsFor: noPrs, updates: deletion('jakob/elsewhere', 'a'.repeat(40)) }),
    /jakob\/elsewhere \(aaaaaaaaaa\): inte bevisat säker; aaaaaaaaaa finns inte lokalt och kunde inte hämtas/);
}));

test('the real pre-push hook judges a deletion from a stale clone without a manual fetch', () => fixture(({ root, work, other, git, commit, env }) => {
  git(work, 'switch', '-q', '-c', 'jakob/hook-patch');
  const patch = commit(work, 'hook.txt', 'hook\n');
  git(work, 'push', '-q', 'origin', 'jakob/hook-patch');
  git(work, 'switch', '-q', '-c', 'jakob/hook-merged', 'origin/main');
  const merged = commit(work, 'hook-merged.txt');
  git(work, 'push', '-q', 'origin', 'jakob/hook-merged');
  git(other, 'fetch', '-q', 'origin');
  // Another commit first, so the cherry-pick gets a new parent and a new SHA.
  commit(other, 'main-first.txt');
  git(other, 'cherry-pick', patch);
  git(other, 'merge', '-q', '--no-ff', '--no-edit', 'origin/jakob/hook-merged');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  // The hook and its two tools as they are in this checkout; the fixture policy names fixture/repo.
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url));
  mkdirSync(join(work, 'tools'));
  for (const tool of ['check-push-target.mjs', 'check-repo-limits.mjs', 'precommit-checks.mjs', 'documentation-paths.mjs']) writeFileSync(join(work, 'tools', tool), read(`tools/${tool}`));
  writeFileSync(join(work, 'tools', 'repository-policy.json'), JSON.stringify(POLICY));
  const hook = join(root, 'pre-push');
  writeFileSync(hook, read('.githooks/pre-push'));
  const shell = process.platform === 'win32' ? join(git(work, '--exec-path'), '..', '..', '..', 'bin', 'sh.exe') : 'sh';
  // gh cannot answer here (absent, or without a login: an empty config and no token), as on a machine without gh.
  const hookEnv = { ...env, GH_CONFIG_DIR: join(root, 'gh-config'), GH_PROMPT_DISABLED: '1' };
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_HOST']) delete hookEnv[name];
  const run = input => spawnSync(shell, [hook, 'origin', URL_OK], { cwd: work, env: hookEnv, input, encoding: 'utf8', timeout: 60_000 });
  const allowed = run(deletion('jakob/hook-merged', merged));
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.match(allowed.stdout, /Radering godkänd: jakob\/hook-merged \(ingår i origin\/main\)/);
  // The patch is in the fetched main (nothing listed as unique), but without gh no open PR is ruled out.
  const unproven = run(deletion('jakob/hook-patch', patch));
  assert.equal(unproven.status, 1);
  assert.match(unproven.stderr, /jakob\/hook-patch \([0-9a-f]{10}\): inte bevisat säker; PR-status kunde inte läsas \(gh saknas/);
  const refused = run(deletion('kevin-test', patch));
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /deletion is not allowed for protected branch kevin-test/);
}));
