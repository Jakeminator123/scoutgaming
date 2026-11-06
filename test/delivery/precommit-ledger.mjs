// The pre-commit guards (paths, main checkout), the parallel runner, and the ledger that lets pre-push find
// commits the checks never saw (git commit --no-verify). The end-to-end tests run the real hooks in a fixture
// repository with a bare origin; nothing reaches GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forbiddenPaths, mainCheckoutProblem, readLedger, runChecks } from '../../tools/precommit-checks.mjs';

test('paths that never belong in Git are refused with the exact next command; deletions and .env.example pass', () => {
  const sizes = { 'console.log(p.number': 0, 'a>b': 0, 'notes (1).txt': 12 };
  const problems = forbiddenPaths([
    { status: 'A', path: 'scoutgaming-recovery/2026-11-06/x.bundle' }, { status: 'A', path: '.env.local' }, { status: 'M', path: 'apps/studio/.env' },
    { status: 'A', path: 'services/openclaw/lab/.env.example' }, { status: 'A', path: '.claude/settings.local.json' }, { status: 'A', path: '.codex/sessions/x.json' },
    { status: 'A', path: 'docs/rollout-2026-11-06T10-00-00-abc.jsonl' }, { status: 'A', path: 'logs/0b3c3a2e-9f5e-4c1a-8f1e-1f2a3b4c5d6e.jsonl' },
    { status: 'A', path: 'console.log(p.number' }, { status: 'A', path: 'a>b' }, { status: 'A', path: 'notes (1).txt' },
    { status: 'D', path: '.env.old' }, { status: 'D', path: 'scoutgaming-recovery/old.txt' }, { status: 'A', path: 'docs/timings.jsonl' },
  ], { sizeOf: path => sizes[path] ?? null });
  assert.deepEqual(problems.map(problem => problem.path), ['scoutgaming-recovery/2026-11-06/x.bundle', '.env.local', 'apps/studio/.env',
    '.claude/settings.local.json', '.codex/sessions/x.json', 'docs/rollout-2026-11-06T10-00-00-abc.jsonl', 'logs/0b3c3a2e-9f5e-4c1a-8f1e-1f2a3b4c5d6e.jsonl',
    'console.log(p.number', 'a>b']);
  assert.match(problems[0].why, /återställningsmappen/);
  assert.equal(problems[0].fix, "git restore --staged -- 'scoutgaming-recovery/2026-11-06/x.bundle'");
  assert.equal(problems.at(-2).fix, "git restore --staged -- 'console.log(p.number' && rm -- 'console.log(p.number'");
});

test('a commit in the main checkout is refused on a detached HEAD or a feature branch; main and others are not', () => {
  assert.match(mainCheckoutProblem({ linked: false, branch: null }), /detached HEAD/);
  assert.match(mainCheckoutProblem({ linked: false, branch: 'jakob/claude-x', patterns: ['jakob/*'] }), /står på jakob\/claude-x; den ska stå på main/);
  for (const branch of ['main', 'preview', 'kevin-staging']) assert.equal(mainCheckoutProblem({ linked: false, branch, patterns: ['jakob/*'] }), null, branch);
  assert.equal(mainCheckoutProblem({ linked: true, branch: null }), null, 'worktrees may be detached');
});

test('independent checks run side by side with the heavy ones first, one line each, details only for failures', async () => {
  let running = 0, peak = 0;
  const started = [];
  const run = async (command, args) => {
    started.push(args[0]);
    running++; peak = Math.max(peak, running);
    await new Promise(done => setTimeout(done, 30));
    running--;
    return args[0] === 'tools/check-documentation.mjs' ? { status: 1, output: 'README.md: bruten länk till saknas.md\n' } : { status: 0, output: 'brus som inte visas\n' };
  };
  const out = [];
  const exe = process.execPath;
  const status = await runChecks([['git', 'diff', '--cached', '--check'], [exe, 'tools/check-documentation.mjs', '--cached'], [exe, '--check', 'a.mjs'],
    [exe, '--test', '--test-concurrency=4', 'test/a.mjs']], { run, concurrency: 3, log: (...items) => out.push(...items) });
  assert.equal(status, 1);
  assert.equal(started[0], '--test', 'the test run starts first');
  assert.equal(peak, 3);
  assert.equal(out.filter(line => /^(ok |FEL)  /.test(line)).length, 4);
  assert.ok(out.some(line => /^FEL .* Dokumentlänkar och ankare$/.test(line)));
  assert.ok(out.includes('README.md: bruten länk till saknas.md'));
  assert.ok(!out.includes('brus som inte visas'), 'output of passing checks stays hidden');
  assert.ok(out.includes('Kör om: node tools/check-documentation.mjs --cached'));
  assert.match(out.at(-1), /^1 av 4 kontroller föll/);
});

// ---- End to end with the real hooks -----------------------------------------------------------------

const URL_OK = 'https://github.com/fixture/repo.git';
const TOOLS = ['precommit-checks.mjs', 'documentation-paths.mjs', 'check-push-target.mjs', 'check-repo-limits.mjs', 'main-checkout.mjs', 'worktree-deps.mjs'];

function hooked(run) {
  const root = mkdtempSync(join(tmpdir(), 'precommit-ledger-'));
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Prov', GIT_AUTHOR_EMAIL: 'prov@example.invalid', GIT_COMMITTER_NAME: 'Prov',
    GIT_COMMITTER_EMAIL: 'prov@example.invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  for (const name of Object.keys(env)) if (/^(?:GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|CONFIG_PARAMETERS)|CI|GITHUB_ACTIONS|NODE_TEST_CONTEXT)$/.test(name)) delete env[name];
  // The hooks see the approved URL; Git reaches the fixture's bare origin behind it.
  const originPath = join(root, 'origin.git').replaceAll('\\', '/');
  writeFileSync(join(root, 'gitconfig'), `[core]\n\tautocrlf = false\n[url "${originPath}"]\n\tinsteadOf = ${URL_OK}\n`);
  const exec = (cwd, args, input) => spawnSync('git', args, { cwd, env, input, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  const git = (cwd, ...args) => { const result = exec(cwd, args); assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stdout}${result.stderr}`); return result.stdout.trim(); };
  const origin = join(root, 'origin.git'), main = join(root, 'main'), other = join(root, 'other');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, other);
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url));
  mkdirSync(join(other, 'tools'));
  mkdirSync(join(other, '.githooks'));
  for (const tool of TOOLS) writeFileSync(join(other, 'tools', tool), read(`tools/${tool}`));
  // Executable as in the repo: Git on Linux ignores a hook without the bit (CI); Windows runs it either way.
  for (const hook of ['pre-commit', 'pre-push', 'post-checkout']) writeFileSync(join(other, '.githooks', hook), read(`.githooks/${hook}`), { mode: 0o755 });
  writeFileSync(join(other, 'tools', 'repository-policy.json'), JSON.stringify({ mode: 'github-only', repository: 'fixture/repo', branch: 'main',
    featureBranches: ['jakob/*'], environmentBranches: ['preview'], protectedBranches: ['kevin*'] }));
  writeFileSync(join(other, 'README.md'), 'fixtur\n');
  git(other, 'add', '-A');
  git(other, 'commit', '-q', '-m', 'bas');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  git(root, 'clone', '-q', origin, main);
  git(main, 'config', 'core.hooksPath', '.githooks');
  const shell = process.platform === 'win32' ? join(git(main, '--exec-path'), '..', '..', '..', 'bin', 'sh.exe') : 'sh';
  // The pre-push hook as Git runs it: remote name and URL as arguments, the ref updates on stdin.
  const prePush = (cwd, branch, sha, remoteSha = '0'.repeat(40)) => spawnSync(shell, ['.githooks/pre-push', 'origin', URL_OK],
    { cwd, env, input: `refs/heads/${branch} ${sha} refs/heads/${branch} ${remoteSha}\n`, encoding: 'utf8', timeout: 120_000 });
  const write = (cwd, path, text) => { mkdirSync(join(cwd, path, '..'), { recursive: true }); writeFileSync(join(cwd, path), text); };
  const ledger = () => readLedger(join(main, '.git', 'scoutgaming', 'precommit-ledger'));
  try { return run({ root, main, other, git, exec, prePush, write, ledger, env }); }
  finally { rmSync(root, { recursive: true, force: true }); }
}

test('a commit made with the hooks passes pre-push at once; a --no-verify commit is found at push and checked or refused', () => hooked(({ root, main, git, exec, prePush, write, ledger }) => {
  const wt = join(root, 'wt');
  git(main, 'worktree', 'add', '-q', '-b', 'jakob/claude-a', wt, 'origin/main');
  write(wt, 'notes.txt', 'anteckning\n');
  git(wt, 'add', 'notes.txt');
  const hooked = exec(wt, ['commit', '-m', 'med hookar']);
  assert.equal(hooked.status, 0, hooked.stdout + hooked.stderr);
  assert.match(hooked.stderr, /Alla \d+ kontroller godkända/, 'Git shows hook output on stderr');
  const checked = git(wt, 'rev-parse', 'HEAD');
  assert.deepEqual(ledger().map(entry => [entry.tree, entry.trusted]), [[git(wt, 'rev-parse', 'HEAD^{tree}'), true]]);
  const clean = prePush(wt, 'jakob/claude-a', checked);
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /Pushkontroll: alla nya commits är kontrollerade av pre-commit/);
  assert.doesNotMatch(clean.stdout, /Kör samma riktade kontroller/);
  // --no-verify skips pre-commit; pre-push finds the commit and, standing on it with a clean tree, checks it now.
  write(wt, 'more.txt', 'mer\n');
  git(wt, 'add', 'more.txt');
  git(wt, 'commit', '-q', '--no-verify', '-m', 'utan hookar');
  const skipped = git(wt, 'rev-parse', 'HEAD');
  const caught = prePush(wt, 'jakob/claude-a', skipped, checked);
  assert.equal(caught.status, 0, caught.stderr);
  assert.match(caught.stdout, new RegExp(`1 av de nya commitsen på jakob/claude-a har inte kontrollerats av pre-commit:\\n  ${skipped.slice(0, 10)} utan hookar\\nKör samma riktade kontroller`));
  assert.match(caught.stdout, /Pushkontroll: 1 tidigare okontrollerade commits godkända/);
  assert.match(prePush(wt, 'jakob/claude-a', skipped, checked).stdout, /alla nya commits är kontrollerade/, 'checked once, recorded');
  // Not standing on it: refused with the commit and the way to fix it.
  write(wt, 'third.txt', 'tre\n');
  git(wt, 'add', 'third.txt');
  git(wt, 'commit', '-q', '--no-verify', '-m', 'också utan hookar');
  const third = git(wt, 'rev-parse', 'HEAD');
  git(wt, 'switch', '-q', '--detach', 'HEAD~1');
  const refused = prePush(wt, 'jakob/claude-a', third, skipped);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`Pushen nekas: 1 commits på jakob/claude-a har aldrig kontrollerats av pre-commit .*\\n  ${third.slice(0, 10)} också utan hookar\\nHEAD står inte på`));
  assert.match(refused.stderr, new RegExp(`git reset --soft ${skipped.slice(0, 10)} && git commit`));
  git(wt, 'switch', '-q', 'jakob/claude-a');
  // A hooked commit on top of an unchecked one is not trusted either: its checks compared against that commit.
  write(wt, 'fourth.txt', 'fyra\n');
  git(wt, 'add', 'fourth.txt');
  const onTop = exec(wt, ['commit', '-m', 'med hookar ovanpå']);
  assert.equal(onTop.status, 0, onTop.stderr);
  assert.match(onTop.stderr, /Obs: HEAD [0-9a-f]{10} har inte kontrollerats av pre-commit/);
  assert.equal(ledger().at(-1).trusted, false);
}));

test('unchecked commits that change hook code or add forbidden paths are refused outright', () => hooked(({ root, main, git, prePush, write }) => {
  const wt = join(root, 'wt');
  git(main, 'worktree', 'add', '-q', '-b', 'jakob/claude-b', wt, 'origin/main');
  write(wt, '.githooks/pre-commit', '#!/bin/sh\nexit 0\n');
  git(wt, 'commit', '-q', '-a', '--no-verify', '-m', 'tyst hook');
  const hookChange = prePush(wt, 'jakob/claude-b', git(wt, 'rev-parse', 'HEAD'));
  assert.equal(hookChange.status, 1);
  assert.match(hookChange.stderr, /1 okontrollerade commits som ändrar hookkoden/);
  git(wt, 'reset', '-q', '--hard', 'origin/main');
  write(wt, 'scoutgaming-recovery/2026-11-06/x.txt', 'kvitto\n');
  git(wt, 'add', '-f', 'scoutgaming-recovery');
  git(wt, 'commit', '-q', '--no-verify', '-m', 'råkade få med återställningsmappen');
  const recovery = prePush(wt, 'jakob/claude-b', git(wt, 'rev-parse', 'HEAD'));
  assert.equal(recovery.status, 1);
  assert.match(recovery.stderr, /lägger till sökvägar som aldrig får committas[\s\S]*scoutgaming-recovery\/2026-11-06\/x\.txt: återställningsmappen/);
}));

test('a merge that only brings in origin/main needs no rerun; the hooks refuse forbidden paths and repeat no identical run', () => hooked(({ root, main, other, git, exec, prePush, write, env }) => {
  const wt = join(root, 'wt');
  git(main, 'worktree', 'add', '-q', '-b', 'jakob/claude-c', wt, 'origin/main');
  write(wt, 'feature.txt', 'funktion\n');
  git(wt, 'add', 'feature.txt');
  assert.equal(exec(wt, ['commit', '-q', '-m', 'funktion']).status, 0);
  const pushed = git(wt, 'rev-parse', 'HEAD');
  write(other, 'main-only.txt', 'på main\n');
  git(other, 'add', 'main-only.txt');
  git(other, 'commit', '-q', '-m', 'någon annans commit på main');
  git(other, 'push', '-q', 'origin', 'HEAD:main');
  git(wt, 'fetch', '-q', 'origin');
  git(wt, 'merge', '-q', '--no-edit', 'origin/main');
  const merged = prePush(wt, 'jakob/claude-c', git(wt, 'rev-parse', 'HEAD'), pushed);
  assert.equal(merged.status, 0, merged.stderr);
  assert.match(merged.stdout, /alla nya commits är kontrollerade/);
  // Forbidden paths stop the commit before any check runs.
  for (const [path, text, pattern] of [['scoutgaming-recovery/a.txt', 'x\n', /återställningsmappen/], ['.env.local', 'NYCKEL=x\n', /\.env-filer/],
    ['console.log(p.number', '', /tom fil med skaltecken/]]) {
    write(wt, path, text);
    git(wt, 'add', '-f', '--', path);
    const refused = exec(wt, ['commit', '-m', 'ska nekas']);
    assert.equal(refused.status, 1, path);
    assert.match(refused.stderr, pattern, path);
    assert.match(refused.stderr, /Nästa steg: git restore --staged -- /);
    git(wt, 'restore', '--staged', '--', path);
    rmSync(join(wt, path), { force: true });
  }
  // The same staged tree, base and hook code passed: the second run repeats nothing.
  write(wt, 'again.txt', 'igen\n');
  git(wt, 'add', 'again.txt');
  // env is the fixture's (CI and GITHUB_ACTIONS removed): in CI they would force the full regression here.
  const hook = ['tools/precommit-checks.mjs'];
  const first = spawnSync(process.execPath, hook, { cwd: wt, env, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);
  const second = spawnSync(process.execPath, hook, { cwd: wt, env, encoding: 'utf8' });
  assert.match(second.stdout, /godkändes .*: kontrollerna körs inte om/);
  writeFileSync(join(wt, 'tools', 'precommit-checks.mjs'), readFileSync(join(wt, 'tools', 'precommit-checks.mjs'), 'utf8') + '\n// ändrad hookkod\n');
  const changed = spawnSync(process.execPath, hook, { cwd: wt, env, encoding: 'utf8' });
  assert.doesNotMatch(changed.stdout, /körs inte om/, 'changed hook code runs again');
}));

test('the main checkout warns and marks when it leaves main, and refuses commits off main', () => hooked(({ main, git, exec, write }) => {
  const marker = join(main, '.git', 'scoutgaming', 'main-checkout.json');
  const moved = exec(main, ['switch', '-c', 'jakob/claude-fel-plats']);
  assert.equal(moved.status, 0, moved.stderr);
  assert.match(moved.stderr, /VARNING: huvudcheckouten står nu på branchen jakob\/claude-fel-plats, inte main/);
  assert.equal(JSON.parse(readFileSync(marker, 'utf8')).branch, 'jakob/claude-fel-plats');
  write(main, 'x.txt', 'x\n');
  git(main, 'add', 'x.txt');
  const refused = exec(main, ['commit', '-m', 'i huvudcheckouten']);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Commit stoppad: huvudcheckouten står på jakob\/claude-fel-plats/);
  git(main, 'switch', '-q', '--detach');
  assert.match(exec(main, ['commit', '-m', 'detached']).stderr, /detached HEAD/);
  git(main, 'switch', '-q', 'main');
  assert.ok(!existsSync(marker), 'back on main: the marker is gone');
  // Jakob's admin emergency path: a commit on main in the main checkout is not refused by this rule.
  const emergency = exec(main, ['commit', '-m', 'adminnödfall']);
  assert.equal(emergency.status, 0, emergency.stderr);
}));
